import { emailRowStatus, QUEUED_OR_SENT } from "./email-status";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { writeAudit } from "./audit.server";
import { MANAGER_DECISIONS, TRAINING_KEYS, missingTraining, type ManagerDecision } from "./manager-scorecard";
import { FF_TIMEZONES, ffStartIso } from "./evaluations";
import { buildFinalFilterRescheduledEmail, rescheduleProblem, rescheduledFinalFilterDetails, secondFilterAgendaAt } from "./second-filter-reschedule";
import { PENDING_SECOND_FILTER, staffTier } from "./roles";

async function getAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}
type Db = Awaited<ReturnType<typeof getAdmin>>;

function one<T>(v: T | T[] | null | undefined): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
}

/** Server-side permissions for the Manager final filter. */
async function managerCtx(userId: string) {
  const db = await getAdmin();
  const [{ data: roles }, { data: profile }, { data: countries }] = await Promise.all([
    db.from("user_roles").select("role").eq("user_id", userId),
    db.from("staff_profiles").select("active, email, full_name").eq("user_id", userId).maybeSingle(),
    db.from("staff_countries").select("country_code").eq("user_id", userId),
  ]);
  const tier = staffTier((roles ?? []).map((r) => r.role as string));
  if (!tier.isStaff) throw new Error("You do not have staff access.");
  if (profile && profile.active === false) throw new Error("Your account is deactivated.");
  return {
    db,
    tier,
    isAdmin: tier.isAdmin,
    canDecide: tier.isAdmin || tier.isManager,
    email: profile?.email ?? null,
    fullName: profile?.full_name ?? "",
    allowedCountries: tier.isAdmin || tier.isManager ? null : (countries ?? []).map((c) => c.country_code),
  };
}
type Ctx = Awaited<ReturnType<typeof managerCtx>>;

/** Candidates without a country get it from the official branch chosen in the Recruitment interview. */
async function backfillCountry(db: Db, applicationId: string) {
  const { data: app } = await db.from("applications").select("id, country_code").eq("id", applicationId).maybeSingle();
  if (!app || app.country_code) return;
  const { data: evals } = await db.from("interview_evaluations").select("sections").eq("application_id", applicationId).order("attempt_number", { ascending: false });
  const { countryForBranch } = await import("./branches");
  for (const e of evals ?? []) {
    const code = countryForBranch((e.sections as Record<string, Record<string, unknown>> | null)?.["candidate"]?.["branch"]);
    if (!code) continue;
    const { data: c } = await db.from("countries").select("code, name").eq("code", code).maybeSingle();
    if (c) await db.from("applications").update({ country_code: c.code, country: c.name }).eq("id", applicationId).is("country_code", null);
    return;
  }
}

async function assertAccess(ctx: Ctx, applicationId: string) {
  const { data: app } = await ctx.db
    .from("applications")
    .select("id, full_name, email, country_code, status, assigned_manager_id")
    .eq("id", applicationId)
    .maybeSingle();
  if (!app) throw new Error("Candidate not found.");
  if (ctx.allowedCountries && !ctx.allowedCountries.includes(app.country_code ?? ""))
    throw new Error("This candidate is outside the countries assigned to your account.");
  return app;
}

async function managerNames(db: Db) {
  const { data: roles } = await db.from("user_roles").select("user_id, role").in("role", ["manager", "admin"]);
  const ids = [...new Set((roles ?? []).map((r) => r.user_id))];
  if (!ids.length) return [] as { id: string; name: string; isManager: boolean }[];
  const { data: profiles } = await db
    .from("staff_profiles")
    .select("user_id, full_name, email, active")
    .in("user_id", ids);
  return (profiles ?? [])
    .filter((p) => p.active)
    .map((p) => ({
      id: p.user_id,
      name: p.full_name || p.email,
      isManager: (roles ?? []).some((r) => r.user_id === p.user_id && r.role === "manager"),
    }));
}

// ---------------------------------------------------------------- Queue

export const getManagerDayAvailability = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    applicationId: z.string().uuid(), managerId: z.string().uuid(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), timezone: z.enum(FF_TIMEZONES),
  }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await managerCtx(context.userId);
    await assertAccess(ctx, data.applicationId);
    if (!(await managerNames(ctx.db)).some((m) => m.id === data.managerId)) throw new Error("Select an active Manager.");
    const from = ffStartIso(data.date, "00:00", data.timezone);
    if (!from) throw new Error("Select a valid date.");
    const { managerBusyForRange } = await import("./manager-availability.server");
    return managerBusyForRange(ctx.db, data.managerId, data.applicationId, from,
      new Date(Date.parse(from) + 86400000).toISOString());
  });

export const listSecondFilterQueue = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = await managerCtx(context.userId);
    let query = ctx.db
      .from("applications")
      .select(
        "id, full_name, country, country_code, city, status, assigned_manager_id, recruitment_approved_at, last_contact_at, second_filter_rescheduled_at, second_filter_rescheduled_set_at, recruitment_progress(work_modality), appointments(starts_at, status, created_at), interview_evaluations(attempt_number, final_result, decided_at, submitted_at, sections), candidate_emails(created_at)",
      )
      .eq("status", PENDING_SECOND_FILTER)
      .is("archived_at", null)
      .is("withdrawn_at", null);
    if (ctx.allowedCountries) query = query.in("country_code", ctx.allowedCountries.length ? ctx.allowedCountries : ["__none__"]);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const managers = await managerNames(ctx.db);
    const now = Date.now();
    const rows = (data ?? []).map((a) => {
      const evals = a.interview_evaluations ?? [];
      const approvedEval = evals
        .filter((e) => e.final_result === "Approved for last step")
        .sort((x, y) => (y.attempt_number ?? 0) - (x.attempt_number ?? 0))[0];
      const approvedAt = a.recruitment_approved_at ?? approvedEval?.decided_at ?? approvedEval?.submitted_at ?? null;
      const appt = [...(a.appointments ?? [])]
        .filter((x) => x.status !== "Rescheduled")
        .sort((x, y) => y.starts_at.localeCompare(x.starts_at))[0];
      const scheduled = Boolean(
        appt && approvedAt && appt.starts_at > approvedAt && appt.status !== "Canceled",
      );
      const ffr = ((approvedEval?.sections as Record<string, Record<string, unknown>> | null)?.["result"] ?? {}) as Record<string, unknown>;
      const manualAt = ffr["ff_known"] === "yes"
        ? ffStartIso(String(ffr["ff_date"] ?? ""), String(ffr["ff_time"] ?? ""), String(ffr["ff_timezone"] ?? ""))
        : null;
      const agendaAt = secondFilterAgendaAt({
        rescheduledAt: a.second_filter_rescheduled_at,
        rescheduledSetAt: a.second_filter_rescheduled_set_at,
        appointment: scheduled ? appt! : null,
        manualAt,
      });
      const lastEmail = [...(a.candidate_emails ?? [])].sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
      return {
        id: a.id,
        fullName: a.full_name,
        country: a.country,
        countryCode: a.country_code,
        branch: a.city,
        modality: one(a.recruitment_progress)?.work_modality ?? null,
        approvedAt,
        daysWaiting: approvedAt ? Math.max(0, Math.floor((now - new Date(approvedAt).getTime()) / 86400000)) : null,
        lastContactAt: a.last_contact_at ?? lastEmail?.created_at ?? null,
        managerId: a.assigned_manager_id,
        managerName: managers.find((m) => m.id === a.assigned_manager_id)?.name ?? null,
        appointmentAt: scheduled ? appt!.starts_at : null,
        appointmentStatus: scheduled ? appt!.status : "Not scheduled",
        agendaAt,
        rescheduled: Boolean(a.second_filter_rescheduled_at) && agendaAt === a.second_filter_rescheduled_at,
        isRetake: evals.length > 1,
      };
    });
    rows.sort((x, y) => (y.daysWaiting ?? 0) - (x.daysWaiting ?? 0));
    return {
      rows,
      managers,
      canAssign: ctx.isAdmin,
      canDecide: ctx.canDecide,
      me: { id: context.userId, name: ctx.fullName || ctx.email || "", isManager: ctx.tier.isManager, isAdmin: ctx.isAdmin },
    };
  });

export type ManagerDecisionRow = {
  applicationId: string;
  attemptNumber: number;
  fullName: string;
  country: string;
  countryCode: string | null;
  modality: string | null;
  decision: string | null;
  decidedAt: string | null;
  submittedAt: string;
  managerName: string | null;
  isRetake: boolean;
};

/** Completed Manager Final Interviews (second filters), newest first, scoped to the caller's countries. */
export const listManagerDecisions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = await managerCtx(context.userId);
    let query = ctx.db
      .from("manager_evaluations")
      .select(
        "id, application_id, attempt_number, final_decision, decided_at, submitted_at, manager_id, applications!inner(id, full_name, country, country_code, recruitment_progress(work_modality))",
      )
      .not("submitted_at", "is", null)
      .order("submitted_at", { ascending: false })
      .limit(300);
    if (ctx.allowedCountries)
      query = query.in("applications.country_code", ctx.allowedCountries.length ? ctx.allowedCountries : ["__none__"]);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const managers = await managerNames(ctx.db);
    type EmbeddedApp = { id: string; full_name: string; country: string; country_code: string | null; recruitment_progress: { work_modality: string | null }[] | null } | null;
    const rows: ManagerDecisionRow[] = (data ?? []).map((r) => {
      const app = (Array.isArray(r.applications) ? r.applications[0] : r.applications) as EmbeddedApp;
      return {
        applicationId: r.application_id,
        attemptNumber: r.attempt_number,
        fullName: app?.full_name ?? "—",
        country: app?.country ?? "—",
        countryCode: app?.country_code ?? null,
        modality: app?.recruitment_progress?.[0]?.work_modality ?? null,
        decision: r.final_decision,
        decidedAt: r.decided_at ?? r.submitted_at,
        submittedAt: r.submitted_at,
        managerName: managers.find((m) => m.id === r.manager_id)?.name ?? null,
        isRetake: r.attempt_number > 1,
      };
    });
    return { rows, canDecide: ctx.canDecide };
  });

/** Marks a pending second filter as No Show from the agenda list, without opening the full interview. */
export const markSecondFilterNoShow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ applicationId: z.string().uuid(), appointmentAt: z.string().max(40) }).parse(d),
  )
  .handler(async ({ context, data }) => {
    const ctx = await managerCtx(context.userId);
    if (!ctx.canDecide) throw new Error("Only a Manager or Admin can mark a No Show.");
    const app = await assertAccess(ctx, data.applicationId);
    if (app.status !== PENDING_SECOND_FILTER) throw new Error("This candidate already has a final decision.");
    const { data: latest } = await ctx.db
      .from("manager_evaluations")
      .select("id, submitted_at, status, attempt_number")
      .eq("application_id", app.id)
      .order("attempt_number", { ascending: false })
      .limit(1)
      .maybeSingle();
    let evaluationId = latest && (!latest.submitted_at || latest.status === "Reopened") ? latest.id : null;
    if (!evaluationId) {
      const { data: created, error } = await ctx.db
        .from("manager_evaluations")
        .insert({
          application_id: app.id,
          attempt_number: (latest?.attempt_number ?? 0) + 1,
          manager_id: app.assigned_manager_id ?? context.userId,
          evaluator_id: context.userId,
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      evaluationId = created.id;
    }
    const nowIso = new Date().toISOString();
    const { error: upErr } = await ctx.db
      .from("manager_evaluations")
      .update({
        final_decision: "No Show",
        appointment_at: new Date(data.appointmentAt).toISOString(),
        evaluator_id: context.userId,
        status: "Submitted",
        submitted_at: nowIso,
        decided_by: context.userId,
        decided_at: nowIso,
        decision_stage: "manager_final_filter",
        no_show_marked_at: nowIso,
      })
      .eq("id", evaluationId);
    if (upErr) throw new Error(upErr.message);
    await writeAudit(ctx.db as never, {
      actorId: context.userId,
      actorEmail: ctx.email,
      action: "manager_evaluation.no_show",
      entityType: "manager_evaluation",
      entityId: evaluationId,
      applicationId: app.id,
      oldValue: { status: app.status },
      newValue: { final_decision: "No Show", source: "agenda_quick_action" },
    });
    const { data: prog } = await ctx.db
      .from("recruitment_progress")
      .select("work_modality")
      .eq("application_id", app.id)
      .maybeSingle();
    const email = await applyDecision(ctx, context.userId, {
      applicationId: app.id,
      applicantName: app.full_name,
      applicantEmail: app.email,
      countryCode: app.country_code,
      isOnline: (prog?.work_modality ?? "").toLowerCase() === "online",
      previousStatus: app.status,
      evaluationId,
      decision: "No Show",
      retakeFeedbackText: "",
      eligibleAgainDate: null,
      training: {},
    });
    return { ok: true, email };
  });

/**
 * Staff move a pending second filter to a new date and time; the candidate gets one update email.
 * The atomic update claims the new time first, so a repeated click never emails twice.
 */
export const rescheduleSecondFilter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({
      applicationId: z.string().uuid(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      timezone: z.enum(FF_TIMEZONES),
    }).parse(d),
  )
  .handler(async ({ context, data }) => {
    const ctx = await managerCtx(context.userId);
    const app = await assertAccess(ctx, data.applicationId);
    if (app.status !== PENDING_SECOND_FILTER) throw new Error("This candidate is no longer pending the second filter.");
    const at = ffStartIso(data.date, data.time, data.timezone);
    const { data: current } = await ctx.db.from("applications").select("second_filter_rescheduled_at").eq("id", app.id).maybeSingle();
    const problem = rescheduleProblem(at, current?.second_filter_rescheduled_at, Date.now());
    if (problem || !at) throw new Error(problem ?? "Enter the new date and time.");
    if (!app.assigned_manager_id) throw new Error("Assign a Manager before choosing the interview time.");
    const { assertManagerTimeFree } = await import("./manager-availability.server");
    await assertManagerTimeFree(ctx.db, app.assigned_manager_id, app.id, at);
    const { data: claimed, error: claimError } = await ctx.db
      .from("applications")
      .update({ second_filter_rescheduled_at: at, second_filter_rescheduled_set_at: new Date().toISOString() })
      .eq("id", app.id)
      .eq("status", PENDING_SECOND_FILTER)
      .or(`second_filter_rescheduled_at.is.null,second_filter_rescheduled_at.neq."${at}"`)
      .select("id")
      .maybeSingle();
    if (claimError) {
      const { MANAGER_BUSY_MESSAGE } = await import("./manager-availability");
      throw new Error(claimError.message.includes("manager_interview_busy") ? MANAGER_BUSY_MESSAGE : "Could not save the new date.");
    }
    if (!claimed) throw new Error("This interview is already rescheduled to that date and time.");
    await writeAudit(ctx.db as never, {
      actorId: context.userId,
      actorEmail: ctx.email,
      action: "second_filter.reschedule",
      entityType: "application",
      entityId: app.id,
      applicationId: app.id,
      oldValue: { at: current?.second_filter_rescheduled_at ?? null },
      newValue: { at, timezone: data.timezone },
    });
    if (!app.email) return { saved: true, at, email: { ok: false, status: "skipped" as const, detail: "Saved, but the candidate has no email on file." } };
    try {
      const [{ data: evals }, { data: appts }, managers] = await Promise.all([
        ctx.db.from("interview_evaluations").select("attempt_number, final_result, sections").eq("application_id", app.id).order("attempt_number", { ascending: false }),
        ctx.db.from("appointments").select("starts_at, status, meeting_link").eq("application_id", app.id).order("starts_at", { ascending: false }),
        managerNames(ctx.db),
      ]);
      const approved = (evals ?? []).find((e) => e.final_result === "Approved for last step");
      const details = rescheduledFinalFilterDetails(
        ((approved?.sections as Record<string, Record<string, unknown>> | null)?.["result"] ?? {}) as Record<string, unknown>,
        {
          date: data.date,
          time: data.time,
          timezone: data.timezone,
          managerName: managers.find((m) => m.id === app.assigned_manager_id)?.name ?? "",
          fallbackLink: (appts ?? []).find((x) => x.status !== "Canceled" && x.meeting_link)?.meeting_link ?? "",
        },
      );
      const { subject, html } = buildFinalFilterRescheduledEmail({ fullName: app.full_name, details });
      const { sendEmail } = await import("./notify.server");
      const result = await sendEmail({ to: app.email, subject, html, candidateName: app.full_name, result: "final_filter_rescheduled" });
      await ctx.db.from("candidate_emails").insert({
        application_id: app.id,
        kind: "final_filter_rescheduled",
        to_email: app.email,
        subject,
        body: html,
        status: emailRowStatus(result),
        error_message: result.ok ? null : result.detail,
        http_status: result.httpStatus ?? null,
        response_message: result.detail,
        sent_by: context.userId,
      });
      if (result.ok) await ctx.db.from("applications").update({ last_contact_at: new Date().toISOString() }).eq("id", app.id);
      return { saved: true, at, email: { ok: result.ok, status: result.status, detail: result.detail } };
    } catch (e) {
      // The new date is already saved; report the email problem instead of failing.
      return { saved: true, at, email: { ok: false, status: "failed" as const, detail: e instanceof Error ? e.message : "The update email could not be requested." } };
    }
  });

export const assignManager = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ applicationId: z.string().uuid(), managerId: z.string().uuid().nullable() }).parse(d),
  )
  .handler(async ({ context, data }) => {
    const ctx = await managerCtx(context.userId);
    if (!ctx.isAdmin) throw new Error("Only Admin can assign or reassign a Manager.");
    const app = await assertAccess(ctx, data.applicationId);
    if (data.managerId) {
      const managers = await managerNames(ctx.db);
      if (!managers.some((m) => m.id === data.managerId)) throw new Error("Select an active Manager.");
    }
    const { error } = await ctx.db.from("applications").update({ assigned_manager_id: data.managerId }).eq("id", app.id);
    if (error) {
      const { MANAGER_BUSY_MESSAGE } = await import("./manager-availability");
      throw new Error(error.message.includes("manager_interview_busy") ? MANAGER_BUSY_MESSAGE : "Could not assign the Manager.");
    }
    await ctx.db
      .from("manager_evaluations")
      .update({ manager_id: data.managerId })
      .eq("application_id", app.id)
      .is("submitted_at", null);
    await writeAudit(ctx.db as never, {
      actorId: context.userId,
      actorEmail: ctx.email,
      action: "manager.assigned",
      entityType: "application",
      entityId: app.id,
      applicationId: app.id,
      oldValue: { manager_id: app.assigned_manager_id },
      newValue: { manager_id: data.managerId },
    });
    return { ok: true };
  });

// ---------------------------------------------------------------- Review

export const getManagerReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ applicationId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await managerCtx(context.userId);
    await backfillCountry(ctx.db, data.applicationId);
    await assertAccess(ctx, data.applicationId);
    const db = ctx.db;
    const { data: app, error } = await db
      .from("applications")
      .select(
        "id, full_name, email, phone_e164, phone, country, country_code, city, status, source, teaching_experience, callcenter_experience_level, submitted_at, created_at, assigned_manager_id, recruitment_approved_at, withdrawn_at, withdrawn_reason, archived_at, ai_evaluations(cefr, overall_score), recruitment_progress(*), work_references(*), appointments(id, starts_at, status, meeting_link)",
      )
      .eq("id", data.applicationId)
      .maybeSingle();
    if (error || !app) throw new Error(error?.message ?? "Candidate not found.");

    const [{ data: interviews }, { data: managerEvals }, { data: emails }, { data: history }] = await Promise.all([
      db
        .from("interview_evaluations")
        .select("*, evaluation_jobs(*), evaluation_verbs(verb, correct, position)")
        .eq("application_id", app.id)
        .order("attempt_number", { ascending: false }),
      db.from("manager_evaluations").select("*").eq("application_id", app.id).order("attempt_number", { ascending: false }),
      db
        .from("candidate_emails")
        .select("id, kind, subject, status, http_status, response_message, error_message, to_email, created_at, manager_evaluation_id")
        .eq("application_id", app.id)
        .order("created_at", { ascending: false })
        .limit(30),
      db
        .from("audit_logs")
        .select("id, action, actor_email, actor_role, old_value, new_value, created_at")
        .eq("application_id", app.id)
        .order("created_at", { ascending: false })
        .limit(60),
    ]);

    const progress = one(app.recruitment_progress);
    let resumeUrl: string | null = null;
    if (progress?.resume_path) {
      const { data: signed } = await db.storage.from("candidate-media").createSignedUrl(progress.resume_path, 600);
      resumeUrl = signed?.signedUrl ?? null;
    }
    const managers = await managerNames(db);
    // Names of the recruiters who ran each interview, so the sheet can credit
    // who captured each answer without a second round-trip.
    const evaluatorIds = [...new Set((interviews ?? []).flatMap((i) => [i.evaluator_id, (i as { decided_by?: string | null }).decided_by]).filter(Boolean) as string[])];
    let evaluators: { id: string; name: string }[] = [];
    if (evaluatorIds.length) {
      const { data: evaluatorProfiles } = await db
        .from("staff_profiles")
        .select("user_id, full_name, email")
        .in("user_id", evaluatorIds);
      evaluators = (evaluatorProfiles ?? []).map((s) => ({ id: s.user_id, name: s.full_name || s.email }));
    }
    const latest = managerEvals?.[0] ?? null;
    return {
      app: { ...app, recruitment_progress: undefined, work_references: undefined },
      progress,
      references: [...(app.work_references ?? [])].sort((a, b) => a.slot - b.slot),
      resumeUrl,
      interviews: interviews ?? [],
      managerEvaluations: managerEvals ?? [],
      current: latest,
      emails: emails ?? [],
      history: history ?? [],
      managers,
      evaluators,
      access: {
        canDecide: ctx.canDecide,
        isAdmin: ctx.isAdmin,
        role: ctx.tier.primary,
        name: ctx.fullName || ctx.email,
      },
    };
  });

/** Opens (or continues) the Manager evaluation for the latest attempt. Never duplicates the candidate. */
export const startManagerEvaluation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ applicationId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await managerCtx(context.userId);
    if (!ctx.canDecide) throw new Error("Only a Manager or Admin can run the final filter.");
    const app = await assertAccess(ctx, data.applicationId);
    const { data: latest } = await ctx.db
      .from("manager_evaluations")
      .select("id, submitted_at, status, attempt_number")
      .eq("application_id", app.id)
      .order("attempt_number", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latest && (!latest.submitted_at || latest.status === "Reopened")) return { id: latest.id };
    if (latest && app.status !== PENDING_SECOND_FILTER)
      throw new Error("This candidate already has a final Manager decision.");
    const { data: created, error } = await ctx.db
      .from("manager_evaluations")
      .insert({
        application_id: app.id,
        attempt_number: (latest?.attempt_number ?? 0) + 1,
        manager_id: app.assigned_manager_id ?? context.userId,
        evaluator_id: context.userId,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    await writeAudit(ctx.db as never, {
      actorId: context.userId,
      actorEmail: ctx.email,
      action: "manager_evaluation.started",
      entityType: "manager_evaluation",
      entityId: created.id,
      applicationId: app.id,
      newValue: { attempt: (latest?.attempt_number ?? 0) + 1 },
    });
    return { id: created.id };
  });

const savePayload = z.object({
  evaluationId: z.string().uuid(),
  demoTopic: z.string().max(200).nullable().default(null),
  scores: z.record(z.string(), z.unknown()).default({}),
  evidence: z.record(z.string(), z.string().max(2000)).default({}),
  checks: z.record(z.string(), z.boolean()).default({}),
  verifications: z
    .record(z.string(), z.enum(["confirmed", "clarification", "discrepancy", "not_reviewed"]))
    .default({}),
  criticalRedFlag: z.boolean().default(false),
  redFlags: z.string().max(4000).nullable().default(null),
  internalComments: z.string().max(4000).nullable().default(null),
  improvementAreas: z.array(z.enum(["English level", "Grammar", "Pronunciation", "Technical Requirements"])).max(4).default([]),
  improvementNote: z.string().max(1000).nullable().default(null),
  decisionReason: z.string().max(1000).nullable().default(null),
  eligibleAgainDate: z.string().max(20).nullable().default(null),
  appointmentAt: z.string().max(40).nullable().default(null),
  finalDecision: z.enum(MANAGER_DECISIONS).nullable().default(null),
  submit: z.boolean().default(false),
});

/** Candidate-safe feedback for a Manager Retake: only the approved areas plus a short note. */
function retakeFeedback(areas: string[], note: string | null) {
  const list = areas.length ? `Areas to improve: ${areas.join(", ")}.` : "";
  return [list, (note ?? "").trim()].filter(Boolean).join(" ");
}

export const saveManagerEvaluation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => savePayload.parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await managerCtx(context.userId);
    if (!ctx.canDecide) throw new Error("Only a Manager or Admin can edit the final filter.");
    const { data: current } = await ctx.db
      .from("manager_evaluations")
      .select("*")
      .eq("id", data.evaluationId)
      .maybeSingle();
    if (!current) throw new Error("Evaluation not found.");
    const app = await assertAccess(ctx, current.application_id);
    // A finalized decision is idempotent: repeated clicks or reloads never resend.
    if (current.submitted_at && current.status !== "Reopened") {
      if (data.submit) return { ok: true as const, missing: [] as string[], email: null, duplicate: true };
      throw new Error("This evaluation was finished and is locked. Only Admin can reopen it.");
    }

    const decision = data.finalDecision as ManagerDecision | null;
    const { data: prog } = await ctx.db
      .from("recruitment_progress")
      .select("work_modality")
      .eq("application_id", app.id)
      .maybeSingle();
    const { confirmedModality } = await import("./manager-scorecard");
    const modality = confirmedModality(data.evidence);
    const isOnline = modality ? modality === "online" : (prog?.work_modality ?? "").toLowerCase() === "online";

    if (data.submit) {
      const missing: string[] = [];
      if (!decision) missing.push("Final decision");
      if (decision === "Approved for Training") {
        if (!modality) missing.push("Position modality (Online / Onsite) confirmed by the Manager");
        missing.push(...missingTraining(data.evidence, isOnline));
        if (isOnline && !data.checks["equipment"]) missing.push("Equipment and internet reviewed");
        const { trainingDocsFor } = await import("./candidate-emails");
        if (!trainingDocsFor(app.country_code))
          missing.push("Candidate country (no documentation requirements configured — please review the country before sending)");
      }
      if (decision === "Retake") {
        if (!data.improvementAreas.length) missing.push("At least one area to improve");
        if (!data.eligibleAgainDate) missing.push("Eligible date to return");
      }
      if (decision === "Not Approved") {
        if (!data.decisionReason?.trim()) missing.push("Internal reason");
        if (!data.eligibleAgainDate) missing.push("Date the candidate can apply again");
      }
      if (decision === "No Show" && !data.appointmentAt) missing.push("Appointment date");
      if (missing.length) return { ok: false as const, missing, email: null, duplicate: false };
    }

    const nowIso = new Date().toISOString();
    const patch = {
      demo_topic: data.demoTopic,
      // Historic scores are kept untouched; the current format has no scoring.
      evidence: data.evidence as never,
      checks: data.checks as never,
      verifications: data.verifications as never,
      critical_red_flag: data.criticalRedFlag,
      red_flags: data.redFlags,
      internal_comments: data.internalComments,
      improvement_areas: data.improvementAreas.length
        ? retakeFeedback(data.improvementAreas, data.improvementNote)
        : data.improvementNote,
      final_decision: decision,
      decision_reason: data.decisionReason,
      eligible_again_date: data.eligibleAgainDate || null,
      appointment_at: data.appointmentAt ? new Date(data.appointmentAt).toISOString() : null,
      evaluator_id: context.userId,
      ...(data.submit
        ? {
            status: "Submitted",
            submitted_at: nowIso,
            decided_by: context.userId,
            decided_at: nowIso,
            decision_stage: "manager_final_filter",
            no_show_marked_at: decision === "No Show" ? nowIso : null,
          }
        : {}),
    };
    // Save time before locking the interview so a timer failure remains retryable.
    if (data.submit) {
      const { stopInterviewTimer } = await import("./aht.server");
      await stopInterviewTimer(ctx.db as never, "manager_evaluations", current.id);
    }

    // Conditional update: only one request can move an open evaluation to Submitted.
    let upd = ctx.db.from("manager_evaluations").update(patch).eq("id", current.id);
    upd = current.submitted_at ? upd.eq("status", "Reopened") : upd.is("submitted_at", null);
    const { data: updated, error } = await upd.select("id");
    if (error) throw new Error(error.message);
    if (!updated?.length) {
      if (data.submit) return { ok: true as const, missing: [] as string[], email: null, duplicate: true };
      throw new Error("This evaluation was finished and is locked.");
    }

    try {
      const { cancelOnboardingIfNeeded } = await import("./onboarding.server");
      await cancelOnboardingIfNeeded("coach", app.id, { actorId: context.userId, actorEmail: ctx.email });
    } catch { /* Cancellation must never undo this saved action or change its emails. */ }

    const audit = (action: string, oldValue: unknown, newValue: unknown) =>
      writeAudit(ctx.db as never, {
        actorId: context.userId,
        actorEmail: ctx.email,
        action,
        entityType: "manager_evaluation",
        entityId: current.id,
        applicationId: app.id,
        oldValue,
        newValue,
      });

    const oldEvidence = (current.evidence as Record<string, string> | null) ?? {};
    const newStart = (data.evidence[TRAINING_KEYS.startDate] ?? "").trim();
    if (newStart && newStart !== (oldEvidence[TRAINING_KEYS.startDate] ?? "").trim())
      await audit(
        "manager_evaluation.training_start_changed",
        { training_start: oldEvidence[TRAINING_KEYS.startDate] ?? null },
        { training_start: newStart },
      );

    let email: { ok: boolean; status: string; detail: string } | null = null;
    if (data.submit && decision) {
      await audit(
        decision === "No Show" ? "manager_evaluation.no_show" : "manager_evaluation.final_decision",
        { final_decision: current.final_decision, status: current.status },
        { final_decision: decision, decision_stage: "manager_final_filter" },
      );
      email = await applyDecision(ctx, context.userId, {
        applicationId: app.id,
        applicantName: app.full_name,
        applicantEmail: app.email,
        countryCode: app.country_code,
        isOnline,
        previousStatus: app.status,
        evaluationId: current.id,
        decision,
        retakeFeedbackText: retakeFeedback(data.improvementAreas, data.improvementNote),
        eligibleAgainDate: data.eligibleAgainDate || null,
        training: data.evidence,
      });
    }
    return { ok: true as const, missing: [] as string[], email, duplicate: false };
  });

const DECISION_STATUS: Record<ManagerDecision, string> = {
  "Approved for Training": "Approved for Training",
  // Distinct from the first-interview "Retake – …" labels so the public Retake
  // flow never sends this candidate back to the first interview.
  Retake: "Manager Retake – Email Sent",
  "Not Approved": "Not Approved – Manager Final Filter",
  "No Show": "No Show – Manager Final Filter",
};

async function setStatus(ctx: Ctx, actorId: string, applicationId: string, from: string, to: string) {
  if (from === to) return;
  await ctx.db.from("applications").update({ status: to }).eq("id", applicationId);
  await writeAudit(ctx.db as never, {
    actorId,
    actorEmail: ctx.email,
    action: "application.status_changed",
    entityType: "application",
    entityId: applicationId,
    applicationId,
    oldValue: { status: from },
    newValue: { status: to },
  });
}

const ONLINE_FIXED_TRAINING = "Lunes a viernes: 5:00 PM–9:00 PM (UTC-6)";

async function applyDecision(
  ctx: Ctx,
  actorId: string,
  d: {
    applicationId: string;
    applicantName: string;
    applicantEmail: string;
    countryCode: string | null;
    isOnline: boolean;
    previousStatus: string;
    evaluationId: string;
    decision: ManagerDecision;
    retakeFeedbackText: string;
    eligibleAgainDate: string | null;
    training: Record<string, string>;
  },
) {
  const db = ctx.db;
  await setStatus(ctx, actorId, d.applicationId, d.previousStatus, DECISION_STATUS[d.decision]);

  let result: { ok: boolean; status: string; detail: string };
  if (d.decision === "Approved for Training") {
    const { sendEmail } = await import("./notify.server");
    const { buildTrainingWelcomeEmail } = await import("./candidate-emails");
    const t = (k: string) => (d.training[k] ?? "").trim();
    // Carry the training start date into the Training Tracker (still editable there).
    {
      const start = t(TRAINING_KEYS.startDate);
      const startOk = /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : null;
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: existing } = await supabaseAdmin.from("training_roster").select("wave_start, agreed_schedule").eq("application_id", d.applicationId).maybeSingle();
      const row: Record<string, unknown> = { application_id: d.applicationId, updated_by: actorId };
      if (startOk && !existing?.wave_start) row["wave_start"] = startOk;
      if (!existing?.agreed_schedule && t(TRAINING_KEYS.schedule)) row["agreed_schedule"] = t(TRAINING_KEYS.schedule);
      await supabaseAdmin.from("training_roster").upsert(row as never, { onConflict: "application_id" });
    }
    const { subject, html, requestedDocuments } = buildTrainingWelcomeEmail({
      fullName: d.applicantName,
      countryCode: d.countryCode,
      isOnline: d.isOnline,
      startDate: t(TRAINING_KEYS.startDate),
      schedule: d.isOnline ? (t(TRAINING_KEYS.schedule) || ONLINE_FIXED_TRAINING) : t(TRAINING_KEYS.schedule),
      trainer: t(TRAINING_KEYS.trainer),
      trainerContact: t(TRAINING_KEYS.trainerContact),
      branch: t(TRAINING_KEYS.branch),
      zoom: t(TRAINING_KEYS.zoom),
    });
    // One welcome email with the matching agreement PDF attached. If the PDF cannot be
    // produced, the decision stays saved and the email waits as "pending agreement".
    const ag = await import("./agreements/agreements.server");
    const { AGREEMENT_KEYS } = await import("./manager-scorecard");
    const { confirmedModality } = await import("./manager-scorecard");
    const confirmed = confirmedModality(d.training);
    const kind = confirmed ?? (d.isOnline ? "online" : "onsite");
    const sameBranch = t(AGREEMENT_KEYS.classSameBranch) === "yes";
    const prepared = await ag.prepareAgreement({
      applicationId: d.applicationId,
      managerEvaluationId: d.evaluationId,
      kind,
      expectedKind: confirmed,
      actorId,
      data: {
        fullName: d.applicantName,
        startDate: t(TRAINING_KEYS.startDate),
        trainer: t(TRAINING_KEYS.trainer),
        ...(kind === "onsite"
          ? {
              trainingSchedule: t(TRAINING_KEYS.schedule),
              lob: t(AGREEMENT_KEYS.lob),
              trainingBranch: t(TRAINING_KEYS.branch),
              classBranch: sameBranch ? t(TRAINING_KEYS.branch) : t(AGREEMENT_KEYS.classBranch),
              classSchedule: t(AGREEMENT_KEYS.classSchedule),
            }
          : {}),
      },
    });
    let r: { ok: boolean; status: "sent" | "accepted" | "skipped" | "failed"; detail: string; httpStatus?: number | null | undefined };
    if (!prepared.ok) {
      r = { ok: false, status: "failed", detail: `Pending agreement: ${prepared.reason}`, httpStatus: null };
    } else {
      r = await sendEmail({
        to: d.applicantEmail,
        subject,
        html,
        candidateName: d.applicantName,
        result: "training_welcome",
        attachment: { url: prepared.url, name: prepared.name },
      });
      await ag.markAgreementEmail(prepared.agreementId, r.status === "sent" ? "sent" : r.status === "accepted" ? "uncertain" : "failed", r.detail);
    }
    await db.from("candidate_emails").insert({
      application_id: d.applicationId,
      manager_evaluation_id: d.evaluationId,
      kind: "training_welcome",
      to_email: d.applicantEmail,
      subject,
      body: html,
      status: emailRowStatus(r),
      error_message: r.ok ? null : r.detail,
      http_status: r.httpStatus ?? null,
      response_message: r.detail,
      sent_by: actorId,
    });
    await writeAudit(db as never, {
      actorId,
      actorEmail: ctx.email,
      action: prepared.ok ? "application.agreement_generated" : "application.agreement_pending",
      entityType: "application",
      entityId: d.applicationId,
      applicationId: d.applicationId,
      oldValue: null,
      newValue: prepared.ok
        ? { kind, agreement_id: prepared.agreementId, file: prepared.name, email_status: r.status, signed: false }
        : { kind, agreement_id: prepared.agreementId, reason: prepared.reason },
    });
    // Internal notice to Generalistas and the copied leads, once per person; it never changes the decision or the candidate email.
    try {
      const { requestTrainingNotice } = await import("./training-notice.server");
      await requestTrainingNotice({ scope: "coach", subjectId: d.applicationId, actorId, actorEmail: ctx.email });
    } catch (e) {
      console.error("training notice failed", e instanceof Error ? e.message : e);
    }
    // Nomi4 pre-file and onboarding link, only while the automatic switch is on; it never undoes this decision or its emails.
    {
      const { autoStartOnboarding } = await import("./onboarding.server");
      await autoStartOnboarding("coach", d.applicationId, actorId, ctx.email ?? null);
    }
    // Record the exact list requested; documents are never marked as received here.
    await writeAudit(db as never, {
      actorId,
      actorEmail: ctx.email,
      action: "application.training_documents_requested",
      entityType: "application",
      entityId: d.applicationId,
      applicationId: d.applicationId,
      oldValue: null,
      newValue: { country: d.countryCode, documents: requestedDocuments, received: false, email_status: r.status },
    });
    result = r;
  } else if (d.decision === "Not Approved") {
    const { sendFollowUp } = await import("./candidate-admin.functions");
    try {
      result = await sendFollowUp(db, {
        applicationId: d.applicationId,
        kind: "not_approved",
        // Never pass internal reasons, red flags, scores or comments.
        areas: "",
        reasons: [],
        actorId,
        eligibleAgainDate: d.eligibleAgainDate,
        managerEvaluationId: d.evaluationId,
        skipStatusUpdate: true,
        force: true,
      });
    } catch (e) {
      result = { ok: false, status: "failed", detail: e instanceof Error ? e.message : "Send failed" };
    }
  } else {
    // Retake and No Show both return the candidate to the Manager final filter
    // through a secure token link, never to the first Recruitment interview.
    result = await sendTokenEmail(ctx, actorId, {
      ...d,
      kind: d.decision === "Retake" ? "manager_retake" : "no_show",
    });
  }
  if (result.ok) await db.from("applications").update({ last_contact_at: new Date().toISOString() }).eq("id", d.applicationId);
  await writeAudit(db as never, {
    actorId,
    actorEmail: ctx.email,
    action: result.ok ? "manager_email.sent" : "manager_email.failed",
    entityType: "manager_evaluation",
    entityId: d.evaluationId,
    applicationId: d.applicationId,
    newValue: { decision: d.decision, status: result.status, detail: result.detail },
  });
  return result;
}

async function sendTokenEmail(
  ctx: Ctx,
  actorId: string,
  d: {
    applicationId: string;
    applicantName: string;
    applicantEmail: string;
    evaluationId: string;
    kind: "no_show" | "manager_retake";
    retakeFeedbackText: string;
    eligibleAgainDate: string | null;
  },
) {
  const { randomToken, sha256Hex } = await import("./scheduling.server");
  const { baseUrl, sendEmail } = await import("./notify.server");
  const { buildNoShowEmail, buildManagerRetakeEmail } = await import("./candidate-emails");
  const token = await randomToken();
  const isRetake = d.kind === "manager_retake";
  const eligibleMs = d.eligibleAgainDate ? new Date(`${d.eligibleAgainDate}T00:00:00Z`).getTime() : Date.now();
  await ctx.db.from("candidate_action_tokens").insert({
    application_id: d.applicationId,
    token_hash: await sha256Hex(token),
    purpose: isRetake ? "manager_retake" : "no_show_response",
    expires_at: new Date((isRetake ? Math.max(eligibleMs, Date.now()) + 60 * 86400000 : Date.now() + 14 * 86400000)).toISOString(),
  });
  const responseUrl = `${baseUrl()}/respond/${token}`;
  const { subject, html } = isRetake
    ? buildManagerRetakeEmail({
        fullName: d.applicantName,
        areas: d.retakeFeedbackText,
        eligibleAgainDate: d.eligibleAgainDate,
        responseUrl,
      })
    : buildNoShowEmail({ fullName: d.applicantName, responseUrl });
  const result = await sendEmail({
    to: d.applicantEmail,
    subject,
    html,
    candidateName: d.applicantName,
    result: isRetake ? "retake" : "no_show",
  });
  await ctx.db.from("candidate_emails").insert({
    application_id: d.applicationId,
    manager_evaluation_id: d.evaluationId,
    kind: isRetake ? "retake" : "no_show",
    to_email: d.applicantEmail,
    subject,
    body: html,
    status: emailRowStatus(result),
    error_message: result.ok ? null : result.detail,
    http_status: result.httpStatus ?? null,
    response_message: result.detail,
    sent_by: actorId,
  });
  return result;
}

/** Retries only a failed notification; a sent (or uncertain) one is never duplicated. */
export const retryManagerEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ evaluationId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await managerCtx(context.userId);
    if (!ctx.canDecide) throw new Error("Only a Manager or Admin can retry this email.");
    const { data: ev } = await ctx.db
      .from("manager_evaluations")
      .select("id, application_id, final_decision, improvement_areas, eligible_again_date, submitted_at, evidence")
      .eq("id", data.evaluationId)
      .maybeSingle();
    if (!ev?.submitted_at || !ev.final_decision) throw new Error("Finish the interview first.");
    const app = await assertAccess(ctx, ev.application_id);
    const { data: emails } = await ctx.db
      .from("candidate_emails")
      .select("status, http_status, created_at")
      .eq("manager_evaluation_id", ev.id)
      .order("created_at", { ascending: false });
    const last = emails?.[0];
    if (emails?.some((e) => (QUEUED_OR_SENT as string[]).includes(e.status)))
      return { ok: false, status: "duplicate", detail: "This notification was already sent." };
    if (last && last.status !== "failed")
      return { ok: false, status: "uncertain", detail: "The last attempt has an uncertain result. Check the mailbox before retrying." };
    const evd = (ev.evidence as Record<string, string> | null) ?? {};
    const { confirmedModality: cm } = await import("./manager-scorecard");
    const mod = cm(evd);
    if (ev.final_decision === "Approved for Training" && !mod)
      return { ok: false, status: "failed", detail: "Confirm the position modality (Online / Onsite) before sending the agreement." };
    return applyDecision(ctx, context.userId, {
      applicationId: app.id,
      applicantName: app.full_name,
      applicantEmail: app.email,
      countryCode: app.country_code,
      isOnline: mod === "online",
      previousStatus: app.status,
      evaluationId: ev.id,
      decision: ev.final_decision as ManagerDecision,
      retakeFeedbackText: ev.improvement_areas ?? "",
      eligibleAgainDate: ev.eligible_again_date,
      training: (ev.evidence as Record<string, string> | null) ?? {},
    });
  });

export const reopenManagerEvaluation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ evaluationId: z.string().uuid(), reason: z.string().max(500).default("") }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await managerCtx(context.userId);
    if (!ctx.canDecide) throw new Error("Only a Manager or Admin can reopen a Manager evaluation.");
    const { data: ev } = await ctx.db
      .from("manager_evaluations")
      .select("id, application_id, status, final_decision")
      .eq("id", data.evaluationId)
      .maybeSingle();
    if (!ev) throw new Error("Evaluation not found.");
    // Managers may re-evaluate a No Show (candidate reconnected); other decisions stay Admin-only.
    if (!ctx.isAdmin && ev.final_decision !== "No Show") {
      throw new Error("Only Admin can reopen a Manager evaluation.");
    }
    await assertAccess(ctx, ev.application_id);
    await ctx.db
      .from("manager_evaluations")
      .update({ status: "Reopened", reopened_at: new Date().toISOString(), timer_started_at: null, timer_ended_at: null, timer_active_user_id: null })
      .eq("id", ev.id);
    await writeAudit(ctx.db as never, {
      actorId: context.userId,
      actorEmail: ctx.email,
      action: "manager_evaluation.reopened",
      entityType: "manager_evaluation",
      entityId: ev.id,
      applicationId: ev.application_id,
      oldValue: { status: ev.status, final_decision: ev.final_decision },
      newValue: { status: "Reopened", reason: data.reason },
    });
    return { ok: true };
  });

// ---------------------------------------------------------------- Applicant response (public, token-based)

const ACTION_PURPOSES = ["no_show_response", "manager_retake"];

async function resolveActionToken(token: string) {
  const db = await getAdmin();
  const { sha256Hex } = await import("./scheduling.server");
  const { data: row } = await db
    .from("candidate_action_tokens")
    .select("id, application_id, expires_at, used_at, purpose")
    .eq("token_hash", await sha256Hex(token))
    .maybeSingle();
  if (!row || !ACTION_PURPOSES.includes(row.purpose) || row.used_at || new Date(row.expires_at).getTime() < Date.now())
    return { db, row: null };
  return { db, row };
}

/** For a Manager retake, the candidate may schedule only from the eligible date on. */
async function retakeEligibleDate(db: Db, applicationId: string): Promise<string | null> {
  const { data } = await db
    .from("manager_evaluations")
    .select("eligible_again_date")
    .eq("application_id", applicationId)
    .eq("final_decision", "Retake")
    .order("decided_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.eligible_again_date ?? null;
}

function isBeforeDate(date: string | null) {
  return Boolean(date && new Date(`${date}T00:00:00Z`).getTime() > Date.now());
}

async function managerCalendlyUrl(db: Db) {
  const { data } = await db.from("interview_settings").select("manager_calendly_url").eq("id", true).maybeSingle();
  const { CALENDLY_SCHEDULE_URL } = await import("./candidate-emails");
  return (data?.manager_calendly_url ?? "").trim() || CALENDLY_SCHEDULE_URL;
}

export const getCandidateResponse = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ token: z.string().min(20).max(100) }).parse(d))
  .handler(async ({ data }) => {
    const { db, row } = await resolveActionToken(data.token);
    if (!row) return { valid: false as const };
    const { data: app } = await db
      .from("applications")
      .select("full_name, withdrawn_at, archived_at")
      .eq("id", row.application_id)
      .maybeSingle();
    if (!app || app.withdrawn_at || app.archived_at) return { valid: false as const };
    const purpose = row.purpose === "manager_retake" ? ("retake" as const) : ("no_show" as const);
    const eligibleDate = purpose === "retake" ? await retakeEligibleDate(db, row.application_id) : null;
    // Only the first name and the public eligible date are shared.
    return {
      valid: true as const,
      purpose,
      eligibleDate,
      canScheduleNow: !isBeforeDate(eligibleDate),
      firstName: app.full_name.trim().split(/\s+/)[0] ?? "",
    };
  });

export const submitCandidateResponse = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        token: z.string().min(20).max(100),
        action: z.enum(["reschedule", "withdraw"]),
        reason: z.string().trim().max(500).optional().default(""),
        // Withdrawal is irreversible and requires an explicit confirmation.
        confirmWithdraw: z.boolean().optional().default(false),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { db, row } = await resolveActionToken(data.token);
    if (!row) return { ok: false as const, error: "This link is no longer available." };
    const { data: app } = await db
      .from("applications")
      .select("id, full_name, email, status, archived_at, withdrawn_at")
      .eq("id", row.application_id)
      .maybeSingle();
    if (!app || app.archived_at || app.withdrawn_at) return { ok: false as const, error: "This link is no longer available." };
    const now = new Date().toISOString();
    if (data.action === "withdraw") {
      if (!data.confirmWithdraw)
        return { ok: false as const, error: "Please press Send Response to confirm." };
      const response = data.reason || WITHDRAW_RESPONSE;
      await db
        .from("applications")
        .update({
          withdrawn_at: now,
          withdrawn_stage: "manager_final_filter",
          withdrawn_reason: response,
          status: "Withdrawn by Applicant",
        })
        .eq("id", app.id);
      await db.from("candidate_action_tokens").update({ used_at: now }).eq("id", row.id);
      await writeAudit(db as never, {
        actorId: null,
        actorEmail: "applicant",
        action: "application.withdrawn_by_applicant",
        entityType: "application",
        entityId: app.id,
        applicationId: app.id,
        oldValue: { status: app.status },
        newValue: { status: "Withdrawn by Applicant", stage: "manager_final_filter", response, withdrawn_at: now },
      });
      return { ok: true as const, action: "withdraw" as const };
    }
    if (row.purpose === "manager_retake" && isBeforeDate(await retakeEligibleDate(db, app.id)))
      return { ok: false as const, error: "You can schedule your final interview starting on your eligible date." };
    // Opening Calendly does not change the candidate. The appointment and status
    // update only when Calendly confirms the booking (webhook/sync), which keeps
    // the manager_final_filter stage.
    const url = new URL(await managerCalendlyUrl(db));
    url.searchParams.set("name", app.full_name);
    url.searchParams.set("email", app.email);
    return { ok: true as const, action: "reschedule" as const, calendlyUrl: url.toString() };
  });

const WITHDRAW_RESPONSE = "Thank you for the opportunity. I do not wish to continue with the recruitment process.";

/** Managers/Admin can correct the training start date at any time, even after the decision is locked. */
export const updateTrainingStart = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ applicationId: z.string().uuid(), startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid date.") }).parse(d),
  )
  .handler(async ({ context, data }) => {
    const ctx = await managerCtx(context.userId);
    if (!ctx.canDecide) throw new Error("Only Managers or Admin can change the training start date.");
    const app = await assertAccess(ctx, data.applicationId);
    const { data: ev } = await ctx.db.from("manager_evaluations").select("id, evidence").eq("application_id", app.id).order("attempt_number", { ascending: false }).limit(1).maybeSingle();
    const old = ev ? String((ev.evidence as Record<string, unknown> | null)?.[TRAINING_KEYS.startDate] ?? "") || null : null;
    if (ev) {
      await ctx.db.from("manager_evaluations").update({ evidence: { ...((ev.evidence as Record<string, unknown>) ?? {}), [TRAINING_KEYS.startDate]: data.startDate } as never }).eq("id", ev.id);
    }
    const { data: roster } = await ctx.db.from("training_roster").select("wave_start").eq("application_id", app.id).maybeSingle();
    if (roster || app.status === "Approved for Training") {
      if (roster?.wave_start && roster.wave_start !== data.startDate)
        await ctx.db.from("training_cohort_changes").insert({ application_id: app.id, old_wave_start: roster.wave_start, new_wave_start: data.startDate, changed_by: context.userId });
      await ctx.db.from("training_roster").upsert({ application_id: app.id, wave_start: data.startDate, updated_by: context.userId } as never, { onConflict: "application_id" });
    }
    await writeAudit(ctx.db as never, {
      actorId: context.userId, actorEmail: ctx.email, action: "application.training_start_changed",
      entityType: "application", entityId: app.id, applicationId: app.id,
      oldValue: { training_start: roster?.wave_start ?? old }, newValue: { training_start: data.startDate },
    });
    return { ok: true };
  });
