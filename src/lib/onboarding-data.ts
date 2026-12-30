/** Pure rules for the personal data a hired person sends to Nomi4: field list, validation and what may be sent. */
import { z } from "zod";

type Kind = "texto" | "codigo" | "telefono" | "correo" | "fecha" | "id" | "metodo";
type Field = { kind: Kind; max?: number; step: 1 | 2 | 3; label: string };

/** Exact `datos` keys of reclutamientoGuardarDatos. An unknown key is a SOLICITUD_INVALIDA there. */
export const ONBOARDING_FIELDS = {
  primerNombre: { kind: "texto", max: 50, step: 1, label: "Primer nombre" },
  segundoNombre: { kind: "texto", max: 50, step: 1, label: "Segundo nombre" },
  tercerNombre: { kind: "texto", max: 50, step: 1, label: "Tercer nombre" },
  primerApellido: { kind: "texto", max: 50, step: 1, label: "Primer apellido" },
  segundoApellido: { kind: "texto", max: 50, step: 1, label: "Segundo apellido" },
  apellidoCasada: { kind: "texto", max: 50, step: 1, label: "Apellido de casada" },
  documentoIdentidad: { kind: "codigo", max: 20, step: 1, label: "Documento de identidad" },
  fechaNacimiento: { kind: "fecha", max: 10, step: 1, label: "Fecha de nacimiento" },
  idGenero: { kind: "id", step: 1, label: "Género" },
  idEstadoCivil: { kind: "id", step: 1, label: "Estado civil" },
  idPaisNacimiento: { kind: "id", step: 1, label: "País de nacimiento" },
  profesion: { kind: "texto", max: 45, step: 1, label: "Profesión" },
  identificacionTributaria: { kind: "codigo", max: 45, step: 1, label: "NIT" },
  numeroSeguroSocial: { kind: "codigo", max: 45, step: 1, label: "Número de seguro social" },
  idEntidadPension: { kind: "id", step: 1, label: "Entidad de pensión" },
  numeroPension: { kind: "codigo", max: 45, step: 1, label: "Número de pensión" },
  telefono: { kind: "telefono", max: 35, step: 2, label: "Teléfono" },
  correo: { kind: "correo", max: 250, step: 2, label: "Correo" },
  idMunicipio: { kind: "id", step: 2, label: "Municipio" },
  direccion: { kind: "texto", max: 500, step: 2, label: "Dirección" },
  emergenciaNombre: { kind: "texto", max: 250, step: 2, label: "Contacto de emergencia" },
  idParentesco: { kind: "id", step: 2, label: "Parentesco" },
  emergenciaTelefono: { kind: "telefono", max: 75, step: 2, label: "Teléfono de emergencia" },
  metodoPago: { kind: "metodo", step: 3, label: "Forma de pago" },
  idBanco: { kind: "id", step: 3, label: "Banco" },
  idTipoCuenta: { kind: "id", step: 3, label: "Tipo de cuenta" },
  numeroCuenta: { kind: "codigo", max: 100, step: 3, label: "Número de cuenta" },
  correoPaypal: { kind: "correo", max: 250, step: 3, label: "Correo de PayPal" },
} as const satisfies Record<string, Field>;

export type OnboardingFieldKey = keyof typeof ONBOARDING_FIELDS;
export const ONBOARDING_FIELD_KEYS = Object.keys(ONBOARDING_FIELDS) as OnboardingFieldKey[];
export type OnboardingDatos = Partial<Record<OnboardingFieldKey, string | number | null>>;

/** Nomi4 returns these masked («•••• 1234»); a masked value is never sent back. */
export const ONBOARDING_SENSITIVE_KEYS: readonly OnboardingFieldKey[] = [
  "documentoIdentidad",
  "numeroCuenta",
  "identificacionTributaria",
  "numeroPension",
  "numeroSeguroSocial",
];
export const isMaskedValue = (value: unknown) => typeof value === "string" && value.includes("•");

/** A changed/cleared sensitive field or a Nomi4 field error invalidates its saved marker. */
export function remainingOnboardingSavedKeys(saved: readonly string[], touched: readonly string[]): string[] {
  return saved.filter((key) => !ONBOARDING_SENSITIVE_KEYS.includes(key as OnboardingFieldKey) || !touched.includes(key));
}

const REQUIRED_ALWAYS: OnboardingFieldKey[] = [
  "primerNombre", "primerApellido", "documentoIdentidad", "fechaNacimiento", "idGenero", "idEstadoCivil", "idPaisNacimiento",
  "direccion", "telefono", "correo", "profesion", "emergenciaNombre", "idParentesco", "emergenciaTelefono", "metodoPago",
];

/** Keys Nomi4 requires on the final send, given the country rules and the chosen payment method. */
export function requiredOnboardingFields(input: { pideMunicipio: boolean; metodoPago: string | null | undefined }): OnboardingFieldKey[] {
  return [
    ...REQUIRED_ALWAYS,
    ...(input.pideMunicipio ? (["idMunicipio"] as const) : []),
    ...(input.metodoPago === "banco" ? (["idBanco", "idTipoCuenta", "numeroCuenta"] as const) : []),
    ...(input.metodoPago === "paypal" ? (["correoPaypal"] as const) : []),
  ];
}

export function onboardingStepOfField(key: string): 1 | 2 | 3 | null {
  return (ONBOARDING_FIELDS as Record<string, Field>)[key]?.step ?? null;
}

const EMOJI = /\p{Extended_Pictographic}/u;
const email = z.string().email();

/** Age in whole years on a given day (UTC dates). */
export function ageOn(birth: string, today: Date = new Date()): number {
  const [y, m, d] = birth.split("-").map(Number) as [number, number, number];
  const hadBirthday = today.getUTCMonth() + 1 > m || (today.getUTCMonth() + 1 === m && today.getUTCDate() >= d);
  return today.getUTCFullYear() - y - (hadBirthday ? 0 : 1);
}

/** Same rules as Nomi4, checked before sending. Returns the Spanish problem, or null when the value is valid. */
export function onboardingFieldProblem(key: OnboardingFieldKey, value: string | number, today: Date = new Date()): string | null {
  const field: Field = ONBOARDING_FIELDS[key];
  if (field.kind === "id") return Number.isInteger(value) && Number(value) > 0 ? null : "Elige una opción.";
  if (typeof value !== "string") return "Valor no válido.";
  if (field.kind === "metodo") return value === "banco" || value === "paypal" ? null : "Elige la forma de pago.";
  if (/[<>\r\n]/.test(value) || EMOJI.test(value)) return "No uses <, >, saltos de línea ni emojis.";
  if (field.max && value.length > field.max) return `Máximo ${field.max} caracteres.`;
  if (field.kind === "codigo") {
    if (!/^[A-Za-z0-9 ./-]+$/.test(value)) return "Solo letras, números, espacios, punto, guion y barra.";
    if (key === "documentoIdentidad" && value.replace(/[^A-Za-z0-9]/g, "").length < 5) return "Escribe al menos 5 letras o números.";
  }
  if (field.kind === "telefono" && (!/^\+?[0-9 ()-]+$/.test(value) || value.replace(/\D/g, "").length < 7))
    return "Escribe un solo teléfono con 7 dígitos o más.";
  if (field.kind === "correo" && !email.safeParse(value).success) return "Escribe un correo válido.";
  if (field.kind === "fecha") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) return "Usa el formato AAAA-MM-DD.";
    const age = ageOn(value, today);
    if (age < 18 || age > 100) return "La edad debe estar entre 18 y 100 años.";
  }
  return null;
}

/**
 * Turns what the page holds into the `datos` body: only known keys, trimmed, masked values dropped,
 * empty text sent as null (which clears it in Nomi4). Invalid values are reported and nothing is sent.
 */
export function cleanOnboardingDatos(
  input: Record<string, unknown>,
  options: { pideMunicipio: boolean; aceptaPaypal: boolean; today?: Date },
): { datos: OnboardingDatos; errors: Partial<Record<OnboardingFieldKey, string>> } {
  const datos: OnboardingDatos = {};
  const errors: Partial<Record<OnboardingFieldKey, string>> = {};
  for (const key of ONBOARDING_FIELD_KEYS) {
    if (!(key in input)) continue;
    // Nomi4 completes the municipality itself when the country does not ask for it.
    if (key === "idMunicipio" && !options.pideMunicipio) continue;
    const raw = input[key];
    if (isMaskedValue(raw)) continue;
    const value = typeof raw === "string" ? raw.trim() : raw;
    if (value === "" || value === null || value === undefined) {
      datos[key] = null;
      continue;
    }
    if (typeof value !== "string" && typeof value !== "number") {
      errors[key] = "Valor no válido.";
      continue;
    }
    const problem =
      key === "metodoPago" && value === "paypal" && !options.aceptaPaypal
        ? "PayPal no está disponible en tu país."
        : onboardingFieldProblem(key, value, options.today);
    if (problem) errors[key] = problem;
    else datos[key] = value;
  }
  return { datos, errors };
}

/** Required keys still empty, counting sensitive values Nomi4 already holds as present. */
export function missingOnboardingFields(
  values: Record<string, unknown>,
  yaGuardados: readonly string[],
  options: { pideMunicipio: boolean },
): OnboardingFieldKey[] {
  const metodo = typeof values["metodoPago"] === "string" ? values["metodoPago"] : null;
  return requiredOnboardingFields({ pideMunicipio: options.pideMunicipio, metodoPago: metodo }).filter((key) => {
    const value = values[key];
    return (value === null || value === undefined || value === "") && !yaGuardados.includes(key);
  });
}

/** What one document upload may contain: one PDF, or up to four JPG/PNG photos. */
export const ONBOARDING_DOC_MAX_BYTES = 10_485_760;
export const ONBOARDING_MAX_PHOTOS = 4;
export const ONBOARDING_FILE_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

export function onboardingUploadProblem(files: { type: string; size: number }[]): string | null {
  if (!files.length) return "Elige un archivo.";
  if (files.some((file) => !ONBOARDING_FILE_TYPES[file.type])) return "Usa un PDF o fotos JPG o PNG.";
  const pdfs = files.filter((file) => file.type === "application/pdf").length;
  if (pdfs > 1 || (pdfs === 1 && files.length > 1)) return "Sube un solo PDF, o hasta 4 fotos.";
  if (files.length > ONBOARDING_MAX_PHOTOS) return "Sube hasta 4 fotos por documento.";
  if (files.some((file) => file.size <= 0)) return "El archivo está vacío.";
  if (files.reduce((sum, file) => sum + file.size, 0) > ONBOARDING_DOC_MAX_BYTES) return "El documento pesa más de 10 MB. Usa fotos más livianas o un PDF más pequeño.";
  return null;
}

/** Real file type from its first bytes, whatever the browser claimed. */
export function sniffOnboardingFile(bytes: Uint8Array): "pdf" | "jpg" | "png" | null {
  const starts = (...sig: number[]) => sig.every((byte, i) => bytes[i] === byte);
  if (starts(0x25, 0x50, 0x44, 0x46)) return "pdf";
  if (starts(0xff, 0xd8, 0xff)) return "jpg";
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "png";
  return null;
}

/** No IP counter: only the existing temporary files in this person's folder. */
export function onboardingTempUploadProblem(existingCount: number, requestedCount: number): string | null {
  return existingCount >= 30 || existingCount + requestedCount > 30
    ? "Tienes demasiadas subidas pendientes. Intenta de nuevo más tarde."
    : null;
}
