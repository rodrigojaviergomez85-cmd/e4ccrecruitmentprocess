/** Server-only: sends the internal "passed to Training" notice once per person and candidate. */
import { admonNoticePlace, buildTrainingNoticeEmail, noticeSchedule, singleNoticeEnvelope, trainingNoticeKey, trainingNoticeRecipients, type NoticeRecipients, type NoticeScope } from "./training-notice";

export type TrainingNoticeResult = { status: "accepted" | "partial" | "failed" | "blocked" | "skipped"; requested: number; detail: string };

/** One email with everyone copied once the relay maps copies; until then one email per person. Each person's row is claimed before sending, and only a failed one is retried. */
export async function deliverTrainingNotice(opts: { scope: NoticeScope; subjectId: string; recipients: NoticeRecipients; message: { subject: string; html: string }; candidateName: string; actorId: string | null }): Promise<TrainingNoticeResult> {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { sendEmail, emailConfigured, singleEmailWithCopiesReady } = await import("./notify.server");
  if (!emailConfigured()) return { status: "skipped", requested: 0, detail: "El servicio de correo no está configurado." };
  const people = [...opts.recipients.to.map((email) => ({ email, role: "to" })), ...opts.recipients.cc.map((email) => ({ email, role: "cc" }))];
  if (!people.length) return { status: "skipped", requested: 0, detail: "No hay destinatarios para el aviso de Training." };
  let accepted = 0, failed = 0;
  const claimed: { email: string; role: string; key: string }[] = [];
  for (const p of people) {
    const key = trainingNoticeKey(opts.scope, opts.subjectId, p.email);
    const payload = { scope: opts.scope, subject_id: opts.subjectId, dedupe_key: key, to_email: p.email, recipient_role: p.role, subject: opts.message.subject, body: opts.message.html, requested_by: opts.actorId, status: "requesting" };
    const { error: claimError } = await db.from("training_notices").insert(payload);
    if (claimError) {
      if (claimError.code !== "23505") { failed += 1; continue; }
      const { data: retry } = await db.from("training_notices").update({ ...payload, requested_at: new Date().toISOString() }).eq("dedupe_key", key).eq("status", "failed").select("id").maybeSingle();
      if (!retry) continue;
    }
    claimed.push({ ...p, key });
  }
  const single = singleEmailWithCopiesReady();
  const batches = single ? (claimed.length ? [claimed] : []) : claimed.map((p) => [p]);
  for (const batch of batches) {
    const envelope = singleNoticeEnvelope(batch);
    const delivery = await sendEmail({ to: single ? envelope.to : batch[0]!.email, ...(single ? { cc: envelope.cc } : {}), subject: opts.message.subject, html: opts.message.html, candidateName: opts.candidateName, result: "training_notice" });
    // Provider acceptance is not proof of delivery; an unanswered request stays "requesting" so it is not sent twice.
    const status = delivery.ok ? "accepted" : delivery.httpStatus ? "failed" : "requesting";
    await db.from("training_notices").update({ status, http_status: delivery.httpStatus ?? null }).in("dedupe_key", batch.map((p) => p.key));
    if (delivery.ok) accepted += batch.length; else failed += batch.length;
  }
  if (!accepted && !failed) return { status: "blocked", requested: 0, detail: "El aviso de Training ya se había enviado." };
  if (!failed) return { status: "accepted", requested: accepted, detail: `Aviso de Training solicitado ${single ? "en un solo correo " : ""}para ${accepted} ${accepted === 1 ? "persona" : "personas"}.` };
  return { status: accepted ? "partial" : "failed", requested: accepted, detail: `El aviso de Training no se pudo solicitar para ${failed} ${failed === 1 ? "persona" : "personas"}.` };
}

async function generalistaEmails(): Promise<string[]> {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { data: roles, error } = await db.from("user_roles").select("user_id").eq("role", "generalista");
  if (error) throw new Error("No se pudo leer a las Generalistas.");
  const ids = (roles ?? []).map((r) => r.user_id);
  if (!ids.length) return [];
  const { data: staff, error: staffError } = await db.from("staff_profiles").select("email, active").in("user_id", ids);
  if (staffError) throw new Error("No se pudo leer a las Generalistas.");
  return (staff ?? []).filter((s) => s.active !== false && s.email).map((s) => s.email as string);
}

/** Loads the saved record (never the form) so the notice always matches what was approved. */
export async function requestTrainingNotice(opts: { scope: NoticeScope; subjectId: string; actorId: string | null; actorEmail: string | null }): Promise<TrainingNoticeResult> {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const generalistas = await generalistaEmails();
  let recipients: NoticeRecipients;
  let message: { subject: string; html: string };
  let name: string;
  if (opts.scope === "admon") {
    const { data: c, error } = await db.from("admon_candidates").select("id, full_name, position, country, branch, stage, technical_decision, operations, operations_interviewer").eq("id", opts.subjectId).single();
    if (error || !c) throw new Error("Candidato no encontrado.");
    if (c.stage !== "hired" || c.technical_decision !== "Pasa") return { status: "skipped", requested: 0, detail: "El candidato aún no aprueba el tercer filtro." };
    const { data: opsStaff } = c.operations_interviewer ? await db.from("staff_profiles").select("email, active").eq("user_id", c.operations_interviewer).maybeSingle() : { data: null };
    const opsEmail = opsStaff?.active === false ? null : (opsStaff?.email ?? null);
    const { canonicalAdmonPosition, operationsHiringDetails } = await import("./admon");
    const place = admonNoticePlace({ country: c.country, branch: c.branch, interviewerEmail: opsEmail });
    name = c.full_name;
    recipients = trainingNoticeRecipients({ scope: "admon", country: c.country, branch: c.branch, generalistas, managerEmail: opsEmail });
    message = buildTrainingNoticeEmail({ scope: "admon", fullName: c.full_name, position: canonicalAdmonPosition(c.position), lob: place.lob, country: place.country, branch: c.branch, ...operationsHiringDetails(c.operations), recipients });
  } else {
    const { data: app, error } = await db.from("applications").select("id, full_name, country, status, assigned_manager_id").eq("id", opts.subjectId).single();
    if (error || !app) throw new Error("Candidate not found.");
    const { data: ev } = await db.from("manager_evaluations").select("evidence, manager_id, decided_by").eq("application_id", app.id).eq("final_decision", "Approved for Training").not("submitted_at", "is", null).order("decided_at", { ascending: false }).limit(1).maybeSingle();
    if (!ev || app.status !== "Approved for Training") return { status: "skipped", requested: 0, detail: "The candidate is not approved for Training." };
    const { TRAINING_KEYS, AGREEMENT_KEYS, confirmedModality } = await import("./manager-scorecard");
    const { ONLINE_FIXED } = await import("./agreements/constants");
    const evidence = (ev.evidence as Record<string, string> | null) ?? {};
    const t = (k: string) => (evidence[k] ?? "").trim();
    const online = confirmedModality(evidence) === "online";
    // The Country Manager copied is the one assigned to the candidate's second filter.
    const managerId = app.assigned_manager_id ?? ev.manager_id ?? ev.decided_by;
    const { data: manager } = managerId ? await db.from("staff_profiles").select("email, active").eq("user_id", managerId).maybeSingle() : { data: null };
    name = app.full_name;
    recipients = trainingNoticeRecipients({ scope: "coach", country: app.country, generalistas, managerEmail: manager?.active === false ? null : manager?.email });
    message = buildTrainingNoticeEmail({
      scope: "coach", fullName: app.full_name, country: app.country ?? "", branch: online ? "Online" : t(TRAINING_KEYS.branch),
      startDate: t(TRAINING_KEYS.startDate), schedule: noticeSchedule(online, t(TRAINING_KEYS.schedule), ONLINE_FIXED.training),
      modality: online ? "Online" : "Onsite", lob: t(AGREEMENT_KEYS.lob), recipients,
    });
  }
  const result = await deliverTrainingNotice({ scope: opts.scope, subjectId: opts.subjectId, recipients, message, candidateName: name, actorId: opts.actorId });
  if (result.status !== "blocked" && result.status !== "skipped") {
    const { writeAudit } = await import("./audit.server");
    await writeAudit(db as never, { actorId: opts.actorId, actorEmail: opts.actorEmail, action: "training_notice.requested", entityType: opts.scope === "admon" ? "admon_candidate" : "application", entityId: opts.subjectId, ...(opts.scope === "coach" ? { applicationId: opts.subjectId } : {}), newValue: { status: result.status, to: recipients.to, cc: recipients.cc } });
  }
  return result;
}
