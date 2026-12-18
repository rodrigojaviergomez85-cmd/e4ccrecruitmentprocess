import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireAdmonStaff } from "./admon.functions";
import { canEditAdmonStage, canSeeAdmonCandidate } from "./admon";
import { canMarkStageNoShow, canSetAdmonZoom, stageNoShow, centralAmericaIso, secondFilterLinkOverride, secondFilterEmailPlan, thirdFilterEmailPlan } from "./admon-stage-emails";

const zoomLink = z.string().trim().max(300).regex(/^https:\/\/\S+$/, "El enlace de Zoom debe empezar con https://").optional();

const OWNERS = "stage, screening_by, operations_interviewer, technical_interviewer";

/** Saves the second-filter date and time and, when asked, requests the approval email. */
export const scheduleAdmonSecondFilter = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), date: z.string(), time: z.string(), send: z.boolean(), zoomLink }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, access } = await requireAdmonStaff(context.userId, context.supabase);
    const { data: c, error } = await db.from("admon_candidates").select(`${OWNERS}, operations_scheduled_at, operations_zoom_link`).eq("id", data.id).single();
    if (error || !c || !canSeeAdmonCandidate(access, context.userId, c as never)) throw new Error("Candidato no encontrado.");
    if (c.stage !== "operations") throw new Error("El candidato no está en el segundo filtro.");
    // Screeners schedule; the assigned interviewer may also move their own interview.
    if (!access.canScreen && !canEditAdmonStage(access, context.userId, "operations", c as never)) throw new Error("No tienes permiso para agendar este segundo filtro.");
    if (data.zoomLink && !canSetAdmonZoom(access, context.userId, c.operations_interviewer)) throw new Error("No tienes permiso para cambiar este enlace.");
    if (!c.operations_interviewer) throw new Error("Elige quién hará el segundo filtro.");
    const { data: manager } = await db.from("staff_profiles").select("admon_zoom_link").eq("user_id", c.operations_interviewer).maybeSingle();
    const appointmentLink = data.zoomLink ? secondFilterLinkOverride(data.zoomLink, manager?.admon_zoom_link) : c.operations_zoom_link;
    const at = centralAmericaIso(data.date, data.time);
    if (data.send && new Date(at).getTime() < Date.now()) throw new Error("La nueva fecha ya pasó; elige una fecha y hora futuras.");
    const previous = c.operations_scheduled_at ? new Date(c.operations_scheduled_at).toISOString() : null;
    // A new appointment time clears a previous no-show so the interview is pending again.
    const moved = !c.operations_scheduled_at || new Date(c.operations_scheduled_at).toISOString() !== at;
    const { error: saveError } = await db.from("admon_candidates").update({ operations_scheduled_at: at, ...(data.zoomLink ? { operations_zoom_link: appointmentLink } : {}), ...(moved ? { operations_no_show_at: null } : {}) }).eq("id", data.id).eq("stage", "operations");
    if (saveError) throw new Error("No se pudo guardar la fecha.");
    const { writeAudit } = await import("./audit.server");
    await writeAudit(db, { actorId: context.userId, actorEmail: email, action: previous && moved ? "admon.second_filter.reschedule" : "admon.second_filter.schedule", entityType: "admon_candidate", entityId: data.id, oldValue: { at: previous }, newValue: { at } });
    const { requestAdmonStageEmail, fillMissingAdmonZoom } = await import("./admon-stage-emails.server");
    // A missing Zoom link typed here is kept for the interviewer's next appointments; a saved one is never replaced.
    await fillMissingAdmonZoom(db, { interviewerId: c.operations_interviewer, typed: data.zoomLink, allowed: canSetAdmonZoom(access, context.userId, c.operations_interviewer), actorId: context.userId, actorEmail: email });
    if (!data.send) return { saved: true, email: null };
    const { data: sentRows, error: sentError } = await db.from("admon_stage_emails").select("kind, dedupe_key, status, requested_at").eq("candidate_id", data.id).in("kind", ["second_filter", "rescheduled"]);
    if (sentError) throw new Error("La fecha se guardó, pero no se pudo revisar los correos anteriores; inténtalo de nuevo.");
    const plan = secondFilterEmailPlan({ newIso: at, appointmentLink, emails: (sentRows ?? []) as never });
    return { saved: true, email: await requestAdmonStageEmail(db, { candidateId: data.id, kind: plan.kind, previousIso: plan.previousIso, actorId: context.userId, actorEmail: email }) };
  });

/** Saves who does the third filter, its date and time, and requests the email with that interviewer's Zoom. */
export const scheduleAdmonThirdFilter = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    id: z.string().uuid(), date: z.string(), time: z.string(), interviewer: z.string().uuid(), send: z.boolean(),
    zoomLink: z.string().trim().max(300).regex(/^https:\/\/\S+$/, "El enlace de Zoom debe empezar con https://").optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, access } = await requireAdmonStaff(context.userId, context.supabase);
    const { data: c, error } = await db.from("admon_candidates").select(`${OWNERS}, technical_scheduled_at`).eq("id", data.id).single();
    if (error || !c || !canSeeAdmonCandidate(access, context.userId, c as never)) throw new Error("Candidato no encontrado.");
    if (c.stage !== "technical") throw new Error("El candidato no está en el tercer filtro.");
    if (access.operationsOnly && !canEditAdmonStage(access, context.userId, "technical", c as never)) throw new Error("No tienes permiso para agendar este tercer filtro.");
    const [{ data: role }, { data: who }] = await Promise.all([
      db.from("user_roles").select("user_id").eq("user_id", data.interviewer).eq("role", "technical_interviewer").maybeSingle(),
      db.from("staff_profiles").select("active, admon_zoom_link").eq("user_id", data.interviewer).maybeSingle(),
    ]);
    if (!role || !who || who.active === false) throw new Error("Elige un Gerente de Ventas activo.");
    const at = centralAmericaIso(data.date, data.time);
    if (data.send && new Date(at).getTime() < Date.now()) throw new Error("La fecha ya pasó; elige una fecha y hora futuras.");
    // Recruitment may fill in a missing Zoom link; an existing one is never replaced from here.
    if (data.zoomLink && !who.admon_zoom_link && !access.operationsOnly) {
      const { error: zoomError } = await db.from("staff_profiles").update({ admon_zoom_link: data.zoomLink }).eq("user_id", data.interviewer);
      if (zoomError) throw new Error("No se pudo guardar el enlace de Zoom.");
    }
    const previous = { at: c.technical_scheduled_at ? new Date(c.technical_scheduled_at).toISOString() : null, interviewer: c.technical_interviewer };
    // A new appointment time clears a previous no-show so the interview is pending again.
    const { error: saveError } = await db.from("admon_candidates").update({ technical_scheduled_at: at, technical_interviewer: data.interviewer, ...(previous.at !== at ? { technical_no_show_at: null } : {}) }).eq("id", data.id).eq("stage", "technical");
    if (saveError) throw new Error("No se pudo guardar la fecha.");
    const { writeAudit } = await import("./audit.server");
    await writeAudit(db, { actorId: context.userId, actorEmail: email, action: previous.at ? "admon.third_filter.reschedule" : "admon.third_filter.schedule", entityType: "admon_candidate", entityId: data.id, oldValue: previous, newValue: { at, interviewer: data.interviewer } });
    if (!data.send) return { saved: true, email: null };
    const { data: sentRows, error: sentError } = await db.from("admon_stage_emails").select("kind, dedupe_key, status, requested_at").eq("candidate_id", data.id).in("kind", ["third_filter", "third_rescheduled"]);
    if (sentError) throw new Error("La fecha se guardó, pero no se pudo revisar los correos anteriores; inténtalo de nuevo.");
    const plan = thirdFilterEmailPlan({ newIso: at, interviewerId: data.interviewer, emails: (sentRows ?? []) as never });
    try {
      const { requestAdmonStageEmail } = await import("./admon-stage-emails.server");
      return { saved: true, email: await requestAdmonStageEmail(db, { candidateId: data.id, kind: plan.kind, previousIso: plan.previousIso, actorId: context.userId, actorEmail: email }) };
    } catch (e) {
      // The appointment is already saved; report the email problem instead of failing.
      return { saved: true, email: { status: "failed" as const, detail: e instanceof Error ? e.message : "No se pudo solicitar el correo." } };
    }
  });

/** Thank-you email for a candidate who did not continue. */
export const sendAdmonThanks = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, access } = await requireAdmonStaff(context.userId, context.supabase);
    const { data: c, error } = await db.from("admon_candidates").select(OWNERS).eq("id", data.id).single();
    if (error || !c || !canSeeAdmonCandidate(access, context.userId, c as never)) throw new Error("Candidato no encontrado.");
    const { requestAdmonStageEmail } = await import("./admon-stage-emails.server");
    return requestAdmonStageEmail(db, { candidateId: data.id, kind: "thanks", actorId: context.userId, actorEmail: email });
  });

/** The interviewer (or Recruitment) records that the candidate missed the second or third filter; the follow-up email goes out once per appointment. */
export const markAdmonNoShow = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), stage: z.enum(["operations", "technical"]).default("operations") }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, access } = await requireAdmonStaff(context.userId, context.supabase);
    const third = data.stage === "technical";
    const { data: c, error } = await db.from("admon_candidates").select(`${OWNERS}, operations_scheduled_at, operations_no_show_at, technical_scheduled_at, technical_no_show_at`).eq("id", data.id).single();
    if (error || !c || !canSeeAdmonCandidate(access, context.userId, c as never)) throw new Error("Candidato no encontrado.");
    if (c.stage !== data.stage) throw new Error(`El candidato no está en el ${third ? "tercer" : "segundo"} filtro.`);
    if (!canEditAdmonStage(access, context.userId, data.stage, c as never)) throw new Error("Solo puedes marcar tus propias entrevistas.");
    const current = stageNoShow(c, data.stage);
    if (!current.noShowAt) {
      if (!canMarkStageNoShow(c, data.stage, Date.now())) throw new Error("Solo puedes marcar No show cuando ya llegó la hora de la entrevista.");
      // Conditional on the still-empty mark, so two clicks record one no-show.
      const column = third ? "technical_no_show_at" : "operations_no_show_at";
      // A mark left by an earlier appointment is replaced; matching the value read keeps two clicks at one no-show.
      const stale = (third ? c.technical_no_show_at : c.operations_no_show_at) ?? null;
      const claim = db.from("admon_candidates").update({ [column]: new Date().toISOString() } as never).eq("id", data.id).eq("stage", data.stage);
      const { error: saveError } = await (stale ? claim.eq(column, stale) : claim.is(column, null));
      if (saveError) throw new Error("No se pudo guardar.");
      const { writeAudit } = await import("./audit.server");
      await writeAudit(db, { actorId: context.userId, actorEmail: email, action: third ? "admon.third_filter.no_show" : "admon.second_filter.no_show", entityType: "admon_candidate", entityId: data.id, newValue: { scheduled_at: current.scheduledAt } });
    }
    try {
      const { requestAdmonStageEmail } = await import("./admon-stage-emails.server");
      return { ok: true, email: await requestAdmonStageEmail(db, { candidateId: data.id, kind: third ? "third_no_show" : "no_show", actorId: context.userId, actorEmail: email }) };
    } catch (e) {
      // The no-show is already saved; report the email problem instead of failing.
      return { ok: true, email: { status: "failed" as const, detail: e instanceof Error ? e.message : "No se pudo solicitar el correo." } };
    }
  });
