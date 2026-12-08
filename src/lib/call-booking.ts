/** Pure rules for the Coaches phone-call booking link (/agendar/coaches). */

export const CALL_BOOKING_PATH = "/agendar/coaches";
export const CALL_BOOKING_SOURCE = "call";
/** Stored in appointments.notes so Interviews can tell these bookings apart. */
export const CALL_BOOKING_NOTE = "call-link";

/** Stages where an existing candidate may still book a first Recruitment interview. */
export const CALL_BOOKING_OPEN_STATUSES = [
  "new",
  "Reviewing",
  "Qualified",
  "Ready to schedule",
  "Scheduling opened",
  "Not eligible",
  "No-show",
  "Waiting List",
  "Interview",
];

export type CallBookingBlock = "already_booked" | "in_process";

export const CALL_BOOKING_MESSAGES: Record<CallBookingBlock, string> = {
  already_booked:
    "You already have an interview scheduled with this email. Please check your inbox for the details.",
  in_process:
    "We already have a recruitment process on file for this email. Please contact our Recruitment Team to continue.",
};

/** Why a person cannot book through the call link; null when they can. */
export function callBookingBlock(app: {
  created: boolean;
  status: string;
  archived: boolean;
  hasUpcoming: boolean;
}): CallBookingBlock | null {
  if (app.created) return null;
  if (app.hasUpcoming) return "already_booked";
  if (app.archived || !CALL_BOOKING_OPEN_STATUSES.includes(app.status)) return "in_process";
  return null;
}

export type InterviewOrigin = "Calendly" | "Call" | "Manual";

export function interviewOrigin(appt: {
  calendly_event_uri?: string | null;
  notes?: string | null;
}): InterviewOrigin {
  if (appt.calendly_event_uri) return "Calendly";
  return appt.notes === CALL_BOOKING_NOTE ? "Call" : "Manual";
}
