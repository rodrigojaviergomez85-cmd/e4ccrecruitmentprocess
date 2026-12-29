/** Server-only client for the Nomi4 payroll API. Never imported by client bundles. */
import {
  isValidNomi4BaseUrl,
  NOMI4_ERROR_MESSAGES,
  nomi4ErrorResponseSchema,
  translateNomi4Error,
  type Nomi4ErrorCode,
} from "./nomi4";

const NOMI4_TIMEOUT_MS = 15_000;

export type Nomi4CallResult =
  | { ok: true; data: unknown; httpStatus: number }
  | { ok: false; code: Nomi4ErrorCode; message: string; httpStatus: number | null };

function readNomi4Config() {
  const baseUrl = (process.env["NOMI4_API_BASE_URL"] ?? "").trim();
  const apiKey = (process.env["NOMI4_API_KEY"] ?? "").trim();
  const origin = (process.env["NOMI4_API_ORIGIN"] ?? "").trim();
  if (!baseUrl || !apiKey || !origin) return null;
  if (!isValidNomi4BaseUrl(baseUrl)) return null;
  return { baseUrl, apiKey, origin };
}

/**
 * Sends a single POST request to Nomi4. Refuses to call when any secret is missing
 * (especially X-E4CC-Origin, which guards production), blocks redirects, and times out at 15s.
 */
export async function callNomi4(path: string, body: Record<string, unknown>): Promise<Nomi4CallResult> {
  const cfg = readNomi4Config();
  if (!cfg) {
    return { ok: false, code: "NO_CONFIGURADO", message: NOMI4_ERROR_MESSAGES.NO_CONFIGURADO, httpStatus: null };
  }

  const endpoint = `${cfg.baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), NOMI4_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-KEY": cfg.apiKey,
        "X-E4CC-Origin": cfg.origin,
      },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: controller.signal,
    });

    if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
      return {
        ok: false,
        code: "RESPUESTA_INESPERADA",
        message: NOMI4_ERROR_MESSAGES.RESPUESTA_INESPERADA,
        httpStatus: response.status || null,
      };
    }

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      const code: Nomi4ErrorCode = response.status >= 500 ? "ERROR_INTERNO" : "RESPUESTA_INESPERADA";
      return { ok: false, code, message: NOMI4_ERROR_MESSAGES[code], httpStatus: response.status };
    }

    const apiError = nomi4ErrorResponseSchema.safeParse(parsed);
    if (apiError.success) {
      const translated = translateNomi4Error(apiError.data.codigo);
      return { ok: false, code: translated.code, message: translated.message, httpStatus: response.status };
    }

    if (!response.ok) {
      const code: Nomi4ErrorCode = response.status >= 500 ? "ERROR_INTERNO" : "RESPUESTA_INESPERADA";
      return { ok: false, code, message: NOMI4_ERROR_MESSAGES[code], httpStatus: response.status };
    }

    return { ok: true, data: parsed, httpStatus: response.status };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    const code: Nomi4ErrorCode = isAbort ? "TIEMPO_AGOTADO" : "SIN_CONEXION";
    return { ok: false, code, message: NOMI4_ERROR_MESSAGES[code], httpStatus: null };
  } finally {
    clearTimeout(timeout);
  }
}