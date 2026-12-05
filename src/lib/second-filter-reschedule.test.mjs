import { test, expect } from "bun:test";
import { buildFinalFilterRescheduledEmail, rescheduleProblem, rescheduledFinalFilterDetails, secondFilterAgendaAt } from "./second-filter-reschedule.ts";

const appt = { starts_at: "2026-12-04T16:00:00.000Z", created_at: "2026-12-01T10:00:00.000Z" };
test("a staff reschedule replaces the earlier second-filter time until the candidate books again", () => {
  expect(secondFilterAgendaAt({ rescheduledAt: null, rescheduledSetAt: null, appointment: appt, manualAt: null })).toBe(appt.starts_at);
  expect(secondFilterAgendaAt({ rescheduledAt: null, rescheduledSetAt: null, appointment: null, manualAt: "2026-12-05T15:00:00.000Z" })).toBe("2026-12-05T15:00:00.000Z");
  const moved = { rescheduledAt: "2026-12-09T21:00:00.000Z", rescheduledSetAt: "2026-12-05T15:00:00.000Z", manualAt: null };
  expect(secondFilterAgendaAt({ ...moved, appointment: appt })).toBe("2026-12-09T21:00:00.000Z");
  expect(secondFilterAgendaAt({ ...moved, appointment: { starts_at: "2026-12-10T16:00:00.000Z", created_at: "2026-12-06T10:00:00.000Z" } })).toBe("2026-12-10T16:00:00.000Z");
});

test("a reschedule needs a future time different from the current one", () => {
  const now = Date.parse("2026-12-05T15:00:00.000Z");
  expect(rescheduleProblem(null, null, now)).toBeTruthy();
  expect(rescheduleProblem("2026-12-05T14:00:00.000Z", null, now)).toBeTruthy();
  expect(rescheduleProblem("2026-12-09T21:00:00.000Z", "2026-12-09T21:00:00.000Z", now)).toBeTruthy();
  expect(rescheduleProblem("2026-12-09T21:00:00.000Z", "2026-12-04T16:00:00.000Z", now)).toBeNull();
});

test("the reschedule email carries the new date and time and keeps the interviewer and link", () => {
  const saved = { ff_known: "yes", ff_date: "2026-12-04", ff_time: "10:00", ff_timezone: "El Salvador time (GMT-6)", ff_interviewer: "Roberto Sánchez", ff_mode: "video", ff_link: "https://zoom.us/j/111" };
  const details = rescheduledFinalFilterDetails(saved, { date: "2026-12-09", time: "15:00", timezone: "Nicaragua time (GMT-6)", managerName: "Other", fallbackLink: "" });
  const mail = buildFinalFilterRescheduledEmail({ fullName: "Ana Ruiz", details });
  expect(mail.subject).toContain("rescheduled");
  expect(mail.html).toContain("Dear Ana,");
  expect(mail.html).toContain("Wednesday, December 9, 2026");
  expect(mail.html).toContain("3:00 PM, Nicaragua time (GMT-6)");
  expect(mail.html).toContain("Roberto Sánchez");
  expect(mail.html).toContain("https://zoom.us/j/111");
  expect(mail.html).not.toContain("December 4");
  // Booked by calendar with no captured details: falls back to the Manager and never shows a made-up link.
  const bare = buildFinalFilterRescheduledEmail({ fullName: "Ana Ruiz", details: rescheduledFinalFilterDetails({}, { date: "2026-12-09", time: "09:30", timezone: "El Salvador time (GMT-6)", managerName: "Kenia Castillo", fallbackLink: "" }) });
  expect(bare.html).toContain("Kenia Castillo");
  expect(bare.html).toContain("9:30 AM");
  expect(bare.html).not.toContain("pending.invalid");
});
