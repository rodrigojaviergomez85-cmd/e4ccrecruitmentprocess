/** Official E4CC onsite branches per country, and countries accepted for Online. */
export const ONSITE_BRANCHES: Record<string, string[]> = {
  NI: ["Metrocentro Nicaragua", "Las Americas", "Las Brisas", "Masaya"],
  SV: ["Merliot", "San Marcos", "Salvador del Mundo", "Santa Ana", "Lourdes", "Metrosur", "Plaza Mundo"],
  GT: ["Galerias Primma", "Zona 13", "Metronorte", "Metrocentro Villanueva", "San Jose Pinula", "Portales Mall"],
};

/** Older branch names still stored on existing records. */
const LEGACY_BRANCHES: Record<string, string> = { "plaza merliot": "SV", "plaza lourdes": "SV" };

export const ONSITE_LOB: Record<string, string> = { NI: "NICARAGUA", SV: "EL SALVADOR", GT: "GUATEMALA" };

export const ONLINE_COUNTRIES = ["SV", "GT", "NI", "MX", "HN", "CO"] as const;

/** Display and grouping name without rewriting historical source records. */
export function canonicalBranchName(branch: string | null | undefined): string {
  const name = String(branch ?? "").trim();
  if (["lourdes", "plaza lourdes"].includes(name.toLowerCase())) return "Lourdes";
  if (["merliot", "plaza merliot"].includes(name.toLowerCase())) return "Merliot";
  return name;
}

export function branchesFor(countryCode: string | null | undefined): string[] {
  return ONSITE_BRANCHES[countryCode ?? ""] ?? [];
}

export function onsiteLobFor(countryCode: string | null | undefined): string {
  return ONSITE_LOB[countryCode ?? ""] ?? "";
}

/** Country implied by an official onsite branch name, or null. */
export function countryForBranch(branch: unknown): string | null {
  const b = String(branch ?? "").trim().toLowerCase();
  if (!b) return null;
  for (const [code, list] of Object.entries(ONSITE_BRANCHES)) {
    if (list.some((x) => x.toLowerCase() === b)) return code;
  }
  return LEGACY_BRANCHES[b] ?? null;
}
