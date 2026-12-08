import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { agendaInvitePlan, phoneKey, referralMatch, referralProgress, stageEmailSubject, type AgendaInvitePlan, type ReferralNote, type ReferralProgress } from "./referrals";
import { CALL_BOOKING_PATH } from "./call-booking";

/**
 * Referrals that point at this candidate: linked by staff, or matching by phone or full name.
 * Read-only on purpose: it never links the referral, so bonus rows keep their identity.
 */
export async function referralNotesFor(
  db: SupabaseClient<Database>,
  candidate: { applicationId: string; name: string | null; phones: Array<string | null | undefined> },
): Promise<ReferralNote[]> {
  const { data, error } = await db
    .from("referrals")
    .select("id, application_id, referred_name, referred_phone, submitted_at, created_at, referrers(full_name, phone, employee_id)")
    .order("created_at", { ascending: true })
    .limit(5000);
  if (error) {
    console.error("referral_notes_failed", { message: error.message });
    return [];
  }
  const notes: ReferralNote[] = [];
  for (const r of data ?? []) {
    const match = r.application_id === candidate.applicationId
      ? "linked"
      : referralMatch({ name: candidate.name, phones: candidate.phones }, { referredName: r.referred_name, referredPhone: r.referred_phone });
    if (!match) continue;
    const ref = r.referrers as { full_name: string; phone: string; employee_id: string } | null;
    notes.push({
      id: r.id,
      match,
      referredName: r.referred_name,
      referrerName: ref?.full_name ?? "",
      referrerPhone: ref?.phone ?? "",
      employeeId: ref?.employee_id ?? "",
      submittedAt: r.submitted_at ?? r.created_at,
    });
  }
  return notes;
}

// ---------------- Referral process and coach updates ----------------

type Db = SupabaseClient<Database>;
type ProgressRow = { id: string; application_id: string | null; referred_phone: string; call_result: string };
export type ReferralProgressInfo = {
  progress: ReferralProgress;
  applicationId: string | null;
  applicationName: string | null;
  /** How the candidate file was found: linked by staff, or the same phone number. */
  matchedBy: "linked" | "phone" | null;
};

/**
 * Where each referral stands. The candidate file is the one staff linked, otherwise the newest
 * active file with the same phone (last 8 digits). Read-only: it never sets `application_id`.
 */
export async function referralProgressFor(db: Db, rows: ProgressRow[]): Promise<Map<string, ReferralProgressInfo>> {
  const keys = [...new Set(rows.filter((r) => !r.application_id).map((r) => phoneKey(r.referred_phone)).filter(Boolean))];
  type App = { id: string; full_name: string; phone_e164: string | null; status: string; created_at: string };
  const byPhone = new Map<string, App>();
  for (let i = 0; i < keys.length; i += 40) {
    const { data } = await db
      .from("applications")
      .select("id, full_name, phone_e164, status, created_at")
      .is("archived_at", null)
      .or(keys.slice(i, i + 40).map((k) => `phone_e164.ilike.%${k}`).join(","))
      .order("created_at", { ascending: true })
      .limit(2000);
    for (const a of data ?? []) {
      const k = phoneKey(a.phone_e164);
      const prev = byPhone.get(k);
      // Newest file wins, but a file that already moved beats an untouched one.
      if (!prev || a.status !== "new" || prev.status === "new") byPhone.set(k, a);
    }
  }
  const linkedIds = rows.flatMap((r) => (r.application_id ? [r.application_id] : []));
  const names = new Map<string, string>([...byPhone.values()].map((a) => [a.id, a.full_name]));
  const ids = [...new Set([...linkedIds, ...names.keys()])];
  const st = new Map<string, { status: string; appointment: boolean; training: string | null }>();
  if (ids.length) {
    const [{ data: apps }, { data: appts }, { data: roster }] = await Promise.all([
      db.from("applications").select("id, full_name, status").in("id", ids),
      db.from("appointments").select("application_id, status").in("application_id", ids).in("status", ["Scheduled", "Confirmed"]),
      db.from("training_roster").select("application_id, status, certification").in("application_id", ids),
    ]);
    for (const a of apps ?? []) { st.set(a.id, { status: a.status, appointment: false, training: null }); names.set(a.id, a.full_name); }
    for (const a of appts ?? []) { const m = st.get(a.application_id); if (m) m.appointment = true; }
    for (const r of roster ?? []) {
      const m = r.application_id ? st.get(r.application_id) : undefined;
      if (m) m.training = r.certification && r.certification !== "PENDIENTE" ? r.certification : r.status;
    }
  }
  const out = new Map<string, ReferralProgressInfo>();
  for (const r of rows) {
    const appId = r.application_id ?? byPhone.get(phoneKey(r.referred_phone))?.id ?? null;
    const s = appId ? st.get(appId) : undefined;
    out.set(r.id, {
      progress: referralProgress({ callResult: r.call_result, appStatus: s?.status, hasActiveAppointment: s?.appointment, trainingStatus: s?.training }),
      applicationId: appId,
      applicationName: appId ? (names.get(appId) ?? null) : null,
      matchedBy: !appId ? null : r.application_id ? "linked" : "phone",
    });
  }
  return out;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const MARK: Record<ReferralProgress["steps"][number]["state"], string> = { passed: "✅", failed: "✖️", current: "🟠", pending: "⚪" };

function stageEmailHtml(coach: string, referred: string, progress: ReferralProgress, url: string) {
  const rows = progress.steps
    .map((s) => `<tr><td style="padding:6px 10px 6px 0">${MARK[s.state]}</td><td style="padding:6px 16px 6px 0"><strong>${esc(s.label)}</strong></td><td style="padding:6px 0;color:${s.state === "pending" ? "#888" : "#111"}">${esc(s.text)}</td></tr>`)
    .join("");
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#111">
  <p>Hola ${esc(coach)},</p>
  <p>Tenemos una actualización de tu referido <strong>${esc(referred)}</strong>:</p>
  <p style="font-size:17px"><strong>${esc(progress.headline)}</strong></p>
  <table style="border-collapse:collapse;font-size:14px">${rows}</table>
  <p>Puedes ver el proceso completo de tus referidos aquí:<br/><a href="${url}">${url}</a></p>
  <p>¡Gracias por recomendar talento a E4CC!</p>
  <p>E4CC Recruitment Team</p></div>`;
}

/**
 * Emails each coach once whenever their referral reaches a new stage. A referral that was never
 * tracked (`notified_stage` NULL) takes its current stage as a silent baseline. The stage is claimed
 * before sending and released if the send fails, so overlapping runs never email twice.
 */
export async function notifyReferralStages(db: Db, opts: { referralId?: string } = {}) {
  let q = db.from("referrals").select("id, application_id, referred_name, referred_phone, call_result, notified_stage, referrers(full_name, email)").limit(2000);
  if (opts.referralId) q = q.eq("id", opts.referralId);
  else await linkReferralsByEmail(db);
  const { data, error } = await q;
  if (error) { console.error("referral_stage_read_failed", { message: error.message }); return { sent: 0, failed: 0 }; }
  const info = await referralProgressFor(db, data ?? []);
  let sent = 0, failed = 0;
  for (const r of data ?? []) {
    const p = info.get(r.id)?.progress;
    if (!p) continue;
    if (r.notified_stage === null) { await db.from("referrals").update({ notified_stage: p.stageKey }).eq("id", r.id).is("notified_stage", null); continue; }
    if (p.stageKey === r.notified_stage || !p.notify) continue;
    const { data: claimed } = await db.from("referrals").update({ notified_stage: p.stageKey }).eq("id", r.id).eq("notified_stage", r.notified_stage).select("id");
    if (!claimed?.length) continue;
    const ref = r.referrers as { full_name: string; email: string | null } | null;
    if (!ref?.email) continue;
    const { sendEmail, baseUrl } = await import("./notify.server");
    const res = await sendEmail({
      to: ref.email,
      subject: stageEmailSubject(r.referred_name, p.headline),
      html: stageEmailHtml(ref.full_name.split(/\s+/)[0] ?? "", r.referred_name, p, `${baseUrl()}/mis-referidos`),
      candidateName: ref.full_name,
      result: "referral_update",
    });
    if (res.ok) { sent += 1; await db.from("referrals").update({ notified_at: new Date().toISOString() }).eq("id", r.id); }
    else {
      failed += 1;
      console.error("referral_stage_email_failed", { referralId: r.id, detail: res.detail });
      await db.from("referrals").update({ notified_stage: r.notified_stage }).eq("id", r.id).eq("notified_stage", p.stageKey);
    }
  }
  return { sent, failed };
}

/** Links unlinked referrals to an existing candidate file by the exact email staff saved. */
export async function linkReferralsByEmail(db: Db) {
  const { data: rows } = await db.from("referrals").select("id, referred_email").is("application_id", null).not("referred_email", "is", null).limit(500);
  for (const r of rows ?? []) {
    const { data: app } = await db.from("applications").select("id").ilike("email", r.referred_email!).is("archived_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (app) await db.from("referrals").update({ application_id: app.id }).eq("id", r.id);
  }
}

function agendaInviteHtml(name: string, url: string, email: string) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#111">
  <p>Hi ${esc(name)},</p>
  <p>Thank you for speaking with the E4CC Recruitment Team! The next step is your interview with Recruitment.</p>
  <p><strong>Pick the date and time that works best for you here:</strong><br/><a href="${url}">${url}</a></p>
  <p>Please book with this same email address (${esc(email)}). You will receive a confirmation with the meeting details and reminders before your interview.</p>
  <p>E4CC Recruitment Team</p></div>`;
}

/**
 * Sends the referred person the Coaches booking link after staff save their email. The email is
 * claimed on the referral before sending and released on failure, so each address is invited once.
 */
export async function sendReferralAgendaInvite(db: Db, referralId: string, email: string): Promise<AgendaInvitePlan | "failed"> {
  const { data: row } = await db.from("referrals").select("id, application_id, referred_name, referred_phone, call_result, agenda_invite_email, agenda_invite_sent_at").eq("id", referralId).maybeSingle();
  if (!row) return "failed";
  const progress = (await referralProgressFor(db, [row])).get(row.id)?.progress;
  const plan = agendaInvitePlan({ email, invitedEmail: row.agenda_invite_email, callResult: row.call_result, recruitment: progress?.steps.find((s) => s.key === "recruitment") });
  if (plan !== "send") return plan;
  const claim = db.from("referrals").update({ agenda_invite_email: email, agenda_invite_sent_at: new Date().toISOString() }).eq("id", row.id);
  const { data: claimed } = await (row.agenda_invite_email === null ? claim.is("agenda_invite_email", null) : claim.eq("agenda_invite_email", row.agenda_invite_email)).select("id");
  if (!claimed?.length) return "already_sent";
  const { sendEmail, baseUrl } = await import("./notify.server");
  const res = await sendEmail({
    to: email,
    subject: "Schedule your interview with E4CC",
    html: agendaInviteHtml(row.referred_name.trim().split(/\s+/)[0] ?? "", `${baseUrl()}${CALL_BOOKING_PATH}`, email),
    candidateName: row.referred_name,
    result: "referral_agenda_invite",
  });
  if (res.ok) return "send";
  console.error("referral_agenda_invite_failed", { referralId, detail: res.detail });
  await db.from("referrals").update({ agenda_invite_email: row.agenda_invite_email, agenda_invite_sent_at: row.agenda_invite_sent_at }).eq("id", row.id).eq("agenda_invite_email", email);
  return "failed";
}
