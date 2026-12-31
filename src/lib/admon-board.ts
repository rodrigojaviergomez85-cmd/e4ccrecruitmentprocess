/** ADMON hiring board: pure rules behind Overview, Agenda, Pipeline and Candidatos. Screens and tests share them. */
import { admonBookingMatchesCandidate, admonDropoutStage, canonicalAdmonPosition } from "./admon";
import type { AdmonCandidate } from "./admon.functions";

export type AdmonSearch = {
  ingreso?: string; tab?: string; view?: string; f?: string; period?: string; from?: string; to?: string; country?: string; branch?: string;
  position?: string; owner?: string; kind?: string; q?: string; mine?: string; sort?: string; mode?: string; page?: number; size?: number;
};
export const SEARCH_TEXT_KEYS = ["ingreso","tab", "view", "f", "period", "from", "to", "country", "branch", "position", "owner", "kind", "q", "mine", "sort", "mode"] as const;
export type SearchPatch = { [K in keyof AdmonSearch]?: AdmonSearch[K] | undefined };
/** Drops empty values so the address only carries the filters in use. */
export function cleanSearch(raw: Record<string, unknown>): AdmonSearch {
  const out: AdmonSearch = {};
  for (const k of SEARCH_TEXT_KEYS) { const v = raw[k]; if (typeof v === "string" && v !== "") out[k] = v; }
  const page = Number(raw["page"]); if (Number.isInteger(page) && page > 1) out.page = page;
  const size = Number(raw["size"]); if (Number.isInteger(size) && size > 0) out.size = size;
  return out;
}

export const TABS = [
  { key: "overview", label: "Overview" }, { key: "agenda", label: "Agenda" }, { key: "pipeline", label: "Pipeline" },
  { key: "validaciones", label: "Validaciones" }, { key: "training", label: "Training" }, { key: "candidatos", label: "Candidatos" },
] as const;
export type TabKey = (typeof TABS)[number]["key"];
/** Generalista-only accounts open on everyone who passed the third filter; the rest open on the Overview. */
export const defaultAdmonTab = (v: { generalistaOnly: boolean }): TabKey => (v.generalistaOnly ? "training" : "overview");

/** Central America has no daylight saving: always UTC-6. */
const CA_OFFSET_MS = 6 * 3600 * 1000;
const DAY_MS = 86400000;
export const caDay = (ms: number) => new Date(ms - CA_OFFSET_MS).toISOString().slice(0, 10);
const caMidnight = (day: string) => new Date(`${day}T00:00:00Z`).getTime() + CA_OFFSET_MS;

type C = AdmonCandidate;
export type Viewer = { me: string; operationsOnly: boolean; canScreen: boolean; seesAll: boolean };

/* ---------- who is responsible ---------- */
export function ownerId(c: Pick<C, "stage" | "screening_by" | "operations_interviewer" | "technical_interviewer">): string | null {
  return c.stage === "screening" ? c.screening_by : c.stage === "operations" ? c.operations_interviewer : c.stage === "technical" ? c.technical_interviewer : null;
}
export function ownerLabel(c: C, names: Map<string, string>): string {
  if (c.stage === "screening") return names.get(c.screening_by ?? "") ?? "Reclutamiento";
  if (c.stage === "operations") return names.get(c.operations_interviewer ?? "") ?? "Sin asignar";
  if (c.stage === "technical") return names.get(c.technical_interviewer ?? "") ?? "Sin asignar";
  if (c.stage === "hired") return "Reclutamiento";
  return names.get(c.technical_interviewer ?? "") ?? names.get(c.operations_interviewer ?? "") ?? names.get(c.screening_by ?? "") ?? "—";
}
/** What waits on the signed-in person: screenings for those who screen, and the interviews assigned to them. */
export function isMine(c: C, v: Viewer): boolean {
  if (c.stage === "screening") return v.canScreen;
  if (c.stage === "operations") return c.operations_interviewer === v.me;
  if (c.stage === "technical") return v.seesAll || c.technical_interviewer === v.me;
  return false;
}

/* ---------- time waiting in the current stage ---------- */
export type AgeLevel = "ok" | "follow" | "high" | "critical";
/** Attention thresholds in days; a stage may get its own numbers here later. */
export const AGE_THRESHOLDS = { follow: 2, high: 4, critical: 7 };
export const AGE_LABELS: Record<AgeLevel, string> = { ok: "En tiempo", follow: "Requiere seguimiento", high: "Prioridad alta", critical: "Crítico" };
export function ageLevel(days: number): AgeLevel {
  return days >= AGE_THRESHOLDS.critical ? "critical" : days >= AGE_THRESHOLDS.high ? "high" : days >= AGE_THRESHOLDS.follow ? "follow" : "ok";
}
/** When the candidate entered the stage they are waiting in; closed processes and people already in Training are not waiting. */
export function stageEnteredAt(c: C): string | null {
  if (c.stage === "screening") return c.created_at;
  if (c.stage === "operations") return c.screening_at ?? c.created_at;
  if (c.stage === "technical") return c.operations_at ?? c.screening_at ?? c.created_at;
  if (c.stage === "hired" && c.training_status === "pending") return c.technical_at ?? null;
  return null;
}
/** Calendar days in Central America time. */
export function daysInStage(c: C, nowMs: number): number | null {
  const entered = stageEnteredAt(c);
  if (!entered) return null;
  return Math.max(0, Math.round((caMidnight(caDay(nowMs)) - caMidnight(caDay(new Date(entered).getTime()))) / DAY_MS));
}

/* ---------- one agenda for every interview ---------- */
export type ActivityKind = "screening" | "operations" | "technical";
export type ActivityStatus = "scheduled" | "overdue" | "review" | "unscheduled" | "done" | "no_show";
export const KIND_LABELS: Record<ActivityKind, string> = { screening: "Filtro 1 · Screening", operations: "Filtro 2 · Operaciones", technical: "Filtro 3 · Técnica" };
export const ACTIVITY_STATUS_LABELS: Record<ActivityStatus, string> = {
  scheduled: "Agendada", overdue: "Atrasada · sin resultado", review: "Resultado pendiente", unscheduled: "Sin agendar", done: "Completada", no_show: "No show",
};
export type Activity = {
  id: string; kind: ActivityKind; candidateId: string | null; bookingId: string | null; bookingStatus: string | null;
  name: string; position: string; country: string; branch: string; phone: string; email: string;
  at: string | null; ownerId: string | null; status: ActivityStatus;
  /** Booked on the public agenda after a second/third-filter no-show: a new date to confirm, not a finished first interview. */
  rebooked?: boolean;
};
export type BookingLite = { id: string; full_name: string; email: string; phone: string; starts_at: string; status: string; lead_id: string | null };

/** An appointment counts as running, not late, during its first hour. */
const GRACE_MS = 3600000;
const phone8 = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-8);
const timed = (iso: string | null | undefined, nowMs: number): ActivityStatus =>
  !iso ? "unscheduled" : new Date(iso).getTime() + GRACE_MS < nowMs ? "overdue" : "scheduled";

/**
 * Every interview once: first-interview bookings, second and third filters.
 * A past appointment with no result is late, never an automatic no-show; a decided one is completed and leaves the pending views.
 */
export function buildActivities(candidates: C[], bookings: BookingLite[], nowMs: number, bookingPosition = ""): Activity[] {
  const out: Activity[] = [];
  const base = (c: C) => ({ candidateId: c.id, name: c.full_name, position: c.position, country: c.country, branch: c.branch, phone: c.phone, email: c.email });
  const fileOf = (b: BookingLite) => candidates.find((c) => admonBookingMatchesCandidate(b, c));
  const covered = new Set<string>();
  const person = (b: BookingLite) => b.email.toLowerCase() || phone8(b.phone);
  const latest = new Map<string, number>();
  for (const b of bookings) if (b.status !== "canceled") latest.set(person(b), Math.max(latest.get(person(b)) ?? 0, new Date(b.starts_at).getTime()));
  for (const b of bookings) {
    if (b.status === "canceled") continue;
    // The person booked again later: the earlier untouched booking was replaced, not missed.
    if (b.status === "scheduled" && person(b) && new Date(b.starts_at).getTime() < (latest.get(person(b)) ?? 0)) continue;
    const c = fileOf(b);
    // A closed process has no pending interview, even if its old booking was never marked.
    if (c?.stage === "rejected" && !c.screening_decision) continue;
    // After a second/third-filter no-show the candidate may pick a new time on the public agenda: it is a new date to follow, whatever attendance is marked on it, never a finished first interview.
    const missedAt = c?.stage === "operations" ? c.operations_no_show_at : c?.stage === "technical" ? c.technical_no_show_at : null;
    const rebooked = Boolean(missedAt) && new Date(b.starts_at).getTime() > new Date(missedAt as string).getTime();
    // A missed booking of someone who was interviewed later is history, not something to reschedule.
    if (b.status === "no_show" && c?.screening_decision && !rebooked) continue;
    const status: ActivityStatus = b.status === "no_show" ? "no_show" : b.status === "attended" && (rebooked || !c?.screening_decision) ? "review" : c?.screening_decision && !rebooked ? "done" : timed(b.starts_at, nowMs);
    if (c) covered.add(c.id);
    out.push({
      id: `b-${b.id}`, kind: "screening", bookingId: b.id, bookingStatus: b.status, at: b.starts_at, status, ownerId: c?.screening_by ?? null, ...(rebooked ? { rebooked: true } : {}),
      ...(c ? base(c) : { candidateId: null, name: b.full_name, position: canonicalAdmonPosition(bookingPosition), country: "", branch: "", phone: b.phone, email: b.email }),
    });
  }
  for (const c of candidates) {
    if (!covered.has(c.id)) {
      if (c.screening_decision) out.push({ id: `s-${c.id}`, kind: "screening", bookingId: null, bookingStatus: null, at: c.screening_at, status: "done", ownerId: c.screening_by, ...base(c) });
      else if (c.stage === "screening") out.push({ id: `s-${c.id}`, kind: "screening", bookingId: null, bookingStatus: null, at: null, status: "unscheduled", ownerId: c.screening_by, ...base(c) });
    }
    if (c.operations_decision) out.push({ id: `o-${c.id}`, kind: "operations", bookingId: null, bookingStatus: null, at: c.operations_scheduled_at ?? c.operations_at, status: "done", ownerId: c.operations_interviewer, ...base(c) });
    else if (c.stage === "operations") out.push({
      id: `o-${c.id}`, kind: "operations", bookingId: null, bookingStatus: null, at: c.operations_scheduled_at ?? null, ownerId: c.operations_interviewer,
      status: c.operations_no_show_at ? "no_show" : timed(c.operations_scheduled_at, nowMs), ...base(c),
    });
    if (c.technical_decision) out.push({ id: `t-${c.id}`, kind: "technical", bookingId: null, bookingStatus: null, at: c.technical_scheduled_at ?? c.technical_at, status: "done", ownerId: c.technical_interviewer, ...base(c) });
    else if (c.stage === "technical") out.push({
      id: `t-${c.id}`, kind: "technical", bookingId: null, bookingStatus: null, at: c.technical_scheduled_at ?? null, ownerId: c.technical_interviewer,
      status: c.technical_no_show_at ? "no_show" : timed(c.technical_scheduled_at, nowMs), ...base(c),
    });
  }
  return out.sort((a, b) => (a.at ? new Date(a.at).getTime() : Infinity) - (b.at ? new Date(b.at).getTime() : Infinity));
}

export const AGENDA_VIEWS = [
  { key: "hoy", label: "Hoy" }, { key: "manana", label: "Mañana" }, { key: "proximas", label: "Próximas" }, { key: "atrasadas", label: "Atrasadas" },
  { key: "resultado", label: "Resultado pendiente" }, { key: "sin_agendar", label: "Sin agendar" }, { key: "completadas", label: "Completadas" },
  { key: "no_show", label: "No show" }, { key: "todas", label: "Todas" },
] as const;
export type AgendaView = (typeof AGENDA_VIEWS)[number]["key"];
/** Today and tomorrow list what is dated that day; people without a date never mix in. */
export function inAgendaView(a: Activity, view: AgendaView, nowMs: number): boolean {
  const day = a.at ? caDay(new Date(a.at).getTime()) : null;
  const today = caDay(nowMs);
  const dated = a.status !== "unscheduled" && day !== null;
  if (view === "hoy") return dated && day === today;
  if (view === "manana") return dated && day === caDay(nowMs + DAY_MS);
  if (view === "proximas") return a.status === "scheduled" && day !== null && day > caDay(nowMs + DAY_MS);
  if (view === "atrasadas") return a.status === "overdue";
  if (view === "resultado") return a.status === "review";
  if (view === "sin_agendar") return a.status === "unscheduled";
  if (view === "completadas") return a.status === "done";
  if (view === "no_show") return a.status === "no_show";
  return true;
}
export function activityMine(a: Activity, v: Viewer): boolean {
  return a.kind === "screening" ? v.canScreen : a.ownerId === v.me || (a.kind === "technical" && v.seesAll);
}
export const AGENDA_MODES = ["list", "day", "week", "month"] as const;
export type AgendaMode = (typeof AGENDA_MODES)[number];
/** Interviewers limited to their own interviews open the agenda on their day by hour; Recruitment keeps the list. */
export const defaultAgendaMode = (v: Pick<Viewer, "operationsOnly">): AgendaMode => (v.operationsOnly ? "day" : "list");
export const caHour = (ms: number) => new Date(ms - CA_OFFSET_MS).getUTCHours();
/** One day by clock hour in Central America: 8 AM to 5 PM always, widened to fit anything earlier or later. */
export function dayBlocks(items: Activity[], day: string): { hour: number; items: Activity[] }[] {
  const dated = items.filter((a) => a.at && a.status !== "unscheduled" && caDay(new Date(a.at).getTime()) === day);
  const hours = dated.map((a) => caHour(new Date(a.at as string).getTime()));
  const from = Math.min(8, ...hours);
  const to = Math.max(17, ...hours);
  return Array.from({ length: to - from + 1 }, (_, i) => ({ hour: from + i, items: dated.filter((_a, j) => hours[j] === from + i) }));
}
export type NoShowAlert = { candidateId: string; name: string; stage: "operations" | "technical"; interviewerId: string | null; scheduledAt: string | null; markedAt: string };
/** Second and third-filter no-shows still waiting for a new date: what Recruitment must follow up, newest first. */
export function noShowAlerts(candidates: C[]): NoShowAlert[] {
  const out: NoShowAlert[] = [];
  for (const c of candidates) {
    if (c.stage === "operations" && c.operations_no_show_at) out.push({ candidateId: c.id, name: c.full_name, stage: "operations", interviewerId: c.operations_interviewer, scheduledAt: c.operations_scheduled_at ?? null, markedAt: c.operations_no_show_at });
    if (c.stage === "technical" && c.technical_no_show_at) out.push({ candidateId: c.id, name: c.full_name, stage: "technical", interviewerId: c.technical_interviewer, scheduledAt: c.technical_scheduled_at ?? null, markedAt: c.technical_no_show_at });
  }
  return out.sort((a, b) => new Date(b.markedAt).getTime() - new Date(a.markedAt).getTime());
}
/** The next thing on a candidate's calendar, for cards and tables. */
export function nextActivity(c: C, activities: Activity[]): Activity | undefined {
  return activities.find((a) => a.candidateId === c.id && a.status !== "done");
}

/* ---------- periods and indicators ---------- */
export const PERIODS = [
  { key: "all", label: "Histórico" }, { key: "today", label: "Hoy" }, { key: "week", label: "Esta semana" }, { key: "month", label: "Este mes" },
  { key: "prev_month", label: "Mes anterior" }, { key: "custom", label: "Rango personalizado" },
] as const;
/** Start (inclusive) and end (exclusive) of a period in Central America time; null means no limit. */
export function periodRange(period: string | undefined, nowMs: number, from?: string, to?: string): [number, number] | null {
  const today = caDay(nowMs);
  const start = caMidnight(today);
  if (period === "today") return [start, start + DAY_MS];
  if (period === "week") { const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7; return [start - dow * DAY_MS, start + (7 - dow) * DAY_MS]; }
  const [y = 0, m = 0] = today.split("-").map(Number);
  const monthStart = (yy: number, mm: number) => caMidnight(new Date(Date.UTC(yy, mm - 1, 1)).toISOString().slice(0, 10));
  if (period === "month") return [monthStart(y, m), monthStart(y, m + 1)];
  if (period === "prev_month") return [monthStart(y, m - 1), monthStart(y, m)];
  if (period === "custom" && (from || to)) return [from ? caMidnight(from) : 0, to ? caMidnight(to) + DAY_MS : Number.MAX_SAFE_INTEGER];
  return null;
}

/** Passing the third filter is not starting Training: "ready" waits to start, "started" actually began. */
export const trainingReady = (c: C) => c.stage === "hired" && c.training_status === "pending";
export const trainingStarted = (c: C) => c.stage === "hired" && (c.training_status === "in_training" || c.training_status === "completed");
const refsOf = (c: C) => (Array.isArray(c.screening?.["references"]) ? (c.screening["references"] as unknown[]) : []);
export type ReferenceState = "none" | "pending" | "progress" | "review";
export const REFERENCE_STATE_LABELS: Record<ReferenceState, string> = {
  none: "Sin referencias registradas", pending: "Pendiente de contactar", progress: "En proceso", review: "Llamadas completas · pendiente de revisión",
};
/** A logged call never approves the references by itself: complete calls still wait for a person's review. */
export function referenceState(c: C): { state: ReferenceState; total: number; done: number; attempts: number } {
  const total = refsOf(c).length;
  const calls = (c.reference_calls ?? []).slice(0, total);
  const done = calls.filter((r) => r.result === "Positiva" || r.result === "Negativa").length;
  const attempts = calls.filter((r) => r.result && r.result !== "Pendiente").length;
  return { state: total === 0 ? "none" : done >= total ? "review" : attempts > 0 ? "progress" : "pending", total, done, attempts };
}

export const CANDIDATE_FILTERS = [
  { key: "active", label: "Activos" }, { key: "all", label: "Todos" }, { key: "mine", label: "Mis pendientes" }, { key: "rejected", label: "No aprobados" },
  { key: "no_show", label: "No show" }, { key: "refs", label: "Referencias pendientes" }, { key: "ready", label: "Por iniciar Training" },
  { key: "started", label: "Iniciaron Training" }, { key: "dropout", label: "Desistimientos" },
] as const;
/** Extra keys reached from indicators and alerts. */
export const EXTRA_FILTER_LABELS: Record<string, string> = {
  interviewed: "Entrevistados", f1: "Aprobados Filtro 1", f2: "Aprobados Filtro 2", f3: "Aprobados Filtro 3", critical: "7 días o más esperando",
};
export function matchesCandidateFilter(c: C, key: string, v: Viewer, nowMs: number): boolean {
  switch (key) {
    case "all": return true;
    case "mine": return isMine(c, v);
    case "rejected": return c.stage === "rejected" && !c.dropout_at;
    case "no_show": return (c.stage === "operations" && Boolean(c.operations_no_show_at)) || (c.stage === "technical" && Boolean(c.technical_no_show_at));
    case "refs": return trainingReady(c) && referenceState(c).state !== "review";
    case "ready": return trainingReady(c);
    case "started": return trainingStarted(c);
    case "dropout": return Boolean(c.dropout_at) || (c.stage === "hired" && c.training_status === "dropout");
    case "interviewed": return c.screening_decision != null;
    case "f1": return c.screening_decision === "Pasa";
    case "f2": return c.operations_decision === "Pasa";
    case "f3": return c.technical_decision === "Pasa";
    case "critical": return (daysInStage(c, nowMs) ?? 0) >= AGE_THRESHOLDS.critical;
    default: return c.stage === "screening" || c.stage === "operations" || c.stage === "technical" || trainingReady(c);
  }
}

export type FunnelStep = { key: string; label: string; count: number; rate: number | null; stopped: number; open: number };
/** One cohort for every step, so each percentage compares the same people: of those who reached a step, how many passed it. */
export function funnel(cohort: C[]): FunnelStep[] {
  const n = (f: (c: C) => boolean) => cohort.filter(f).length;
  const counts = [
    { key: "all", label: "Expedientes", count: cohort.length, stopped: 0 },
    { key: "f1", label: "Aprobados Filtro 1", count: n((c) => c.screening_decision === "Pasa"), stopped: n((c) => c.screening_decision === "No pasa" || admonDropoutStage(c) === "screening") },
    { key: "f2", label: "Aprobados Filtro 2", count: n((c) => c.operations_decision === "Pasa"), stopped: n((c) => c.operations_decision === "No pasa" || admonDropoutStage(c) === "operations") },
    { key: "f3", label: "Aprobados Filtro 3", count: n((c) => c.technical_decision === "Pasa"), stopped: n((c) => c.technical_decision === "No pasa" || admonDropoutStage(c) === "technical") },
    { key: "started", label: "Iniciaron Training", count: n(trainingStarted), stopped: n((c) => c.stage === "hired" && c.training_status === "dropout") },
  ];
  return counts.map((s, i) => {
    const prev = counts[i - 1]?.count;
    return { ...s, rate: prev === undefined ? null : prev === 0 ? 0 : Math.round((s.count / prev) * 100), open: prev === undefined ? 0 : Math.max(0, prev - s.count - s.stopped) };
  });
}

export type FilterSet = { country?: string; branch?: string; position?: string; owner?: string };
export function matchesFilters(c: C, f: FilterSet): boolean {
  return (!f.country || c.country === f.country) && (!f.branch || c.branch === f.branch) && (!f.position || c.position === f.position)
    && (!f.owner || ownerId(c) === f.owner);
}
export function activityMatchesFilters(a: Activity, f: FilterSet & { kind?: string }): boolean {
  return (!f.country || a.country === f.country) && (!f.branch || a.branch === f.branch) && (!f.position || a.position === f.position)
    && (!f.owner || a.ownerId === f.owner) && (!f.kind || a.kind === f.kind);
}
