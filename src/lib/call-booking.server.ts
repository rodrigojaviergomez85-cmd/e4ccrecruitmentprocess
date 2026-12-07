/** Server-only: booking through the Coaches phone-call link. */
import { writeAudit } from "./audit.server";
import { CALL_BOOKING_MESSAGES, callBookingBlock } from "./call-booking";
import { ACTIVE_APPOINTMENT_STATUSES } from "./interviews";
import { isValidE164, toE164 } from "./locations";
import { availableSlots, bookSlot, db } from "./scheduling.server";

export type CallBookingInput = {
  fullName: string;
  email: string;
  dialCode: string;
  phoneCountry: string;
  phoneLocal: string;
  countryCode: string;
  modality: "online" | "onsite";
  startIso: string;
  timezone: string;
};

async function bookingOpen() {
  const client = await db();
  const { data } = await client
    .from("interview_settings")
    .select("native_booking_enabled")
    .eq("id", true)
    .maybeSingle();
  return Boolean(data?.native_booking_enabled);
}

export async function callBookingSlots(countryCode: string | null) {
  if (!(await bookingOpen())) throw new Error("Online booking is not available right now.");
  return availableSlots(countryCode);
}

export async function bookCallSlot(input: CallBookingInput) {
  const client = await db();
  const phone = toE164(input.dialCode, input.phoneLocal);
  if (!isValidE164(phone)) throw new Error("Please go back and enter a valid phone number.");
  const { data: country } = await client
    .from("countries")
    .select("code, name")
    .eq("code", input.countryCode)
    .eq("active", true)
    .maybeSingle();
  if (!country) throw new Error("Please go back and select your country.");

  // Check the time first, so a full slot never leaves a profile behind.
  const startIso = new Date(input.startIso).toISOString();
  const slots = await callBookingSlots(country.code);
  if (!slots.some((s) => s.startIso === startIso))
    throw new Error("That time is no longer available. Please pick another slot.");

  const { data: claimed, error: claimError } = await client.rpc("claim_call_booking_application", {
    _full_name: input.fullName,
    _email: input.email,
    _phone_e164: phone,
    _phone_country_code: input.phoneCountry,
    _country: country.name,
    _country_code: country.code,
  });
  const claim = claimed?.[0];
  if (claimError || !claim) throw new Error("We could not save your details. Please try again.");

  const { data: upcoming } = await client
    .from("appointments")
    .select("id")
    .eq("application_id", claim.app_id)
    .in("status", ACTIVE_APPOINTMENT_STATUSES)
    .gt("starts_at", new Date().toISOString())
    .limit(1);
  const block = callBookingBlock({
    created: claim.was_created,
    status: claim.app_status,
    archived: claim.app_archived,
    hasUpcoming: Boolean(upcoming?.length),
  });
  if (block) throw new Error(CALL_BOOKING_MESSAGES[block]);

  const { data: progress } = await client
    .from("recruitment_progress")
    .select("work_modality")
    .eq("application_id", claim.app_id)
    .maybeSingle();
  if (!progress)
    await client
      .from("recruitment_progress")
      .insert({ application_id: claim.app_id, work_modality: input.modality });
  else if (!progress.work_modality)
    await client
      .from("recruitment_progress")
      .update({ work_modality: input.modality })
      .eq("application_id", claim.app_id);

  const { appointmentId } = await bookSlot({
    applicationId: claim.app_id,
    startIso,
    candidateTimezone: input.timezone,
    countryCode: country.code,
    viaCall: true,
  });
  await client
    .from("recruitment_progress")
    .update({ scheduling_status: "Interview scheduled" })
    .eq("application_id", claim.app_id);
  await writeAudit(client, {
    actorId: null,
    action: "call_link_booking",
    entityType: "appointment",
    entityId: appointmentId,
    applicationId: claim.app_id,
    newValue: { starts_at: startIso, created_profile: claim.was_created },
  });

  const { data: appt } = await client
    .from("appointments")
    .select("starts_at, meeting_link")
    .eq("id", appointmentId)
    .maybeSingle();
  return {
    startsAt: appt?.starts_at ?? startIso,
    timezone: input.timezone,
    meetingLink: appt?.meeting_link?.startsWith("http") ? appt.meeting_link : null,
  };
}
