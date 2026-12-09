import { test, expect } from "bun:test";
import { admonSlots, admonEmail, bookingInput, validAgendaHours, whatsappLink } from "./admon-agenda.ts";

// Monday 2026-12-07 06:00 in El Salvador (UTC-6).
const now = Date.UTC(2026, 11, 7, 12, 0);
const agenda = { id: "a", slug: "atencion-al-cliente", title: "Agente", active: true, timezone: "America/El_Salvador", duration_minutes: 30, capacity: 1,
  min_notice_hours: 2, max_days_ahead: 7, weekly_hours: { 1: [["09:00", "10:00"]], 2: [["09:00", "10:00"]] }, off_dates: [], meeting_link: "" };
const starts = (a, booked = {}) => admonSlots(a, booked, now).map((s) => s.startIso);

test("only open weekdays offer times, in 30-minute steps", () => {
  expect(starts(agenda)).toEqual(["2026-12-07T15:00:00.000Z", "2026-12-07T15:30:00.000Z", "2026-12-08T15:00:00.000Z", "2026-12-08T15:30:00.000Z"]);
});
test("a day turned off for the week or marked OFF offers nothing", () => {
  expect(starts({ ...agenda, weekly_hours: { 2: [["09:00", "10:00"]] } }).some((s) => s.startsWith("2026-12-07"))).toBe(false);
  expect(starts({ ...agenda, off_dates: ["2026-12-08"] }).some((s) => s.startsWith("2026-12-08"))).toBe(false);
});
test("a full time disappears and a closed agenda offers nothing", () => {
  expect(starts(agenda, { "2026-12-07T15:00:00.000Z": 1 })).not.toContain("2026-12-07T15:00:00.000Z");
  expect(starts({ ...agenda, capacity: 2 }, { "2026-12-07T15:00:00.000Z": 1 })).toContain("2026-12-07T15:00:00.000Z");
  expect(starts({ ...agenda, active: false })).toEqual([]);
});
test("times inside the minimum notice are not offered", () => {
  expect(starts({ ...agenda, min_notice_hours: 4 })[0]).toBe("2026-12-08T15:00:00.000Z");
});
test("booking needs full name, valid email and WhatsApp number", () => {
  const ok = { slug: "atencion-al-cliente", startIso: "2026-12-07T15:00:00.000Z", fullName: "Ana López", email: " Ana@Test.com ", prefix: "503", phone: "7777-8888" };
  expect(bookingInput.parse(ok)).toMatchObject({ email: "ana@test.com", phone: "77778888" });
  expect(() => bookingInput.parse({ ...ok, phone: "123" })).toThrow();
  expect(() => bookingInput.parse({ ...ok, email: "ana" })).toThrow();
});
test("hours must end after they start", () => {
  expect(validAgendaHours({ 1: [["09:00", "08:00"]] })).toBe(false);
  expect(validAgendaHours({ 0: [["09:00", "10:00"]] })).toBe(true);
});
test("emails carry the Zoom link only when one is set, and escape names", () => {
  const d = { fullName: "<b>Ana</b> López", title: "Agente", when: "lunes", meetingLink: "" };
  expect(admonEmail("confirmation", d).html).not.toContain("<b>Ana");
  expect(admonEmail("confirmation", d).html).toContain("Te enviaremos el enlace");
  expect(admonEmail("followup_2", { ...d, meetingLink: "https://zoom.us/j/1" }).html).toContain("https://zoom.us/j/1");
  expect(whatsappLink("+503 7777-8888", "Hola")).toBe("https://wa.me/50377778888?text=Hola");
});

test("the pre-interview test goes in the booking confirmation and the 4-hour reminder only", () => {
  const d = { fullName: "Ana López", title: "Agente", when: "lunes", meetingLink: "https://zoom.us/j/1" };
  const url = "https://app.testgorilla.com/s/k8vrcn1n";
  expect(admonEmail("confirmation", d).html).toContain(url);
  expect(admonEmail("confirmation", d).html).toContain("Antes de tu entrevista debes completar esta prueba");
  expect(admonEmail("followup_1", d).html).toContain(url);
  expect(admonEmail("followup_2", d).html).not.toContain(url);
});
