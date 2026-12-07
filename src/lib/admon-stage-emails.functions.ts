import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireAdmonStaff } from "./admon.functions";
import { canEditAdmonStage, canSeeAdmonCandidate } from "./admon";
import { canMarkNoShow, centralAmericaIso, secondFilterEmailPlan } from "./admon-stage-emails";

const OWNERS = "stage, screening_by, operations_interviewer, technical_interviewer";

/** Saves the second-filter date and time and, when asked, requests the approval email. */
export const scheduleAdmonSecondFilter = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), date: z.string(), time: z.string(), send: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, access } = await requireAdmonStaff(context.userId, context.supabase);
    const { data: c, error } = await db.from("admon_candidates").select(`${OWNERS}, operations_scheduled_at`).eq("id", data.id).single();
    if (error || !c || !canSeeAdmonCandidate(access, context.userId, c as never)) throw new Error("Candidato no encontrado.");
    if (c.stage !== "operations") throw new Error("El candidato no está en el segundo filtro.");
    // Screeners schedule; the assigned interviewer may also move their own interview.
    if (!access.canScreen && !canEditAdmonStage(access, context.userId, "operations", c as never)) throw new Error("No tienes permiso para agendar este segundo filtro.");
    const at = centralAmericaIso(data.date, data.time);
    if (data.send && new Date(at).getTime() < Date.now()) throw new Error("La nueva fecha ya pasó; elige una fecha y hora futuras.");
    const previous = c.operations_scheduled_at ? new Date(c.operations_scheduled_at).toISOString() : null;
    // A new appointment time clears a previous no-show so the interview is pending again.
    const moved = !c.operations_scheduled_at || new Date(c.operations_scheduled_at).toISOString() !== at;
    const { error: saveError } = await db.from("admon_candidates").update({ operations_scheduled_at: at, ...(moved ? { operations_no_show_at: null } : {}) }).eq("id", data.id).eq("stage", "operations");
    if (saveError) throw new Error("No se pudo guardar la fecha.");
    const { writeAudit } = await import("./audit.server");
    await writeAudit(db, { actorId: context.userId, actorEmail: email, action: previous && moved ? "admon.second_filter.reschedule" : "admon.second_filter.schedule", entityType: "admon_candidate", entityId: data.id, oldValue: { at: previous }, newValue: { at } });
    if (!data.send) return { saved: true, email: null };
    const { requestAdmonStageEmail } = await import("./admon-stage-emails.server");
    const { data: sentRows, error: sentError } = await db.from("admon_stage_emails").select("kind, dedupe_key, status, requested_at").eq("candidate_id", data.id).in("kind", ["second_filter", "rescheduled"]);
    if (sentError) throw new Error("La fecha se guardó, pero no se pudo revisar los correos anteriores; inténtalo de nuevo.");
    const plan = secondFilterEmailPlan({ newIso: at, emails: (sentRows ?? []) as never });
    return { saved: true, email: await requestAdmonStageEmail(db, { candidateId: data.id, kind: plan.kind, previousIso: plan.previousIso, actorId: context.userId, actorEmail: email }) };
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

/** The interviewer (or Recruitment) records that the candidate missed the second filter; the follow-up email goes out once. */
export const markAdmonNoShow = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, access } = await requireAdmonStaff(context.userId, context.supabase);
    const { data: c, error } = await db.from("admon_candidates").select(`${OWNERS}, operations_scheduled_at, operations_no_show_at`).eq("id", data.id).single();
    if (error || !c || !canSeeAdmonCandidate(access, context.userId, c as never)) throw new Error("Candidato no encontrado.");
    if (c.stage !== "operations") throw new Error("El candidato no está en el segundo filtro.");
    if (!canEditAdmonStage(access, context.userId, "operations", c as never)) throw new Error("Solo puedes marcar tus propias entrevistas.");
    if (!c.operations_no_show_at) {
      if (!canMarkNoShow(c, Date.now())) throw new Error("Solo puedes marcar No show cuando ya llegó la hora de la entrevista.");
      const { error: saveError } = await db.from("admon_candidates").update({ operations_no_show_at: new Date().toISOString() }).eq("id", data.id).eq("stage", "operations");
      if (saveError) throw new Error("No se pudo guardar.");
      const { writeAudit } = await import("./audit.server");
      await writeAudit(db, { actorId: context.userId, actorEmail: email, action: "admon.second_filter.no_show", entityType: "admon_candidate", entityId: data.id, newValue: { scheduled_at: c.operations_scheduled_at } });
    }
    try {
      const { requestAdmonStageEmail } = await import("./admon-stage-emails.server");
      return { ok: true, email: await requestAdmonStageEmail(db, { candidateId: data.id, kind: "no_show", actorId: context.userId, actorEmail: email }) };
    } catch (e) {
      // The no-show is already saved; report the email problem instead of failing.
      return { ok: true, email: { status: "failed" as const, detail: e instanceof Error ? e.message : "No se pudo solicitar el correo." } };
    }
  });
