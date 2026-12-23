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

/** What Recruitment did with one installment: still owed, reported to payroll, paid, or cancelled because the coach was deactivated. */
export const INSTALLMENT_STATES = ["pending", "reported", "paid", "not_applicable"] as const;
export type InstallmentState = (typeof INSTALLMENT_STATES)[number];
export const INSTALLMENT_STATE_LABELS: Record<InstallmentState, string> = {
  pending: "Pendiente",
  reported: "Reportado a planilla",
  paid: "Pagado",
  not_applicable: "No aplica — coach desactivado",
};

export type InstallmentReport = {
  state: InstallmentState;
  reportedAt?: string | null;
  paidAt?: string | null;
};

/** Payments exist only once the candidate is CERTIFIED and the real certification date is known; each one carries its number (bono 1–3) and report state. */
export function bonusInstallments(
  status: string,
  certifiedOn: string | null | undefined,
  amount: number,
  states: Record<number, InstallmentState | InstallmentReport> = {},
) {
  if (status !== "CERTIFIED" || !certifiedOn) return [];
  return schedule(certifiedOn, amount).map((i, n) => {
    const raw = states[n + 1];
    const rep: InstallmentReport =
      typeof raw === "string" ? { state: raw } : (raw ?? { state: "pending" });
    return {
      ...i,
      number: n + 1,
      state: rep.state,
      reportedAt: rep.reportedAt ?? null,
      paidAt: rep.paidAt ?? null,
    };
  });
}

/** An installment is owed at a cut-off while it is still pending and its pay date has arrived (late ones stay owed until reported). */
export function isDueAtCutoff(
  i: { payOn: string; state: InstallmentState },
  cutoff: string,
  removed = false,
): boolean {
  return !removed && i.state === "pending" && i.payOn <= cutoff;
}

const SURNAME_PARTICLES = new Set(["de", "del", "la", "las", "los", "y", "san", "santa"]);

/** Formats "Nombre(s) Apellido(s)" as "Apellidos, Nombres" for Vernsanet payroll matching. */
export function formatPayrollName(fullName: string): string {
  const words = fullName.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  if (words.length <= 1) return words[0] ?? "";
  if (words.length === 2) return `${words[1]}, ${words[0]}`;
  let idx = words.length;
  let surnames = 0;
  while (idx > 1 && surnames < 2) {
    idx -= 1;
    while (idx > 1 && SURNAME_PARTICLES.has(words[idx - 1]!.toLowerCase())) idx -= 1;
    surnames += 1;
  }
  return `${words.slice(idx).join(" ")}, ${words.slice(0, idx).join(" ")}`;
}

export type PayrollBonusInput = {
  kind: BonusKind;
  beneficiary: string;
  candidate: string;
  country: string;
  modality: string;
  trainingStatus: string;
  removed?: boolean;
  installments: { number: number; month: number; amount: number; payOn: string; state: InstallmentState }[];
};

/** Active certified installments ready for payroll at or before a cut-off (pending or reported, never paid/removed). */
export function payrollRowsForCutoff(rows: PayrollBonusInput[], cutoff: string) {
  return rows
    .filter((r) => !r.removed && r.trainingStatus === "CERTIFIED" && !BONUS_LOST_STATUSES.includes(r.trainingStatus))
    .flatMap((r) =>
      r.installments
        .filter((i) => i.payOn <= cutoff && (i.state === "pending" || i.state === "reported"))
        .map((i) => ({
          payrollName: formatPayrollName(r.beneficiary),
          fullName: r.beneficiary,
          kind: r.kind,
          candidate: r.candidate,
          country: r.country,
          modality: r.modality,
          installment: i.number,
          month: i.month,
          amount: i.amount,
          payOn: i.payOn,
          cutoff,
          state: INSTALLMENT_STATE_LABELS[i.state],
        })),
    );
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
