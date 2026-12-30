/** Pure rules: which documents a hired person uploads to Nomi4, by process and country. */
import { ADMON_DOCUMENTS } from "./admon-training";
import { DOC_AGREEMENT, DOC_BANK_ACCOUNT, DOC_DIPLOMA, DOC_HEALTH, DOC_ID, DOC_RECORDS, SOLVENCIAS_BY_COUNTRY } from "./training";

export type OnboardingScope = "coach" | "admon";
export type OnboardingDoc = { code: string; name: string };

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toUpperCase()
    .trim();

/** Nomi4 catalog names for the supported countries (document rules remain separate). */
const CATALOG_NAMES: Record<string, string> = { SV: "EL SALVADOR", GT: "GUATEMALA", NI: "NICARAGUA", HN: "HONDURAS", MX: "MEXICO", CO: "COLOMBIA" };

/** Canonical code for the six supported countries (by code or name); the folded name for any other; "" when empty. */
export function onboardingCountryKey(country: string | null | undefined): string {
  const value = fold(country ?? "");
  if (!value) return "";
  for (const [code, name] of Object.entries(CATALOG_NAMES)) if (value === code || value === name) return code;
  return value;
}

/** Relates the saved country to the Nomi4 catalog by name; null means «Confirma el país». */
export function matchCatalogCountry<T extends { nombre: string }>(country: string | null | undefined, paises: T[]): T | null {
  const key = onboardingCountryKey(country);
  if (!key || key === "OTHER" || key === "ONLINE") return null;
  const wanted = CATALOG_NAMES[key] ?? key;
  return paises.find((pais) => fold(pais.nombre) === wanted) ?? null;
}
export const CONFIRM_COUNTRY_MESSAGE = "Confirma el país";

const ADMON_CODES: Record<string, string[]> = {
  SV: ["identidad", "titulo", "antecedentes_penales", "solvencia_policial"],
  GT: ["identidad", "titulo", "rtu", "antecedentes_policiacos", "antecedentes_judiciales", "renas"],
  NI: ["identidad", "titulo", "certificado_salud", "certificado_conducta"],
};
const COACH_SOLVENCIA_CODES: Record<string, string[]> = {
  SV: ["antecedentes_penales", "solvencia_policial"],
  GT: ["antecedentes_policiacos", "antecedentes_judiciales", "renas"],
};

function admonDocs(key: string): OnboardingDoc[] {
  const codes = ADMON_CODES[key];
  const names = ADMON_DOCUMENTS[CATALOG_NAMES[key] ?? ""];
  // Names come from the existing ADMON list, in its own order.
  if (codes && names) return codes.map((code, i) => ({ code, name: names[i] ?? code }));
  return [
    { code: "identidad", name: DOC_ID },
    { code: "titulo", name: DOC_DIPLOMA },
  ];
}

function coachDocs(key: string): OnboardingDoc[] {
  const solvencias = COACH_SOLVENCIA_CODES[key];
  const names = SOLVENCIAS_BY_COUNTRY[key] ?? [];
  const records: OnboardingDoc[] = solvencias
    ? solvencias.map((code, i) => ({ code, name: names[i] ?? code }))
    : [...(key === "NI" ? [{ code: "certificado_salud", name: DOC_HEALTH }] : []), { code: "antecedentes", name: DOC_RECORDS }];
  return [{ code: "identidad", name: DOC_ID }, { code: "titulo", name: DOC_DIPLOMA }, ...records];
}

/** The bank account proof is not required when the person is paid by PayPal. */
export function requiredOnboardingDocs(input: { scope: OnboardingScope; country: string | null | undefined; paypal?: boolean }): OnboardingDoc[] {
  const key = onboardingCountryKey(input.country);
  if (!key) return [];
  const docs = input.scope === "admon" ? admonDocs(key) : coachDocs(key);
  if (!input.paypal) docs.push({ code: "cuenta_bancaria", name: DOC_BANK_ACCOUNT });
  if (input.scope === "coach") docs.push({ code: "convenio_firmado", name: DOC_AGREEMENT });
  return docs;
}
