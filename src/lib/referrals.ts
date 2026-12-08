/** Client-safe referral rules: public status mapping shown to collaborators. */
export const PUBLIC_STATUSES = [
  "Recibido",
  "En contacto",
  "Entrevista pendiente",
  "En evaluación",
  "Retake pendiente",
  "Aprobado para training",
  "En training",
  "Certificado",
  "Proceso finalizado",
] as const;
export type PublicStatus = (typeof PUBLIC_STATUSES)[number];

export const BONUS_STATUSES = ["En validación", "En espera", "En revisión", "Reportado", "Pagado"] as const;
export type BonusStatus = (typeof BONUS_STATUSES)[number];

export const normalizeEmail = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, "").toLowerCase();
export const isEmail = (v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);

/**
 * Maps internal pipeline state to a neutral public status. Closures never reveal
 * the reason (not approved, no show, withdrawn, dropped all read "Proceso finalizado").
 */
export function publicStatus(input: {
  linked: boolean;
  appStatus?: string | null | undefined;
  hasActiveAppointment?: boolean | undefined;
  trainingStatus?: string | null | undefined;
}): PublicStatus {
  if (!input.linked) return "Recibido";
  const t = (input.trainingStatus ?? "").toUpperCase();
  if (t === "CERTIFIED") return "Certificado";
  if (t === "IN TRAINING") return "En training";
  if (["NO SHOW", "DROP OUT BEFORE TRAINING", "DROP OUT DURING TRAINING", "NOT CERTIFIED", "NOT APPROVED"].includes(t)) {
    return "Proceso finalizado";
  }
  const s = (input.appStatus ?? "").toLowerCase();
  if (s.startsWith("approved for training")) return "Aprobado para training";
  if (s.startsWith("not approved") || s.startsWith("rejected") || s.startsWith("not eligible") || s.startsWith("withdrawn") || s.startsWith("no show")) {
    return "Proceso finalizado";
  }
  if (s.includes("retake")) return "Retake pendiente";
  if (s === "pending second filter" || s === "interview completed" || s === "reviewing" || s === "qualified") return "En evaluación";
  if (input.hasActiveAppointment || s === "scheduling opened") return "Entrevista pendiente";
  if (s === "waiting list") return "En contacto";
  return "En contacto";
}

// ---------------- "Referred through our form" reference ----------------

/** Last 8 digits identify a phone regardless of country code or formatting; shorter numbers never match. */
export function phoneKey(v: string | null | undefined): string {
  const digits = (v ?? "").replace(/\D/g, "");
  return digits.length >= 8 ? digits.slice(-8) : "";
}

const nameTokens = (v: string | null | undefined) =>
  (v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z]+/).filter(Boolean);

/** Same person by name: identical words, or the shorter name (3+ words) fully contained in the longer one. */
export function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = [...new Set(nameTokens(a))];
  const y = [...new Set(nameTokens(b))];
  if (x.length < 2 || y.length < 2) return false;
  const [small, big] = x.length <= y.length ? [x, y] : [y, x];
  if (small.length !== big.length && small.length < 3) return false;
  return small.every((t) => big.includes(t));
}

export type ReferralMatch = "phone" | "name";

/** How a candidate matches a referral: phone wins over name; null when neither matches. */
export function referralMatch(
  candidate: { name?: string | null | undefined; phones?: Array<string | null | undefined> },
  referral: { referredName?: string | null | undefined; referredPhone?: string | null | undefined },
): ReferralMatch | null {
  const key = phoneKey(referral.referredPhone);
  if (key && (candidate.phones ?? []).some((p) => phoneKey(p) === key)) return "phone";
  return sameName(candidate.name, referral.referredName) ? "name" : null;
}

export type ReferrerEmailPlan = "save" | "keep" | "pending";

/**
 * What the public form does with the email a coach typed. An email-less referrer that already has
 * referrals keeps it pending for staff: the portal opens by email, so saving it unreviewed would let
 * anyone who knows a coach's name and phone read that coach's referrals.
 */
export function referrerEmailPlan(input: { submitted: string; current: string | null | undefined; priorReferrals: number }): ReferrerEmailPlan {
  const current = normalizeEmail(input.current);
  if (current) return current === normalizeEmail(input.submitted) ? "keep" : "pending";
  return input.priorReferrals === 0 ? "save" : "pending";
}

/** Shown on the public form and on staff screens. */
export const REFERRAL_FORM_PATH = "/referir";
export type ReferralNote = {
  id: string;
  match: ReferralMatch | "linked";
  referredName: string;
  referrerName: string;
  referrerPhone: string;
  employeeId: string;
  submittedAt: string | null;
};
