import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { STATUS_OPTIONS } from "./recruitment";
import { writeAudit } from "./audit.server";
import { staffTier } from "./roles";
import { canAccessCandidate } from "./candidate-access";
import { applicantSearchPattern, applicantSearchTerm, collectApplicantMatches, matchesApplicantSearch } from "./applicant-search";

async function assertStaff(userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [{ data, error }, { data: profile }] = await Promise.all([
    supabaseAdmin.from("user_roles").select("role").eq("user_id", userId),
    supabaseAdmin.from("staff_profiles").select("active").eq("user_id", userId).maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  if (!staffTier((data ?? []).map((r) => r.role as string)).isStaff)
    throw new Error("You do not have recruiter access.");
  if (profile && profile.active === false) throw new Error("Your account is deactivated.");
  return supabaseAdmin;
}

/** Staff context: role flags plus the countries the user may see (null = all countries). */
async function staffContext(userId: string) {
  const db = await assertStaff(userId);
  const [{ data: roleRows }, { data: countryRows }] = await Promise.all([
    db.from("user_roles").select("role").eq("user_id", userId),
    db.from("staff_countries").select("country_code").eq("user_id", userId),
  ]);
  const roles = (roleRows ?? []).map((r) => r.role as string);
  const isAdmin = roles.includes("admin");
  const assigned = (countryRows ?? []).map((r) => r.country_code);
  return {
    db,
    roles,
    isAdmin,
    allowedCountries: isAdmin || roles.includes("manager") ? null : assigned,
  };
}


export const getMyAccess = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const roles = (data ?? []).map((r) => r.role as string);
    const tier = staffTier(roles);
    return {
      isStaff: tier.isStaff,
      roles,
      role: tier.primary,
      isAdmin: tier.isAdmin,
      canEvaluate: tier.isAdmin || tier.isRecruitment || tier.isManager,
    };
  });

const filterSchema = z.object({
  search: z.string().max(120).optional(),
  country: z.string().max(80).optional(),
  cefr: z.string().max(10).optional(),
  status: z.string().max(40).optional(),
  experience: z.string().max(40).optional(),
  callcenterExperience: z.string().max(40).optional(),
  minScore: z.number().min(0).max(100).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  archived: z.boolean().optional(),
});

export const listCandidates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => filterSchema.parse(d ?? {}))
  .handler(async ({ context, data }) => {
    const { db, allowedCountries } = await staffContext(context.userId);
    let query = db
      .from("applications")
      .select(
        "id, full_name, email, phone, assigned_manager_id, country, country_code, city, city_other, city_id, teaching_experience, callcenter_experience, callcenter_experience_level, taught_children, status, submitted_at, created_at, archived_at, source, cities(name), ai_evaluations(cefr, overall_score, state, grammar_evidence), appointments(id, starts_at, status, stage, calendly_host_name, interviewers(full_name)), recruitment_progress(work_modality, internet_test_passed, internet_override, grammar_test_verified, resume_path), candidate_emails(kind, status), interview_evaluations(id)",
      )
      // A staff-recorded interview makes a portal draft an applicant too.
      .or("submitted_at.not.is.null,source.eq.calendly,source.eq.call,interview_evaluations.not.is.null")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });

    // Archived candidates are hidden unless the Archived filter is on.
    query = data.archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);

    // Country scoping is enforced server-side, never in the UI only.
    if (allowedCountries) {
      if (allowedCountries.length === 0) return [];
      query = query.in("country_code", allowedCountries);
    }

    const searchTerm = applicantSearchTerm(data.search ?? "");
    if (searchTerm) {
      const s = applicantSearchPattern(searchTerm);
      query = query.or(`full_name.ilike.%${s}%,email.ilike.%${s}%,phone.ilike.%${s}%`);
    }
    if (data.country) {
      if (allowedCountries && !allowedCountries.includes(data.country)) return [];
      query = query.eq("country_code", data.country);
    }
    if (data.status) query = query.eq("status", data.status);
    if (data.experience) query = query.eq("teaching_experience", data.experience);
    if (data.callcenterExperience)
      query = query.eq("callcenter_experience_level", data.callcenterExperience);
    if (data.from) query = query.gte("created_at", data.from);
    if (data.to) query = query.lte("created_at", data.to);

    const [rows, { data: staff }] = await Promise.all([
      collectApplicantMatches(async (from, to) => {
        const { data: page, error } = await query.range(from, to);
        if (error) throw new Error(error.message);
        return page ?? [];
      }, (row) => !searchTerm || matchesApplicantSearch(row, searchTerm)),
      db.from("staff_profiles").select("user_id, full_name, email"),
    ]);
    const staffName = new Map((staff ?? []).map((p) => [p.user_id, p.full_name || p.email]));

    return rows
      .map((row) => {
        const evaluation = Array.isArray(row.ai_evaluations)
          ? row.ai_evaluations[0]
          : row.ai_evaluations;
        const cityRel = Array.isArray(row.cities) ? row.cities[0] : row.cities;
        const appointment = (row.appointments ?? [])
          .filter((a) => a.status === "Scheduled" || a.status === "Confirmed")
          .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
        const appointmentInterviewer = appointment
          ? Array.isArray(appointment.interviewers)
            ? appointment.interviewers[0]
            : appointment.interviewers
          : null;
        const progress = Array.isArray(row.recruitment_progress) ? row.recruitment_progress[0] : row.recruitment_progress;
        const preparationEmail = (row.candidate_emails ?? []).filter((email) => email.kind === "preparation").at(-1);
        return {
          id: row.id,
          full_name: row.full_name,
          email: row.email,
          country: row.country,
          country_code: row.country_code,
          city: cityRel?.name ?? row.city_other ?? row.city,
          teaching_experience: row.teaching_experience,
          callcenter_experience: row.callcenter_experience,
          callcenter_experience_level: row.callcenter_experience_level,
          taught_children: row.taught_children,
          status: row.status,
          submitted_at: row.submitted_at,
          archived_at: row.archived_at,
          source: row.source,
          appointment_at: appointment?.starts_at ?? null,
          appointment_status: appointment?.status ?? null,
          interviewer: appointmentInterviewer?.full_name ?? null,
          cefr: evaluation?.cefr ?? null,
          overall_score: evaluation?.overall_score ?? null,
          evaluation_state: evaluation?.state ?? "pending",
          assessment_status:
            evaluation?.grammar_evidence && !Array.isArray(evaluation.grammar_evidence)
              ? ((evaluation.grammar_evidence as { assessment_status?: string })
                  .assessment_status ?? "Scored")
              : "Scored",
          work_modality: progress?.work_modality ?? null,
          internet_ready: Boolean(progress?.internet_test_passed || progress?.internet_override),
          grammar_pending: !progress?.grammar_test_verified,
          resume_uploaded: Boolean(progress?.resume_path),
          preparation_email_status: preparationEmail?.status ?? null,
          phone: row.phone,
          owner: row.assigned_manager_id ? (staffName.get(row.assigned_manager_id) ?? null) : null,
          appointments: [...(row.appointments ?? [])]
            .sort((a, b) => b.starts_at.localeCompare(a.starts_at))
            .map((a) => ({
              id: a.id,
              starts_at: a.starts_at,
              status: a.status,
              stage: a.stage,
              host: (Array.isArray(a.interviewers) ? a.interviewers[0] : a.interviewers)?.full_name ?? a.calendly_host_name ?? null,
            })),
        };
      })

      .filter((r) => (data.cefr ? r.cefr === data.cefr : true))
      .filter((r) => (data.minScore != null ? (r.overall_score ?? -1) >= data.minScore : true));
  });

/** Recorded history (audit log) for one applicant, scoped to the caller's countries. */
export const getApplicantActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const { db, allowedCountries, roles } = await staffContext(context.userId);
    const { data: app } = await db.from("applications").select("country_code, source").eq("id", data.id).maybeSingle();
    if (!app) throw new Error("Candidate not found.");
    if (!canAccessCandidate(allowedCountries, roles, app)) throw new Error("You do not have access to this candidate.");
    const { data: rows, error } = await db
      .from("audit_logs")
      .select("id, action, actor_email, actor_role, created_at")
      .eq("application_id", data.id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const getCandidate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const { db, allowedCountries, roles } = await staffContext(context.userId);
    const { data: app, error } = await db
      .from("applications")
      .select("*, cities(name), countries(name)")
      .eq("id", data.id)
      .single();
    if (error) throw new Error(error.message);
    if (!canAccessCandidate(allowedCountries, roles, app)) {
      throw new Error("You do not have access to this candidate.");
    }


    const [{ data: videos }, { data: transcripts }, { data: evaluation }, { data: progress }, { data: references }] =
      await Promise.all([
        db.from("videos").select("*").eq("application_id", data.id).order("slot"),
        db.from("transcripts").select("slot, content").eq("application_id", data.id),
        db.from("ai_evaluations").select("*").eq("application_id", data.id).maybeSingle(),
        db.from("recruitment_progress").select("*").eq("application_id", data.id).maybeSingle(),
        db.from("work_references").select("*").eq("application_id", data.id).order("slot"),
      ]);

    const withUrls = await Promise.all(
      (videos ?? []).map(async (v) => {
        const { data: signed } = await db.storage
          .from("candidate-media")
          .createSignedUrl(v.video_path, 3600);
        return {
          slot: v.slot,
          question: v.question,
          duration_seconds: v.duration_seconds,
          url: signed?.signedUrl ?? null,
          transcript: (transcripts ?? []).find((t) => t.slot === v.slot)?.content ?? null,
        };
      }),
    );

    // Short-lived signed URL only — resumes never get a public URL.
    let resumeUrl: string | null = null;
    if (progress?.resume_path) {
      const { data: signed } = await db.storage
        .from("candidate-media")
        .createSignedUrl(progress.resume_path, 600);
      resumeUrl = signed?.signedUrl ?? null;
    }
    let systemInfoUrl: string | null = null;
    if (progress?.system_info_path) {
      const { data: signed } = await db.storage
        .from("candidate-media")
        .createSignedUrl(progress.system_info_path, 600);
      systemInfoUrl = signed?.signedUrl ?? null;
    }

    const { submit_token: _token, ...safeApp } = app;
    const { referralNotesFor } = await import("./referrals.server");
    return {
      application: safeApp,
      referralNotes: await referralNotesFor(db, { applicationId: app.id, name: app.full_name, phones: [app.phone, app.phone_e164] }),
      videos: withUrls,
      evaluation,
      progress: progress ?? null,
      references: references ?? [],
      resumeUrl,
      systemInfoUrl,
    };
  });

/** Read-only file of an approved candidate: both interviews and the agreement that was sent. */
export const getCandidateFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const { db, allowedCountries, roles } = await staffContext(context.userId);
    const { data: app, error } = await db
      .from("applications")
      .select("id, country_code, source")
      .eq("id", data.id)
      .single();
    if (error) throw new Error(error.message);
    if (!canAccessCandidate(allowedCountries, roles, app)) {
      throw new Error("You do not have access to this candidate.");
    }

    const [interviews, managerEvaluations, agreements, emails] = await Promise.all([
      db
        .from("interview_evaluations")
        .select(
          "id, attempt_number, status, final_result, interview_date, submitted_at, evaluator_id, decided_by, sections, live_cefr, hiring_bonus, comments, red_flags, not_approved_reasons, not_approved_other, retake_reason, retake_date, handle_seconds, profile_tier, evaluation_jobs(*), evaluation_verbs(verb, correct, position)",
        )
        .eq("application_id", data.id)
        .eq("is_test", false)
        .order("attempt_number", { ascending: false }),
      db
        .from("manager_evaluations")
        .select(
          "id, attempt_number, status, final_decision, decision_reason, manager_id, evaluator_id, decided_by, demo_topic, evidence, checks, red_flags, internal_comments, improvement_areas, eligible_again_date, appointment_at, submitted_at, decided_at, handle_seconds, profile_tier",
        )
        .eq("application_id", data.id)
        .order("attempt_number", { ascending: false }),
      db
        .from("candidate_agreements")
        .select("id, kind, data, storage_path, document_status, email_status, error_message, generated_at, sent_at, created_at")
        .eq("application_id", data.id)
        .eq("is_test", false)
        .order("created_at", { ascending: false }),
      db
        .from("candidate_emails")
        .select("id, subject, status, to_email, created_at")
        .eq("application_id", data.id)
        .eq("kind", "training_welcome")
        .order("created_at", { ascending: false })
        .limit(10),
    ]);
    for (const r of [interviews, managerEvaluations, agreements, emails]) {
      if (r.error) throw new Error(r.error.message);
    }

    const staffIds = [
      ...new Set(
        [
          ...(interviews.data ?? []).flatMap((i) => [i.evaluator_id, i.decided_by]),
          ...(managerEvaluations.data ?? []).flatMap((m) => [m.manager_id, m.evaluator_id, m.decided_by]),
        ].filter((v): v is string => Boolean(v)),
      ),
    ];
    const names: Record<string, string> = {};
    if (staffIds.length) {
      const { data: profiles } = await db.from("staff_profiles").select("user_id, full_name, email").in("user_id", staffIds);
      for (const p of profiles ?? []) names[p.user_id] = p.full_name || p.email || "";
    }

    // Short-lived link only: agreements stay in the private bucket.
    const withLinks = await Promise.all(
      (agreements.data ?? []).map(async ({ storage_path, ...a }) => {
        let url: string | null = null;
        if (storage_path) {
          const { data: signed } = await db.storage.from("agreements").createSignedUrl(storage_path, 600);
          url = signed?.signedUrl ?? null;
        }
        return { ...a, url };
      }),
    );

    return {
      interviews: (interviews.data ?? []).map((i) => ({
        ...i,
        evaluatorName: names[i.decided_by ?? i.evaluator_id ?? ""] ?? null,
      })),
      managerEvaluations: (managerEvaluations.data ?? []).map((m) => ({
        ...m,
        managerName: names[m.decided_by ?? m.manager_id ?? m.evaluator_id ?? ""] ?? null,
      })),
      agreements: withLinks,
      welcomeEmails: emails.data ?? [],
    };
  });

const GRAMMAR_STATUSES = [
  "Not started",
  "Link opened",
  "Candidate marked as completed",
  "Verified by recruiter",
] as const;

export const updateGrammarTest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        applicationId: z.string().uuid(),
        grammar_test_score: z.number().int().min(0).max(100).nullable().optional(),
        grammar_test_verified: z.boolean().optional(),
        grammar_test_status: z.enum(GRAMMAR_STATUSES).optional(),
        grammar_test_notes: z.string().max(2000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    const { db } = await staffContext(context.userId);
    const { applicationId, ...rest } = data;
    const patch = JSON.parse(JSON.stringify(rest)) as Record<string, unknown>;
    const { error } = await db
      .from("recruitment_progress")
      .upsert(
        {
          application_id: applicationId,
          ...patch,
          ...(patch['grammar_test_verified'] ? { grammar_test_status: "Verified by recruiter" } : {}),
        },
        { onConflict: "application_id" },
      );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

const REFERENCE_STATUSES = [
  "Pending verification",
  "Contacted",
  "Verified",
  "Unable to verify",
  "Invalid reference",
] as const;

export const updateReferenceVerification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        applicationId: z.string().uuid(),
        slot: z.number().int().min(1).max(5),
        verification_status: z.enum(REFERENCE_STATUSES).optional(),
        verification_notes: z.string().max(2000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    const { db } = await staffContext(context.userId);
    const { applicationId, slot, ...rest } = data;
    const patch = JSON.parse(JSON.stringify(rest)) as {
      verification_status?: string;
      verification_notes?: string;
    };
    const { error } = await db
      .from("work_references")
      .update(patch)
      .eq("application_id", applicationId)
      .eq("slot", slot);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const overrideInternetRequirement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ applicationId: z.string().uuid(), approve: z.boolean(), note: z.string().trim().min(5).max(500) }).parse(d))
  .handler(async ({ context, data }) => {
    const { db, isAdmin, allowedCountries } = await staffContext(context.userId);
    if (!isAdmin) throw new Error("Only an administrator can approve an Internet exception.");
    const { data: app } = await db.from("applications").select("country_code").eq("id", data.applicationId).single();
    if (allowedCountries && !allowedCountries.includes(app?.country_code ?? "")) throw new Error("You do not have access to this candidate.");
    const now = new Date().toISOString();
    const { error } = await db.from("recruitment_progress").upsert({ application_id: data.applicationId, internet_override: data.approve, internet_override_note: data.note, internet_override_by: context.userId, internet_override_at: now }, { onConflict: "application_id" });
    if (error) throw new Error(error.message);
    await db.from("audit_logs").insert({ actor_id: context.userId, action: data.approve ? "internet_override_approved" : "internet_override_removed", entity_type: "application", entity_id: data.applicationId, details: { note: data.note } });
    return { ok: true };
  });


/** Lets full staff (Recruitment, Manager, Admin) correct what the applicant typed in the screening form. */
export const updateCandidateInfo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        full_name: z.string().trim().min(2).max(150),
        email: z.string().trim().email().max(255),
        phone: z.string().trim().min(4).max(40),
        city: z.string().trim().max(120),
        teaching_experience: z.string().trim().max(60),
        callcenter_experience_level: z.string().trim().max(60),
        taught_children: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    const { db, allowedCountries, isAdmin, roles } = await staffContext(context.userId);
    const { data: app } = await db
      .from("applications")
      .select("country_code, source, full_name, email, phone, city, teaching_experience, callcenter_experience_level, taught_children")
      .eq("id", data.id)
      .single();
    if (!app || !canAccessCandidate(allowedCountries, roles, app))
      throw new Error("You do not have access to this candidate.");
    const { id, ...patch } = data;
    const update = {
      ...patch,
      email: patch.email.toLowerCase(),
      callcenter_experience: patch.callcenter_experience_level !== "No experience",
    };
    const { error } = await db.from("applications").update(update).eq("id", id);
    if (error) throw new Error(error.message);
    const { country_code: _c, source: _source, ...old } = app;
    await writeAudit(db as never, {
      actorId: context.userId,
      action: isAdmin ? "application.info_edited_by_admin" : "application.info_edited",
      entityType: "application",
      entityId: id,
      applicationId: id,
      oldValue: old,
      newValue: update,
    });
    return { ok: true };
  });

export const updateCandidateStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: z.string().uuid(), status: z.enum(STATUS_OPTIONS) }).parse(d),
  )
  .handler(async ({ context, data }) => {
    const { db, allowedCountries, isAdmin, roles } = await staffContext(context.userId);
    const { data: app } = await db
      .from("applications")
      .select("country_code, source, status")
      .eq("id", data.id)
      .single();
    if (!app || !canAccessCandidate(allowedCountries, roles, app)) {
      throw new Error("You do not have access to this candidate.");
    }
    const { error } = await db
      .from("applications")
      .update({ status: data.status })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    await writeAudit(db as never, {
      actorId: context.userId,
      action: isAdmin ? "application.status_changed_by_admin" : "application.status_changed",
      entityType: "application",
      entityId: data.id,
      applicationId: data.id,
      oldValue: { status: app.status },
      newValue: { status: data.status },
    });
    return { ok: true };
  });


export const rerunAnalysis = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    await assertStaff(context.userId);
    const { runAnalysisForApplication } = await import("./candidate.functions");
    return runAnalysisForApplication(data.id);
  });
