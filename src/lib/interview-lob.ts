/**
 * The LOB the recruiter picks in the interview is the candidate's position everywhere else
 * (Interviews list, Pending Second Filter, Training). Returns the value to store when it differs.
 */
export function lobToSync(interviewLob: unknown, onFile: string | null | undefined): "online" | "onsite" | null {
  const lob = String(interviewLob ?? "").trim().toLowerCase();
  if (lob !== "online" && lob !== "onsite") return null;
  return lob === String(onFile ?? "").trim().toLowerCase() ? null : lob;
}
