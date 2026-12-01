/** Pure bonus rules: installment plans from the real certification date and 14/28 cut-off paydays. */
export type Installment = { month: number; amount: number };
export type BonusKind = "Hiring bonus" | "Referido";

export const PLANS: Record<number, Installment[]> = {
  500: [{ month: 2, amount: 100 }, { month: 4, amount: 150 }, { month: 6, amount: 250 }],
  200: [{ month: 1, amount: 50 }, { month: 3, amount: 50 }, { month: 6, amount: 100 }],
  100: [{ month: 1, amount: 50 }, { month: 3, amount: 50 }],
};

/** Hiring bonus amount from the interview recommendation text ("$200 — ..."); 0 when none. */
export function hiringBonusAmount(text: string | null | undefined): number {
  const m = /^\s*\$(\d+)/.exec(text ?? "");
  const n = m ? Number(m[1]) : 0;
  return PLANS[n] ? n : 0;
}

/** Longest daily block in hours from an agreed schedule like "Lunes a viernes: 9:00 AM–6:00 PM". */
export function dailyHours(schedule: string | null | undefined): number {
  const re = /(\d{1,2}):(\d{2})\s*(AM|PM)\s*[–-]\s*(\d{1,2}):(\d{2})\s*(AM|PM)/gi;
  const toMin = (h: string, m: string, ap: string) => ((Number(h) % 12) + (ap.toUpperCase() === "PM" ? 12 : 0)) * 60 + Number(m);
  let best = 0;
  for (const x of (schedule ?? "").matchAll(re)) best = Math.max(best, (toMin(x[4]!, x[5]!, x[6]!) - toMin(x[1]!, x[2]!, x[3]!)) / 60);
  return best;
}

/** Referral bonus: Online or part-time = $100; full-time onsite (6+ hours) = $200. */
export function referralBonusAmount(online: boolean, schedule: string | null | undefined): number {
  return !online && dailyHours(schedule) >= 6 ? 200 : 100;
}

/** Certified 1–15 → paid on the 14th; 16–31 → paid on the 28th, N calendar months later. */
export function payDate(certifiedOn: string, month: number): string {
  const [y, m, d] = certifiedOn.split("-").map(Number) as [number, number, number];
  const total = (m - 1) + month;
  const yy = y + Math.floor(total / 12);
  const mm = (total % 12) + 1;
  return `${yy}-${String(mm).padStart(2, "0")}-${d <= 15 ? "14" : "28"}`;
}

export function schedule(certifiedOn: string, amount: number) {
  return (PLANS[amount] ?? []).map((i) => ({ ...i, payOn: payDate(certifiedOn, i.month) }));
}

/** Next cut-off (14 or 28) on or after today. */
export function nextCutoff(today: string): string {
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  if (d <= 14) return `${y}-${String(m).padStart(2, "0")}-14`;
  if (d <= 28) return `${y}-${String(m).padStart(2, "0")}-28`;
  return m === 12 ? `${y + 1}-01-14` : `${y}-${String(m + 1).padStart(2, "0")}-14`;
}

/** Roster statuses that cancel the bonus; the row stays visible as a record. */
export const BONUS_LOST_STATUSES = ["NO SHOW", "DROP OUT BEFORE TRAINING", "DROP OUT DURING TRAINING", "NOT CERTIFIED"];
/** Statuses the Bonos screen may set; certification stays with the Trainer in Training. */
export const BONUS_EDITABLE_STATUSES = ["RECLUTADO", "IN TRAINING", "NO SHOW", "DROP OUT BEFORE TRAINING", "DROP OUT DURING TRAINING"] as const;

/** What Recruitment did with one installment: still owed, already reported for payment, or cancelled because the coach was deactivated. */
export const INSTALLMENT_STATES = ["pending", "reported", "not_applicable"] as const;
export type InstallmentState = (typeof INSTALLMENT_STATES)[number];
export const INSTALLMENT_STATE_LABELS: Record<InstallmentState, string> = {
  pending: "Pendiente",
  reported: "Reportado",
  not_applicable: "No aplica — coach desactivado",
};

/** Payments exist only once the candidate is CERTIFIED and the real certification date is known; each one carries its number (bono 1–3) and report state. */
export function bonusInstallments(status: string, certifiedOn: string | null | undefined, amount: number, states: Record<number, InstallmentState> = {}) {
  if (status !== "CERTIFIED" || !certifiedOn) return [];
  return schedule(certifiedOn, amount).map((i, n) => ({ ...i, number: n + 1, state: states[n + 1] ?? ("pending" as InstallmentState) }));
}

/** An installment is owed at a cut-off while it is still pending and its pay date has arrived (late ones stay owed until reported). */
export function isDueAtCutoff(i: { payOn: string; state: InstallmentState }, cutoff: string): boolean {
  return i.state === "pending" && i.payOn <= cutoff;
}

export function bonusStatusLabel(status: string): string {
  return status === "CERTIFIED" ? "CERTIFICADO" : status === "NOT CERTIFIED" ? "NO CERTIFICADO" : status === "IN TRAINING" ? "EN TRAINING" : status;
}

const NOT_A_PERSON = /^(n\/?a|none|ninguno|no|-+|fb|facebook|ig|instagram|tiktok|tik tok|linkedin|whatsapp|computrabajo|tecoloco|indeed)$/i;
/** Referrer written on the first interview slide; "" when not referred or when the text is a source, not a person. */
export function slideReferrer(candidate: Record<string, unknown> | null | undefined): string {
  if (String(candidate?.["referred"] ?? "") !== "Yes") return "";
  const name = String(candidate?.["referrer_name"] ?? "").trim().replace(/\s+/g, " ");
  return name.length < 3 || NOT_A_PERSON.test(name) ? "" : name;
}
