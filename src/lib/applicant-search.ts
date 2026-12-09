/** Fold accents and whitespace without changing the candidate's saved name. */
export function normalizeApplicantSearch(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
}

export function applicantSearchTerm(value: string) {
  return value.replace(/[%,()\\]/g, "").trim().replace(/\s+/g, " ");
}

/** ILIKE has no accent folding: broaden only accent-capable letters, then verify the matches. */
export function applicantSearchPattern(term: string) {
  return normalizeApplicantSearch(term).replace(/_/g, "\\_").replace(/[aeiouync]/g, "_");
}

export function matchesApplicantSearch(candidate: { full_name: string; email: string; phone: string | null }, term: string) {
  const normalized = normalizeApplicantSearch(term);
  return [candidate.full_name, candidate.email, candidate.phone ?? ""].some((value) => normalizeApplicantSearch(value).includes(normalized));
}

/** Verify each page before applying the result cap, so broad matches cannot hide older applicants. */
export async function collectApplicantMatches<T>(readPage: (from: number, to: number) => Promise<T[]>, matches: (row: T) => boolean, limit = 500) {
  const result: T[] = [];
  for (let from = 0; ; from += 500) {
    const page = await readPage(from, from + 499);
    result.push(...page.filter(matches));
    if (result.length >= limit || page.length < 500) return result.slice(0, limit);
  }
}