/** Pure Nomi4 payroll API schemas, error translations, and catalog summaries. */
import { z } from "zod";

export const NOMI4_AMBIENTES = ["QA", "SANDBOX", "PROD"] as const;
export type Nomi4Ambiente = (typeof NOMI4_AMBIENTES)[number];
const ambienteSchema = z.enum(NOMI4_AMBIENTES);

/** Every environment other than PROD is a test environment. */
export function isNomi4TestAmbiente(ambiente: Nomi4Ambiente): boolean {
  return ambiente !== "PROD";
}

export function nomi4AmbienteLabel(ambiente: Nomi4Ambiente): string {
  if (ambiente === "PROD") return "Producción";
  return ambiente === "SANDBOX" ? "Pruebas (Sandbox)" : "Pruebas (QA)";
}

export type Nomi4ErrorCode =
  | "NO_CONFIGURADO"
  | "ORIGEN_REQUERIDO"
  | "LLAVE_INVALIDA"
  | "AMBIENTE_NO_COINCIDE"
  | "ERROR_INTERNO"
  | "TIEMPO_AGOTADO"
  | "SIN_CONEXION"
  | "RESPUESTA_INESPERADA"
  | "DATOS_INCOMPLETOS"
  | "ESTADO_NO_PERMITE"
  | "FICHA_YA_CREADA"
  | "PREFICHA_NO_EXISTE"
  | "SOLICITUD_INVALIDA";

export const NOMI4_ERROR_MESSAGES: Record<Nomi4ErrorCode, string> = {
  NO_CONFIGURADO: "Falta configurar la conexión con Nóminas",
  ORIGEN_REQUERIDO: "Falta el origen de la conexión. Revisa la configuración.",
  LLAVE_INVALIDA: "Nóminas rechazó la llave de acceso.",
  AMBIENTE_NO_COINCIDE: "La llave no corresponde a este ambiente.",
  ERROR_INTERNO: "Nóminas tuvo un problema al consultar la información. Intenta de nuevo.",
  TIEMPO_AGOTADO: "Nóminas tardó demasiado en responder. Intenta de nuevo.",
  SIN_CONEXION: "No se pudo conectar con Nóminas.",
  RESPUESTA_INESPERADA: "Nóminas respondió en un formato no esperado.",
  DATOS_INCOMPLETOS: "Faltan datos o hay valores que no son válidos. Revisa lo marcado.",
  ESTADO_NO_PERMITE: "Esta información ya fue enviada y no se puede cambiar.",
  FICHA_YA_CREADA: "Esta persona ya tiene ficha en Nóminas.",
  PREFICHA_NO_EXISTE: "No encontramos este registro en Nóminas.",
  SOLICITUD_INVALIDA: "No pudimos procesar la solicitud. Intenta de nuevo o escríbenos.",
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
  ambiente: ambienteSchema,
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

const incompleteList = z.array(z.string().trim().min(1).max(80)).max(100).catch([]);

/** Keeps only the two validated lists of a DATOS_INCOMPLETOS reply; nothing else leaves the response. */
export function parseNomi4Incomplete(raw: unknown): { campos: string[]; documentos: string[] } {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const nested = source["data"] && typeof source["data"] === "object" ? (source["data"] as Record<string, unknown>) : {};
  return {
    campos: incompleteList.parse(source["campos"] ?? nested["campos"] ?? []),
    documentos: incompleteList.parse(source["documentos"] ?? nested["documentos"] ?? []),
  };
}

const prefichaStateSchema = z.object({
  referencia: z.string().min(1),
  estado: z.string().min(1),
  ronda: z.number().int().nonnegative(),
  idEmpleado: z.number().nullable(),
  actualizadoEn: z.string().nullable().optional(),
  datos: z.object({ estado: z.string(), motivo: z.string().nullable().optional() }),
  documentos: z.array(
    z.object({ codigo: z.string().min(1), estado: z.string(), motivo: z.string().nullable().optional() }),
  ),
  creada: z.boolean().optional(),
});
const prefichaResponseSchema = z.object({ success: z.literal(true), ambiente: ambienteSchema, data: prefichaStateSchema });

export type Nomi4PrefichaState = {
  ambiente: Nomi4Ambiente;
  referencia: string;
  estado: string;
  ronda: number;
  idEmpleado: number | null;
  datos: { estado: string; motivo: string };
  documentos: { codigo: string; estado: string; motivo: string }[];
  creada: boolean | null;
};

/** Current pre-file state returned by create, save, upload and cancel. Never carries personal values. */
export function parseNomi4PrefichaState(raw: unknown): Nomi4PrefichaState | null {
  const parsed = prefichaResponseSchema.safeParse(raw);
  if (!parsed.success) return null;
  const d = parsed.data.data;
  return {
    ambiente: parsed.data.ambiente,
    referencia: d.referencia,
    estado: d.estado,
    ronda: d.ronda,
    idEmpleado: d.idEmpleado,
    datos: { estado: d.datos.estado, motivo: d.datos.motivo ?? "" },
    documentos: d.documentos.map((doc) => ({ codigo: doc.codigo, estado: doc.estado, motivo: doc.motivo ?? "" })),
    creada: d.creada ?? null,
  };
}

const option = z.object({ id: z.number().int(), nombre: z.string().min(1) });
const options = z.array(option);
const personalCatalogsSchema = z.object({
  success: z.literal(true),
  ambiente: ambienteSchema,
  data: z.object({
    generos: options,
    estadosCiviles: options,
    parentescos: options,
    tiposCuenta: options,
    entidadesPension: options,
    bancos: options,
    paisesNacimiento: options,
    departamentos: z.array(option.extend({ municipios: options })),
    aceptaPaypal: z.boolean(),
    pideMunicipio: z.boolean(),
  }),
});
export type Nomi4PersonalCatalogs = z.infer<typeof personalCatalogsSchema>["data"];

/** reclutamientoCatalogosPersonales for one country. */
export function parseNomi4PersonalCatalogs(raw: unknown): Nomi4PersonalCatalogs | null {
  const parsed = personalCatalogsSchema.safeParse(raw);
  return parsed.success ? parsed.data.data : null;
}

/** Country list of reclutamientoCatalogos with its environment, for matching a saved country by name. */
export function parseNomi4Countries(raw: unknown): { ambiente: Nomi4Ambiente; paises: { idPais: number; nombre: string }[] } | null {
  const parsed = nomi4CatalogosResponseSchema.safeParse(raw);
  if (!parsed.success) return null;
  return { ambiente: parsed.data.ambiente, paises: parsed.data.data.paises.map(({ idPais, nombre }) => ({ idPais, nombre })) };
}

const estadoPrefichasSchema = z.object({
  success: z.literal(true),
  ambiente: ambienteSchema,
  data: z.object({
    prefichas: z.array(
      prefichaStateSchema.extend({
        valores: z.record(z.union([z.string(), z.number(), z.null()])).optional(),
        yaGuardados: z.array(z.string()).optional(),
      }),
    ),
    noEncontradas: z.array(z.string()),
  }),
});

export type Nomi4PrefichaWithValues = Nomi4PrefichaState & {
  valores: Record<string, string | number | null>;
  yaGuardados: string[];
};

/** One pre-file from reclutamientoEstadoPrefichas, with its (masked) values when they were requested. */
export function parseNomi4EstadoPreficha(raw: unknown, referencia: string): Nomi4PrefichaWithValues | "not_found" | null {
  const parsed = estadoPrefichasSchema.safeParse(raw);
  if (!parsed.success) return null;
  const found = parsed.data.data.prefichas.find((item) => item.referencia === referencia);
  if (!found) return parsed.data.data.noEncontradas.includes(referencia) ? "not_found" : null;
  const state = parseNomi4PrefichaState({ success: true, ambiente: parsed.data.ambiente, data: found });
  return state ? { ...state, valores: found.valores ?? {}, yaGuardados: found.yaGuardados ?? [] } : null;
}
