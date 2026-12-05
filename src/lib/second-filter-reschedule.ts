/** Coaches second filter (Manager final interview): staff reschedule rules and the candidate update email. Pure, shared by server and tests. */
import { finalInterviewBlock } from "./candidate-emails";
import { readFinalFilter, type FinalFilterDetails } from "./evaluations";

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);

/** A staff reschedule wins over the earlier booking or manual date, unless the candidate booked again after it. */
export function secondFilterAgendaAt(o: {
  rescheduledAt: string | null | undefined;
  rescheduledSetAt: string | null | undefined;
  appointment: { starts_at: string; created_at: string } | null;
  manualAt: string | null;
}): string | null {
  const bookedLater = Boolean(o.appointment && o.rescheduledSetAt && new Date(o.appointment.created_at).getTime() > new Date(o.rescheduledSetAt).getTime());
  if (o.rescheduledAt && !bookedLater) return o.rescheduledAt;
  return o.appointment?.starts_at ?? o.manualAt;
}

/** A reschedule needs a new time that is in the future and differs from the current one. */
export function rescheduleProblem(newIso: string | null, currentIso: string | null | undefined, nowMs: number): string | null {
  if (!newIso) return "Enter the new date and time.";
  if (new Date(newIso).getTime() <= nowMs) return "The new date and time must be in the future.";
  if (currentIso && new Date(currentIso).getTime() === new Date(newIso).getTime()) return "Choose a date or time different from the current one.";
  return null;
}

/** Keeps the interviewer, format and link Recruitment captured; only the date, time and time zone change. */
export function rescheduledFinalFilterDetails(
  result: Record<string, unknown> | undefined,
  o: { date: string; time: string; timezone: string; managerName: string; fallbackLink: string },
): FinalFilterDetails {
  const r = { ...(result ?? {}) };
  const has = (k: string) => String(r[k] ?? "").trim() !== "";
  const hadLink = has("ff_link") || has("ff_place") || has("ff_branch") || has("ff_address") || Boolean(o.fallbackLink);
  const merged: Record<string, unknown> = { ...r, ff_known: "yes", ff_date: o.date, ff_time: o.time, ff_timezone: o.timezone };
  if (!has("ff_interviewer")) merged["ff_interviewer"] = o.managerName || "E4CC Country Manager";
  if (!has("ff_mode") && !has("ff_place")) merged["ff_mode"] = has("ff_branch") || has("ff_address") ? "onsite" : "video";
  if (merged["ff_mode"] === "video" && !has("ff_link") && !has("ff_place")) merged["ff_link"] = o.fallbackLink || "https://pending.invalid";
  const read = readFinalFilter(merged);
  if (read.state !== "complete") throw new Error("Enter the new date and time.");
  return hadLink ? read.details : { ...read.details, link: null };
}

/** Candidate-facing update: never includes scores, red flags or internal comments. */
export function buildFinalFilterRescheduledEmail(o: { fullName: string; details: FinalFilterDetails }) {
  const name = o.fullName.trim().split(/\s+/)[0] || o.fullName.trim();
  const d = o.details;
  const block = d.link || d.location
    ? finalInterviewBlock(d)
    : `
      <p style="margin:0 0 8px"><strong>Your new final interview details:</strong></p>
      <ul style="margin:0 0 12px;padding-left:18px">
        <li><strong>Date:</strong> ${escapeHtml(d.date)}</li>
        <li><strong>Time:</strong> ${escapeHtml(d.time)}</li>
        <li><strong>Interviewer:</strong> ${escapeHtml(d.interviewer)}</li>
      </ul>
      <p style="margin:0 0 12px">Our Recruitment Team will share the meeting details with you before the interview.</p>`;
  return {
    subject: "Your E4CC final interview has been rescheduled",
    html: `
    <div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1f2937;line-height:1.55">
      <p style="margin:0 0 12px">Dear ${escapeHtml(name)},</p>
      <p style="margin:0 0 12px">Your final interview with E4CC <strong>has been rescheduled</strong>. Please take note of the new date and time below; the previous appointment no longer applies.</p>${block}
      <p style="margin:0 0 12px">If you are unable to attend at this new time, please reply to this email as soon as possible.</p>
      <p style="margin:0">Best regards,<br/>E4CC Recruitment Team</p>
    </div>`,
  };
}
