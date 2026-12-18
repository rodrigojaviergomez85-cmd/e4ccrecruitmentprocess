/** Server-only: claims and requests the ADMON stage emails (second filter / thank-you) exactly once. */
import { scheduledThanksAction, buildNoShowEmail, buildRescheduledEmail, buildSecondFilterEmail, buildThanksEmail, buildThirdFilterEmail, buildThirdRescheduledEmail, stageEmailKey, secondFilterMeetingLink, secondFilterSlot, thirdFilterSlot, zoomLinkToSave, type AdmonStageEmailKind } from "./admon-stage-emails";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = { from: (table: string) => any };
export type StageEmailResult = { status: "accepted" | "requesting" | "failed" | "blocked" | "skipped" | "scheduled"; detail: string };

export async function requestAdmonStageEmail(db: AnyDb, opts: { candidateId: string; kind: AdmonStageEmailKind; actorId: string; actorEmail: string | null; previousIso?: string | null; /** Thank-you only: wait until this time; the scheduled sender delivers it. */ sendAfterIso?: string | null }): Promise<StageEmailResult> {
  const { data: c, error } = await db.from("admon_candidates")
    .select("id, full_name, email, position, stage, screening_decision, operations_interviewer, operations_scheduled_at, operations_zoom_link, operations_no_show_at, operations_decision, technical_interviewer, technical_scheduled_at, technical_no_show_at").eq("id", opts.candidateId).single();
  if (error || !c) throw new Error("Candidato no encontrado.");
  if (!c.email) return { status: "skipped", detail: "El candidato no tiene correo; agrégalo en Editar datos." };

  let message: { subject: string; html: string };
  let key: string;
  if (opts.kind === "thanks") {
    if (c.stage !== "rejected") throw new Error("El agradecimiento es solo para candidatos que no continúan.");
    message = buildThanksEmail({ fullName: c.full_name, position: c.position });
    key = stageEmailKey("thanks", c.id);
  } else if (opts.kind === "no_show" || opts.kind === "third_no_show") {
    const third = opts.kind === "third_no_show";
    const scheduledAt = third ? c.technical_scheduled_at : c.operations_scheduled_at;
    if (c.stage !== (third ? "technical" : "operations") || !(third ? c.technical_no_show_at : c.operations_no_show_at) || !scheduledAt) throw new Error("Primero marca que el candidato no se presentó.");
    const interviewerId = third ? c.technical_interviewer : c.operations_interviewer;
    const [{ data: who }, { data: agenda }] = await Promise.all([
      db.from("staff_profiles").select("full_name").eq("user_id", interviewerId).maybeSingle(),
      // The public ADMON agenda link lets the candidate pick a new interview; without an active agenda the email only asks for a reply.
      db.from("admon_agendas").select("slug").eq("active", true).order("created_at", { ascending: true }).limit(1).maybeSingle(),
    ]);
    const { baseUrl } = await import("./notify.server");
    message = buildNoShowEmail({ fullName: c.full_name, position: c.position, interviewer: who?.full_name ?? "", scheduledIso: scheduledAt, filter: third ? "third" : "second", bookingLink: agenda?.slug ? `${baseUrl()}/agendar/${agenda.slug}` : null });
    key = stageEmailKey(opts.kind, c.id, new Date(scheduledAt).toISOString());
  } else if (opts.kind === "third_filter" || opts.kind === "third_rescheduled") {
    if (c.stage !== "technical" || c.operations_decision !== "Pasa") throw new Error("El candidato debe estar aprobado para el tercer filtro.");
    if (!c.technical_scheduled_at) throw new Error("Indica la fecha y la hora del tercer filtro.");
    if (!c.technical_interviewer) throw new Error("Elige quién hará el tercer filtro.");
    if (new Date(c.technical_scheduled_at).getTime() < Date.now()) throw new Error("La fecha del tercer filtro ya pasó; corrígela antes de enviar el correo.");
    const { data: who } = await db.from("staff_profiles").select("full_name, admon_zoom_link").eq("user_id", c.technical_interviewer).maybeSingle();
    const details = { fullName: c.full_name, position: c.position, interviewer: who?.full_name ?? "", scheduledIso: c.technical_scheduled_at, meetingLink: who?.admon_zoom_link ?? "" };
    message = opts.kind === "third_rescheduled" ? buildThirdRescheduledEmail({ ...details, previousIso: opts.previousIso ?? null }) : buildThirdFilterEmail(details);
    key = stageEmailKey(opts.kind, c.id, thirdFilterSlot(new Date(c.technical_scheduled_at).toISOString(), c.technical_interviewer));
  } else {
    if (c.stage !== "operations" || c.screening_decision !== "Pasa") throw new Error("El candidato debe estar aprobado para el segundo filtro.");
    if (!c.operations_scheduled_at) throw new Error("Indica la fecha y la hora del segundo filtro.");
    if (new Date(c.operations_scheduled_at).getTime() < Date.now()) throw new Error("La fecha del segundo filtro ya pasó; corrígela antes de enviar el correo.");
    const { data: who } = await db.from("staff_profiles").select("full_name, admon_zoom_link").eq("user_id", c.operations_interviewer).maybeSingle();
    const details = { fullName: c.full_name, position: c.position, interviewer: who?.full_name ?? "", scheduledIso: c.operations_scheduled_at, meetingLink: secondFilterMeetingLink(c.operations_zoom_link, who?.admon_zoom_link) };
    message = opts.kind === "rescheduled" ? buildRescheduledEmail({ ...details, previousIso: opts.previousIso ?? null }) : buildSecondFilterEmail(details);
    key = stageEmailKey(opts.kind, c.id, secondFilterSlot(new Date(c.operations_scheduled_at).toISOString(), c.operations_zoom_link));
  }

  const { sendEmail, emailConfigured } = await import("./notify.server");
  if (!emailConfigured()) return { status: "skipped", detail: "El servicio de correo no está configurado." };
  const sendAfter = opts.kind === "thanks" ? opts.sendAfterIso ?? null : null;
  const payload = { candidate_id: c.id, kind: opts.kind, dedupe_key: key, to_email: c.email, subject: message.subject, body: message.html, requested_by: opts.actorId, status: sendAfter ? "scheduled" : "requesting", send_after: sendAfter };
  // The unique key claims the send before any external side effect.
  const { error: claimError } = await db.from("admon_stage_emails").insert(payload);
  if (claimError) {
    if (claimError.code !== "23505") throw new Error("No se pudo registrar el correo.");
    const { data: retry, error: retryError } = await db.from("admon_stage_emails").update({ ...payload, requested_at: new Date().toISOString() }).eq("dedupe_key", key).in("status", ["failed", "cancelled"]).select("id").maybeSingle();
    if (retryError) throw new Error("No se pudo registrar el correo.");
    if (!retry) return { status: "blocked", detail: "Este correo ya fue solicitado; no se enviará otra vez." };
  }
  const { writeAudit } = await import("./audit.server");
  if (sendAfter) {
    await writeAudit(db, { actorId: opts.actorId, actorEmail: opts.actorEmail, action: "admon.email.thanks_scheduled", entityType: "admon_candidate", entityId: c.id, newValue: { send_after: sendAfter, to: c.email } });
    return { status: "scheduled", detail: `El correo de agradecimiento saldrá en ${Math.max(1, Math.round((new Date(sendAfter).getTime() - Date.now()) / 60_000))} minutos; si reabres la entrevista antes, no se envía.` };
  }
  const delivery = await sendEmail({ to: c.email, ...message, candidateName: c.full_name, result: opts.kind === "thanks" ? "admon_thanks" : opts.kind === "no_show" ? "admon_no_show" : opts.kind === "third_no_show" ? "admon_third_filter_no_show" : opts.kind === "rescheduled" ? "admon_second_filter_rescheduled" : opts.kind === "third_filter" ? "admon_third_filter" : opts.kind === "third_rescheduled" ? "admon_third_filter_rescheduled" : "admon_second_filter" });
  // Provider acceptance is not proof of delivery.
  const status = delivery.ok ? "accepted" : delivery.httpStatus ? "failed" : "requesting";
  await db.from("admon_stage_emails").update({ status, http_status: delivery.httpStatus ?? null }).eq("dedupe_key", key);
  await writeAudit(db, { actorId: opts.actorId, actorEmail: opts.actorEmail, action: `admon.email.${opts.kind}`, entityType: "admon_candidate", entityId: c.id, newValue: { status, to: c.email } });
  return { status, detail: status === "accepted" ? "Correo solicitado; envío pendiente de confirmación." : status === "requesting" ? "Correo pendiente de revisión; no lo envíes otra vez." : "No se pudo solicitar el correo." };
}

/** Saves a typed Zoom link for an interviewer who has none yet; returns true when it was saved. */
export async function fillMissingAdmonZoom(db: AnyDb, opts: { interviewerId: string | null | undefined; typed?: string | null | undefined; allowed: boolean; actorId: string; actorEmail: string | null }): Promise<boolean> {
  if (!opts.interviewerId || !opts.typed) return false;
  const { data: who, error } = await db.from("staff_profiles").select("admon_zoom_link").eq("user_id", opts.interviewerId).maybeSingle();
  if (error || !who) throw new Error("No se pudo revisar el enlace de Zoom del entrevistador.");
  const link = zoomLinkToSave({ typed: opts.typed, saved: who.admon_zoom_link, allowed: opts.allowed });
  if (!link) return false;
  const { error: saveError } = await db.from("staff_profiles").update({ admon_zoom_link: link }).eq("user_id", opts.interviewerId);
  if (saveError) throw new Error("No se pudo guardar el enlace de Zoom.");
  const { writeAudit } = await import("./audit.server");
  await writeAudit(db, { actorId: opts.actorId, actorEmail: opts.actorEmail, action: "admon.zoom_link.set", entityType: "staff_profile", entityId: opts.interviewerId, newValue: { admon_zoom_link: link } });
  return true;
}

/** A reopened interview withdraws the thank-you that was still waiting; one already requested is untouched. */
export async function cancelScheduledAdmonThanks(db: AnyDb, candidateId: string): Promise<void> {
  await db.from("admon_stage_emails").update({ status: "cancelled" }).eq("dedupe_key", stageEmailKey("thanks", candidateId)).eq("status", "scheduled");
}

/** Scheduled sender: delivers each due thank-you once, and only to candidates who are still out of the process. */
export async function dispatchScheduledAdmonThanks() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as AnyDb;
  const { data: due, error } = await db.from("admon_stage_emails").select("id, candidate_id, requested_by")
    .eq("kind", "thanks").eq("status", "scheduled").lte("send_after", new Date().toISOString()).order("send_after", { ascending: true }).limit(100);
  if (error) throw new Error(error.message);
  const totals = { processed: (due ?? []).length, accepted: 0, cancelled: 0, failed: 0 };
  const { sendEmail, emailConfigured } = await import("./notify.server");
  if (!emailConfigured()) return totals;
  const { writeAudit } = await import("./audit.server");
  for (const row of (due ?? []) as { id: string; candidate_id: string; requested_by: string }[]) {
    const { data: c } = await db.from("admon_candidates").select("id, full_name, email, position, stage").eq("id", row.candidate_id).maybeSingle();
    if (scheduledThanksAction(c) === "cancel") {
      await db.from("admon_stage_emails").update({ status: "cancelled" }).eq("id", row.id).eq("status", "scheduled");
      totals.cancelled += 1;
      continue;
    }
    // Rebuilt from the saved record, so a corrected name or email is the one used.
    const message = buildThanksEmail({ fullName: c.full_name, position: c.position });
    const { data: claimed } = await db.from("admon_stage_emails").update({ status: "requesting", to_email: c.email, subject: message.subject, body: message.html })
      .eq("id", row.id).eq("status", "scheduled").select("id");
    if (!claimed?.length) continue;
    const delivery = await sendEmail({ to: c.email, ...message, candidateName: c.full_name, result: "admon_thanks" });
    const status = delivery.ok ? "accepted" : delivery.httpStatus ? "failed" : "requesting";
    await db.from("admon_stage_emails").update({ status, http_status: delivery.httpStatus ?? null }).eq("id", row.id);
    await writeAudit(db, { actorId: row.requested_by, actorEmail: null, action: "admon.email.thanks", entityType: "admon_candidate", entityId: c.id, newValue: { status, to: c.email, delayed: true } });
    if (status === "accepted") totals.accepted += 1; else totals.failed += 1;
  }
  return totals;
}
