/** ADMON interview agenda (Calendly-style public link): pure rules shared by UI, server and tests. */
import { z } from "zod";
import { ADMON_TEST_URL } from "./admon";
import { parseHm, zonedDateKey, zonedToUtcMs, zonedWeekday, type WeeklyHours } from "./interviews";

export type AdmonAgenda = {
  id: string; slug: string; title: string; active: boolean; timezone: string;
  duration_minutes: number; capacity: number; min_notice_hours: number; max_days_ahead: number;
  weekly_hours: WeeklyHours; off_dates: string[]; meeting_link: string;
};
export type AdmonSlot = { startIso: string; endIso: string };
export type AdmonBookingStatus = "scheduled" | "canceled" | "attended" | "no_show";
export const BOOKING_STATUS_LABELS: Record<AdmonBookingStatus, string> = {
  scheduled: "Agendada", canceled: "Cancelada", attended: "Asistió", no_show: "No show",
};
export const MESSAGE_LABELS: Record<string, string> = {
  confirmation: "Confirmación", followup_1: "Seguimiento 1 (4 horas antes)", followup_2: "Seguimiento 2 (10 minutos antes)", whatsapp_reminder: "WhatsApp",
};
export const WEEKDAYS_ES = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"] as const;
export const PHONE_PREFIXES = [
  { code: "503", label: "El Salvador (+503)" }, { code: "502", label: "Guatemala (+502)" },
  { code: "505", label: "Nicaragua (+505)" }, { code: "504", label: "Honduras (+504)" },
  { code: "506", label: "Costa Rica (+506)" }, { code: "52", label: "México (+52)" }, { code: "1", label: "EE. UU. (+1)" },
] as const;

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
export function validAgendaHours(hours: WeeklyHours) {
  return Object.entries(hours).every(([day, ranges]) => /^[0-6]$/.test(day) && ranges.length <= 4
    && ranges.every(([a, b]) => HM.test(a) && HM.test(b) && a < b));
}

/** Free times: open weekday blocks, minus OFF dates, minus full slots, inside the notice/advance window. */
export function admonSlots(a: AdmonAgenda, booked: Record<string, number>, now: number): AdmonSlot[] {
  if (!a.active) return [];
  const earliest = now + a.min_notice_hours * 3600000;
  const latest = now + a.max_days_ahead * 86400000;
  const off = new Set(a.off_dates);
  const slots: AdmonSlot[] = [];
  const seen = new Set<string>();
  for (let offset = 0; offset <= a.max_days_ahead + 1; offset += 1) {
    const anchor = now + offset * 86400000;
    const dateKey = zonedDateKey(a.timezone, anchor);
    if (seen.has(dateKey) || off.has(dateKey)) continue;
    seen.add(dateKey);
    const [y, m, d] = dateKey.split("-").map(Number);
    if (y === undefined || m === undefined || d === undefined) continue;
    for (const [from, to] of a.weekly_hours[String(zonedWeekday(a.timezone, anchor))] ?? []) {
      const [fh, fm] = parseHm(from), [th, tm] = parseHm(to);
      const end = zonedToUtcMs(a.timezone, y, m, d, th, tm);
      for (let t = zonedToUtcMs(a.timezone, y, m, d, fh, fm); t + a.duration_minutes * 60000 <= end; t += a.duration_minutes * 60000) {
        if (t < earliest || t > latest) continue;
        const iso = new Date(t).toISOString();
        if ((booked[iso] ?? 0) >= a.capacity) continue;
        slots.push({ startIso: iso, endIso: new Date(t + a.duration_minutes * 60000).toISOString() });
      }
    }
  }
  return slots.sort((x, y) => x.startIso.localeCompare(y.startIso));
}

export const bookingInput = z.object({
  slug: z.string().regex(/^[a-z0-9-]{3,60}$/),
  startIso: z.string().datetime(),
  fullName: z.string().trim().min(5, "Escribe tu nombre completo").max(160),
  email: z.string().trim().toLowerCase().email("Correo inválido").max(255),
  prefix: z.enum(PHONE_PREFIXES.map((p) => p.code) as [string, ...string[]]),
  phone: z.string().transform((v) => v.replace(/\D/g, "")).refine((v) => v.length >= 7 && v.length <= 11, "Número de WhatsApp inválido"),
});

export const agendaSettingsInput = z.object({
  id: z.string().uuid(), active: z.boolean(),
  duration_minutes: z.number().int().refine((v) => [15, 20, 30, 45, 60].includes(v)),
  capacity: z.number().int().min(1).max(20), min_notice_hours: z.number().int().min(0).max(72), max_days_ahead: z.number().int().min(1).max(30),
  weekly_hours: z.record(z.string(), z.array(z.tuple([z.string(), z.string()]))).refine(validAgendaHours, "Revisa las horas: cada bloque debe terminar después de empezar."),
  off_dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(200),
  meeting_link: z.string().trim().max(500).refine((v) => !v || /^https:\/\/\S+$/.test(v), "El enlace debe empezar con https://"),
});

export function formatAgendaTime(iso: string, timeZone: string) {
  const text = new Intl.DateTimeFormat("es", { timeZone, weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
  return `${text} (hora de Centroamérica)`;
}
export const formatAgendaHour = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("es", { timeZone, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
type MessageData = { fullName: string; title: string; when: string; meetingLink: string };
const linkLine = (link: string) => link
  ? `<p><strong>Enlace de Zoom:</strong> <a href="${esc(link)}">${esc(link)}</a></p>`
  : "<p>Te enviaremos el enlace de la reunión antes de tu entrevista.</p>";

/** Candidate emails: confirmation at booking, follow-ups four hours and ten minutes before. The first two carry the pre-interview test. */
export function admonEmail(kind: "confirmation" | "followup_1" | "followup_2", d: MessageData) {
  const first = esc(d.fullName.split(" ")[0] ?? d.fullName);
  const detail = `<p><strong>Puesto:</strong> ${esc(d.title)}<br/><strong>Fecha y hora:</strong> ${esc(d.when)}</p>${linkLine(d.meetingLink)}`;
  const tips = "<p>Conéctate 5 minutos antes, desde un lugar tranquilo, con buena conexión a internet y cámara encendida.</p>";
  const sign = "<p>Si no puedes asistir, responde a este correo para reagendar.</p><p>Equipo de Reclutamiento E4CC</p>";
  const testLink = `<a href="${ADMON_TEST_URL}">${ADMON_TEST_URL}</a>`;
  const test = `<p><strong>Antes de tu entrevista debes completar esta prueba:</strong> ${testLink}. Es un requisito para tu entrevista, así que te recomendamos hacerla con tiempo.</p>`;
  const testReminder = `<p><strong>Si aún no completaste la prueba, hazla antes de tu entrevista:</strong> ${testLink}</p>`;
  if (kind === "confirmation") return { subject: "Tu entrevista con E4CC está confirmada", html: `<p>Hola ${first},</p><p>Tu entrevista quedó agendada. ¡Gracias por tu interés en E4CC!</p>${detail}${test}${tips}${sign}` };
  if (kind === "followup_1") return { subject: "Recordatorio: tu entrevista con E4CC es hoy", html: `<p>Hola ${first},</p><p>Te recordamos que tu entrevista con E4CC es hoy, en unas horas.</p>${detail}${testReminder}${tips}${sign}` };
  return { subject: "Tu entrevista con E4CC empieza en 10 minutos", html: `<p>Hola ${first},</p><p>Tu entrevista con E4CC empieza en 10 minutos. ¡Te esperamos!</p>${detail}${sign}` };
}

export function whatsappReminderText(d: MessageData) {
  return `Hola ${d.fullName.split(" ")[0] ?? d.fullName}, te saludamos de E4CC. Te recordamos tu entrevista para ${d.title}: ${d.when}.${d.meetingLink ? ` Enlace de Zoom: ${d.meetingLink}` : ""} Por favor confirma tu asistencia respondiendo este mensaje.`;
}
export const whatsappLink = (phone: string, text: string) => `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
