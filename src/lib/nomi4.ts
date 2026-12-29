/** Pure Nomi4 payroll API schemas, error translations, and catalog summaries. */
import { z } from "zod";

export type Nomi4Ambiente = "QA" | "PROD";

export type Nomi4ErrorCode =
  | "NO_CONFIGURADO"
  | "ORIGEN_REQUERIDO"
  | "LLAVE_INVALIDA"
  | "AMBIENTE_NO_COINCIDE"
  | "ERROR_INTERNO"
  | "TIEMPO_AGOTADO"
  | "SIN_CONEXION"
  | "RESPUESTA_INESPERADA";

export const NOMI4_ERROR_MESSAGES: Record<Nomi4ErrorCode, string> = {
  NO_CONFIGURADO: "Falta configurar la conexión con Nóminas",
  ORIGEN_REQUERIDO: "Falta el origen de la conexión. Revisa la configuración.",
  LLAVE_INVALIDA: "Nóminas rechazó la llave de acceso.",
  AMBIENTE_NO_COINCIDE: "La llave no corresponde a este ambiente.",
  ERROR_INTERNO: "Nóminas tuvo un problema al consultar la información. Intenta de nuevo.",
  TIEMPO_AGOTADO: "Nóminas tardó demasiado en responder. Intenta de nuevo.",
  SIN_CONEXION: "No se pudo conectar con Nóminas.",
  RESPUESTA_INESPERADA: "Nóminas respondió en un formato no esperado.",
};

const KNOWN_ERROR_CODES = new Set<string>(Object.keys(NOMI4_ERROR_MESSAGES));

export function translateNomi4Error(code: string | null | undefined): { code: Nomi4ErrorCode; message: string } {
  const normalized = (code ?? "").trim().toUpperCase();
  if (KNOWN_ERROR_CODES.has(normalized)) {
    const typed = normalized as Nomi4ErrorCode;
    return { code: typed, message: NOMI4_ERROR_MESSAGES[typed] };
  }
  return { code: "RESPUESTA_INESPERADA", message: NOMI4_ERROR_MESSAGES.RESPUESTA_INESPERADA };
}

/** Only accepts an https:// base URL without embedded credentials. */
export function isValidNomi4BaseUrl(value: string | null | undefined): boolean {
  const trimmed = (value ?? "").trim();
  if (!trimmed.startsWith("https://")) return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export const nomi4ErrorResponseSchema = z.object({
  success: z.literal(false),
  codigo: z.string().min(1),
  message: z.string().optional(),
});

export const nomi4CatalogosResponseSchema = z.object({
  success: z.literal(true),
  ambiente: z.enum(["QA", "PROD"]),
  version: z.number(),
  data: z.object({
    paises: z.array(
      z.object({
        idPais: z.number(),
        nombre: z.string().min(1),
        simboloMoneda: z.string(),
      }),
    ),
    conceptosBono: z.array(
      z.object({
        idConceptoPais: z.number(),
        idPais: z.number(),
        nombre: z.string().min(1),
      }),
    ),
    quincenas: z.array(
      z.object({
        id: z.number(),
        codigo: z.string().min(1),
      }),
    ),
  }),
});

export type Nomi4CatalogCountrySummary = {
  nombre: string;
  simboloMoneda: string;
  conceptosBono: string[];
};

export type Nomi4CatalogSummaryResult =
  | {
      ok: true;
      ambiente: Nomi4Ambiente;
      totalPaises: number;
      paises: Nomi4CatalogCountrySummary[];
    }
  | {
      ok: false;
      code: Nomi4ErrorCode;
      message: string;
    };

/** Validates a reclutamientoCatalogos payload and groups bonus concepts dynamically by idPais. */
export function summarizeNomi4Catalogs(raw: unknown): Nomi4CatalogSummaryResult {
  const errParsed = nomi4ErrorResponseSchema.safeParse(raw);
  if (errParsed.success) {
    const translated = translateNomi4Error(errParsed.data.codigo);
    return { ok: false, code: translated.code, message: translated.message };
  }
  const parsed = nomi4CatalogosResponseSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, code: "RESPUESTA_INESPERADA", message: NOMI4_ERROR_MESSAGES.RESPUESTA_INESPERADA };
  }
  const conceptosByPais = new Map<number, string[]>();
  for (const concepto of parsed.data.data.conceptosBono) {
    const list = conceptosByPais.get(concepto.idPais) ?? [];
    list.push(concepto.nombre.trim());
    conceptosByPais.set(concepto.idPais, list);
  }
  const paises: Nomi4CatalogCountrySummary[] = parsed.data.data.paises.map((pais) => ({
    nombre: pais.nombre.trim(),
    simboloMoneda: pais.simboloMoneda.trim(),
    conceptosBono: conceptosByPais.get(pais.idPais) ?? [],
  }));
  return {
    ok: true,
    ambiente: parsed.data.ambiente,
    totalPaises: paises.length,
    paises,
  };
}