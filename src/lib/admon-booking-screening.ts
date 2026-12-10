import { admonBookingMatchesCandidate } from "./admon";

type Person = { id: string; email: string | null; phone: string | null; source_lead_id?: string | null };
type Booking = { id: string; lead_id: string | null; email: string; phone: string };
/** Prefer the explicit source link, then the same normalized contact used by the agenda. */
export function bookingScreeningCandidate<T extends Person>(booking: Booking, candidates: T[]): T | undefined {
  return candidates.find((c) => Boolean(booking.lead_id && c.source_lead_id === booking.lead_id))
    ?? candidates.find((c) => admonBookingMatchesCandidate(booking, c));
}

export function bookingScreeningCv(existing: string | null | undefined, lead: string | null | undefined): string {
  return existing || (lead?.startsWith("https://") ? lead : "");
}