import { test } from "node:test";
import assert from "node:assert/strict";
import { callBookingBlock, interviewOrigin, CALL_BOOKING_NOTE } from "./call-booking.ts";
import { reminderSchedule } from "./booking-rules.ts";

const existing = { created: false, status: "new", archived: false, hasUpcoming: false };

test("a person called for the first time books without videos", () => {
  assert.equal(callBookingBlock({ created: true, status: "new", archived: false, hasUpcoming: false }), null);
});
test("someone who started the videos but never interviewed can book by call", () => {
  assert.equal(callBookingBlock({ ...existing, status: "Scheduling opened" }), null);
  assert.equal(callBookingBlock({ ...existing, status: "Not eligible" }), null);
});
test("one upcoming interview per email", () => {
  assert.equal(callBookingBlock({ ...existing, status: "Interview", hasUpcoming: true }), "already_booked");
});
test("advanced or closed processes are never reset by the call link", () => {
  for (const status of ["Pending Second Filter", "Approved for Training", "Not Approved", "Retake – Email Sent"])
    assert.equal(callBookingBlock({ ...existing, status }), "in_process");
  assert.equal(callBookingBlock({ ...existing, archived: true }), "in_process");
});
test("call bookings are labelled in Interviews", () => {
  assert.equal(interviewOrigin({ notes: CALL_BOOKING_NOTE }), "Call");
  assert.equal(interviewOrigin({ calendly_event_uri: "x", notes: CALL_BOOKING_NOTE }), "Calendly");
  assert.equal(interviewOrigin({ notes: null }), "Manual");
});
test("two follow-ups, 24 hours and 1 hour before; none that would fire at booking time", () => {
  const start = Date.parse("2026-12-10T16:00:00Z");
  const far = reminderSchedule(start, [1440, 60], start - 48 * 3600000);
  assert.deepEqual(far.map((r) => r.kind), ["t-1440", "t-60"]);
  assert.equal(far[0].scheduledFor, "2026-12-09T16:00:00.000Z");
  assert.equal(far[1].scheduledFor, "2026-12-10T15:00:00.000Z");
  const near = reminderSchedule(start, [1440, 60], start - 5 * 3600000);
  assert.deepEqual(near.map((r) => r.kind), ["t-60"]);
});
