/** Official E4CC onsite branches per country, and countries accepted for Online. */
export const ONSITE_BRANCHES: Record<string, string[]> = {
  // Masaya and the other existing locations remain available for their active processes.
  NI: ["Las Américas", "Metrocentro Managua", "Las Brisas", "Masaya"],
  SV: ["Plaza Mundo Soyapango", "Metrosur", "Plaza Merliot", "Plaza Lourdes", "Santa Ana", "San Marcos", "Salvador del Mundo"],
  GT: ["Metronorte", "Galerías Primma", "Metrocentro Villa Nueva", "San José Pinula", "Zona 13", "Portales Mall"],
};

export const ONSITE_LOB: Record<string, string> = { NI: "NICARAGUA", SV: "EL SALVADOR", GT: "GUATEMALA" };

export const ONLINE_COUNTRIES = ["SV", "GT", "NI", "MX", "HN", "CO"] as const;

/** Case, accents, punctuation and an optional E4CC prefix never create another branch. */
function branchKey(branch: string | null | undefined): string {
  return String(branch ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^e4cc\s+/, "");
}

/** Historical spellings and unambiguous origin/city names, without editing the stored records. */
const BRANCH_ALIASES: Record<string, string> = {
  "plaza mundo soyapango": "Plaza Mundo Soyapango",
  "plaza mundo": "Plaza Mundo Soyapango",
  soyapango: "Plaza Mundo Soyapango",
  metrosur: "Metrosur",
  "plaza merliot": "Plaza Merliot",
  merliot: "Plaza Merliot",
  "plaza lourdes": "Plaza Lourdes",
  lourdes: "Plaza Lourdes",
  "santa ana": "Santa Ana",
  metronorte: "Metronorte",
  "galerias primma": "Galerías Primma",
  "metrocentro villa nueva": "Metrocentro Villa Nueva",
  "metrocentro villanueva": "Metrocentro Villa Nueva",
  "villa nueva": "Metrocentro Villa Nueva",
  villanueva: "Metrocentro Villa Nueva",
  "san jose pinula": "San José Pinula",
  "las americas": "Las Américas",
  "las americas nicaragua": "Las Américas",
  "metrocentro managua": "Metrocentro Managua",
  "metrocentro nicaragua": "Metrocentro Managua",
  "las brisas": "Las Brisas",
  "san marcos": "San Marcos",
  masaya: "Masaya",
  "salvador del mundo": "Salvador del Mundo",
  "zona 13": "Zona 13",
  z13: "Zona 13",
  "portales mall": "Portales Mall",
  online: "Online",
  onl: "Online",
};

/** Display and grouping name without rewriting historical source records. */
export function canonicalBranchName(branch: string | null | undefined, countryCode?: string | null): string {
  const name = String(branch ?? "").trim();
  const key = branchKey(name);
  // A bare Metrocentro is meaningful only when the candidate's country resolves which one.
  if (key === "metrocentro") {
    if (countryCode === "NI") return "Metrocentro Managua";
    if (countryCode === "GT") return "Metrocentro Villa Nueva";
  }
  return BRANCH_ALIASES[key] ?? name;
}

export function branchesFor(countryCode: string | null | undefined): string[] {
  return ONSITE_BRANCHES[countryCode ?? ""] ?? [];
}

export function onsiteLobFor(countryCode: string | null | undefined): string {
  return ONSITE_LOB[countryCode ?? ""] ?? "";
}

/**
 * A branch known in the candidate's country. Origin cities that do not identify a branch
 * stay unregistered instead of appearing as branches or being guessed from a large city.
 */
export function officialBranchName(branch: string | null | undefined, countryCode?: string | null): string {
  const canonical = canonicalBranchName(branch, countryCode);
  if (!canonical) return "";
  if (canonical === "Online") return canonical;
  const lists = countryCode ? [branchesFor(countryCode)] : Object.values(ONSITE_BRANCHES);
  return lists.some((list) => list.includes(canonical)) ? canonical : "";
}

/** Country implied by an official or legacy onsite branch name, or null when ambiguous. */
export function countryForBranch(branch: unknown): string | null {
  const canonical = canonicalBranchName(String(branch ?? ""));
  if (!canonical || canonical === "Online") return null;
  for (const [code, list] of Object.entries(ONSITE_BRANCHES)) {
    if (list.includes(canonical)) return code;
  }
  return null;
}
