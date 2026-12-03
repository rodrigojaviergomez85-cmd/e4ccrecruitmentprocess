import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireAdmonStaff } from "./admon.functions";
import { canSeeAdmonCandidate } from "./admon";
import { centralAmericaIso } from "./admon-stage-emails";

const OWNERS = "stage, screening_by, operations_interviewer, technical_interviewer";

/** Saves the second-filter date and time and, when asked, requests the approval email. */
export const scheduleAdmonSecondFilter = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), date: z.string(), time: z.string(), send: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, access } = await requireAdmonStaff(context.userId, context.supabase);
    if (!access.canScreen) throw new Error("Solo quienes hacen screening pueden agendar el segundo filtro.");
    const { data: c, error } = await db.from("admon_candidates").select(OWNERS).eq("id", data.id).single();
    if (error || !c || !canSeeAdmonCandidate(access, context.userId, c as never)) throw new Error("Candidato no encontrado.");
    if (c.stage !== "operations") throw new Error("El candidato no está en el segundo filtro.");
    const at = centralAmericaIso(data.date, data.time);
    const { error: saveError } = await db.from("admon_candidates").update({ operations_scheduled_at: at }).eq("id", data.id).eq("stage", "operations");
    if (saveError) throw new Error("No se pudo guardar la fecha.");
    const { writeAudit } = await import("./audit.server");
    await writeAudit(db, { actorId: context.userId, actorEmail: email, action: "admon.second_filter.schedule", entityType: "admon_candidate", entityId: data.id, newValue: { at } });
    if (!data.send) return { saved: true, email: null };
    const { requestAdmonStageEmail } = await import("./admon-stage-emails.server");
    return { saved: true, email: await requestAdmonStageEmail(db, { candidateId: data.id, kind: "second_filter", actorId: context.userId, actorEmail: email }) };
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
