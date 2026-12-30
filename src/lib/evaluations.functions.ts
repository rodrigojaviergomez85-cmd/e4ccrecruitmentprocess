import { emailRowStatus, QUEUED_OR_SENT } from "./email-status";
import { createServerFn } from "@tanstack/react-start";
import { keepDecision } from "./recruiter-quota";
import { interviewOrigin, type InterviewOrigin } from "./call-booking";
import { lobToSync } from "./interview-lob";
import { z } from "zod";
import { canEnterWaitingList, latestWaitingEvaluation, readWaitingDetails, waitingAssessment, waitingDefaults, waitingSaveSchema, waitingTimerPause } from "./coach-waiting-list";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  DEFAULT_WEIGHTS,
  isLockedStatus,
  STATUS_FOR_RESULT,
  complianceScore,
  missingEarlyFinish,
  missingRequired,
  readFinalFilter,
  totalScore,
  type Weights,
} from "./evaluations";
import { writeAudit } from "./audit.server";
import { staffTier } from "./roles";
import { candidateContactSchema, canEditInterviewContact } from "./candidate-contact";
import {
  RETAKE_HOUR_CAP,
  buildRetakeTimeEmail,
  centralAmericaToday,
  isRetakeDate,
  normalizeRetakeTime,
  retakeLoad,
  retakeSlotProblem,
} from "./retake-agenda";

/** Maps the evaluator's final result to the candidate-facing email kind. */
const FOLLOW_UP_KIND: Record<string, "retake" | "not_approved" | "approved" | undefined> = {
  "Retake required": "retake",
  "Not approved": "not_approved",
  "Approved for last step": "approved",
};

/**
 * Feedback text for the email. Retake shares the evaluator's improvement notes;
 * "Not approved" never shares internal comments — the template decides what may
 * be disclosed from the selected reasons only.
 */
function resultAreas(
  kind: "retake" | "not_approved" | "approved",
  sections: Record<string, Record<string, unknown>>,
  comments?: string | null,
) {
  if (kind !== "retake") return "";
  return String(
    sections["result"]?.["retake_improvements"] ??
      sections["result"]?.["retake_reason"] ??
      comments ??
      "",
  );
}

async function getAdmin() {

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

type Db = Awaited<ReturnType<typeof getAdmin>>;

/** Embedded Supabase relations arrive as a row or an array depending on the relationship. */
function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/** Server-side permission resolution. Hiding links is never the security boundary. */
async function evaluatorContext(userId: string) {
  const db = await getAdmin();
  const [{ data: roles }, { data: profile }, { data: countries }] = await Promise.all([
    db.from("user_roles").select("role").eq("user_id", userId),
    db.from("staff_profiles").select("active, email, full_name").eq("user_id", userId).maybeSingle(),
    db.from("staff_countries").select("country_code").eq("user_id", userId),
  ]);
  const roleNames = (roles ?? []).map((r) => r.role as string);
  const tier = staffTier(roleNames);
  if (!tier.isStaff) throw new Error("You do not have staff access.");
  if (profile && profile.active === false) throw new Error("Your account is deactivated.");
  const isAdmin = tier.isAdmin;
  // Recruitment runs the first interview; Managers also run first-filter interviews when volume is high.
  const isEvaluator = isAdmin || tier.isRecruitment || tier.isManager;
  const canView = tier.isStaff;
  return {
    db,
    roles: roleNames,
    isAdmin,
    isEvaluator,
    canView,
    email: profile?.email ?? null,
    fullName: profile?.full_name ?? "",
    allowedCountries: isAdmin || roleNames.includes("manager") ? null : (countries ?? []).map((c) => c.country_code),
  };
}

/** Calendly-only candidates have no country yet, so every evaluator can see them. */
function countryAllowed(
  ctx: { allowedCountries: string[] | null },
  countryCode: string | null | undefined,
  source: string | null | undefined,
) {
  if (!ctx.allowedCountries) return true;
  if (!countryCode && source === "calendly") return true;
  return ctx.allowedCountries.includes(countryCode ?? "");
}

async function audit(
  db: Db,
  entry: {
    evaluationId: string;
    actorId: string;
    actorEmail?: string | null;
    action: string;
    details?: Record<string, unknown>;
  },
) {
  await db.from("evaluation_audit").insert({
    evaluation_id: entry.evaluationId,
    actor_id: entry.actorId,
    actor_email: entry.actorEmail ?? null,
    action: entry.action,
    details: (entry.details ?? {}) as never,
  });
  await db.from("audit_logs").insert({
    actor_id: entry.actorId,
    actor_email: entry.actorEmail ?? null,
    action: `evaluation.${entry.action}`,
    entity_type: "interview_evaluation",
    entity_id: entry.evaluationId,
    details: (entry.details ?? {}) as never,
  });
}

async function loadWeights(db: Db): Promise<Weights> {
  const { data } = await db.from("scorecard_weights").select("weights").eq("id", true).maybeSingle();
  const stored = (data?.weights as Partial<Weights>) ?? {};
  // Only keys the current category set knows about; legacy keys are ignored.
  const merged = { ...DEFAULT_WEIGHTS };
  for (const key of Object.keys(DEFAULT_WEIGHTS) as Array<keyof Weights>) {
    if (typeof stored[key] === "number") merged[key] = stored[key];
  }
  return merged;
}

export const getEvaluatorAccess = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const ctx = await evaluatorContext(context.userId);
      return {
        canView: ctx.canView,
        canEvaluate: ctx.isEvaluator,
        isAdmin: ctx.isAdmin,
        roles: ctx.roles,
        fullName: ctx.fullName,
      };
    } catch {
      return { canView: false, canEvaluate: false, isAdmin: false, roles: [], fullName: "" };
    }
  });

/**
 * Marks today's Recruitment interview as No Show from the queue, without opening
 * the evaluation: the appointment closes as "No-show" and the candidate gets the
 * No Show email with a personal link to rebook.
 */
export const markInterviewNoShow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ applicationId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.isEvaluator) throw new Error("Only interview staff can mark a No Show.");
    const { db } = ctx;

    const { data: app, error } = await db
      .from("applications")
      .select("id, full_name, email")
      .eq("id", data.applicationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!app) throw new Error("Candidate not found.");

    const { data: appt } = await db
      .from("appointments")
      .select("id, starts_at, status")
      .eq("application_id", app.id)
      .in("status", ["Scheduled", "Confirmed"])
      .order("starts_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (appt) {
      const { error: upErr } = await db.from("appointments").update({ status: "No-show" }).eq("id", appt.id);
      if (upErr) throw new Error(upErr.message);
    }

    const { issueSchedulingToken, schedulingUrl } = await import("./scheduling.server");
    const { sendEmail } = await import("./notify.server");
    const { buildInterviewNoShowEmail } = await import("./candidate-emails");
    const token = await issueSchedulingToken(app.id);
    const mail = buildInterviewNoShowEmail({ fullName: app.full_name, scheduleUrl: schedulingUrl(token) });
    const sent = await sendEmail({
      to: app.email,
      subject: mail.subject,
      html: mail.html,
      candidateName: app.full_name,
      result: "no_show",
    });

    await writeAudit(db, {
      actorId: context.userId,
      action: "interview.no_show",
      entityType: "appointment",
      entityId: appt?.id ?? null,
      applicationId: app.id,
      newValue: { status: "No-show", email: sent.status, source: "queue_quick_action" },
    });

    return { ok: true, email: sent.status, detail: sent.detail };
  });

/** Confirmed waiting details are separate from interview outcomes. No emails are sent. */
export const markInterviewWaitingList = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => waitingSaveSchema.parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.isEvaluator) throw new Error("Only interview staff can edit the Waiting List.");
    const { db } = ctx;
    const { data: app, error } = await db.from("applications").select("id, status, country_code, source, archived_at, withdrawn_at, waiting_list_details").eq("id", data.applicationId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!app || !countryAllowed(ctx, app.country_code, app.source) || !countryAllowed(ctx, data.details.countryCode, app.source)) throw new Error("You do not have access to this candidate or country.");
    if (!canEnterWaitingList(app)) throw new Error("A closed or hired process cannot be moved to the Waiting List.");
    const { data: country } = await db.from("countries").select("code").eq("code", data.details.countryCode).eq("active", true).maybeSingle();
    if (!country) throw new Error("Select an active country.");
    const old = app.status === "Waiting List" ? readWaitingDetails(app.waiting_list_details) : null;
    const details = { ...data.details, enteredAt: old?.enteredAt ?? new Date().toISOString(), previousStatus: old?.previousStatus ?? (app.status === "Waiting List" ? "Interview" : app.status) };
    const { data: changed, error: upErr } = await db.from("applications").update({ status: "Waiting List", waiting_list_details: details }).eq("id", app.id).eq("status", app.status).is("archived_at", null).is("withdrawn_at", null).select("id").maybeSingle();
    if (upErr) throw new Error(upErr.message);
    if (!changed) throw new Error("The candidate changed. Refresh and try again.");
    const { data: evaluation } = await db.from("interview_evaluations").select("id, status, timer_started_at, timer_ended_at, timer_last_seen_at, handle_seconds, timer_active_user_id").eq("application_id", app.id).order("attempt_number", { ascending: false }).limit(1).maybeSingle();
    // Waiting is a pause, not a terminal interview decision. Finished attempts remain untouched.
    const timerPause = evaluation ? waitingTimerPause(evaluation, Date.now()) : null;
    if (evaluation?.timer_started_at && timerPause) {
      let pause = db.from("interview_evaluations").update(timerPause).eq("id", evaluation.id).eq("timer_started_at", evaluation.timer_started_at).is("timer_ended_at", null);
      pause = evaluation.timer_last_seen_at ? pause.eq("timer_last_seen_at", evaluation.timer_last_seen_at) : pause.is("timer_last_seen_at", null);
      pause = evaluation.handle_seconds === null ? pause.is("handle_seconds", null) : pause.eq("handle_seconds", evaluation.handle_seconds);
      const { error: pauseError } = await pause;
      if (pauseError) throw new Error(pauseError.message);
    }
    await writeAudit(db, { actorId: context.userId, action: "application.waiting_list", entityType: "application", entityId: app.id, applicationId: app.id, oldValue: { status: app.status, details: app.waiting_list_details }, newValue: { status: "Waiting List", details } });
    return { ok: true };
  });

export const getInterviewWaitingDefaults = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ applicationId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.isEvaluator) throw new Error("Interview staff access required.");
    const { data: app, error } = await ctx.db.from("applications").select("id, full_name, country_code, source, status, waiting_list_details, recruitment_progress(work_modality), interview_evaluations(sections, status, final_result, attempt_number)").eq("id", data.applicationId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!app || !countryAllowed(ctx, app.country_code, app.source)) throw new Error("Candidate not accessible.");
    const evaluation = latestWaitingEvaluation(app.interview_evaluations);
    const sections = (evaluation?.sections ?? {}) as Record<string, Record<string, unknown>>;
    return { fullName: app.full_name, assessment: waitingAssessment(evaluation), details: (app.status === "Waiting List" ? readWaitingDetails(app.waiting_list_details) : null) ?? waitingDefaults(sections["candidate"] ?? {}, app.country_code, one(app.recruitment_progress)?.work_modality ?? null) };
  });

export const listInterviewWaitingList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ page: z.number().int().min(1).max(100000).default(1), search: z.string().trim().max(120).default(""), country: z.string().regex(/^([A-Z]{2})?$/).default(""), branch: z.string().max(120).default(""), availability: z.enum(["", "AM", "PM", "Weekends only"]).default("") }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.isEvaluator) throw new Error("Interview staff access required.");
    let q = ctx.db.from("applications").select("id, full_name, email, country_code, country, source, waiting_list_details, interview_evaluations(status, final_result, attempt_number)", { count: "exact" }).eq("status", "Waiting List").is("archived_at", null);
    if (ctx.allowedCountries) {
      const codes = ctx.allowedCountries.join(",");
      q = q.or(`and(or(country_code.in.(${codes || "ZZ"}),and(country_code.is.null,source.eq.calendly)),or(waiting_list_details->>countryCode.in.(${codes || "ZZ"}),waiting_list_details.is.null))`);
    }
    const term = data.search.replace(/[%_,()\\]/g, " ").trim();
    if (term) {
      const match = `or(full_name.ilike.%${term}%,email.ilike.%${term}%)`;
      if (ctx.allowedCountries) {
        const codes = ctx.allowedCountries.join(",") || "ZZ";
        q = q.or(`and(or(country_code.in.(${codes}),and(country_code.is.null,source.eq.calendly)),or(waiting_list_details->>countryCode.in.(${codes}),waiting_list_details.is.null),${match})`);
      } else q = q.or(`full_name.ilike.%${term}%,email.ilike.%${term}%`);
    }
    if (data.country) q = q.eq("waiting_list_details->>countryCode", data.country);
    if (data.branch) q = q.eq("waiting_list_details->>branch", data.branch);
    if (data.availability) q = q.contains("waiting_list_details", { availability: [data.availability] });
    const { data: rows, error, count } = await q.order("created_at", { ascending: false }).order("id").range((data.page - 1) * 25, data.page * 25 - 1);
    if (error) throw new Error(error.message);
    return { rows: (rows ?? []).map((r) => ({ id: r.id, fullName: r.full_name, email: r.email, country: r.country, countryCode: r.country_code, details: readWaitingDetails(r.waiting_list_details), assessment: waitingAssessment(latestWaitingEvaluation(r.interview_evaluations)) })), total: count ?? 0 };
  });

export const resumeInterviewWaitingList = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ applicationId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.isEvaluator) throw new Error("Interview staff access required.");
    const { data: app } = await ctx.db.from("applications").select("id, country_code, source, status, waiting_list_details, archived_at, withdrawn_at").eq("id", data.applicationId).maybeSingle();
    const details = readWaitingDetails(app?.waiting_list_details);
    if (!app || !countryAllowed(ctx, app.country_code, app.source) || (details && !countryAllowed(ctx, details.countryCode, app.source)) || app.status !== "Waiting List" || !canEnterWaitingList(app)) throw new Error("Candidate not accessible in Waiting List.");
    const status = details?.previousStatus && details.previousStatus !== "Waiting List" ? details.previousStatus : "Interview";
    const { data: changed, error } = await ctx.db.from("applications").update({ status }).eq("id", app.id).eq("status", "Waiting List").is("archived_at", null).is("withdrawn_at", null).select("id").maybeSingle();
    if (error) throw new Error(error.message);
    if (!changed) throw new Error("Candidate changed. Refresh and try again.");
    await writeAudit(ctx.db, { actorId: context.userId, action: "application.waiting_list_resumed", entityType: "application", entityId: app.id, applicationId: app.id, oldValue: { status: app.status }, newValue: { status } });
    return { ok: true };
  });

/** Correct the application itself, not a duplicate copy inside the interview answers. */
export const updateInterviewCandidateContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => candidateContactSchema.parse(input))
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    const { data: app, error: readError } = await ctx.db.from("applications")
      .select("id, source, country_code, status, full_name, email, phone, phone_e164")
      .eq("id", data.applicationId).maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!app || !countryAllowed(ctx, app.country_code, app.source))
      throw new Error("You do not have access to this candidate.");
    if (!canEditInterviewContact({ canEvaluate: ctx.isEvaluator, isAdmin: ctx.isAdmin }, app.status))
      throw new Error("This candidate is read-only for your account.");
    let countryUpdate: Record<string, unknown> = {};
    if (data.country_code && data.country_code !== app.country_code) {
      const { data: c } = await ctx.db.from("countries").select("code, name")
        .eq("code", data.country_code).eq("active", true).maybeSingle();
      if (!c) throw new Error("Select a valid country.");
      countryUpdate = { country_code: c.code, country: c.name, city: "", city_id: null, city_other: null };
    }
    const effCountry = data.country_code || app.country_code;
    if (data.city_id) {
      const { data: city } = await ctx.db.from("cities").select("id, name")
        .eq("id", data.city_id).eq("country_code", effCountry ?? "").maybeSingle();
      if (!city) throw new Error("Select a valid city for this country.");
      countryUpdate = { ...countryUpdate, city: city.name, city_id: city.id, city_other: null };
    } else if (data.city_other) {
      countryUpdate = { ...countryUpdate, city: data.city_other, city_id: null, city_other: data.city_other };
    }
    const update = { full_name: data.full_name, email: data.email, phone: data.phone,
      phone_e164: data.phone === app.phone ? app.phone_e164 : null, ...countryUpdate };
    const { error } = await ctx.db.from("applications").update(update).eq("id", app.id);
    if (error) throw new Error(error.message);
    await writeAudit(ctx.db as never, {
      actorId: context.userId, action: "application.contact_edited", entityType: "application",
      entityId: app.id, applicationId: app.id,
      oldValue: { full_name: app.full_name, email: app.email, phone: app.phone }, newValue: update,
    });
    return { ok: true };
  });

/** Opens (or creates) the single evaluation for an application and loads existing candidate data. */
export const openEvaluation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ applicationId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.canView) throw new Error("You do not have access to interview evaluations.");
    const { db } = ctx;

    const { data: app, error } = await db
      .from("applications")
      .select(
        "id, source, full_name, email, phone, phone_e164, country, country_code, city, city_id, city_other, status, assigned_manager_id, teaching_experience, callcenter_experience, callcenter_experience_level, submitted_at, cities(name), ai_evaluations(cefr, overall_score, state), appointments(id, starts_at, status, meeting_link, candidate_timezone, interviewers(full_name)), recruitment_progress(*), work_references(*)",
      )
      .eq("id", data.applicationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!app) throw new Error("Candidate not found.");
    if (!countryAllowed(ctx, app.country_code, app.source)) {
      throw new Error("This candidate is outside the countries assigned to your account.");
    }

    // Always work on the latest attempt; earlier retakes stay as history.
    let { data: evaluation } = await db
      .from("interview_evaluations")
      .select("*")
      .eq("application_id", app.id)
      .order("attempt_number", { ascending: false })
      .limit(1)
      .maybeSingle();

    const appt = (app.appointments ?? [])
      .filter((x) => x.status !== "Rescheduled" && x.status !== "Canceled")
      .sort((x, y) => (x.starts_at < y.starts_at ? 1 : -1))[0];

    if (!evaluation && ctx.isEvaluator) {
      const { data: created, error: insertError } = await db
        .from("interview_evaluations")
        .insert({
          application_id: app.id,
          appointment_id: appt?.id ?? null,
          evaluator_id: context.userId,
          last_edited_by: context.userId,
          status: "In progress",
          interview_date: new Date().toLocaleDateString("en-CA", { timeZone: "America/El_Salvador" }),
        })
        .select("*")
        .single();
      if (insertError) {
        // Another evaluator won the race: reuse their evaluation instead of duplicating.
        const { data: existing } = await db
          .from("interview_evaluations")
          .select("*")
          .eq("application_id", app.id)
          .order("attempt_number", { ascending: false })
          .limit(1)
          .maybeSingle();
        evaluation = existing ?? null;
      } else {
        evaluation = created;
        await audit(db, {
          evaluationId: created.id,
          actorId: context.userId,
          actorEmail: ctx.email,
          action: "created",
        });
      }
    }

    const [verbs, jobs, auditRows] = evaluation
      ? await Promise.all([
          db
            .from("evaluation_verbs")
            .select("verb, correct, position")
            .eq("evaluation_id", evaluation.id)
            .order("position"),
          db
            .from("evaluation_jobs")
            .select("*")
            .eq("evaluation_id", evaluation.id)
            .order("slot"),
          db
            .from("evaluation_audit")
            .select("action, actor_email, details, created_at")
            .eq("evaluation_id", evaluation.id)
            .order("created_at", { ascending: false })
            .limit(20),
        ])
      : [{ data: [] }, { data: [] }, { data: [] }];

    const { data: staffRow } = evaluation?.evaluator_id
      ? await db
          .from("staff_profiles")
          .select("full_name, email")
          .eq("user_id", evaluation.evaluator_id)
          .maybeSingle()
      : { data: null };

    const progress = one(app.recruitment_progress);
    const ai = one(app.ai_evaluations);

    // Short-lived signed link so the evaluator can open the resume from the side panel.
    let resumeUrl: string | null = null;
    if (progress?.resume_path) {
      const { data: signed } = await db.storage
        .from("candidate-media")
        .createSignedUrl(progress.resume_path, 3600);
      resumeUrl = signed?.signedUrl ?? null;
    }

    const { data: mgrAppt } = await db
      .from("appointments")
      .select("starts_at, meeting_link, candidate_timezone, interviewers(full_name)")
      .eq("application_id", app.id)
      .eq("stage", "manager_final_filter")
      .in("status", ["Scheduled", "Confirmed"])
      .gte("starts_at", new Date().toISOString())
      .order("starts_at")
      .limit(1)
      .maybeSingle();

    const { data: mgrRoles } = await db.from("user_roles").select("user_id").eq("role", "manager");
    const mgrIds = [...new Set((mgrRoles ?? []).map((r) => r.user_id))];
    const { data: mgrProfiles } = mgrIds.length
      ? await db.from("staff_profiles").select("user_id, full_name, email, active").in("user_id", mgrIds)
      : { data: [] as { user_id: string; full_name: string; email: string; active: boolean }[] };
    const managers = (mgrProfiles ?? [])
      .filter((p) => p.active)
      .map((p) => ({ id: p.user_id, name: p.full_name || p.email }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      managers,
      assignedManagerId: app.assigned_manager_id ?? null,
      finalFilterAppointment: mgrAppt
        ? {
            startsAt: mgrAppt.starts_at,
            meetingLink: mgrAppt.meeting_link || null,
            timezone: mgrAppt.candidate_timezone,
            interviewer: one(mgrAppt.interviewers)?.full_name ?? null,
          }
        : null,
      access: { canEvaluate: ctx.isEvaluator, isAdmin: ctx.isAdmin, canView: ctx.canView, isManager: ctx.roles.includes("manager"), userId: context.userId },
      weights: await loadWeights(db),
      referralNotes: await (await import("./referrals.server")).referralNotesFor(db, { applicationId: app.id, name: app.full_name, phones: [app.phone, app.phone_e164] }),
      candidate: {
        id: app.id,
        fullName: app.full_name,
        email: app.email,
        phone: app.phone_e164 ?? app.phone,
        country: app.country,
        countryCode: app.country_code,
        city: app.cities?.name ?? app.city_other ?? app.city,
        cityId: app.city_id ?? null,
        cityOther: app.city_other ?? "",
        pipelineStatus: app.status,
        teachingExperience: app.teaching_experience,
        callcenterExperience: app.callcenter_experience,
        callcenterExperienceLevel: app.callcenter_experience_level,
        previousCefr: ai?.cefr ?? null,
        previousScore: ai?.overall_score ?? null,
        appointmentAt: appt?.starts_at ?? null,
        appointmentStatus: appt?.status ?? null,
        interviewer: appt?.interviewers?.full_name ?? null,
        meetingLink: appt?.meeting_link ?? null,
        candidateTimezone: appt?.candidate_timezone ?? null,
        resumeUrl,
        lob: progress?.work_modality ?? null,
        internetSpeed: progress?.internet_speed_mbps ?? null,
        internetDownloadMbps: progress?.internet_download_mbps ?? null,
        internetUploadMbps: progress?.internet_upload_mbps ?? null,
        internetPingMs: progress?.internet_ping_ms ?? null,
        internetTestedAt: progress?.internet_tested_at ?? null,
        internetTestPassed: progress?.internet_test_passed ?? null,
        resumeFilename: progress?.resume_filename ?? null,
        grammarTestStatus: progress?.grammar_test_status ?? null,
        grammarTestScore: progress?.grammar_test_score ?? null,
        grammarTestVerified: progress?.grammar_test_verified ?? false,
        references: (app.work_references ?? []).map((r) => ({
          slot: r.slot,
          company: r.company,
          position: r.position,
          startDate: r.start_date,
          endDate: r.end_date,
          currentlyWorking: r.currently_working,
          reasonForLeaving: r.reason_for_leaving,
          supervisorName: r.supervisor_name,
          supervisorPhone: r.supervisor_phone,
          supervisorEmail: r.supervisor_email,
          verificationStatus: r.verification_status,
        })),
      },
      evaluation: evaluation
        ? {
            ...evaluation,
            evaluatorName: staffRow?.full_name ?? staffRow?.email ?? "",
            verbs: (verbs.data ?? []).map((v) => ({ verb: v.verb, correct: v.correct })),
            jobs: jobs.data ?? [],
            auditTrail: auditRows.data ?? [],
          }
        : null,
    };
  });

function finalFilterFrom(sections: Record<string, Record<string, unknown>>) {
  const ff = readFinalFilter(sections["result"]);
  return ff.state === "complete" ? ff.details : null;
}

/**
 * Approved delivery rule: one approval email. When the appointment is already
 * known it goes inside that email. If the general approval was sent earlier and
 * the appointment is defined later, only a single appointment confirmation is
 * sent — the approval is never repeated.
 */
async function deliverApproved(
  db: Db,
  input: { applicationId: string; evaluationId: string; sections: Record<string, Record<string, unknown>>; actorId: string; force?: boolean },
) {
  const { sendFollowUp } = await import("./candidate-admin.functions");
  const finalFilter = finalFilterFrom(input.sections);
  const { data: approvedSent } = await db
    .from("candidate_emails")
    .select("id, body")
    .eq("evaluation_id", input.evaluationId)
    .eq("kind", "approved")
    .in("status", QUEUED_OR_SENT)
    .limit(1)
    .maybeSingle();
  if (!approvedSent || input.force) {
    return sendFollowUp(db, {
      applicationId: input.applicationId,
      evaluationId: input.evaluationId,
      kind: "approved",
      areas: "",
      finalFilter,
      actorId: input.actorId,
      force: input.force ?? false,
    });
  }
  const alreadyHadDetails = /final interview details/i.test(approvedSent.body ?? "");
  if (!finalFilter || alreadyHadDetails) {
    return { ok: true, status: "duplicate" as const, detail: "The result email was already sent for this interview." };
  }
  return sendFollowUp(db, {
    applicationId: input.applicationId,
    evaluationId: input.evaluationId,
    kind: "final_filter",
    areas: "",
    finalFilter,
    actorId: input.actorId,
    skipStatusUpdate: true,
  });
}

const jobSchema = z.object({
  slot: z.number().int().min(1).max(5),
  company: z.string().max(160).default(""),
  start_date: z.string().max(200).default(""),
  end_date: z.string().max(200).default(""),
  position: z.string().max(160).default(""),
  hired_to_do: z.string().max(2000).default(""),
  accomplishment: z.string().max(2000).default(""),
  biggest_mistake: z.string().max(2000).default(""),
  supervisor_name: z.string().max(160).default(""),
  supervisor_contact: z.string().max(160).default(""),
  supervisor_rating: z
    .number()
    .nullable()
    .default(null)
    .transform((v) => (v == null || Number.isNaN(v) ? null : Math.min(10, Math.max(1, Math.round(v))))),
  rating_reason: z.string().max(2000).default(""),
  reason_for_leaving: z.string().max(2000).default(""),
  gap_explanation: z.string().max(2000).default(""),
});

const savePayload = z.object({
  evaluationId: z.string().uuid(),
  sections: z.record(z.string(), z.record(z.string(), z.unknown())).default({}),
  verbs: z
    .array(z.object({ verb: z.string().max(60), correct: z.boolean() }))
    .max(10)
    .default([]),
  jobs: z.array(jobSchema).max(5).default([]),
  liveCefr: z.string().max(10).nullable().default(null),
  finalResult: z.string().max(40).nullable().default(null),
  notApprovedReasons: z.array(z.string().max(80)).max(12).default([]),
  retakeDate: z.string().max(20).nullable().default(null),
  retakeTime: z.string().max(8).nullable().default(null),
  hiringBonus: z.string().max(160).nullable().default(null),
  lastRoleplayDate: z.string().max(20).nullable().default(null),
  interviewDate: z.string().max(20).nullable().default(null),
  comments: z.string().max(4000).nullable().default(null),
  redFlags: z.string().max(4000).nullable().default(null),
  categoryScores: z.record(z.string(), z.number()).default({}),
  submit: z.boolean().default(false),
  earlyFinish: z.boolean().default(false),
});

/** Pending retakes per day+hour on one date (all countries: the hour limit is shared). */
async function pendingRetakeLoad(db: Db, date: string | null, excludeId: string) {
  if (!isRetakeDate(date)) return {};
  const { data: rows } = await db
    .from("interview_evaluations")
    .select("id, retake_date, retake_time")
    .eq("status", "Retake pending")
    .eq("retake_date", date)
    .not("retake_time", "is", null);
  return retakeLoad((rows ?? []).map((r) => ({ id: r.id, date: r.retake_date, time: r.retake_time })), excludeId);
}

const RETAKE_HOUR_FULL = `That hour already has ${RETAKE_HOUR_CAP} retakes. Choose another hour.`;

async function loadEditable(db: Db, evaluationId: string) {
  const { data: evaluation } = await db
    .from("interview_evaluations")
    .select("*")
    .eq("id", evaluationId)
    .maybeSingle();
  if (!evaluation) throw new Error("Evaluation not found.");
  if (isLockedStatus(evaluation.status))
    throw new Error("This evaluation was submitted and is read-only. An admin must reopen it.");
  return evaluation;
}

export const saveEvaluation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => savePayload.parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.isEvaluator) throw new Error("Evaluator permission is required to edit evaluations.");
    const { db } = ctx;
    const current = await loadEditable(db, data.evaluationId);

    const { data: app } = await db
      .from("applications")
      .select("id, source, country_code, status, recruitment_progress(work_modality)")
      .eq("id", current.application_id)
      .maybeSingle();
    if (app?.status === "Approved for Training" && !ctx.isAdmin) {
      throw new Error("This candidate is already approved; the interview is read-only. An admin can make changes if needed.");
    }
    if (!countryAllowed(ctx, app?.country_code, app?.source)) {
      throw new Error("This candidate is outside the countries assigned to your account.");
    }

    const sections = { ...(current.sections as Record<string, Record<string, unknown>>), ...data.sections };
    // Fill a missing candidate country from the interview's country dropdown, else its official onsite branch.
    if (app && !app.country_code) {
      const { countryForBranch } = await import("./branches");
      const picked = String(sections["candidate"]?.["country"] ?? "");
      const code = picked || countryForBranch(sections["candidate"]?.["branch"]);
      if (code) {
        const { data: c } = await db.from("countries").select("code, name").eq("code", code).maybeSingle();
        if (c) {
          await db.from("applications").update({ country_code: c.code, country: c.name }).eq("id", app.id).is("country_code", null);
          await writeAudit(db as never, { actorId: context.userId, actorEmail: ctx.email, action: "application.country_inferred", entityType: "application", entityId: app.id, applicationId: app.id, oldValue: { country_code: null }, newValue: { country_code: c.code, from_branch: sections["candidate"]?.["branch"] } });
        }
      }
    }
    const modality = one(app?.recruitment_progress)?.work_modality ?? "";
    if (!String(sections["candidate"]?.["lob"] ?? "").trim() && modality) {
      sections["candidate"] = { ...(sections["candidate"] ?? {}), lob: modality };
    }
    const lobFromSection = String(sections["candidate"]?.["lob"] ?? "").toLowerCase();
    const isOnline =
      lobFromSection === "online" ||
      (!lobFromSection && (one(app?.recruitment_progress)?.work_modality ?? "") === "online");

    const weights = await loadWeights(db);
    const verbs = data.verbs.filter((v) => v.verb.trim().length > 0);
    const jobs = data.jobs.filter((j) => j.company.trim() || j.position.trim());

    const complianceInput = {
      sections,
      isOnline,
      verbs,
      jobsCount: jobs.length,
      finalResult: data.finalResult,
      comments: data.comments,
      redFlags: data.redFlags,
      lastRoleplayDate: data.lastRoleplayDate,
      retakeDate: data.retakeDate,
      retakeTime: data.retakeTime,
    };
    const missing = data.earlyFinish
      ? missingEarlyFinish(complianceInput)
      : missingRequired(complianceInput);
    if (data.submit && data.finalResult === "Approved for last step") {
      const ff = readFinalFilter(sections["result"]);
      if (ff.state === "incomplete") missing.push(...ff.missing.map((m) => `Final filter ${m}`));
      if (!String(sections["result"]?.["ff_manager_id"] ?? "")) missing.push("Second filter Manager");
    }
    if (data.submit) {
      const { missingInterviewData } = await import("./interview-export");
      const cand = sections["candidate"] ?? {};
      missing.push(...missingInterviewData({
        countryCode: app?.country_code || String(cand["country"] ?? ""),
        lob: String(cand["lob"] ?? ""),
        branch: String(cand["branch"] ?? ""),
      }));
    }
    if (data.submit && missing.length) return { ok: false as const, missing };

    if (data.submit && data.finalResult === "Approved for last step" && sections["result"]?.["ff_known"] === "yes") {
      const result = sections["result"] ?? {};
      const { ffStartIso } = await import("./evaluations");
      const at = ffStartIso(String(result["ff_date"] ?? ""), String(result["ff_time"] ?? ""), String(result["ff_timezone"] ?? ""));
      if (at) {
        const { assertManagerTimeFree } = await import("./manager-availability.server");
        try { await assertManagerTimeFree(db, String(result["ff_manager_id"] ?? ""), current.application_id, at); }
        catch (e) { return { ok: false as const, missing: [e instanceof Error ? e.message : "Could not check the Manager's availability."] }; }
      }
    }

    // A retake is a fixed appointment: at most two share the same hour.
    const retakeTime = data.finalResult === "Retake required" ? normalizeRetakeTime(data.retakeTime) : null;
    if (data.submit && data.finalResult === "Retake required") {
      const problem = retakeSlotProblem({
        date: data.retakeDate,
        time: retakeTime,
        load: await pendingRetakeLoad(db, data.retakeDate, data.evaluationId),
      });
      if (problem) return { ok: false as const, missing: [problem] };
    }

    // Save time before locking the interview so a timer failure remains retryable.
    if (data.submit) {
      const { stopInterviewTimer } = await import("./aht.server");
      await stopInterviewTimer(db as never, "interview_evaluations", data.evaluationId);
    }

    const total = totalScore(data.categoryScores, weights);
    const compliance = complianceScore(complianceInput);

    const { error } = await db
      .from("interview_evaluations")
      .update({
        sections: sections as never,
        live_cefr: data.liveCefr,
        final_result: data.finalResult,
        not_approved_reasons: data.notApprovedReasons as never,
        retake_reason: (sections["result"]?.["retake_reason"] as string) ?? null,
        retake_date: data.retakeDate || null,
        retake_time: retakeTime,
        hiring_bonus: data.hiringBonus,
        last_roleplay_date: data.lastRoleplayDate || null,
        interview_date: data.interviewDate || current.interview_date,
        comments: data.comments,
        red_flags: data.redFlags,
        category_scores: data.categoryScores as never,
        total_score: total,
        compliance_score: compliance,
        last_edited_by: context.userId,
        status: data.submit
          ? data.finalResult === "Retake required"
            ? "Retake pending"
            : "Submitted"
          : current.status === "Reopened"
            ? "Reopened"
            : "In progress",
        submitted_at: data.submit ? new Date().toISOString() : current.submitted_at,
        ...(data.submit
          ? {
              decision_stage: "recruitment_interview",
              // Edits to an already-decided interview keep the original decider and date;
              // a reopened interview (e.g. a retake) credits whoever submits the new decision.
              decided_by: keepDecision(current, data.finalResult) ? current.decided_by : context.userId,
              decided_at: keepDecision(current, data.finalResult) ? current.decided_at : new Date().toISOString(),
              decision_reason:
                data.finalResult === "Not approved"
                  ? (data.notApprovedReasons ?? []).join("; ") || null
                  : data.finalResult === "Retake required"
                    ? ((sections["result"]?.["retake_reason"] as string) ?? null)
                    : null,
            }
          : {}),
      })
      .eq("id", data.evaluationId);
    if (error) {
      if (error.message.includes("retake_hour_full")) return { ok: false as const, missing: [RETAKE_HOUR_FULL] };
      if (error.message.includes("manager_interview_busy")) {
        const { MANAGER_BUSY_MESSAGE } = await import("./manager-availability");
        return { ok: false as const, missing: [MANAGER_BUSY_MESSAGE] };
      }
      throw new Error(error.message);
    }
    // The LOB chosen in the interview becomes the candidate's position on every other screen.
    const lobChange = lobToSync(sections["candidate"]?.["lob"], modality);
    if (lobChange) {
      const { error: lobError } = await db.from("recruitment_progress").upsert({ application_id: current.application_id, work_modality: lobChange }, { onConflict: "application_id" });
      if (lobError) console.error("Interview LOB could not be copied to the candidate file.");
      else await writeAudit(db as never, { actorId: context.userId, actorEmail: ctx.email, action: "application.modality_from_interview", entityType: "application", entityId: current.application_id, applicationId: current.application_id, oldValue: { work_modality: modality || null }, newValue: { work_modality: lobChange } });
    }
    if (data.submit && data.finalResult === "Approved for last step") {
      const managerId = String(sections["result"]?.["ff_manager_id"] ?? "");
      const { data: isMgr } = await db.from("user_roles").select("user_id").eq("user_id", managerId).eq("role", "manager").maybeSingle();
      if (isMgr) {
        await db.from("applications").update({ assigned_manager_id: managerId }).eq("id", current.application_id);
        await db.from("manager_evaluations").update({ manager_id: managerId }).eq("application_id", current.application_id).is("submitted_at", null);
      }
    }

    await db.from("evaluation_verbs").delete().eq("evaluation_id", data.evaluationId);
    if (verbs.length) {
      await db.from("evaluation_verbs").insert(
        verbs.map((v, i) => ({
          evaluation_id: data.evaluationId,
          verb: v.verb.trim(),
          correct: v.correct,
          position: i + 1,
        })),
      );
    }
    await db.from("evaluation_jobs").delete().eq("evaluation_id", data.evaluationId);
    if (jobs.length) {
      await db
        .from("evaluation_jobs")
        .insert(jobs.map((j) => ({ ...j, evaluation_id: data.evaluationId })));
    }

    let emailResult: { ok: boolean; status: string; detail: string } | null = null;

    if (data.submit) {
      const nextStatus = STATUS_FOR_RESULT[data.finalResult ?? ""];
      if (nextStatus) {
        const { data: before } = await db
          .from("applications")
          .select("status")
          .eq("id", current.application_id)
          .maybeSingle();
        await db
          .from("applications")
          .update({
            status: nextStatus,
            ...(nextStatus === "Pending Second Filter" ? { recruitment_approved_at: new Date().toISOString() } : {}),
          })
          .eq("id", current.application_id);
        await writeAudit(db as never, {
          actorId: context.userId,
          actorEmail: ctx.email,
          action: "application.status_changed",
          entityType: "application",
          entityId: current.application_id,
          applicationId: current.application_id,
          oldValue: { status: before?.status ?? null },
          newValue: { status: nextStatus },
        });
      }
      await writeAudit(db as never, {
        actorId: context.userId,
        actorEmail: ctx.email,
        action: "evaluation.result_changed",
        entityType: "interview_evaluation",
        entityId: data.evaluationId,
        applicationId: current.application_id,
        oldValue: { final_result: current.final_result, status: current.status },
        newValue: {
          final_result: data.finalResult,
          decision_stage: "recruitment_interview",
        },
      });
      await audit(db, {
        evaluationId: data.evaluationId,
        actorId: context.userId,
        actorEmail: ctx.email,
        action: "submitted",
        details: { finalResult: data.finalResult, total, compliance, earlyFinish: data.earlyFinish },
      });

      // Finishing the interview sends the candidate-facing result email through
      // the mail relay and waits for its HTTP response. It is only recorded as
      // "sent" when the relay confirms delivery; otherwise the evaluator gets a
      // Retry email button. Duplicates are prevented per evaluation.
      const kind = FOLLOW_UP_KIND[data.finalResult ?? ""];
      if (kind) {
        const { sendFollowUp } = await import("./candidate-admin.functions");
        try {
          emailResult = kind === "approved"
            ? await deliverApproved(db, { applicationId: current.application_id, evaluationId: data.evaluationId, sections, actorId: context.userId })
            : await sendFollowUp(db, {
            applicationId: current.application_id,
            evaluationId: data.evaluationId,
            kind,
            areas: resultAreas(kind, sections, data.comments),
            reasons: data.notApprovedReasons ?? [],
            finalFilter: null,
            actorId: context.userId,
            eligibleAgainDate:
              kind === "not_approved"
                ? String(sections["result"]?.["eligible_again_date"] ?? data.retakeDate ?? "") || null
                : kind === "retake"
                  ? data.retakeDate || null
                  : null,
            retakeTime,
          });
        } catch (e) {
          emailResult = {
            ok: false,
            status: "failed",
            detail: e instanceof Error ? e.message : "Could not send the result email.",
          };
        }
        await audit(db, {
          evaluationId: data.evaluationId,
          actorId: context.userId,
          actorEmail: ctx.email,
          action: emailResult.ok ? "result_email_sent" : "result_email_failed",
          details: { kind, status: emailResult.status },
        });
      }
    }


    return { ok: true as const, total, compliance, missing: [] as string[], email: emailResult };
  });

export const reopenEvaluation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ evaluationId: z.string().uuid(), reason: z.string().trim().min(5).max(500) }).parse(d),
  )
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    const { data: prior } = await ctx.db
      .from("interview_evaluations")
      .select("status, application_id, final_result, applications(country_code, source, status)")
      .eq("id", data.evaluationId)
      .maybeSingle();
    if (!prior) throw new Error("Evaluation not found.");
    // Retakes may be run by any evaluator in scope; other submitted results stay admin-only.
    const priorApp = (prior as { applications?: { country_code: string | null; source: string | null; status: string } | null }).applications;
    const isRetake = prior.status === "Retake pending";
    if (!ctx.isAdmin) {
      if (!isRetake || !ctx.isEvaluator) throw new Error("Only an admin can reopen a submitted evaluation.");
      if (!countryAllowed(ctx, priorApp?.country_code, priorApp?.source))
        throw new Error("This candidate is outside the countries assigned to your account.");
      if (priorApp?.status === "Approved for Training") throw new Error("Candidate already approved.");
    }
    const { error } = await ctx.db
      .from("interview_evaluations")
      .update({
        status: "Reopened",
        reopened_at: new Date().toISOString(),
        last_edited_by: context.userId,
        // Reopening resumes the interview, so the timer must be able to run again.
        timer_started_at: null,
        timer_ended_at: null,
        timer_active_user_id: null,
      })
      .eq("id", data.evaluationId);
    if (error) throw new Error(error.message);
    await audit(ctx.db, {
      evaluationId: data.evaluationId,
      actorId: context.userId,
      actorEmail: ctx.email,
      action: "reopened",
      details: { reason: data.reason },
    });
    await writeAudit(ctx.db as never, {
      actorId: context.userId,
      actorEmail: ctx.email,
      action: "evaluation.reopened",
      entityType: "interview_evaluation",
      entityId: data.evaluationId,
      applicationId: prior?.application_id ?? null,
      oldValue: { status: prior?.status ?? null, final_result: prior?.final_result ?? null },
      newValue: { status: "Reopened", reason: data.reason },
    });
    return { ok: true };
  });

export const getScorecardWeights = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = await evaluatorContext(context.userId);
    const { data } = await ctx.db.from("scorecard_weights").select("*").eq("id", true).maybeSingle();
    return {
      weights: { ...DEFAULT_WEIGHTS, ...((data?.weights as Partial<Weights>) ?? {}) },
      thresholds: (data?.thresholds as Record<string, number>) ?? { approve: 80, retake: 65 },
      isAdmin: ctx.isAdmin,
    };
  });

export const updateScorecardWeights = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        weights: z.record(z.string(), z.number().min(0).max(100)),
        thresholds: z.record(z.string(), z.number().min(0).max(100)),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.isAdmin) throw new Error("Admin access required.");
    const { error } = await ctx.db
      .from("scorecard_weights")
      .update({
        weights: data.weights as never,
        thresholds: data.thresholds as never,
        updated_at: new Date().toISOString(),
      })
      .eq("id", true);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * Sends the candidate-facing result email. Only runs when the evaluator
 * presses and confirms "Send Result" — never during autosave or edits.
 */
export const sendResultEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({ evaluationId: z.string().uuid(), force: z.boolean().optional().default(false) })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.isEvaluator && !ctx.isAdmin) {
      throw new Error("Evaluator permission is required to send results.");
    }
    const { db } = ctx;
    const { data: evaluation } = await db
      .from("interview_evaluations")
      .select(
        "id, application_id, status, final_result, sections, comments, not_approved_reasons, retake_date, retake_time",
      )
      .eq("id", data.evaluationId)
      .maybeSingle();
    if (!evaluation) throw new Error("Evaluation not found.");

    const { data: app } = await db
      .from("applications")
      .select("id, source, country_code")
      .eq("id", evaluation.application_id)
      .maybeSingle();
    if (!countryAllowed(ctx, app?.country_code, app?.source)) {
      throw new Error("This candidate is outside the countries assigned to your account.");
    }

    const sections = (evaluation.sections ?? {}) as Record<string, Record<string, unknown>>;
    const reasons = Array.isArray(evaluation.not_approved_reasons)
      ? (evaluation.not_approved_reasons as string[])
      : [];
    const kind = FOLLOW_UP_KIND[evaluation.final_result ?? ""];
    if (!kind) throw new Error("Select a final result before sending the email.");

    const areas = resultAreas(kind, sections, evaluation.comments);

    const eligibleAgainDate =
      kind === "not_approved"
        ? String(sections["result"]?.["eligible_again_date"] ?? evaluation.retake_date ?? "")
        : kind === "retake"
          ? evaluation.retake_date
          : null;

    if (!isLockedStatus(evaluation.status)) {
      throw new Error("Finish the interview first — the result email is sent automatically when you confirm and finish.");
    }
    const { sendFollowUp } = await import("./candidate-admin.functions");
    const delivery = kind === "approved"
      ? await deliverApproved(db, { applicationId: evaluation.application_id, evaluationId: evaluation.id, sections, actorId: context.userId, force: data.force })
      : await sendFollowUp(db, {
      applicationId: evaluation.application_id,
      evaluationId: evaluation.id,
      kind,
      areas,
      reasons,
      finalFilter: null,
      actorId: context.userId,
      eligibleAgainDate: eligibleAgainDate || null,
      retakeTime: kind === "retake" ? evaluation.retake_time : null,
      force: data.force,
    });

    await audit(db, {
      evaluationId: evaluation.id,
      actorId: context.userId,
      actorEmail: ctx.email,
      action: delivery.ok ? "result_email_sent" : "result_email_failed",
      details: { kind, status: delivery.status },
    });

    return delivery;
  });

/* ------------------------------ Interviews agenda ----------------------------- */

const AGENDA_DAYS_BACK = 365;

/**
 * Interviews screen: one row per Recruitment appointment (each Calendly invitee
 * is its own appointment), plus evaluations that never had a booking. Screening
 * is never required to appear here or to be evaluated.
 */
export const listInterviewAgenda = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.canView) throw new Error("You do not have access to interview evaluations.");
    const { db } = ctx;
    const since = new Date(Date.now() - AGENDA_DAYS_BACK * 86400000).toISOString();

    const appSelect =
      "id, full_name, email, phone, country, country_code, city, city_other, source, submitted_at, archived_at, cities(name), ai_evaluations(cefr), recruitment_progress(work_modality)";
    const evalSelect =
      "interview_evaluations(id, status, final_result, evaluator_id, total_score, compliance_score, appointment_id, attempt_number)";

    const [apptRes, evalRes, staffRes, settingsRes] = await Promise.all([
      db
        .from("appointments")
        .select(
          `id, application_id, starts_at, ends_at, status, meeting_link, notes, calendly_event_uri, calendly_event_name, calendly_host_name, interviewers(full_name), applications(${appSelect}, ${evalSelect})`,
        )
        .eq("stage", "recruitment")
        .neq("status", "Rescheduled")
        .gte("starts_at", since)
        .order("starts_at", { ascending: false })
        .limit(2000),
      db
        .from("interview_evaluations")
        .select(
          `id, status, final_result, evaluator_id, total_score, compliance_score, attempt_number, started_at, applications(${appSelect}, appointments(id, status, stage))`,
        )
        .order("attempt_number", { ascending: false })
        .limit(2000),
      db.from("staff_profiles").select("user_id, full_name, email"),
      db
        .from("interview_settings")
        .select("calendly_last_synced_at, calendly_last_attempt_at, calendly_last_sync_result, calendly_last_sync_error")
        .eq("id", true)
        .maybeSingle(),
    ]);
    if (apptRes.error) throw new Error(apptRes.error.message);
    if (evalRes.error) throw new Error(evalRes.error.message);

    const staffById = new Map((staffRes.data ?? []).map((s) => [s.user_id, s.full_name || s.email]));
    type AppRow = {
      id: string;
      full_name: string;
      email: string;
      phone: string;
      country: string;
      country_code: string | null;
      city: string;
      city_other: string | null;
      source: string;
      submitted_at?: string | null;
      archived_at: string | null;
      cities: { name: string } | { name: string }[] | null;
      ai_evaluations: { cefr: string | null } | { cefr: string | null }[] | null;
      recruitment_progress: { work_modality: string | null } | { work_modality: string | null }[] | null;
    };
    const base = (app: AppRow) => ({
      applicationId: app.id,
      fullName: app.full_name,
      email: app.email,
      phone: app.phone,
      country: app.country || "",
      countryCode: app.country_code,
      city: one(app.cities)?.name ?? app.city_other ?? app.city ?? "",
      lob: one(app.recruitment_progress)?.work_modality ?? null,
      cefr: one(app.ai_evaluations)?.cefr ?? null,
    });
    type Ev = {
      id: string;
      status: string;
      final_result: string | null;
      evaluator_id: string;
      total_score: number | null;
      compliance_score: number | null;
      appointment_id?: string | null;
      attempt_number: number;
    };
    const evalFields = (e: Ev | null) => ({
      evaluationId: e?.id ?? null,
      evaluationStatus: e?.status ?? "Not started",
      finalResult: e?.final_result ?? null,
      totalScore: e?.total_score ?? null,
      complianceScore: e?.compliance_score ?? null,
      evaluatorId: e?.evaluator_id ?? null,
      evaluatorName: e?.evaluator_id ? (staffById.get(e.evaluator_id) ?? "") : "",
    });

    const appts = apptRes.data ?? [];
    // Latest appointment per application, so the latest attempt maps to it.
    const latestByApp = new Map<string, string>();
    const apptIdsByApp = new Map<string, Set<string>>();
    for (const a of appts) {
      if (!latestByApp.has(a.application_id)) latestByApp.set(a.application_id, a.id);
      const set = apptIdsByApp.get(a.application_id) ?? new Set<string>();
      set.add(a.id);
      apptIdsByApp.set(a.application_id, set);
    }

    const rows = appts.flatMap((a) => {
      const app = one(a.applications) as (AppRow & { interview_evaluations: Ev[] | null }) | null;
      if (!app || app.archived_at) return [];
      if (!countryAllowed(ctx, app.country_code, app.source)) return [];
      const evals = [...(app.interview_evaluations ?? [])].sort((x, y) => (y.attempt_number ?? 1) - (x.attempt_number ?? 1));
      const own = apptIdsByApp.get(app.id) ?? new Set<string>();
      let evaluation = evals.find((e) => e.appointment_id === a.id) ?? null;
      if (!evaluation && latestByApp.get(app.id) === a.id) {
        evaluation = evals.find((e) => !e.appointment_id || !own.has(e.appointment_id)) ?? null;
      }
      const interviewer = one(a.interviewers);
      return [
        {
          kind: "appointment" as const,
          key: a.id,
          appointmentId: a.id as string | null,
          startsAt: a.starts_at as string | null,
          appointmentStatus: a.status as string | null,
          source: interviewOrigin(a),
          eventName: a.calendly_event_name,
          host: a.calendly_host_name ?? interviewer?.full_name ?? null,
          meetingLink: a.meeting_link?.startsWith("http") ? a.meeting_link : null,
          screeningCompleted: Boolean(app.submitted_at),
          ...base(app),
          ...evalFields(evaluation),
        },
      ];
    });

    const seen = new Set<string>();
    const unscheduled = (evalRes.data ?? []).flatMap((e) => {
      const app = one(e.applications) as (AppRow & { appointments: { id: string; status: string; stage: string }[] | null }) | null;
      if (!app || app.archived_at || seen.has(app.id)) return [];
      seen.add(app.id);
      if (!countryAllowed(ctx, app.country_code, app.source)) return [];
      const booked = (app.appointments ?? []).some((x) => x.stage === "recruitment" && x.status !== "Rescheduled");
      if (booked) return [];
      return [
        {
          kind: "unscheduled" as const,
          key: `eval-${e.id}`,
          appointmentId: null as string | null,
          startsAt: null as string | null,
          appointmentStatus: null as string | null,
          source: "Manual" as InterviewOrigin,
          eventName: null as string | null,
          host: null as string | null,
          meetingLink: null as string | null,
          screeningCompleted: Boolean(app.submitted_at),
          startedAt: e.started_at,
          ...base(app),
          ...evalFields(e as Ev),
        },
      ];
    });

    const settings = settingsRes.data;
    return {
      rows,
      unscheduled,
      evaluators: (staffRes.data ?? []).map((s) => ({ id: s.user_id, name: s.full_name || s.email })),
      sync: {
        configured: Boolean(process.env["CALENDLY_API_TOKEN"]),
        lastSyncedAt: settings?.calendly_last_synced_at ?? null,
        lastAttemptAt: settings?.calendly_last_attempt_at ?? null,
        lastError: settings?.calendly_last_sync_error ?? null,
        lastResult: (settings?.calendly_last_sync_result ?? null) as {
          account?: string;
          eventTypes?: string[];
          rangeFrom?: string;
          scanned?: number;
          invitees?: number;
          activeInvitees?: number;
          created?: number;
          updated?: number;
          candidatesCreated?: number;
        } | null,
      },
    };
  });

/**
 * Pulls Calendly bookings into Interviews. Never sends emails or changes the
 * pipeline. "auto" runs at most every 5 minutes (claimed atomically so two open
 * screens do not sync at once) and looks back 2 days; "manual" looks back 7 days. Future bookings are always included.
 */
export const syncCalendlyNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ mode: z.enum(["auto", "manual"]) }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.isEvaluator) throw new Error("Evaluator permission is required to sync Calendly.");
    const { calendlyConfigured, syncCalendly } = await import("./calendly.server");
    if (!calendlyConfigured()) throw new Error("Calendly is not connected (the Calendly token is missing).");
    if (data.mode === "auto") {
      const cutoff = new Date(Date.now() - 5 * 60000).toISOString();
      const { data: claimed } = await ctx.db
        .from("interview_settings")
        .update({ calendly_last_attempt_at: new Date().toISOString() })
        .eq("id", true)
        .or(`calendly_last_attempt_at.is.null,calendly_last_attempt_at.lt.${cutoff}`)
        .select("id");
      if (!claimed?.length) return { skipped: true as const };
    }
    const result = await syncCalendly({ sinceDays: data.mode === "auto" ? 2 : 7, sendEmails: false });
    if (data.mode === "manual") {
      await writeAudit(ctx.db, {
        actorId: context.userId,
        action: "calendly.synced",
        entityType: "appointment",
        newValue: { ...result, unmatched: result.unmatched.length },
      });
    }
    return { skipped: false as const, ...result };
  });

/** Finds applicants to start a manual (unscheduled) evaluation; screening not required. */
export const searchApplicantsForEvaluation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ term: z.string().trim().min(2).max(120) }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.isEvaluator) throw new Error("Evaluator permission is required.");
    const term = data.term.replace(/[%,()]/g, " ").trim();
    const { data: apps, error } = await ctx.db
      .from("applications")
      .select("id, full_name, email, country, country_code, source, status")
      .is("archived_at", null)
      .or(`full_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`)
      .order("created_at", { ascending: false })
      .limit(15);
    if (error) throw new Error(error.message);
    return (apps ?? [])
      .filter((a) => countryAllowed(ctx, a.country_code, a.source))
      .slice(0, 10)
      .map((a) => ({ id: a.id, fullName: a.full_name, email: a.email, country: a.country, status: a.status }));
  });


/** Staff mark/unmark an interview as an internal test record (kept, flagged in exports). */
export const setEvaluationTest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ evaluationId: z.string().uuid(), isTest: z.boolean() }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.isEvaluator) throw new Error("Evaluator permission is required.");
    const { error } = await ctx.db.from("interview_evaluations").update({ is_test: data.isTest }).eq("id", data.evaluationId);
    if (error) throw new Error(error.message);
    await audit(ctx.db, { evaluationId: data.evaluationId, actorId: context.userId, actorEmail: ctx.email, action: data.isTest ? "marked_test" : "unmarked_test", details: {} });
    return { ok: true };
  });

const exportInput = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  country: z.string().max(10).optional().default(""),
  modality: z.enum(["", "ONLINE", "PRESENCIAL"]).optional().default(""),
});

/** One row per interview evaluation, in the exact export column contract. */
export const exportInterviewRows = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => exportInput.parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.isEvaluator) throw new Error("You do not have access to interview exports.");
    const { db } = ctx;
    const X = await import("./interview-export");
    type Row = {
      id: string; application_id: string; appointment_id: string | null; status: string; interview_date: string | null;
      submitted_at: string | null; started_at: string; final_result: string | null; not_approved_reasons: unknown;
      not_approved_other: string | null; retake_reason: string | null; evaluator_id: string; decided_by: string | null;
      sections: Record<string, Record<string, unknown>> | null; is_test: boolean;
      applications: { full_name: string; email: string; phone: string; country_code: string | null; source: string; recruitment_progress: { work_modality: string | null } | { work_modality: string | null }[] | null } | null;
      appointments: { starts_at: string; calendly_event_uri: string | null } | null;
    };
    const rows: Row[] = [];
    for (let page = 0; page < 50; page++) {
      const { data: chunk, error } = await db
        .from("interview_evaluations")
        .select("id, application_id, appointment_id, status, interview_date, submitted_at, started_at, final_result, not_approved_reasons, not_approved_other, retake_reason, evaluator_id, decided_by, sections, is_test, applications(full_name, email, phone, country_code, source, recruitment_progress(work_modality)), appointments(starts_at, calendly_event_uri)")
        .order("started_at", { ascending: true })
        .range(page * 1000, page * 1000 + 999);
      if (error) throw new Error(error.message);
      rows.push(...((chunk ?? []) as unknown as Row[]));
      if (!chunk || chunk.length < 1000) break;
    }
    const ids = [...new Set(rows.flatMap((r) => [r.decided_by, r.evaluator_id]).filter(Boolean))] as string[];
    const { data: staff } = ids.length ? await db.from("staff_profiles").select("user_id, full_name").in("user_id", ids) : { data: [] };
    const names = new Map((staff ?? []).map((s) => [s.user_id, s.full_name]));
    const out = [];
    for (const r of rows) {
      const a = r.applications;
      if (!a) continue;
      if (ctx.allowedCountries && a.country_code && !ctx.allowedCountries.includes(a.country_code)) continue;
      const cand = r.sections?.["candidate"] ?? {};
      const country = a.country_code || String(cand["country"] ?? "") || null;
      const prog = Array.isArray(a.recruitment_progress) ? a.recruitment_progress[0] : a.recruitment_progress;
      const modalidad = X.exportModality(String(cand["lob"] ?? "") || prog?.work_modality);
      const fecha = r.interview_date || (r.appointments?.starts_at ?? r.started_at).slice(0, 10);
      if (data.from && fecha < data.from) continue;
      if (data.to && fecha > data.to) continue;
      if (data.country && country !== data.country) continue;
      if (data.modality && modalidad !== data.modality) continue;
      const resultado = X.exportResult(r.final_result, r.status);
      const reasons = Array.isArray(r.not_approved_reasons) ? (r.not_approved_reasons as string[]) : [];
      const razon = resultado === "Not approved" ? [...reasons, r.not_approved_other ?? ""].filter((x) => String(x).trim()).join("; ")
        : resultado === "Retake required" ? (r.retake_reason ?? "") : "";
      const referred = String(cand["referred"] ?? "") === "Yes";
      const origen = referred ? "referido" : String(cand["referral_source"] ?? "") || (a.source === "calendly" ? "campaña" : a.source === "manual" ? "otro" : a.source);
      const uri = r.appointments?.calendly_event_uri ?? "";
      out.push({
        evaluation_id: r.id,
        application_id: r.application_id,
        event_id: uri ? uri.split("/").pop() ?? "" : r.appointment_id ?? "",
        fecha_entrevista: fecha,
        submitted_at: r.submitted_at ? new Date(r.submitted_at).toISOString() : "",
        nombre_completo: a.full_name,
        correo: a.email.trim().toLowerCase(),
        telefono: a.phone.replace(/\D/g, ""),
        pais: country ? X.COUNTRY_NAMES_ES[country] ?? country : "",
        modalidad,
        sucursal: modalidad === "ONLINE" ? "" : String(cand["branch"] ?? ""),
        resultado,
        razon_no_aprobado: razon,
        entrevistador: names.get(r.decided_by ?? r.evaluator_id) ?? names.get(r.evaluator_id) ?? "",
        origen_lead: origen,
        es_prueba: r.is_test ? "TRUE" : "FALSE",
      });
    }
    out.sort((x, y) => (x.fecha_entrevista + x.submitted_at).localeCompare(y.fecha_entrevista + y.submitted_at));
    return { rows: out, incomplete: out.filter((o) => !o.pais || !o.modalidad || (o.modalidad === "PRESENCIAL" && !o.sucursal)).length };
  });

/** Pending Coaches retakes from today on, with how many share each hour. */
export const listRetakeAgenda = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.canView) throw new Error("You do not have access to interview evaluations.");
    const today = centralAmericaToday(Date.now());
    const { data: rows, error } = await ctx.db
      .from("interview_evaluations")
      .select("id, application_id, retake_date, retake_time, attempt_number, applications(full_name, email, phone, country_code, source)")
      .eq("status", "Retake pending")
      .gte("retake_date", today)
      .order("retake_date", { ascending: true })
      .limit(1000);
    if (error) throw new Error(error.message);
    const all = (rows ?? []).map((r) => {
      const app = one(r.applications);
      return {
        id: r.id,
        applicationId: r.application_id,
        date: r.retake_date,
        time: normalizeRetakeTime(r.retake_time),
        attempt: r.attempt_number,
        fullName: app?.full_name ?? "Candidate",
        email: app?.email ?? "",
        phone: app?.phone ?? "",
        countryCode: app?.country_code ?? null,
        source: app?.source ?? null,
      };
    });
    return {
      today,
      cap: RETAKE_HOUR_CAP,
      canEdit: ctx.isEvaluator,
      // The hour limit is shared by the whole team, so the load counts every country.
      load: retakeLoad(all),
      rows: all
        .filter((r) => countryAllowed(ctx, r.countryCode, r.source))
        .map(({ source: _source, ...r }) => r),
    };
  });

/** Sets or moves the time of a pending retake and emails the candidate the date and time once. */
export const setRetakeTime = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        evaluationId: z.string().uuid(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    const ctx = await evaluatorContext(context.userId);
    if (!ctx.isEvaluator) throw new Error("Evaluator permission is required to schedule retakes.");
    const { db } = ctx;
    const { data: current } = await db
      .from("interview_evaluations")
      .select("id, application_id, status, retake_date, retake_time, applications(full_name, email, country_code, source)")
      .eq("id", data.evaluationId)
      .maybeSingle();
    if (!current) throw new Error("Evaluation not found.");
    const app = one(current.applications);
    if (!countryAllowed(ctx, app?.country_code, app?.source))
      throw new Error("This candidate is outside the countries assigned to your account.");
    if (current.status !== "Retake pending") throw new Error("This retake is no longer pending.");
    if (data.date < centralAmericaToday(Date.now())) throw new Error("Choose today or a future date.");
    const previousTime = normalizeRetakeTime(current.retake_time);
    if (current.retake_date === data.date && previousTime === data.time)
      throw new Error("The retake is already scheduled at that date and time.");
    const problem = retakeSlotProblem({
      date: data.date,
      time: data.time,
      load: await pendingRetakeLoad(db, data.date, data.evaluationId),
    });
    if (problem) throw new Error(problem);

    // Claim the new slot before emailing: only the request that actually changes the row sends.
    let claim = db
      .from("interview_evaluations")
      .update({ retake_date: data.date, retake_time: data.time, last_edited_by: context.userId })
      .eq("id", data.evaluationId)
      .eq("status", "Retake pending");
    claim = current.retake_date ? claim.eq("retake_date", current.retake_date) : claim.is("retake_date", null);
    claim = current.retake_time ? claim.eq("retake_time", current.retake_time) : claim.is("retake_time", null);
    const { data: claimed, error } = await claim.select("id");
    if (error) throw new Error(error.message.includes("retake_hour_full") ? RETAKE_HOUR_FULL : error.message);
    if (!claimed?.length) throw new Error("Someone else just changed this retake. Reload and try again.");

    await audit(db, {
      evaluationId: data.evaluationId,
      actorId: context.userId,
      actorEmail: ctx.email,
      action: "retake_time_set",
      details: {
        from: { date: current.retake_date, time: previousTime },
        to: { date: data.date, time: data.time },
      },
    });

    if (!app?.email) return { ok: true as const, email: { ok: false, detail: "Saved. The candidate has no email on file." } };
    const { subject, html } = buildRetakeTimeEmail({
      fullName: app.full_name,
      date: data.date,
      time: data.time,
      previous: current.retake_date && previousTime ? { date: current.retake_date, time: previousTime } : null,
    });
    const { sendEmail } = await import("./notify.server");
    const result = await sendEmail({ to: app.email, subject, html, candidateName: app.full_name, result: "retake" });
    await db.from("candidate_emails").insert({
      application_id: current.application_id,
      evaluation_id: data.evaluationId,
      kind: "retake_time",
      to_email: app.email,
      subject,
      body: html,
      status: emailRowStatus(result),
      error_message: result.ok ? null : result.detail,
      http_status: result.httpStatus ?? null,
      response_message: result.detail,
      sent_by: context.userId,
    });
    return { ok: true as const, email: { ok: result.ok, detail: result.detail } };
  });
