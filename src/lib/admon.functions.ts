import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { writeAudit } from "./audit.server";
import { staffTier } from "./roles";
import { STAGE_LABELS, admonAccess, admonBookingMatchesCandidate, admonDropoutSendsThanks, canCloseAdmonProcess, canEditAdmonPolygraph, canEditAdmonStage, canReopenAdmonStage, canSeeAdmonCandidate, canViewAdmonOnboarding, canManageAdmonOnboarding, canonicalAdmonPosition, findOpenDuplicate, nextStage, operationsHiringDetails, technicalCloseBlock, withAdmonBranchDisplay, withAdmonPositionDisplay, type AdmonStage } from "./admon";
import { admonReferencesInput, mergeAdmonReferences } from "./admon-references";
import { canSetAdmonZoom, centralAmericaIso, thanksSendAfter, withLiveNoShows, type AdmonStageEmailRow } from "./admon-stage-emails";

export async function requireAdmonStaff(userId: string, authDb: SupabaseClient<Database>, fullOnly = false) {
  const [{ data: roles, error: roleError }, { data: profile, error: profileError }] = await Promise.all([
    authDb.from("user_roles").select("role").eq("user_id", userId),
    authDb.from("staff_profiles").select("active, email").eq("user_id", userId).maybeSingle(),
  ]);
  const tier = staffTier((roles ?? []).map((r) => r.role as string));
  // Restricted ADMON interviewers (Operations / Technical) screen or evaluate only what the shared rules allow.
  const access = admonAccess(tier);
  if (roleError || profileError || !access || (fullOnly && access.operationsOnly) || profile?.active === false) throw new Error("Acceso solo para personal interno.");
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  return { db, email: profile?.email ?? null, access, canEditPolygraph: canEditAdmonPolygraph(tier), generalistaOnly: tier.isGeneralista && !tier.isStaff, ...access, seesAll: access.operationsOnly && access.seesAll };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyJson = Record<string, any>;

export type AdmonCandidate = {
  id: string; full_name: string; email: string; phone: string; cv_link: string; country: string; branch: string; raw_branch?: string;
  position: string; stage: AdmonStage; screening: AnyJson; operations: AnyJson;
  technical: AnyJson; screening_by: string | null; screening_decision: string | null; screening_at: string | null;
  operations_interviewer: string | null; operations_decision: string | null; operations_at: string | null;
  technical_interviewer: string | null; technical_decision: string | null; technical_at: string | null; created_at: string;
  reference_calls: { result: string; comment: string; by?: string | null; at?: string | null }[];
  training_status: "pending" | "in_training" | "dropout" | "completed";
  training_comment: string;
  polygraph_status?: import("./admon-training").AdmonPolygraphStatus;
  polygraph_at?: string | null;
  polygraph_by?: string | null;
  cv_files?: import("./admon-cv").AdmonCvFile[] | null;
  operations_scheduled_at?: string | null;
  operations_zoom_link?: string | null;
  operations_no_show_at?: string | null;
  technical_scheduled_at?: string | null;
  technical_no_show_at?: string | null;
  source_lead_id?: string | null;
  dropout_reason?: "no_response" | "withdrew" | "no_show" | null;
  dropout_at?: string | null;
  dropout_by?: string | null;
  dropout_note?: string | null;
  timer_started_at?: string | null;
  timer_ended_at?: string | null;
  handle_seconds?: number | null;
};

export const listAdmon = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db, access, operationsOnly, myStages, seesAll, canScreen, generalistaOnly } = await requireAdmonStaff(context.userId, context.supabase);
    const [{ data, error }, { data: staff }, { data: roleRows }, { data: emailRows }] = await Promise.all([
      db.from("admon_candidates").select("*").order("created_at", { ascending: false }).limit(1000),
      db.from("staff_profiles").select("user_id, full_name, active, admon_zoom_link").order("full_name"),
      db.from("user_roles").select("user_id, role").in("role", ["operations_manager", "technical_interviewer"]),
      db.from("admon_stage_emails").select("candidate_id, kind, dedupe_key, status, requested_at, send_after").limit(5000),
    ]);
    const withRole = (role: string) => new Set((roleRows ?? []).filter((r) => r.role === role).map((r) => r.user_id as string));
    const opsIds = withRole("operations_manager");
    const techIds = withRole("technical_interviewer");
    const activeStaff = (staff ?? []).filter((s) => s.active !== false).map((s) => ({ id: s.user_id as string, name: s.full_name as string, zoom: (s.admon_zoom_link as string | null) ?? "" }));
    if (error) throw new Error(error.message);
    const candidates = ((data ?? []) as unknown as AdmonCandidate[])
      .filter((c) => canSeeAdmonCandidate(access, context.userId, c))
      .map((c) => withAdmonPositionDisplay(withAdmonBranchDisplay(withLiveNoShows(c))));
    const visible = new Set(candidates.map((c) => c.id));
    return {
      me: context.userId,
      candidates,
      stageEmails: ((emailRows ?? []) as AdmonStageEmailRow[]).filter((e) => visible.has(e.candidate_id)),
      operationsOnly,
      canViewOnboarding: canViewAdmonOnboarding(access),
      canManageOnboarding: canManageAdmonOnboarding(access),
      generalistaOnly,
      canScreen,
      myStages,
      seesAll,
      staff: (staff ?? []).map((s) => ({ id: s.user_id as string, name: s.full_name as string })),
      operationsInterviewers: activeStaff.filter((s) => opsIds.has(s.id)),
      technicalInterviewers: activeStaff.filter((s) => techIds.has(s.id)),
    };
  });

const basics = z.object({
  full_name: z.string().trim().min(2).max(160),
  email: z.string().trim().max(255).refine((v) => !v || /^\S+@\S+\.\S+$/.test(v), "Correo inválido"),
  phone: z.string().trim().max(40),
  cv_link: z.string().trim().max(500),
  country: z.string().trim().max(40),
  branch: z.string().trim().max(80),
  position: z.string().trim().min(1, "Elige el puesto").max(80).transform(canonicalAdmonPosition),
});

export const createAdmon = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => basics.parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, canScreen } = await requireAdmonStaff(context.userId, context.supabase);
    if (!canScreen) throw new Error("Solo quienes hacen screening pueden crear candidatos.");
    // One open file per person: a second one left candidates looking unevaluated in the first filter.
    const { data: existing, error: dupError } = await db.from("admon_candidates").select("full_name, email, phone, stage").neq("stage", "rejected").limit(2000);
    if (dupError) throw new Error(dupError.message);
    const dup = findOpenDuplicate((existing ?? []) as { full_name: string; email: string | null; phone: string | null; stage: AdmonStage }[], data);
    if (dup) throw new Error(`${dup.full_name} ya tiene un expediente abierto (${dup.stage === "hired" ? "Aprobados ADMON" : `Filtro ${STAGE_LABELS[dup.stage].replace(". ", ": ")}`}). Búscalo en la lista en vez de crear otro.`);
    const { data: row, error } = await db.from("admon_candidates")
      .insert({ ...data, email: data.email.toLowerCase(), created_by: context.userId }).select("id").single();
    if (error) throw new Error(error.message);
    await writeAudit(db, { actorId: context.userId, actorEmail: email, action: "admon.create", entityType: "admon_candidate", entityId: row.id, newValue: data });
    return { id: row.id as string };
  });

export const updateAdmonBasics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => basics.extend({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, operationsOnly, canScreen } = await requireAdmonStaff(context.userId, context.supabase);
    const { id, ...rest } = data;
    if (operationsOnly) {
      const { data: row } = await db.from("admon_candidates").select("stage").eq("id", id).maybeSingle();
      if (!canScreen || row?.stage !== "screening") throw new Error("Solo puedes corregir datos durante el screening.");
    }
    const { error } = await db.from("admon_candidates").update({ ...rest, email: rest.email.toLowerCase() }).eq("id", id);
    if (error) throw new Error(error.message);
    await writeAudit(db, { actorId: context.userId, actorEmail: email, action: "admon.update_basics", entityType: "admon_candidate", entityId: id, newValue: rest });
    return { ok: true };
  });

export const updateAdmonCvLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), cv_link: z.string().trim().max(500).refine((v) => !v || /^https:\/\/\S+$/.test(v), "Usa un enlace del CV que comience con https://") }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, access, operationsOnly, canScreen } = await requireAdmonStaff(context.userId, context.supabase);
    const { data: row, error } = await db.from("admon_candidates").select("stage, screening_by, operations_interviewer, technical_interviewer").eq("id", data.id).single();
    if (error || !row || !canSeeAdmonCandidate(access, context.userId, row as never)) throw new Error("Candidato no encontrado.");
    if (!canScreen || (operationsOnly && row.stage !== "screening")) throw new Error("No tienes permiso para cambiar el CV.");
    const { error: saveError } = await db.from("admon_candidates").update({ cv_link: data.cv_link }).eq("id", data.id);
    if (saveError) throw new Error("No se pudo guardar el enlace del CV.");
    await writeAudit(db, { actorId: context.userId, actorEmail: email, action: "admon.update_cv_link", entityType: "admon_candidate", entityId: data.id });
    return { ok: true };
  });

/** Closes an active process as Dropout without changing any interview decision or emailing the candidate. */
export const closeAdmonProcess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    id: z.string().uuid(),
    reason: z.enum(["no_response", "withdrew", "no_show"]),
    note: z.string().trim().max(500).default(""),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, access } = await requireAdmonStaff(context.userId, context.supabase);
    const { data: current, error } = await db.from("admon_candidates")
      .select("stage, screening_by, operations_interviewer, technical_interviewer, source_lead_id, email, phone, dropout_at")
      .eq("id", data.id).single();
    if (error || !current || !canSeeAdmonCandidate(access, context.userId, current as never)) throw new Error("Candidato no encontrado.");
    if (!canCloseAdmonProcess(access, context.userId, current as never)) throw new Error("No tienes permiso para cerrar este proceso.");
    const at = new Date().toISOString();
    const { data: saved, error: saveError } = await db.from("admon_candidates").update({
      stage: "rejected", training_status: "dropout", dropout_reason: data.reason, dropout_at: at,
      dropout_by: context.userId, dropout_note: data.note || null,
    } as never).eq("id", data.id).eq("stage", current.stage).is("dropout_at", null).select("id").maybeSingle();
    if (saveError) throw new Error(saveError.message);
    if (!saved) throw new Error("El proceso ya cambió; actualiza la página antes de continuar.");

    // Cancel any active public booking so its pending email/WhatsApp reminders are skipped by the dispatcher.
    const bookingFilters: string[] = [];
    const candidatePhone = (current.phone ?? "").replace(/\D/g, "").slice(-8);
    if (current.source_lead_id) bookingFilters.push(`lead_id.eq.${current.source_lead_id}`);
    if (current.email) bookingFilters.push(`email.eq.${current.email.toLowerCase()}`);
    // A suffix search finds formatted phone variants; the exact normalized comparison happens below.
    if (candidatePhone.length === 8) bookingFilters.push(`phone.like.%${candidatePhone.slice(-4)}`);
    let remindersStopped = true;
    if (bookingFilters.length) {
      const { data: possibleBookings, error: findError } = await db.from("admon_bookings")
        .select("id, lead_id, email, phone").eq("status", "scheduled").or(bookingFilters.join(",")).limit(1000);
      if (findError) remindersStopped = false;
      const bookingIds = (possibleBookings ?? []).filter((b) => admonBookingMatchesCandidate(b, current)).map((b) => b.id);
      if (!findError && bookingIds.length) {
        const { error: bookingError } = await db.from("admon_bookings")
          .update({ status: "canceled", status_by: context.userId, status_at: at }).in("id", bookingIds).eq("status", "scheduled");
        if (bookingError) remindersStopped = false;
      }
    }
    await writeAudit(db, {
      actorId: context.userId, actorEmail: email, action: "admon.process.dropout", entityType: "admon_candidate", entityId: data.id,
      oldValue: { stage: current.stage }, newValue: { stage: "rejected", reason: data.reason, note: data.note || null },
    });
    let emailResult: { status: string; detail: string } | null = null;
    if (admonDropoutSendsThanks(data.reason)) {
      try {
        const { requestAdmonStageEmail } = await import("./admon-stage-emails.server");
        emailResult = await requestAdmonStageEmail(db, { candidateId: data.id, kind: "thanks", actorId: context.userId, actorEmail: email });
      } catch (e) {
        // Closure is already saved; report delivery failure without reopening the process.
        emailResult = { status: "failed", detail: e instanceof Error ? e.message : "No se pudo solicitar el correo de agradecimiento." };
      }
    }
    try {
      const { cancelOnboardingIfNeeded } = await import("./onboarding.server");
      await cancelOnboardingIfNeeded("admon", data.id, { actorId: context.userId, actorEmail: email });
    } catch { /* Cancellation must never undo this saved action or change its emails. */ }
    return { ok: true, remindersStopped, email: emailResult };
  });

const answers = z.record(z.string().max(60), z.unknown()).refine((v) => JSON.stringify(v).length < 100_000, "Demasiado texto");

export const saveAdmonStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    id: z.string().uuid(),
    stage: z.enum(["screening", "operations", "technical"]),
    answers,
    finish: z.enum(["pass", "fail"]).optional(),
    nextInterviewer: z.string().uuid().optional(),
    // Second-filter appointment typed in Central America time; with it, the approval email goes out on "Pasa".
    secondFilter: z.object({ date: z.string(), time: z.string() }).optional(),
    // Link for this second-filter appointment, independent of the manager's default.
    zoomLink: z.string().trim().max(300).regex(/^https:\/\/\S+$/, "El enlace de Zoom debe empezar con https://").optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, access } = await requireAdmonStaff(context.userId, context.supabase);
    const { data: current, error: e1 } = await db.from("admon_candidates").select("stage, screening_by, operations_interviewer, technical_interviewer").eq("id", data.id).single();
    if (e1) throw new Error(e1.message);
    if (current.stage !== data.stage) throw new Error("Esta etapa ya fue cerrada.");
    if (!canEditAdmonStage(access, context.userId, data.stage, current as never)) throw new Error("Solo puedes evaluar las entrevistas asignadas a ti.");
    if (data.finish === "pass" && data.stage === "operations" && !operationsHiringDetails(data.answers).contractType) throw new Error("Elige si la plaza es TEMPORAL o PLAZA FIJA.");
    const tierBlock = data.finish && data.stage === "technical" ? technicalCloseBlock(data.answers, data.finish) : null;
    if (tierBlock) throw new Error(tierBlock);
    if (data.finish === "pass" && data.stage !== "technical") {
      if (!data.nextInterviewer) throw new Error("Elige quién hará la siguiente entrevista.");
      const role = data.stage === "screening" ? "operations_manager" : "technical_interviewer";
      const { data: ok } = await db.from("user_roles").select("user_id").eq("user_id", data.nextInterviewer).eq("role", role).maybeSingle();
      if (!ok) throw new Error(data.stage === "screening" ? "Elige un Gerente de Operaciones." : "Elige un Entrevistador Técnico.");
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const patch: Record<string, any> = { [data.stage]: data.answers };
    if (data.finish) {
      const now = new Date().toISOString();
      patch[`${data.stage}_decision`] = data.finish === "pass" ? "Pasa" : "No pasa";
      patch[`${data.stage}_at`] = now;
      patch["stage"] = nextStage(data.stage, data.finish === "pass");
      if (data.stage === "screening") patch["screening_by"] = context.userId;
      if (data.finish === "pass" && data.stage === "screening") {
        patch["operations_interviewer"] = data.nextInterviewer;
        patch["operations_scheduled_at"] = data.secondFilter ? centralAmericaIso(data.secondFilter.date, data.secondFilter.time) : null;
        patch["operations_no_show_at"] = null;
        if (data.zoomLink) {
          if (!data.nextInterviewer) throw new Error("Elige quién hará el segundo filtro.");
          if (!canSetAdmonZoom(access, context.userId, data.nextInterviewer)) throw new Error("No tienes permiso para cambiar este enlace.");
          const { data: manager } = await db.from("staff_profiles").select("admon_zoom_link").eq("user_id", data.nextInterviewer).maybeSingle();
          const { secondFilterLinkOverride } = await import("./admon-stage-emails");
          patch["operations_zoom_link"] = secondFilterLinkOverride(data.zoomLink, manager?.admon_zoom_link);
        } else patch["operations_zoom_link"] = null;
      }
      if (data.finish === "pass" && data.stage === "operations") { patch["technical_interviewer"] = data.nextInterviewer; patch["technical_scheduled_at"] = null; patch["technical_no_show_at"] = null; }
    }
    // Save time before locking the interview so a timer failure remains retryable.
    if (data.finish && data.stage === "screening") {
      const { stopInterviewTimer } = await import("./aht.server");
      await stopInterviewTimer(db as never, "admon_candidates", data.id);
    }

    const { error } = await db.from("admon_candidates").update(patch as never).eq("id", data.id);
    if (error) throw new Error(error.message);
    if (data.finish === "pass" && data.stage === "screening" && data.zoomLink) {
      try {
        const { fillMissingAdmonZoom } = await import("./admon-stage-emails.server");
        await fillMissingAdmonZoom(db, { interviewerId: data.nextInterviewer, typed: data.zoomLink, allowed: canSetAdmonZoom(access, context.userId, data.nextInterviewer), actorId: context.userId, actorEmail: email });
      } catch { /* The decision is saved; the approval email below reports a missing link. */ }
    }
    if (data.finish) await writeAudit(db, { actorId: context.userId, actorEmail: email, action: `admon.${data.stage}.${data.finish}`, entityType: "admon_candidate", entityId: data.id, newValue: { stage: patch["stage"] } });
    // Candidate emails: thank-you on any "No pasa"; second-filter approval when screening passes with a date and time.
    const kind = data.finish === "fail" ? "thanks" as const : data.finish === "pass" && data.stage === "screening" && data.secondFilter ? "second_filter" as const : null;
    // Passing the third filter tells Generalistas and the copied leads once; a failed notice never undoes the decision.
    let notice: { status: string; detail: string } | null = null;
    if (data.finish === "pass" && data.stage === "technical") {
      try {
        const { requestTrainingNotice } = await import("./training-notice.server");
        notice = await requestTrainingNotice({ scope: "admon", subjectId: data.id, actorId: context.userId, actorEmail: email });
      } catch (e) {
        notice = { status: "failed", detail: e instanceof Error ? e.message : "No se pudo solicitar el aviso de Training." };
      }
    }
    if (!kind) return { ok: true, email: null, notice };
    try {
      const { requestAdmonStageEmail } = await import("./admon-stage-emails.server");
      // A "No pasa" from the second or third filter waits 30 minutes, so a mistaken decision can be reopened first.
      return { ok: true, email: await requestAdmonStageEmail(db, { candidateId: data.id, kind, actorId: context.userId, actorEmail: email, sendAfterIso: kind === "thanks" ? thanksSendAfter(data.stage, Date.now()) : null }), notice };
    } catch (e) {
      // The decision is already saved; report the email problem instead of failing the whole close.
      return { ok: true, email: { status: "failed" as const, detail: e instanceof Error ? e.message : "No se pudo solicitar el correo." }, notice };
    }
  });

/** Reopens the last closed stage (e.g. a decision recorded by mistake). */
export const reopenAdmonStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), stage: z.enum(["screening", "operations", "technical"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, access } = await requireAdmonStaff(context.userId, context.supabase);
    const { data: current } = await db.from("admon_candidates").select("stage, screening_by, operations_interviewer, technical_interviewer, polygraph_status, dropout_at").eq("id", data.id).single();
    if (current?.polygraph_status === "failed") throw new Error("Un proceso cerrado por polígrafo no se puede reabrir.");
    if (current?.dropout_at) throw new Error("Un proceso cerrado como Dropout no se puede reabrir desde una entrevista.");
    if (!current || !canReopenAdmonStage(access, context.userId, data.stage, current as never)) throw new Error("Solo puedes reabrir tus propias entrevistas.");
    const { error } = await db.from("admon_candidates")
      .update({
        stage: data.stage,
        [`${data.stage}_decision`]: null,
        [`${data.stage}_at`]: null,
        ...(data.stage === "screening" ? { timer_ended_at: null, timer_started_at: null, timer_active_user_id: null } : {}),
      } as never).eq("id", data.id);
    if (error) throw new Error(error.message);
    await writeAudit(db, { actorId: context.userId, actorEmail: email, action: `admon.${data.stage}.reopen`, entityType: "admon_candidate", entityId: data.id });
    try {
      const { cancelOnboardingIfNeeded } = await import("./onboarding.server");
      await cancelOnboardingIfNeeded("admon", data.id, { actorId: context.userId, actorEmail: email });
    } catch { /* Cancellation must never undo this saved action or change its emails. */ }
    try {
      const { cancelScheduledAdmonThanks } = await import("./admon-stage-emails.server");
      await cancelScheduledAdmonThanks(db, data.id);
    } catch { /* The scheduled sender also skips a candidate who is back in the process. */ }
    return { ok: true };
  });

/** Reference calls are recorded by Recruitment/Admin at any stage (they usually happen after the interviews). */
export const saveAdmonReferenceCalls = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => admonReferencesInput.parse(d))
  .handler(async ({ data, context }) => {
    const { db, email } = await requireAdmonStaff(context.userId, context.supabase, true);
    const { data: current, error: e1 } = await db.from("admon_candidates").select("reference_calls, screening").eq("id", data.id).single();
    if (e1) throw new Error(e1.message);
    const prev = (current.reference_calls ?? []) as { result?: string; comment?: string; by?: string | null; at?: string | null }[];
    const now = new Date().toISOString();
    const calls = data.calls.map((c, i) => {
      const p = prev[i];
      const changed = !p || p.result !== c.result || p.comment !== c.comment;
      return { ...c, by: changed ? context.userId : (p?.by ?? null), at: changed ? now : (p?.at ?? null) };
    });
    const screening = (current.screening ?? {}) as AnyJson;
    const previousRefs = Array.isArray(screening["references"]) ? screening["references"] as Record<string, unknown>[] : [];
    if (data.references && data.references.length < previousRefs.length) throw new Error("No puedes eliminar referencias guardadas desde este formulario.");
    const patch = data.references
      ? { reference_calls: calls, screening: { ...screening, references: mergeAdmonReferences(previousRefs, data.references) } as Database["public"]["Tables"]["admon_candidates"]["Row"]["screening"] }
      : { reference_calls: calls };
    const { error } = await db.from("admon_candidates").update(patch).eq("id", data.id);
    if (error) throw new Error(error.message);
    await writeAudit(db, { actorId: context.userId, actorEmail: email, action: "admon.reference_calls", entityType: "admon_candidate", entityId: data.id, newValue: { calls, references: data.references ?? previousRefs } });
    return { ok: true };
  });
