import { emailRowStatus, QUEUED_OR_SENT } from "./email-status";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Candidate-facing "E4CC Recruitment Process" checklist.
 * Authorization always uses the application id + the secret submit token that
 * only the candidate's own browser holds. Eligibility (CEFR B1+ or a recruiter
 * override) is validated here on the server, never in the UI.
 */

const ownerSchema = z.object({
  applicationId: z.string().uuid(),
  token: z.string().uuid(),
});

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function assertOwner(applicationId: string, token: string) {
  const db = await admin();
  const { data, error } = await db
    .from("applications")
    .select("id, full_name, email, submit_token, status, eligibility_override")
    .eq("id", applicationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.submit_token !== token) throw new Error("Application not found");
  return data;
}

/** Server-side eligibility gate for the whole recruitment process page. */
async function assertEligible(applicationId: string, token: string) {
  const app = await assertOwner(applicationId, token);
  const db = await admin();
  const { data: evaluation } = await db
    .from("ai_evaluations")
    .select("state, cefr")
    .eq("application_id", applicationId)
    .maybeSingle();
  const { isSchedulingEligible } = await import("./interviews");
  const eligible =
    app.eligibility_override === true
      ? true
      : app.eligibility_override === false
        ? false
        : evaluation?.state === "done" && isSchedulingEligible(evaluation.cefr);
  if (!eligible) throw new Error("This stage is not available for your application.");
  return { app, cefr: evaluation?.cefr ?? null, db };
}

export const MAX_REFERENCES = 5;

/** A supervisor phone must look like a real international number. */
export function validSupervisorPhone(phone: string) {
  const digits = phone.replace(/[^\d]/g, "");
  return digits.length >= 8 && digits.length <= 15;
}

function referenceComplete(row: {
  company: string;
  position: string;
  start_date: string | null;
  end_date: string | null;
  currently_working: boolean;
  supervisor_name: string;
  supervisor_phone: string;
  reason_for_leaving: string;
}) {
  return Boolean(
    row.company.trim() &&
    row.position.trim() &&
    row.supervisor_name.trim() &&
    validSupervisorPhone(row.supervisor_phone) &&
    row.reason_for_leaving.trim(),
  );
}

/** Device requirement: onsite coaches only confirm the device; online coaches
 * also need a measured internet speed and a System Information screenshot. */
export function deviceRequirementMet(progress: {
  work_modality: string | null;
  internet_test_passed: boolean;
  internet_override: boolean;
}) {
  if (progress.work_modality === "onsite") return true;
  if (progress.work_modality === "online")
    return progress.internet_test_passed || progress.internet_override;
  return false;
}

export function requirementsFor(
  progress: {
    work_modality: string | null;
    internet_test_passed: boolean;
    internet_override: boolean;
    resume_path: string | null;
  },
  referencesComplete: boolean,
) {
  const items = [
    { key: "position", label: "Position selected", done: Boolean(progress.work_modality) },
    { key: "internet", label: "Internet test passed", done: deviceRequirementMet(progress) },
    { key: "resume", label: "Resume uploaded", done: Boolean(progress.resume_path) },
    { key: "references", label: "One work reference completed", done: referencesComplete },
  ];
  return { items, unlocked: items.every((i) => i.done) };
}

type Db = Awaited<ReturnType<typeof admin>>;

async function loadState(db: Db, applicationId: string) {
  await db
    .from("recruitment_progress")
    .upsert(
      { application_id: applicationId },
      { onConflict: "application_id", ignoreDuplicates: true },
    );
  await db
    .from("work_references")
    .upsert(
      { application_id: applicationId, slot: 1 },
      { onConflict: "application_id,slot", ignoreDuplicates: true },
    );
  const [{ data: progress }, { data: references }, { data: appointments }, { data: emails }] =
    await Promise.all([
      db.from("recruitment_progress").select("*").eq("application_id", applicationId).single(),
      db
        .from("work_references")
        .select("*")
        .eq("application_id", applicationId)
        .lte("slot", MAX_REFERENCES)
        .order("slot"),
      db
        .from("appointments")
        .select("id, starts_at, ends_at, status, candidate_timezone, meeting_link")
        .eq("application_id", applicationId)
        .in("status", ["Scheduled", "Confirmed"])
        .order("starts_at")
        .limit(1),
      db
        .from("candidate_emails")
        .select("status, error_message, created_at")
        .eq("application_id", applicationId)
        .eq("kind", "preparation")
        .order("created_at", { ascending: false })
        .limit(1),
    ]);
  const refs = (references ?? []).map((r) => {
    const { verification_notes: _notes, ...safe } = r;
    return safe;
  });
  const complete = refs.some((r) => referenceComplete(r));
  if (!progress) throw new Error("Recruitment progress not found.");
  const { items, unlocked } = requirementsFor(progress, complete);
  // Every mutation returns the full page state, so the candidate header keeps
  // rendering after a save.
  const [{ data: app }, { data: evaluation }] = await Promise.all([
    db
      .from("applications")
      .select("full_name, email, country_code")
      .eq("id", applicationId)
      .maybeSingle(),
    db.from("ai_evaluations").select("cefr").eq("application_id", applicationId).maybeSingle(),
  ]);
  const { data: settings } = await db
    .from("interview_settings")
    .select("native_booking_enabled, timezone")
    .eq("id", true)
    .maybeSingle();
  return {
    invalid: null,
    nativeBookingEnabled: settings?.native_booking_enabled ?? false,
    timezone: settings?.timezone ?? "America/El_Salvador",
    candidate: {
      fullName: app?.full_name ?? "",
      email: app?.email ?? "",
      cefr: evaluation?.cefr ?? null,
    },
    progress: progress,
    references: refs,
    requirements: items,
    unlocked,
    appointment: appointments?.[0] ?? null,
    preparationEmail: emails?.[0] ?? null,
  };
}

/** Sync the application status with the checklist state. */
async function syncStatus(
  db: Db,
  applicationId: string,
  unlocked: boolean,
  schedulingOpened: boolean,
) {
  const { data: app } = await db
    .from("applications")
    .select("status")
    .eq("id", applicationId)
    .maybeSingle();
  const current = app?.status;
  const protectedStatuses = [
    "Interview scheduled",
    "Interview completed",
    "No-show",
    "Canceled",
    "Interview",
    "Hired",
    "Rejected",
  ];
  if (current && protectedStatuses.includes(current)) return;
  const next = schedulingOpened ? "Scheduling opened" : unlocked ? "Ready to schedule" : null;
  if (next && next !== current) {
    await db.from("applications").update({ status: next }).eq("id", applicationId);
  }
}

export const getRecruitmentProcess = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ownerSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      const { db } = await assertEligible(data.applicationId, data.token);
      return await loadState(db, data.applicationId);
    } catch (e) {
      // Never throw across the RPC boundary: an invalid/ineligible link should
      // render the "not available" screen, not a blank error page.
      return {
        invalid:
          e instanceof Error ? e.message : "This stage is not available for your application.",
      } as const;
    }
  });

const confirmSchema = ownerSchema.extend({
  work_modality: z.enum(["online", "onsite"]).optional(),
  internet_download_mbps: z.number().min(0).max(10000).optional(),
  internet_upload_mbps: z.number().min(0).max(10000).optional(),
  internet_ping_ms: z.number().min(0).max(60000).optional(),
});

export const saveRecruitmentProgress = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => confirmSchema.parse(d))
  .handler(async ({ data }) => {
    const { db } = await assertEligible(data.applicationId, data.token);
    const { applicationId, token: _t, ...fields } = data;
    if (fields.work_modality) {
      // Once the recruiter set the LOB in the interview, the candidate cannot switch it from this page.
      const { data: interviews } = await db
        .from("interview_evaluations")
        .select("sections, attempt_number")
        .eq("application_id", applicationId)
        .order("attempt_number", { ascending: false });
      const { lobToSync } = await import("./interview-lob");
      const interviewLob = (interviews ?? [])
        .map((e) => (e.sections as Record<string, Record<string, unknown>> | null)?.["candidate"]?.["lob"])
        .find((lob) => lobToSync(lob, null));
      if (lobToSync(interviewLob, fields.work_modality))
        throw new Error("Your position was confirmed in your interview. Please contact our Recruitment Team to change it.");
    }
    const patch: Record<string, unknown> = { ...fields };
    if (fields.work_modality === "onsite") Object.assign(patch, { internet_test_passed: false });
    if (fields.internet_download_mbps != null && fields.internet_upload_mbps != null) {
      Object.assign(patch, {
        internet_tested_at: new Date().toISOString(),
        internet_test_passed:
          fields.internet_download_mbps >= 10 && fields.internet_upload_mbps >= 10,
      });
    }

    const { error: upsertError } = await db
      .from("recruitment_progress")
      .upsert({ application_id: applicationId, ...patch }, { onConflict: "application_id" });
    if (upsertError) throw new Error("We could not save your progress. Please try again.");

    const state = await loadState(db, applicationId);
    await syncStatus(
      db,
      applicationId,
      state.unlocked,
      state.progress.scheduling_status === "Scheduling opened",
    );
    return state;
  });

const referenceSchema = ownerSchema.extend({
  slot: z.number().int().min(1).max(MAX_REFERENCES),
  company: z.string().trim().max(120),
  position: z.string().trim().max(120),
  start_date: z.string().trim().max(20).nullable(),
  end_date: z.string().trim().max(20).nullable(),
  currently_working: z.boolean(),
  supervisor_name: z.string().trim().max(120),
  supervisor_position: z.string().trim().max(120).optional().default(""),
  supervisor_phone: z.string().trim().max(40),
  supervisor_email: z.string().trim().max(255).optional().default(""),
  reason_for_leaving: z.string().trim().max(500),
  may_contact: z.boolean(),
});

export const saveWorkReference = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => referenceSchema.parse(d))
  .handler(async ({ data }) => {
    const { db } = await assertEligible(data.applicationId, data.token);
    const { applicationId, token: _t, ...fields } = data;
    if (fields.supervisor_phone && !validSupervisorPhone(fields.supervisor_phone)) {
      const current = await loadState(db, applicationId);
      return {
        ...current,
        error: "Please enter a valid supervisor phone number in international format.",
      };
    }
    await db.from("work_references").upsert(
      {
        application_id: applicationId,
        ...fields,
        end_date: fields.currently_working ? null : fields.end_date || null,
        start_date: fields.start_date || null,
      },
      { onConflict: "application_id,slot" },
    );
    const state = await loadState(db, applicationId);
    await syncStatus(
      db,
      applicationId,
      state.unlocked,
      state.progress.scheduling_status === "Scheduling opened",
    );
    return state;
  });

const RESUME_TYPES = ["pdf", "doc", "docx"] as const;

export const createResumeUploadTarget = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    ownerSchema
      .extend({
        ext: z.enum(RESUME_TYPES),
        size: z
          .number()
          .int()
          .max(10 * 1024 * 1024),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { db } = await assertEligible(data.applicationId, data.token);
    const path = `${data.applicationId}/resume-${Date.now()}.${data.ext}`;
    const { data: signed, error } = await db.storage
      .from("candidate-media")
      .createSignedUploadUrl(path);
    if (error) throw new Error(error.message);
    return { path, token: signed.token };
  });

export const saveResume = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    ownerSchema
      .extend({ path: z.string().min(3).max(300), filename: z.string().min(1).max(200) })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { db } = await assertEligible(data.applicationId, data.token);
    if (!data.path.startsWith(`${data.applicationId}/`)) throw new Error("Invalid file path.");

    // Only one active resume: remove the previous file.
    const { data: current } = await db
      .from("recruitment_progress")
      .select("resume_path")
      .eq("application_id", data.applicationId)
      .maybeSingle();
    if (current?.resume_path && current.resume_path !== data.path) {
      await db.storage.from("candidate-media").remove([current.resume_path]);
    }

    await db.from("recruitment_progress").upsert(
      {
        application_id: data.applicationId,
        resume_path: data.path,
        resume_filename: data.filename,
        resume_uploaded_at: new Date().toISOString(),
      },
      { onConflict: "application_id" },
    );
    const state = await loadState(db, data.applicationId);
    await syncStatus(
      db,
      data.applicationId,
      state.unlocked,
      state.progress.scheduling_status === "Scheduling opened",
    );
    return state;
  });

const SYSTEM_INFO_TYPES = ["jpg", "jpeg", "png"] as const;

export const createSystemInfoUploadTarget = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    ownerSchema
      .extend({
        ext: z.enum(SYSTEM_INFO_TYPES),
        size: z
          .number()
          .int()
          .max(10 * 1024 * 1024),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { db } = await assertEligible(data.applicationId, data.token);
    const path = `${data.applicationId}/system-info-${Date.now()}.${data.ext}`;
    const { data: signed, error } = await db.storage
      .from("candidate-media")
      .createSignedUploadUrl(path);
    if (error) throw new Error(error.message);
    return { path, token: signed.token };
  });

export const saveSystemInfo = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    ownerSchema
      .extend({ path: z.string().min(3).max(300), filename: z.string().min(1).max(200) })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { db } = await assertEligible(data.applicationId, data.token);
    if (!data.path.startsWith(`${data.applicationId}/`)) throw new Error("Invalid file path.");

    // Only one active screenshot: remove the previous file.
    const { data: current } = await db
      .from("recruitment_progress")
      .select("system_info_path")
      .eq("application_id", data.applicationId)
      .maybeSingle();
    if (current?.system_info_path && current.system_info_path !== data.path) {
      await db.storage.from("candidate-media").remove([current.system_info_path]);
    }

    await db.from("recruitment_progress").upsert(
      {
        application_id: data.applicationId,
        system_info_path: data.path,
        system_info_filename: data.filename,
        system_info_uploaded_at: new Date().toISOString(),
      },
      { onConflict: "application_id" },
    );
    const state = await loadState(db, data.applicationId);
    await syncStatus(
      db,
      data.applicationId,
      state.unlocked,
      state.progress.scheduling_status === "Scheduling opened",
    );
    return state;
  });

/** Called when the candidate reaches the (server-unlocked) scheduling section. */
export const markSchedulingOpened = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ownerSchema.parse(d))
  .handler(async ({ data }) => {
    const { db } = await assertEligible(data.applicationId, data.token);
    const state = await loadState(db, data.applicationId);
    if (!state.unlocked) throw new Error("Requirements are not complete yet.");
    await db
      .from("recruitment_progress")
      .update({ scheduling_status: "Scheduling opened" })
      .eq("application_id", data.applicationId);
    await syncStatus(db, data.applicationId, true, true);
    return { ok: true };
  });

/**
 * Called by the candidate's browser right after the Calendly embed confirms a
 * booking, so the interview shows up for recruiters without waiting for a sync.
 */
export const recordCalendlyBooking = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ownerSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      await assertEligible(data.applicationId, data.token);
      const { calendlyConfigured, syncCalendly } = await import("./calendly.server");
      if (!calendlyConfigured()) return { ok: false as const };
      const result = await syncCalendly({
        applicationId: data.applicationId,
        sinceDays: 1,
        sendEmails: true,
      });
      return { ok: true as const, created: result.created, updated: result.updated };
    } catch {
      return { ok: false as const };
    }
  });

export const resendPreparationEmail = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ownerSchema.parse(d))
  .handler(async ({ data }) => {
    const { app, db } = await assertEligible(data.applicationId, data.token);
    const [{ data: appointment }, { data: progress }] = await Promise.all([
      db
        .from("appointments")
        .select("starts_at, candidate_timezone")
        .eq("application_id", data.applicationId)
        .in("status", ["Scheduled", "Confirmed"])
        .order("starts_at")
        .limit(1)
        .maybeSingle(),
      db
        .from("recruitment_progress")
        .select("work_modality")
        .eq("application_id", data.applicationId)
        .maybeSingle(),
    ]);
    if (!appointment) throw new Error("No confirmed interview was found.");
    const { data: last } = await db
      .from("candidate_emails")
      .select("status")
      .eq("application_id", data.applicationId)
      .eq("kind", "preparation")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { alreadyRequested } = await import("./email-status");
    if (alreadyRequested(last?.status))
      return {
        ok: true,
        status: last?.status ?? "accepted",
        detail: "Already requested; not sent again.",
        httpStatus: null,
      };
    const timezone = appointment.candidate_timezone || "UTC";
    const format = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat("en-US", { timeZone: timezone, ...options }).format(
        new Date(appointment.starts_at),
      );
    const { buildPreparationEmail } = await import("./candidate-emails");
    const { preparationRescheduleUrl } = await import("./scheduling.server");
    const rescheduleUrl = await preparationRescheduleUrl(data.applicationId);
    const message = buildPreparationEmail({
      fullName: app.full_name,
      interviewDate: format({ weekday: "long", year: "numeric", month: "long", day: "numeric" }),
      interviewTime: format({ hour: "numeric", minute: "2-digit" }),
      timezone,
      modality: progress?.work_modality === "onsite" ? "onsite" : "online",
      rescheduleUrl,
    });
    const { sendEmail } = await import("./notify.server");
    const delivery = await sendEmail({ to: app.email, ...message });
    await db
      .from("candidate_emails")
      .insert({
        application_id: data.applicationId,
        kind: "preparation",
        to_email: app.email,
        subject: message.subject,
        body: message.html,
        status: delivery.status === "accepted" ? "accepted" : delivery.ok ? "resent" : "failed",
        error_message: delivery.ok ? null : delivery.detail,
        http_status: delivery.httpStatus ?? null,
        response_message: delivery.detail,
      });
    return delivery;
  });

export const listProcessSlots = createServerFn({ method: "POST" })
  .inputValidator((v: unknown) => ownerSchema.parse(v))
  .handler(async ({ data }) => {
    const { db } = await assertEligible(data.applicationId, data.token);
    const state = await loadState(db, data.applicationId);
    if (!state.unlocked) throw new Error("Complete your requirements before booking.");
    const { assertBookingReady, availableSlots } = await import("./scheduling.server");
    const ctx = await assertBookingReady(data.applicationId);
    return availableSlots(ctx.application.country_code);
  });
export const bookProcessInterview = createServerFn({ method: "POST" })
  .inputValidator((v: unknown) =>
    ownerSchema
      .extend({
        startIso: z.string().datetime({ offset: true }),
        timezone: z.string().min(3).max(60),
      })
      .parse(v),
  )
  .handler(async ({ data }) => {
    await assertEligible(data.applicationId, data.token);
    const { assertBookingReady, bookSlot } = await import("./scheduling.server");
    const ctx = await assertBookingReady(data.applicationId);
    return bookSlot({
      applicationId: data.applicationId,
      startIso: data.startIso,
      candidateTimezone: data.timezone,
      countryCode: ctx.application.country_code,
    });
  });
