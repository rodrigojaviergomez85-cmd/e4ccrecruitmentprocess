/** Original sheet answers stay verbatim; the two names of the shared Sales/Customer Service vacancy are unified. */
import { canonicalAdmonPosition } from "./admon";

export const ADMON_LEADS_SHEET = "1L53_tnU0loOgfgcx-Q90-IAdsNB57oUO-OvaJnFKBM8";
export const ADMON_LEADS_TAB = "LEADS AGENTE DE VENTAS ";
export const ADMON_LEADS_GID = "690103177";

export function cleanLeadSearch(search: string) { return search.replace(/[%_,()\\]/g, " ").trim(); }

export function sheetTimestamp(value: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4]) + 6, Number(m[5]), Number(m[6] ?? 0));
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export function safeLink(value: string) {
  try { const url = new URL(value); return url.protocol === "https:" ? url.href : ""; } catch { return ""; }
}

export function admonLeadSourceKey(lead: { email: string; phone: string; position: string }): string {
  const identity = lead.email.trim().toLowerCase() || lead.phone.replace(/\D/g, "");
  return JSON.stringify([identity, canonicalAdmonPosition(lead.position)]);
}

export function mapAdmonLead(row: string[], sourceRow: number) {
  const g = (i: number) => (row[i] ?? "").trim();
  if (!g(12) || (!g(13) && !g(14))) return null;
  const email = g(14).toLowerCase();
  const phone = g(13);
  const sourcePosition = g(23) || g(24) || g(33) || "AGENTE DE VENTAS";
  return {
    // One canonical person+vacancy key updates the same row even if the sheet changes the former position name.
    source_key: admonLeadSourceKey({ email, phone, position: sourcePosition }), source_row: sourceRow,
    full_name: g(12), email, phone, country: g(22), branch: g(9) || g(10), position: canonicalAdmonPosition(sourcePosition),
    cv_link: safeLink(g(15)) || safeLink(g(11)), video_link: safeLink(g(32)) || safeLink(g(16)), presentation_link: safeLink(g(30)),
    age: g(25), experience_time: g(31) || g(26), experience: g(27),
    cv_filter: g(1), contact_status: g(3), comments: [g(7), g(38)].filter(Boolean).join("\n"), submitted_at: sheetTimestamp(g(0)),
  };
}

/** Latest application per canonical person+vacancy; email wins, otherwise the normalized phone is the identity. */
export function deduplicateAdmonLeads<T extends { email: string; phone: string; source_key: string; position: string; submitted_at: string | null }>(leads: T[]): T[] {
  const unique = new Map<string, T>();
  for (const lead of leads) {
    const key = admonLeadSourceKey(lead);
    const old = unique.get(key);
    if (!old || (lead.submitted_at ?? "") >= (old.submitted_at ?? "")) unique.set(key, lead);
  }
  return [...unique.values()];
}

export function existingAdmonCandidate<T extends { id: string; email: string; phone: string; position: string }>(candidates: T[], lead: { email: string; phone: string; position: string }) {
  return candidates.find((c) => canonicalAdmonPosition(c.position) === canonicalAdmonPosition(lead.position) && (
    lead.email ? c.email.trim().toLowerCase() === lead.email.trim().toLowerCase() : !!lead.phone && c.phone.replace(/\D/g, "") === lead.phone.replace(/\D/g, "")
  ));
}