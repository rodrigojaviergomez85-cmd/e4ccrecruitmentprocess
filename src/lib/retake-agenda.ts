/**
 * Coaches retake agenda: every retake has a date and a time (Central America
 * time) and at most RETAKE_HOUR_CAP retakes share the same clock hour.
 * Pure rules shared by the evaluation form, the agenda and the server.
 */
export const RETAKE_HOUR_CAP = 2;
export const RETAKE_TZ_LABEL = "Central America time";
export const RETAKE_ZOOM = "https://zoom.us/j/97824770369";

const pad = (n: number) => String(n).padStart(2, "0");

/** Half-hour choices from 7:00 AM to 9:30 PM. */
export const RETAKE_TIME_OPTIONS: string[] = Array.from({ length: 30 }, (_, i) => `${pad(7 + Math.floor(i / 2))}:${i % 2 ? "30" : "00"}`);

/** Normalizes "9:30", "09:30" or "09:30:00" to "09:30"; null when it is not a time. */
export function normalizeRetakeTime(value: string | null | undefined): string | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec((value ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${pad(h)}:${pad(min)}`;
}

export function isRetakeDate(value: string | null | undefined): value is string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value ?? "");
}

/** "14:30" → "2:30 PM". */
export function formatRetakeTime(value: string | null | undefined): string {
  const t = normalizeRetakeTime(value);
  if (!t) return "";
  const h = Number(t.slice(0, 2));
  return `${h % 12 || 12}:${t.slice(3)} ${h < 12 ? "AM" : "PM"}`;
}

/** "2026-12-08" → "Tuesday, December 8, 2026". */
export function formatRetakeDay(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return date;
  return new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!)).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/** "Tuesday, December 8, 2026 at 10:00 AM (Central America time)". */
export function formatRetakeSlot(date: string, time: string): string {
  return `${formatRetakeDay(date)} at ${formatRetakeTime(time)} (${RETAKE_TZ_LABEL})`;
}

/** Today's date in Central America (UTC-6, no daylight saving). */
export function centralAmericaToday(nowMs: number): string {
  return new Date(nowMs - 6 * 3600000).toISOString().slice(0, 10);
}

/** Hour bucket shared by every retake in the same clock hour of a day. */
export function retakeHourKey(date: string, time: string): string {
  return `${date}T${(normalizeRetakeTime(time) ?? "").slice(0, 2)}`;
}

export type RetakeSlot = { id: string; date: string | null; time: string | null };
export type RetakeLoad = Record<string, number>;

/** How many pending retakes sit in each day+hour; `excludeId` leaves out the one being moved. */
export function retakeLoad(rows: RetakeSlot[], excludeId?: string | null): RetakeLoad {
  const load: RetakeLoad = {};
  for (const r of rows) {
    if (r.id === excludeId || !r.date || !normalizeRetakeTime(r.time)) continue;
    const key = retakeHourKey(r.date, r.time!);
    load[key] = (load[key] ?? 0) + 1;
  }
  return load;
}

export function retakeHourCount(load: RetakeLoad, date: string, time: string): number {
  return load[retakeHourKey(date, time)] ?? 0;
}

/** Why a retake cannot take this date and time, or null when the hour still has room. */
export function retakeSlotProblem(input: { date: string | null | undefined; time: string | null | undefined; load: RetakeLoad }): string | null {
  if (!isRetakeDate(input.date)) return "Choose the retake date.";
  const time = normalizeRetakeTime(input.time);
  if (!time) return "Choose the retake time.";
  if (retakeHourCount(input.load, input.date, time) >= RETAKE_HOUR_CAP) {
    const hour = formatRetakeTime(`${time.slice(0, 2)}:00`);
    return `The ${hour} hour on ${formatRetakeDay(input.date)} already has ${RETAKE_HOUR_CAP} retakes. Choose another hour.`;
  }
  return null;
}

export type RetakeAgendaRow = RetakeSlot & { fullName: string };

/** Agenda by day and hour, earliest first, plus the retakes that still need a time. */
export function groupRetakeAgenda<T extends RetakeAgendaRow>(rows: T[]) {
  const timed = rows
    .filter((r): r is T & { date: string; time: string } => Boolean(r.date && normalizeRetakeTime(r.time)))
    .sort((a, b) => `${a.date}T${normalizeRetakeTime(a.time)}`.localeCompare(`${b.date}T${normalizeRetakeTime(b.time)}`) || a.fullName.localeCompare(b.fullName));
  const days: Array<{ date: string; hours: Array<{ hour: string; items: Array<T & { date: string; time: string }> }> }> = [];
  for (const r of timed) {
    let day = days[days.length - 1];
    if (!day || day.date !== r.date) {
      day = { date: r.date, hours: [] };
      days.push(day);
    }
    const hour = `${normalizeRetakeTime(r.time)!.slice(0, 2)}:00`;
    let slot = day.hours[day.hours.length - 1];
    if (!slot || slot.hour !== hour) {
      slot = { hour, items: [] };
      day.hours.push(slot);
    }
    slot.items.push(r);
  }
  const noTime = rows
    .filter((r) => !(r.date && normalizeRetakeTime(r.time)))
    .sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999") || a.fullName.localeCompare(b.fullName));
  return { days, noTime };
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Candidate email sent when staff set or move the retake time from the agenda. */
export function buildRetakeTimeEmail(input: { fullName: string; date: string; time: string; previous?: { date: string; time: string } | null }) {
  const name = input.fullName.trim().split(/\s+/)[0] || input.fullName.trim();
  const when = formatRetakeSlot(input.date, input.time);
  const moved = input.previous ? formatRetakeSlot(input.previous.date, input.previous.time) : null;
  const subject = moved ? "E4CC — Your retake interview has a new time" : "E4CC — Your retake interview date and time";
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1f2937;line-height:1.55">
      <p style="margin:0 0 12px">Dear ${escapeHtml(name)},</p>
      <p style="margin:0 0 12px">${moved ? "Your retake interview with English4CallCenters (E4CC) has been rescheduled." : "Your retake interview with English4CallCenters (E4CC) is confirmed."}</p>
      <p style="margin:0 0 8px"><strong>Date and time:</strong> ${escapeHtml(when)}</p>
      ${moved ? `<p style="margin:0 0 8px">The previous time (${escapeHtml(moved)}) no longer applies.</p>` : ""}
      <p style="margin:0 0 12px"><strong>Zoom Link:</strong> <a href="${RETAKE_ZOOM}" style="color:#0f766e">${RETAKE_ZOOM}</a></p>
      <p style="margin:0 0 12px">Please join five minutes early. If you cannot attend at this time, reply to this email so we can find another one.</p>
      <p style="margin:0">Best regards,<br/>Recruitment Team<br/>E4CC</p>
    </div>`;
  return { subject, html };
}
