import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { phoneKey, referralMatch, referralProgress, type ReferralNote, type ReferralProgress } from "./referrals";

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
      subject: `Actualización de tu referido ${r.referred_name} — E4CC`,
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
