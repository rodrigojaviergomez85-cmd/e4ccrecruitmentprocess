import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const tokenSchema = z.object({ token: z.string().min(20).max(200) });

/** Candidate-facing context for a scheduling link. Reveals nothing about others. */
export const getSchedulingContext = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => tokenSchema.parse(d))
  .handler(async ({ data }) => {
    const { resolveToken, candidateContext, getSettings, timezoneForCountry, appointmentDetails, assertBookingReady } =
      await import("./scheduling.server");

    let applicationId: string;
    let client: Awaited<ReturnType<typeof resolveToken>>["client"];
    try {
      const resolved = await resolveToken(data.token);
      applicationId = resolved.applicationId;
      client = resolved.client;
    } catch (e) {
      // Invalid/expired links are a normal state, not a crash: return it as data.
      return { invalid: (e as Error).message } as const;
    }
    const ctx = await candidateContext(applicationId);

    const settings = await getSettings();
    const { data: rollout } = await client
      .from("interview_settings")
      .select("native_booking_enabled")
      .eq("id", true)
      .single();

    const { data: existing } = await client
      .from("appointments")
      .select("id")
      .eq("application_id", applicationId)
      .in("status", ["Scheduled", "Confirmed"])
      .maybeSingle();

    const appointment = existing ? await appointmentDetails(existing.id) : null;
    // The invite is sent before the checklist is done: tell the page so it can send the candidate there instead of failing.
    const bookingReady = ctx.eligible ? await assertBookingReady(applicationId).then(() => true, () => false) : false;

    return {
      invalid: null,
      applicationId: ctx.eligible ? applicationId : null,
      bookingReady,

      firstName: ctx.application.full_name.split(" ")[0] ?? ctx.application.full_name,
      fullName: ctx.application.full_name,
      email: ctx.application.email,
      eligible: ctx.eligible,
      nativeBookingEnabled: rollout?.native_booking_enabled ?? false,
      organizationTimezone: settings.timezone,
      suggestedTimezone: timezoneForCountry(ctx.application.country_code),
      durationMinutes: settings.duration_minutes,
      allowReapplyDays: settings.allow_reapply_days,
      appointment: appointment
        ? {
            id: appointment.id,
            startsAt: appointment.starts_at,
            endsAt: appointment.ends_at,
            status: appointment.status,
            meetingLink: appointment.meeting_link,
            interviewer: appointment.interviewer?.full_name ?? null,
            candidateTimezone: appointment.candidate_timezone,
          }
        : null,
    };
  });

export const listSchedulingSlots = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => tokenSchema.parse(d))
  .handler(async ({ data }) => {
    const { resolveToken, assertBookingReady, availableSlots } =
      await import("./scheduling.server");
    const { applicationId } = await resolveToken(data.token);
    const ctx = await assertBookingReady(applicationId);
    // Eligibility is enforced on the server, never only hidden in the UI.
    if (!ctx.eligible) throw new Error("This account is not eligible to schedule an interview.");
    return availableSlots(ctx.application.country_code);
  });

export const bookInterview = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    tokenSchema
      .extend({
        startIso: z.string().datetime({ offset: true }),
        timezone: z.string().min(3).max(60),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { resolveToken, candidateContext, bookSlot } = await import("./scheduling.server");
    const { applicationId } = await resolveToken(data.token);
    const ctx = await candidateContext(applicationId);
    if (!ctx.eligible) throw new Error("This account is not eligible to schedule an interview.");
    return bookSlot({
      applicationId,
      startIso: data.startIso,
      candidateTimezone: data.timezone,
      countryCode: ctx.application.country_code,
    });
  });

/** Pulls the just-created Calendly booking into our appointments for this candidate. */
export const recordCalendlySchedule = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => tokenSchema.parse(d))
  .handler(async ({ data }) => {
    const { resolveToken } = await import("./scheduling.server");
    const { applicationId } = await resolveToken(data.token);
    const { calendlyConfigured, syncCalendly } = await import("./calendly.server");
    if (!calendlyConfigured()) return { ok: false as const };
    const result = await syncCalendly({ applicationId, sinceDays: 1, sendEmails: true });
    return { ok: result.created + result.updated > 0 };
  });

export const cancelInterview = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    tokenSchema.extend({ reason: z.string().max(400).optional() }).parse(d),
  )
  .handler(async ({ data }) => {
    const { resolveToken, notifyBooking } = await import("./scheduling.server");
    const { applicationId, client } = await resolveToken(data.token);
    const { data: appt } = await client
      .from("appointments")
      .select("id")
      .eq("application_id", applicationId)
      .in("status", ["Scheduled", "Confirmed"])
      .maybeSingle();
    if (!appt) throw new Error("There is no active interview to cancel.");
    await client
      .from("appointments")
      .update({
        status: "Canceled",
        canceled_at: new Date().toISOString(),
        notes: data.reason ?? null,
      })
      .eq("id", appt.id);
    await client
      .from("reminder_logs")
      .update({ status: "skipped", provider_response: "appointment canceled" })
      .eq("appointment_id", appt.id)
      .eq("status", "pending");
    await notifyBooking(appt.id, "canceled");
    return { ok: true };
  });
