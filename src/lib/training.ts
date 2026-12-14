import { staffTier } from "./roles";
import { ONLINE_FIXED } from "./agreements/constants";
import { canonicalBranchName } from "./branches";

export const TRAINING_GROUPS = ["ONLINE", "EL SALVADOR", "NICARAGUA", "GUATEMALA"] as const;
export function trainingGroup(modality: string | null, countryCode: string | null) {
  if (modality === "online") return "ONLINE";
  return ({ SV: "EL SALVADOR", NI: "NICARAGUA", GT: "GUATEMALA" } as Record<string, string>)[countryCode ?? ""] ?? "OTROS";
}

/** Search both the stored spelling and its official display name, ignoring case and accents. */
export function trainingSearchMatches(search: string, row: { fullName: string; email: string; branch: string; countryCode?: string | null }) {
  const fold = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const official = canonicalBranchName(row.branch, row.countryCode);
  return fold(`${row.fullName} ${row.email} ${row.branch} ${official}`).includes(fold(search.trim()));
}

export function trainingPermissions(roles: readonly string[]) {
  const t = staffTier(roles);
  return {
    canEditDocuments: t.isAdmin || t.isGeneralista,
    canEditReferences: t.isAdmin || t.isRecruitment,
    canEditTraining: t.isStaff || t.isTrainer,
    canManageRequisitions: t.isStaff,
    trainingOnly: t.canSignIn && !t.isStaff,
  };
}

/** Attendance / progress status set by the Trainer. Certification is a separate final result. */
export const TRAINING_STATUSES = [
  "RECLUTADO",
  "IN TRAINING",
  "NO SHOW",
  "DROP OUT BEFORE TRAINING",
  "DROP OUT DURING TRAINING",
  "CERTIFIED",
  "NOT CERTIFIED",
  "BANCA",
] as const;
export const PENDING_SPOT = "PENDIENTE DE RECLUTAR";
/** Certification lives in the same status dropdown; it is mirrored to the certification field for metrics. */
export function certificationFromStatus(status: string) {
  return status === "CERTIFIED" || status === "NOT CERTIFIED" ? status : "PENDIENTE";
}
/** Candidates with these statuses no longer hold a requisition spot (the spot reopens). */
export const RELEASES_SPOT = ["DROP OUT BEFORE TRAINING", "NO SHOW", "DROP OUT DURING TRAINING", "NOT CERTIFIED"];

type SpotLite = { group: string; waveStart: string | null; spotType: string; agreedSchedule: string; branch: string; requestDate: string | null };
type HeldLite = { group: string; waveStart: string | null; status: string; branch?: string | null; hiringDate?: string | null; approvedAt?: string | null; agreedSchedule?: string; coversBothShifts?: boolean };
/** Coverage is measured in positions, not people: full-day or confirmed dual-shift coaches cover one AM and one PM. */
export function requisitionShifts(schedule: string | null | undefined, coversBothShifts = false): ("AM" | "PM")[] {
  const shift = trainingShift(schedule);
  if (coversBothShifts || shift === "FULL TIME") return ["AM", "PM"];
  return shift ? [shift] : [];
}
const branchKey = (b: string | null | undefined) => canonicalBranchName(b ?? "").toLowerCase();
/**
 * Open spots = requested spots minus the candidates filling them. A candidate fills a spot of their own LOB and branch when
 * they were hired (hiring date, else the Manager's approval) on or after the day the requisition was entered, or when they
 * carry that requisition's wave; so people certified before the requisition existed never count, and later hires count
 * whatever start date the Manager gave them. A candidate whose branch has no requisition keeps the old LOB + wave match.
 */
export function openSpots<T extends SpotLite>(spots: T[], rows: HeldLite[]): T[] {
  const taken = new Set<T>();
  const day = (v: string | null | undefined) => (v ?? "").slice(0, 10);
  const hiredOf = (r: HeldLite) => day(r.hiringDate) || day(r.approvedAt);
  const holders = rows.filter((r) => !RELEASES_SPOT.includes(r.status)).sort((a, b) => (hiredOf(a) || "9999").localeCompare(hiredOf(b) || "9999"));
  for (const r of holders) {
    const pool = spots.filter((s) => s.group === r.group && !taken.has(s));
    const sameWave = (s: T) => (s.waveStart ?? "") === (r.waveStart ?? "");
    const branch = branchKey(r.branch);
    const branchHasSpots = Boolean(branch) && spots.some((s) => s.group === r.group && branchKey(s.branch) === branch);
    const hired = hiredOf(r);
    const eligible = branchHasSpots
      ? pool.filter((s) => branchKey(s.branch) === branch && (sameWave(s) || (Boolean(hired) && (!s.requestDate || day(s.requestDate) <= hired))))
      : pool.filter(sameWave);
    if (!eligible.length) continue;
    const shifts = requisitionShifts(r.agreedSchedule, r.coversBothShifts);
    let held = 0;
    for (const shift of shifts.length ? shifts : [""]) {
      const available = eligible.filter((s) => !taken.has(s) && (shifts.length !== 2 || shiftOf(s.agreedSchedule) === shift));
      if (!available.length) continue;
      const rank = (s: T) => [sameWave(s) ? 0 : 1, shift && shiftOf(s.agreedSchedule) === shift ? 0 : 1, s.spotType === "NEEDED" ? 0 : 1];
      const pick = [...available].sort((a, b) => {
        const x = rank(a), y = rank(b);
        for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return (x[i] as number) - (y[i] as number);
        return (a.waveStart ?? "9999").localeCompare(b.waveStart ?? "9999");
      })[0] as T;
      taken.add(pick);
      held++;
    }
    // An unclassified legacy requisition still holds one person; do not invent two unknown shifts.
    if (shifts.length === 2 && held === 0) {
      const unclassified = eligible.find((s) => !taken.has(s) && !shiftOf(s.agreedSchedule));
      if (unclassified) taken.add(unclassified);
    }
  }
  return spots.filter((s) => !taken.has(s));
}
/** Minimum hires per week to fill the open spots before the wave starts (at least one week). */
export function weeklyMinimum(open: number, waveStart: string | null, today: string) {
  if (!open) return 0;
  const days = waveStart ? Math.ceil((Date.parse(`${waveStart}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000) : 7;
  return Math.ceil(open / Math.max(1, Math.ceil(days / 7)));
}

export const CERTIFICATION_VALUES = ["PENDIENTE", "CERTIFIED", "NOT CERTIFIED"] as const;
export const DAY1_VALUES = ["pending", "continues", "dropped"] as const;
export const DAY1_LABELS: Record<(typeof DAY1_VALUES)[number], string> = {
  pending: "Pendiente contacto",
  continues: "Continúa en training",
  dropped: "Dropeó",
};

export const REFERENCE_CALL_VALUES = ["pending", "done", "not_recommended"] as const;
export type ReferenceCall = (typeof REFERENCE_CALL_VALUES)[number];

/** A candidate's approval stays red until Recruitment records the reference call. */
export function approvalBlocked(referenceCall: string) {
  return referenceCall !== "done";
}

/** Compact document checklist shown in the Training Tracker. */
export const DOC_ID = "Identidad (ambos lados)";
export const DOC_DIPLOMA = "Título académico";
export const DOC_RECORDS = "Antecedentes";
export const DOC_HEALTH = "Certificado de Salud";
export const DOC_PAYMENT = "Datos de pago";
export const DOC_BANK_ACCOUNT = "Cuenta bancaria";
export const DOC_AGREEMENT = "Convenio firmado";
export const TRAINING_DOC_CHECKLIST = [DOC_ID, DOC_DIPLOMA, DOC_RECORDS, DOC_HEALTH, DOC_BANK_ACCOUNT, DOC_AGREEMENT] as const;

/** Country-specific solvencias (configurable labels; names taken from the official documentation lists). */
export const SOLVENCIAS_BY_COUNTRY: Record<string, string[]> = {
  GT: ["Antecedentes Policíacos", "Antecedentes Judiciales", "RENAS"],
  SV: ["Antecedentes Penales", "Solvencia Policial"],
};
/** Old full-name keys that map onto each solvencia so existing checkmarks are kept. */
const SOLVENCIA_ALIASES: Record<string, string[]> = {
  "Antecedentes Policíacos": ["Antecedentes Policíacos"],
  "Antecedentes Judiciales": ["Antecedentes Judiciales"],
  RENAS: ["RENAS"],
  "Antecedentes Penales": ["Antecedentes Penales"],
  "Solvencia Policial": ["Solvencia Policial"],
};
export function solvenciasFor(countryCode: string | null | undefined): string[] {
  return SOLVENCIAS_BY_COUNTRY[(countryCode ?? "").toUpperCase()] ?? [DOC_RECORDS];
}
/** Documents in the "Antecedentes/Solvencias" cell. */
export function isSolvencia(doc: string) {
  return doc === DOC_RECORDS || Object.values(SOLVENCIAS_BY_COUNTRY).some((l) => l.includes(doc));
}

/** Requirements per country: GT 3 solvencias, SV 2, NI adds health certificate + payment data. */
export function trainingDocList(countryCode: string | null | undefined): string[] {
  const cc = (countryCode ?? "").toUpperCase();
  return [DOC_ID, DOC_DIPLOMA, ...solvenciasFor(cc), ...(cc === "NI" ? [DOC_HEALTH, DOC_PAYMENT] : []), DOC_BANK_ACCOUNT, DOC_AGREEMENT];
}

/** Table columns: solvencias share one column. */
export const DOC_COLUMNS = [DOC_ID, DOC_DIPLOMA, "Antecedentes/Solvencias", DOC_HEALTH, DOC_PAYMENT, DOC_BANK_ACCOUNT, DOC_AGREEMENT] as const;
export function docColumn(doc: string) { return isSolvencia(doc) ? "Antecedentes/Solvencias" : doc; }

export type PaymentData = { method: "paypal" | "bank" | ""; paypalEmail: string; bankName: string; bankAccount: string };
export const EMPTY_PAYMENT: PaymentData = { method: "", paypalEmail: "", bankName: "", bankAccount: "" };
/** One option is enough: a PayPal email, or bank + account number. */
export function paymentComplete(p: PaymentData | null | undefined) {
  if (!p) return false;
  if (p.method === "paypal") return /\S+@\S+\.\S+/.test(p.paypalEmail.trim());
  if (p.method === "bank") return p.bankName.trim().length > 0 && p.bankAccount.trim().length > 0;
  return false;
}
export function readPayment(raw: unknown): PaymentData {
  const p = (raw && typeof raw === "object" ? raw : {}) as Partial<PaymentData>;
  return { method: p.method === "paypal" || p.method === "bank" ? p.method : "", paypalEmail: String(p.paypalEmail ?? ""), bankName: String(p.bankName ?? ""), bankAccount: String(p.bankAccount ?? "") };
}

/** Maps the old per-country document keys onto the compact checklist so existing checkmarks are kept. */
const OLD_DOC_GROUPS: [string, string[]][] = [
  [DOC_ID, ["DUI", "DPI", "Cédula", "Identity card", "Voter ID", "ID / Cédula"]],
  [DOC_DIPLOMA, ["diploma", "Título"]],
  [DOC_RECORDS, ["Antecedentes", "Police", "Criminal", "Judicial", "RENAS", "RTU", "Conduct certificate", "Constancia"]],
  [DOC_HEALTH, ["Health certificate", "Certificado de Salud"]],
  [DOC_BANK_ACCOUNT, [DOC_BANK_ACCOUNT]],
  [DOC_AGREEMENT, ["Agreement", "Convenio"]],
];
export function compactDocuments(documents: Record<string, unknown> | null | undefined, list?: string[]): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (!documents) return out;
  for (const [newKey, olds] of OLD_DOC_GROUPS) {
    if (documents[newKey] !== undefined) { out[newKey] = documents[newKey] === true; continue; }
    if (Object.entries(documents).some(([k, v]) => v === true && olds.some((o) => k.includes(o)))) out[newKey] = true;
  }
  for (const [key, olds] of Object.entries(SOLVENCIA_ALIASES)) {
    if (documents[key] !== undefined) out[key] = documents[key] === true;
    else if (Object.entries(documents).some(([k, v]) => v === true && k !== key && olds.some((o) => k.includes(o)))) out[key] = true;
  }
  out[DOC_PAYMENT] = paymentComplete(readPayment(documents["__payment"]));
  if (list) for (const k of Object.keys(out)) if (!list.includes(k)) delete out[k];
  return out;
}

export function documentsPercent(list: string[], checked: Record<string, boolean>) {
  if (!list.length) return 0;
  return Math.round((list.filter((d) => checked[d]).length / list.length) * 100);
}

export const SPOT_TYPES = ["NEEDED", "BACKUP"] as const;

/** Requisition spots stay open until a candidate is assigned. */
export function requisitionSummary(spots: { filledApplicationId: string | null }[]) {
  const filled = spots.filter((s) => s.filledApplicationId).length;
  return { total: spots.length, filled, open: spots.length - filled };
}

export const SUMMARY_STATUSES = ["PENDIENTE DE RECLUTAR", "RECLUTADO", "IN TRAINING", "NO SHOW", "DROP OUT BEFORE TRAINING", "DROP OUT DURING TRAINING", "CERTIFIED", "NOT CERTIFIED", "BANCA"] as const;
/** Count and share of each status; open requisition spots count as PENDIENTE DE RECLUTAR. */
export function statusSummary(rows: { status: string }[], pendingSpots: number) {
  const total = rows.length + pendingSpots;
  const counts: Record<string, number> = Object.fromEntries(SUMMARY_STATUSES.map((s) => [s, 0]));
  counts[PENDING_SPOT] = pendingSpots;
  for (const r of rows) if (r.status in counts) counts[r.status] = (counts[r.status] ?? 0) + 1;
  return { total, items: SUMMARY_STATUSES.map((s) => ({ status: s, count: counts[s] ?? 0, pct: total ? Math.round(((counts[s] ?? 0) / total) * 100) : 0 })) };
}

/** Shift of a schedule text: first AM/PM marker wins ("AM + WKNDS", "Lunes a viernes: 9:00 AM–6:00 PM"). */
export function shiftOf(schedule: string | null | undefined): "AM" | "PM" | "" {
  const m = String(schedule ?? "").toUpperCase().match(/\b(AM|PM)\b/);
  return (m?.[1] as "AM" | "PM" | undefined) ?? "";
}

/** Roster order: candidates approved for training most recently come first; undated rows fall to the bottom, then alphabetical. */
export function byNewestApproval<T extends { approvedAt: string | null; fullName: string }>(a: T, b: T) {
  return (b.approvedAt ?? "").localeCompare(a.approvedAt ?? "") || a.fullName.localeCompare(b.fullName);
}

export type TrainingShift = "AM" | "PM" | "FULL TIME" | "";
/**
 * Shift shown to Recruitment, read from the first time range of a schedule (the Monday–Friday block):
 * starts before noon and ends by 2:00 PM = AM; starts at noon or later = PM; otherwise FULL TIME.
 * Texts without a time range fall back to their first AM/PM marker.
 */
export function trainingShift(schedule: string | null | undefined): TrainingShift {
  const text = String(schedule ?? "").replace(/a\.?\s?m\.?(?![a-z])/gi, "AM").replace(/p\.?\s?m\.?(?![a-z])/gi, "PM");
  const m = text.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*[–—-]\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
  if (!m) return shiftOf(text);
  const minutes = (h: string | undefined, min: string | undefined, mark: string) => ((Number(h) % 12) + (mark.toUpperCase() === "PM" ? 12 : 0)) * 60 + Number(min ?? 0);
  const endMark = m[6] ?? "PM";
  const end = minutes(m[4], m[5], endMark);
  let start = minutes(m[1], m[2], m[3] ?? endMark);
  if (!m[3] && start >= end) start = minutes(m[1], m[2], "AM");
  if (start >= 12 * 60) return "PM";
  return end <= 14 * 60 ? "AM" : "FULL TIME";
}

/** Recruitment's shift comes only from the agreement's class schedule, never the training schedule. */
export function agreementSchedule(o: { online: boolean; managerClassSchedule?: string | null | undefined }): string {
  if (o.online) return ONLINE_FIXED.classes;
  return String(o.managerClassSchedule ?? "").trim();
}

export type RequisitionOption = { key: string; waveStart: string; requestDate: string; total: number; open: number };
/** Only the selected branch's requisitions in the same LOB; own wave first, then newest waves. */
export function requisitionOptions(spots: SpotLite[], open: SpotLite[], group: string, waveStart: string | null, branch: string | null): RequisitionOption[] {
  const normalizedBranch = canonicalBranchName(branch).toLowerCase();
  if (!normalizedBranch) return [];
  const fits = (s: SpotLite): s is SpotLite & { waveStart: string; requestDate: string } => s.group === group && canonicalBranchName(s.branch).toLowerCase() === normalizedBranch && Boolean(s.waveStart) && Boolean(s.requestDate);
  const out = new Map<string, RequisitionOption>();
  for (const s of spots) if (fits(s)) {
    const key = `${s.waveStart}|${s.requestDate}`;
    const o = out.get(key) ?? { key, waveStart: s.waveStart, requestDate: s.requestDate, total: 0, open: 0 };
    o.total += 1;
    out.set(key, o);
  }
  for (const s of open) if (fits(s)) { const o = out.get(`${s.waveStart}|${s.requestDate}`); if (o) o.open += 1; }
  const own = (o: RequisitionOption) => (o.waveStart === waveStart ? 0 : 1);
  return [...out.values()].sort((x, y) => own(x) - own(y) || y.key.localeCompare(x.key));
}
