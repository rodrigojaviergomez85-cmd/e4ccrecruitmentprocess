/** ADMON candidate emails sent when a stage closes: second-filter approval and thank-you. Pure rules shared by UI and server. */
import { canonicalAdmonPosition } from "./admon";
export type AdmonStageEmailKind = "second_filter" | "thanks" | "no_show" | "rescheduled" | "third_filter" | "third_rescheduled" | "third_no_show";
export type AdmonStageEmailRow = { candidate_id: string; kind: AdmonStageEmailKind; dedupe_key: string; status: string; requested_at: string; send_after?: string | null };

const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"] as const;
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"] as const;
/** Central America (El Salvador, Nicaragua, Guatemala) is UTC-6 all year. */
const OFFSET_MS = 6 * 60 * 60 * 1000;
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);

/** Date (YYYY-MM-DD) + time (HH:MM) typed in Central America time -> UTC ISO string. */
export function centralAmericaIso(date: string, time: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("Indica la fecha y la hora del segundo filtro.");
  const at = new Date(`${date}T${time}:00-06:00`);
  if (Number.isNaN(at.getTime())) throw new Error("Fecha u hora inválida.");
  const local = new Date(at.getTime() - OFFSET_MS).toISOString();
  if (local.slice(0, 10) !== date) throw new Error("Fecha u hora inválida.");
  return at.toISOString();
}
/** UTC ISO -> the date and time inputs, in Central America time. */
export function centralAmericaParts(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const local = new Date(new Date(iso).getTime() - OFFSET_MS).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}
/** "viernes 4 de diciembre de 2026, 10:30 a. m." */
export function formatSecondFilterWhen(iso: string): string {
  const d = new Date(new Date(iso).getTime() - OFFSET_MS);
  const h = d.getUTCHours();
  const minutes = String(d.getUTCMinutes()).padStart(2, "0");
  return `${DAYS[d.getUTCDay()] ?? ""} ${d.getUTCDate()} de ${MONTHS[d.getUTCMonth()] ?? ""} de ${d.getUTCFullYear()}, ${h % 12 === 0 ? 12 : h % 12}:${minutes} ${h < 12 ? "a. m." : "p. m."}`;
}
const positionLabel = (p: string) => canonicalAdmonPosition(p).toLowerCase().replace(/(^|\s)(\p{L})(\p{L}{2,})/gu, (_m, s: string, a: string, b: string) => `${s}${a.toUpperCase()}${b}`);

/** One email per candidate and appointment time: changing the time allows a new email, repeating it does not. */
export function stageEmailKey(kind: AdmonStageEmailKind, candidateId: string, scheduledIso?: string | null) {
  return kind === "thanks" ? `thanks:${candidateId}` : `${kind}:${candidateId}:${scheduledIso ?? ""}`;
}
/** Make acceptance is not delivery, but it still blocks a repeat; a scheduled email is already on its way. Only a failed or cancelled one can be requested again. */
export function stageEmailBlocked(status: string | null | undefined) { return status === "requesting" || status === "accepted" || status === "sent" || status === "scheduled"; }

/** A "No pasa" from the second or third filter waits this long before the thank-you goes out, so a decision recorded by mistake can still be reopened. */
export const THANKS_DELAY_MINUTES = 30;
/** When the thank-you for a "No pasa" in this stage is due; null means now (Screening). */
export function thanksSendAfter(stage: "screening" | "operations" | "technical", nowMs: number): string | null {
  return stage === "screening" ? null : new Date(nowMs + THANKS_DELAY_MINUTES * 60_000).toISOString();
}
/** A waiting thank-you goes out only if the candidate is still out of the process and has an email. */
export function scheduledThanksAction(c: { stage: string; email: string | null } | null | undefined): "send" | "cancel" {
  return c && c.stage === "rejected" && (c.email ?? "").trim() ? "send" : "cancel";
}

export const ZOOM_LINK_RE = /^https:\/\/\S+$/;
/** Prefer the appointment's link without changing the interviewer's default. */
export function secondFilterMeetingLink(appointment: string | null | undefined, saved: string | null | undefined): string {
  return (appointment ?? "").trim() || (saved ?? "").trim();
}
export function secondFilterLinkOverride(typed: string | null | undefined, saved: string | null | undefined): string | null {
  const link = (typed ?? "").trim();
  return link && link !== (saved ?? "").trim() ? link : null;
}
/** Legacy default appointments keep their key; a custom link can be notified once at the same time. */
export function secondFilterSlot(iso: string, appointmentLink?: string | null): string {
  return appointmentLink?.trim() ? `${iso}|${encodeURIComponent(appointmentLink.trim())}` : iso;
}
/** A typed Zoom link is saved only for an interviewer who has none; a saved link is never replaced from a scheduling screen. */
export function zoomLinkToSave(o: { typed?: string | null | undefined; saved?: string | null | undefined; allowed: boolean }): string | null {
  const typed = (o.typed ?? "").trim();
  if (!o.allowed || !ZOOM_LINK_RE.test(typed) || (o.saved ?? "").trim()) return null;
  return typed;
}
/** Recruitment may fill in any interviewer's missing Zoom; an Operations Manager only their own. */
export function canSetAdmonZoom(a: { operationsOnly: boolean }, me: string, interviewerId: string | null | undefined) {
  return !a.operationsOnly || (Boolean(interviewerId) && interviewerId === me);
}

/**
 * Which email a second-filter send requests. Decided by the last date the candidate was actually told,
 * never by the saved date: the approval goes first, a reschedule notice only after it.
 */
export function secondFilterEmailPlan(o: { newIso: string; appointmentLink?: string | null; emails: Pick<AdmonStageEmailRow, "kind" | "dedupe_key" | "status" | "requested_at">[] }): { kind: "second_filter" | "rescheduled"; previousIso: string | null } {
  const told = o.emails
    .filter((e) => (e.kind === "second_filter" || e.kind === "rescheduled") && stageEmailBlocked(e.status))
    .sort((x, y) => y.requested_at.localeCompare(x.requested_at))[0];
  if (!told) return { kind: "second_filter", previousIso: null };
  const toldIso = told.dedupe_key.split(":").slice(2).join(":");
  if (toldIso === secondFilterSlot(o.newIso, o.appointmentLink)) return { kind: told.kind === "rescheduled" ? "rescheduled" : "second_filter", previousIso: null };
  const previousIso = toldIso.split("|")[0] || null;
  return { kind: "rescheduled", previousIso: previousIso === o.newIso ? null : previousIso };
}

/** Candidate-facing text only: never include scores, red flags or internal comments. */
export function buildSecondFilterEmail(o: { fullName: string; position: string; interviewer: string; scheduledIso: string; meetingLink: string }) {
  if (!/^https:\/\/\S+$/.test(o.meetingLink)) throw new Error(`Falta el enlace de Zoom de ${o.interviewer || "el Gerente de Operaciones"}.`);
  const when = formatSecondFilterWhen(o.scheduledIso);
  const link = escapeHtml(o.meetingLink);
  return {
    subject: "E4CC — Aprobado(a) para segundo filtro con el Gerente de Operaciones",
    html: `<h2>Hola, ${escapeHtml(o.fullName)}</h2><p>¡Felicidades! Aprobaste tu primera entrevista para la plaza de ${escapeHtml(positionLabel(o.position))} en E4CC.</p><p>El siguiente paso es tu <b>segundo filtro con nuestro Gerente de Operaciones, ${escapeHtml(o.interviewer)}</b>.</p><ul><li><b>Fecha y hora:</b> ${escapeHtml(when)} (hora de Centroamérica)</li><li><b>Enlace de Zoom:</b> <a href="${link}">${link}</a></li></ul><p>Te recomendamos conectarte 5 minutos antes, con cámara encendida y una conexión estable a internet.</p><p>Si tienes algún inconveniente para asistir, responde a este correo lo antes posible.</p><p>Saludos,<br>Equipo de Reclutamiento E4CC</p>`,
  };
}
export function buildThanksEmail(o: { fullName: string; position: string }) {
  return {
    subject: "E4CC — Gracias por participar en nuestro proceso de selección",
    html: `<h2>Hola, ${escapeHtml(o.fullName)}</h2><p>Queremos agradecerte sinceramente por tu tiempo y por tu interés en formar parte de E4CC${o.position ? `, así como por participar en nuestro proceso para la plaza de ${escapeHtml(positionLabel(o.position))}` : ""}.</p><p>Después de revisar tu perfil, en esta ocasión no continuaremos con tu proceso para esta plaza. Conservaremos tus datos para tomarte en cuenta en futuras oportunidades que se ajusten a tu perfil.</p><p>Te deseamos muchos éxitos en tu búsqueda y en tus proyectos profesionales.</p><p>Saludos,<br>Equipo de Reclutamiento E4CC</p>`,
  };
}

/** Follow-up for a candidate who missed the second or third filter: invites a reply or a new booking, nothing internal. */
export function buildNoShowEmail(o: { fullName: string; position: string; interviewer: string; scheduledIso: string; filter?: "second" | "third"; bookingLink?: string | null }) {
  const third = o.filter === "third";
  const name = third ? "tercer filtro" : "segundo filtro";
  const withWho = o.interviewer ? (third ? ` con ${escapeHtml(o.interviewer)}, de nuestra Gerencia de Ventas` : ` con nuestro Gerente de Operaciones, ${escapeHtml(o.interviewer)}`) : "";
  const link = o.bookingLink && ZOOM_LINK_RE.test(o.bookingLink) ? escapeHtml(o.bookingLink) : "";
  const next = link
    ? `<b>responde a este correo</b> o <b>agenda una nueva entrevista en este enlace</b>: <a href="${link}">${link}</a>. Con eso retomamos tu proceso.`
    : `<b>responde a este correo</b> y con gusto coordinamos una nueva fecha y hora.`;
  return {
    subject: `E4CC — Te esperamos en tu ${name}: ¿reagendamos?`,
    html: `<h2>Hola, ${escapeHtml(o.fullName)}</h2><p>Te esperábamos en tu ${name}${withWho}${o.position ? `, para la plaza de ${escapeHtml(positionLabel(o.position))}` : ""}, programado para el <b>${escapeHtml(formatSecondFilterWhen(o.scheduledIso))}</b> (hora de Centroamérica), y no pudimos contar con tu participación.</p><p>Sabemos que pueden surgir imprevistos. Si todavía te interesa continuar con tu proceso en E4CC, ${next}</p><p>Quedamos atentos a tu respuesta.</p><p>Saludos,<br>Equipo de Reclutamiento E4CC</p>`,
  };
}

/** Update sent when the second filter moves to a new date and time; carries the same Zoom link. */
export function buildRescheduledEmail(o: { fullName: string; position: string; interviewer: string; previousIso?: string | null; scheduledIso: string; meetingLink: string }) {
  if (!/^https:\/\/\S+$/.test(o.meetingLink)) throw new Error(`Falta el enlace de Zoom de ${o.interviewer || "el Gerente de Operaciones"}.`);
  const link = escapeHtml(o.meetingLink);
  const moved = Boolean(o.previousIso && o.previousIso !== o.scheduledIso);
  return {
    subject: moved ? "E4CC — Tu segundo filtro fue reagendado" : "E4CC — Enlace actualizado de tu segundo filtro",
    html: `<h2>Hola, ${escapeHtml(o.fullName)}</h2><p>Te escribimos para avisarte que tu segundo filtro${o.interviewer ? ` con nuestro Gerente de Operaciones, ${escapeHtml(o.interviewer)}` : ""}${o.position ? `, para la plaza de ${escapeHtml(positionLabel(o.position))}` : ""}, <b>${moved ? "fue reagendado" : "tiene un enlace de Zoom actualizado; la fecha y hora se mantienen"}</b>.</p><ul><li><b>${moved ? "Nueva fecha y hora" : "Fecha y hora"}:</b> ${escapeHtml(formatSecondFilterWhen(o.scheduledIso))} (hora de Centroamérica)</li>${moved && o.previousIso ? `<li><b>Fecha anterior (ya no aplica):</b> ${escapeHtml(formatSecondFilterWhen(o.previousIso))}</li>` : ""}<li><b>Enlace de Zoom:</b> <a href="${link}">${link}</a></li></ul><p>Te recomendamos conectarte 5 minutos antes, con cámara encendida y una conexión estable a internet.</p><p>Si no puedes asistir, responde a este correo lo antes posible.</p><p>Saludos,<br>Equipo de Reclutamiento E4CC</p>`,
  };
}

/** Third filter (Sales Manager interview): one email per candidate, time and interviewer, because each interviewer has a different Zoom. */
export function thirdFilterSlot(scheduledIso: string, interviewerId: string) { return `${scheduledIso}|${interviewerId}`; }
/** First the appointment email; after it, any change of time or interviewer goes out as an update. */
export function thirdFilterEmailPlan(o: { newIso: string; interviewerId: string; emails: Pick<AdmonStageEmailRow, "kind" | "dedupe_key" | "status" | "requested_at">[] }): { kind: "third_filter" | "third_rescheduled"; previousIso: string | null } {
  const told = o.emails
    .filter((e) => (e.kind === "third_filter" || e.kind === "third_rescheduled") && stageEmailBlocked(e.status))
    .sort((x, y) => y.requested_at.localeCompare(x.requested_at))[0];
  if (!told) return { kind: "third_filter", previousIso: null };
  const [toldIso = "", toldWho = ""] = told.dedupe_key.split(":").slice(2).join(":").split("|");
  if (toldIso === o.newIso && toldWho === o.interviewerId) return { kind: told.kind === "third_rescheduled" ? "third_rescheduled" : "third_filter", previousIso: null };
  return { kind: "third_rescheduled", previousIso: toldIso && toldIso !== o.newIso ? toldIso : null };
}
type ThirdFilterDetails = { fullName: string; position: string; interviewer: string; scheduledIso: string; meetingLink: string };
const thirdFilterList = (o: ThirdFilterDetails, previousIso?: string | null) => {
  if (!/^https:\/\/\S+$/.test(o.meetingLink)) throw new Error(`Falta el enlace de Zoom de ${o.interviewer || "la Gerencia de Ventas"}.`);
  const link = escapeHtml(o.meetingLink);
  return `<ul><li><b>Fecha y hora:</b> ${escapeHtml(formatSecondFilterWhen(o.scheduledIso))} (hora de Centroamérica)</li>${previousIso ? `<li><b>Fecha anterior (ya no aplica):</b> ${escapeHtml(formatSecondFilterWhen(previousIso))}</li>` : ""}<li><b>Entrevista con:</b> ${escapeHtml(o.interviewer)}, Gerencia de Ventas</li><li><b>Enlace de Zoom:</b> <a href="${link}">${link}</a></li></ul><p>Te recomendamos conectarte 5 minutos antes, con cámara encendida y una conexión estable a internet.</p><p>Si tienes algún inconveniente para asistir, responde a este correo lo antes posible.</p><p>Saludos,<br>Equipo de Reclutamiento E4CC</p>`;
};
/** Candidate-facing text only: never include scores, red flags or internal comments. */
export function buildThirdFilterEmail(o: ThirdFilterDetails) {
  return {
    subject: "E4CC — Aprobado(a) para tercer filtro con Gerencia de Ventas",
    html: `<h2>Hola, ${escapeHtml(o.fullName)}</h2><p>¡Felicidades! Aprobaste tu segundo filtro${o.position ? ` para la plaza de ${escapeHtml(positionLabel(o.position))}` : ""} en E4CC.</p><p>El siguiente paso es tu <b>tercer filtro: una entrevista con nuestra Gerencia de Ventas</b>.</p>${thirdFilterList(o)}`,
  };
}
export function buildThirdRescheduledEmail(o: ThirdFilterDetails & { previousIso?: string | null }) {
  return {
    subject: "E4CC — Actualización de tu tercer filtro",
    html: `<h2>Hola, ${escapeHtml(o.fullName)}</h2><p>Te escribimos para avisarte que <b>los datos de tu tercer filtro cambiaron</b>${o.position ? ` (plaza de ${escapeHtml(positionLabel(o.position))})` : ""}. Estos son los datos vigentes:</p>${thirdFilterList(o, o.previousIso ?? null)}`,
  };
}
/** Pending third-filter interviews by day and time, then those still without a date. */
export function groupThirdFilterAgenda<T extends { technical_scheduled_at?: string | null }>(items: T[], nowMs: number) {
  const g = groupOperationsAgenda(items.map((c) => ({ operations_scheduled_at: c.technical_scheduled_at ?? null, c })), nowMs);
  return { days: g.days.map((d) => ({ ...d, items: d.items.map((x) => x.c) })), unscheduled: g.unscheduled.map((x) => x.c) };
}

export type NoShowStage = "operations" | "technical";
type NoShowDates = { operations_scheduled_at?: string | null; operations_no_show_at?: string | null; technical_scheduled_at?: string | null; technical_no_show_at?: string | null };
/** A no-show mark only counts for the appointment it was recorded on: an appointment set for after the mark is a new, pending one. */
export function liveNoShowAt(scheduledAt: string | null | undefined, noShowAt: string | null | undefined): string | null {
  if (!noShowAt) return null;
  return scheduledAt && new Date(scheduledAt).getTime() > new Date(noShowAt).getTime() ? null : noShowAt;
}
/** The appointment and no-show mark of the second (operations) or third (technical) filter. */
export function stageNoShow(c: NoShowDates, stage: NoShowStage) {
  const scheduledAt = (stage === "operations" ? c.operations_scheduled_at : c.technical_scheduled_at) ?? null;
  return { scheduledAt, noShowAt: liveNoShowAt(scheduledAt, stage === "operations" ? c.operations_no_show_at : c.technical_no_show_at) };
}
/** Drops marks left behind by an earlier appointment, so every list, alert and button reads the same thing. */
export function withLiveNoShows<T extends NoShowDates>(c: T): T {
  return { ...c, operations_no_show_at: liveNoShowAt(c.operations_scheduled_at, c.operations_no_show_at), technical_no_show_at: liveNoShowAt(c.technical_scheduled_at, c.technical_no_show_at) };
}
/** Same rule for both filters: only once the appointment time has arrived, and only once per appointment. */
export function canMarkStageNoShow(c: NoShowDates, stage: NoShowStage, nowMs: number) {
  const s = stageNoShow(c, stage);
  return Boolean(s.scheduledAt) && !s.noShowAt && new Date(s.scheduledAt as string).getTime() <= nowMs;
}

/** "10:30 a. m." in Central America time. */
export function formatSecondFilterTime(iso: string) { return formatSecondFilterWhen(iso).split(", ")[1] ?? ""; }

type AgendaItem = { operations_scheduled_at?: string | null; operations_no_show_at?: string | null };
/** Pending second-filter interviews: by day and time, then the no-shows to reschedule, then those still without a date. */
export function groupOperationsAgenda<T extends AgendaItem>(items: T[], nowMs: number) {
  const dayOf = (ms: number) => new Date(ms - OFFSET_MS).toISOString().slice(0, 10);
  const today = dayOf(nowMs);
  const tomorrow = dayOf(nowMs + 24 * 60 * 60 * 1000);
  const at = (c: T) => new Date(c.operations_scheduled_at as string).getTime();
  const days = new Map<string, T[]>();
  for (const c of items.filter((x) => x.operations_scheduled_at && !x.operations_no_show_at).sort((a, b) => at(a) - at(b))) {
    const key = dayOf(at(c));
    days.set(key, [...(days.get(key) ?? []), c]);
  }
  return {
    days: [...days].map(([date, list]) => {
      const d = new Date(`${date}T12:00:00Z`);
      const name = `${DAYS[d.getUTCDay()] ?? ""} ${d.getUTCDate()} de ${MONTHS[d.getUTCMonth()] ?? ""}`;
      return { date, label: date === today ? `Hoy · ${name}` : date === tomorrow ? `Mañana · ${name}` : name, overdue: date < today, items: list };
    }),
    noShows: items.filter((x) => x.operations_no_show_at),
    unscheduled: items.filter((x) => !x.operations_scheduled_at && !x.operations_no_show_at),
  };
}
