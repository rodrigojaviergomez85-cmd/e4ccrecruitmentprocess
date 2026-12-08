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

// ---------------- Referral process: call → Recruitment → Manager → Training → Certification ----------------

/** Recruitment's phone screening result. Values are stored; labels are what staff and the coach read. */
export const CALL_RESULTS = ["", "no_answer", "call_back", "wrong_number", "approved", "not_approved", "not_interested"] as const;
export type CallResult = (typeof CALL_RESULTS)[number];
export const CALL_RESULT_LABEL: Record<CallResult, string> = {
  "": "Por llamar",
  no_answer: "No contestó",
  call_back: "Volver a llamar",
  wrong_number: "Número incorrecto",
  approved: "Contestó · Pasó la llamada",
  not_approved: "Contestó · No pasó la llamada",
  not_interested: "Contestó · No está interesado",
};
export const isCallResult = (v: string): v is CallResult => (CALL_RESULTS as readonly string[]).includes(v);

export type StepState = "pending" | "current" | "passed" | "failed";
export type ReferralStep = { key: "call" | "recruitment" | "manager" | "training" | "certification"; label: string; state: StepState; text: string };
export type ReferralProgress = {
  steps: ReferralStep[];
  /** Latest step with news, e.g. "Entrevista con Reclutamiento: Pasó". */
  headline: string;
  /** Identity of the current stage; the coach is emailed once each time it changes. */
  stageKey: string;
  /** False for in-between states (nothing yet, being evaluated) that are not worth an email. */
  notify: boolean;
};

const CALL_STEP: Record<CallResult, [StepState, string]> = {
  "": ["pending", "Por llamar"],
  no_answer: ["current", "No contestó"],
  call_back: ["current", "Volver a llamar"],
  wrong_number: ["current", "Número incorrecto"],
  approved: ["passed", "Pasó"],
  not_approved: ["failed", "No pasó"],
  not_interested: ["failed", "No está interesado"],
};

/**
 * The order every referral follows. Each step only says where the person is or whether they
 * passed; reasons, scores and comments never leave the platform.
 */
export function referralProgress(input: {
  callResult?: string | null | undefined;
  appStatus?: string | null | undefined;
  hasActiveAppointment?: boolean | undefined;
  trainingStatus?: string | null | undefined;
}): ReferralProgress {
  type S = [StepState, string];
  const s = (input.appStatus ?? "").toLowerCase();
  const t = (input.trainingStatus ?? "").toUpperCase();
  const wait: S = ["pending", "Pendiente"];
  let rec: S = wait, man: S = wait, tr: S = wait, cert: S = wait;
  let quiet = false;

  if (s.startsWith("approved for training") || t) { rec = ["passed", "Pasó"]; man = ["passed", "Pasó"]; tr = ["current", "Por iniciar"]; }
  else if (s.includes("manager final filter")) { rec = ["passed", "Pasó"]; man = ["failed", s.startsWith("no show") ? "No se presentó" : "No pasó"]; }
  else if (s.startsWith("manager retake")) { rec = ["passed", "Pasó"]; man = ["current", "Retake pendiente"]; }
  else if (s === "pending second filter") { rec = ["passed", "Pasó"]; man = ["current", "Entrevista pendiente"]; }
  else if (s.startsWith("not approved") || s.startsWith("rejected") || s.startsWith("not eligible")) rec = ["failed", "No pasó"];
  else if (s.startsWith("withdrawn")) rec = ["failed", "Se retiró del proceso"];
  else if (s.startsWith("no-show") || s.startsWith("no show")) rec = ["failed", "No se presentó"];
  else if (s.includes("retake")) rec = ["current", "Retake pendiente"];
  else if (["interview completed", "reviewing", "qualified"].includes(s)) { rec = ["current", "En evaluación"]; quiet = true; }
  else if (input.hasActiveAppointment || s === "interview") rec = ["current", "Entrevista agendada"];
  else if (s === "scheduling opened" || s === "ready to schedule") rec = ["current", "Por agendar entrevista"];
  else if (s === "waiting list") { rec = ["current", "Lista de espera"]; quiet = true; }

  if (t === "CERTIFIED") { tr = ["passed", "Completado"]; cert = ["passed", "Certificado"]; }
  else if (t === "NOT CERTIFIED") { tr = ["passed", "Completado"]; cert = ["failed", "No certificó"]; }
  else if (t === "IN TRAINING") tr = ["current", "En training"];
  else if (t === "NO SHOW") tr = ["failed", "No se presentó"];
  else if (t.startsWith("DROP OUT") || t === "NOT APPROVED") tr = ["failed", "No continuó"];

  const raw = input.callResult ?? "";
  let call: S = CALL_STEP[isCallResult(raw) ? raw : ""];
  // Someone already interviewing was necessarily reached, even if nobody logged the call.
  if (call[0] === "pending" && rec[0] !== "pending") call = ["passed", "Completada"];

  const make = (key: ReferralStep["key"], label: string, v: S): ReferralStep => ({ key, label, state: v[0], text: v[1] });
  const steps = [
    make("call", "Llamada", call),
    make("recruitment", "Entrevista con Reclutamiento", rec),
    make("manager", "Entrevista con Gerente", man),
    make("training", "Training", tr),
    make("certification", "Certificación", cert),
  ];
  const last = [...steps].reverse().find((x) => x.state !== "pending");
  if (!last) return { steps, headline: "Recibido", stageKey: "received", notify: false };
  return { steps, headline: `${last.label}: ${last.text}`, stageKey: `${last.key}:${last.text}`, notify: !quiet };
}

/** Each stage gets its own subject: identical subjects are folded into one conversation and the newer update goes unnoticed. */
export const stageEmailSubject = (referred: string, headline: string) => `Tu referido ${referred} — ${headline} · E4CC`;

// ---------------- Agenda invite for the referred person ----------------

export type AgendaInvitePlan = "send" | "already_sent" | "not_needed" | "call_closed";
export const AGENDA_INVITE_MESSAGE: Record<AgendaInvitePlan | "failed", string> = {
  send: "Se le envió al referido el correo para agendar su entrevista.",
  already_sent: "A ese correo ya se le había enviado la agenda; no se repitió.",
  not_needed: "Correo guardado. No se envió la agenda porque ya tiene entrevista o va más adelante en el proceso.",
  call_closed: "Correo guardado. No se envió la agenda porque la llamada quedó como no pasó o no interesado.",
  failed: "Correo guardado, pero no se pudo enviar la agenda. Intenta de nuevo.",
};

/**
 * Saving the referred person's email sends them the interview booking link once per email,
 * unless the call closed the process or they already have an interview or went further.
 */
export function agendaInvitePlan(input: {
  email: string;
  invitedEmail: string | null | undefined;
  callResult: string | null | undefined;
  recruitment: Pick<ReferralStep, "state" | "text"> | undefined;
}): AgendaInvitePlan {
  if (input.callResult === "not_approved" || input.callResult === "not_interested") return "call_closed";
  const rec = input.recruitment;
  if (rec && rec.state !== "pending" && rec.text !== "Por agendar entrevista") return "not_needed";
  if (normalizeEmail(input.invitedEmail) === normalizeEmail(input.email)) return "already_sent";
  return "send";
}
