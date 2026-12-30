export const BOOKING_WINDOW_HOURS = 72;
export const GROUP_DURATION_MINUTES = 30;
export const DEFAULT_GROUP_CAPACITY = 10;
const DAY_MS = 86400000;
/**
 * End of the booking window: 72 hours counted over open days only. A closed day
 * (OFF, no weekly hours, or before the opening date) pauses the clock, so the
 * window always reaches the next days staff are available.
 */
export function bookingWindowEnd(
  nowMs: number,
  isClosedDay: (dayAnchorMs: number) => boolean,
  maxDays = 90,
) {
  let end = nowMs + BOOKING_WINDOW_HOURS * 3600000;
  for (let offset = 0; offset < maxDays; offset += 1) {
    const anchor = nowMs + offset * DAY_MS;
    if (anchor > end) break;
    if (isClosedDay(anchor)) end += DAY_MS;
  }
  return end;
}
export function validWeeklyHours(hours: Record<string, Array<[string, string]>>) {
  return Object.entries(hours).every(
    ([day, ranges]) =>
      Number(day) >= 0 &&
      Number(day) <= 6 &&
      (day !== "0" || ranges.length === 0) &&
      ranges.every(
        ([a, b]) =>
          /^([01]\d|2[0-3]):[0-5]\d$/.test(a) && /^([01]\d|2[0-3]):[0-5]\d$/.test(b) && a < b,
      ),
  );
}

/** Reminder rows for a booking; an offset whose moment already passed is dropped, never sent late. */
export function reminderSchedule(startMs: number, offsetsMinutes: number[], nowMs: number) {
  return offsetsMinutes
    .map((offset) => ({ kind: `t-${offset}`, at: startMs - offset * 60000 }))
    .filter((r) => r.at > nowMs)
    .map((r) => ({ kind: r.kind, scheduledFor: new Date(r.at).toISOString() }));
}
