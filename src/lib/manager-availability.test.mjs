import { test, expect } from "bun:test";
import { managerTimeAvailable, managerTimeBusy } from "./manager-availability.ts";

const tz = "El Salvador time (GMT-6)";
const date = "2027-01-04";
const now = Date.parse("2026-12-30T23:25:00Z");
const busy = [{ starts_at: "2027-01-04T18:00:00Z", ends_at: "2027-01-04T21:45:00Z" }];

test("Roberto's occupied Monday from noon to 3:45 PM is unavailable", () => {
  for (const t of ["12:00", "12:30", "13:00", "14:30", "15:30"]) {
    expect(managerTimeAvailable(date, t, tz, 30, busy, now)).toBe(false);
  }
});
test("a new interview cannot begin before the busy block and overlap into it", () => {
  expect(managerTimeAvailable(date, "11:45", tz, 30, busy, now)).toBe(false);
  expect(managerTimeAvailable(date, "11:30", tz, 30, busy, now)).toBe(true);
});
test("the exact end of the occupied interval is available", () => {
  expect(managerTimeAvailable(date, "15:45", tz, 30, busy, now)).toBe(true);
});
test("another Manager without interviews remains available at noon", () => {
  expect(managerTimeAvailable(date, "12:00", tz, 30, [], now)).toBe(true);
});
test("an appointment starting 3:45 PM occupies its complete duration", () => {
  const last = [{ starts_at: "2027-01-04T21:45:00Z", ends_at: "2027-01-04T22:15:00Z" }];
  expect(managerTimeAvailable(date, "15:45", tz, 30, last, now)).toBe(false);
  expect(managerTimeAvailable(date, "16:00", tz, 30, last, now)).toBe(false);
  expect(managerTimeAvailable(date, "16:15", tz, 30, last, now)).toBe(true);
});
test("different country time zones are compared at the same instant", () => {
  expect(managerTimeAvailable(date, "13:00", "Colombia time (GMT-5)", 30, busy, now)).toBe(false);
});
test("excluding the moved candidate frees their own interval, not other candidates", () => {
  expect(managerTimeBusy("2027-01-04T18:00:00Z", 30, [])).toBe(false);
  expect(managerTimeBusy("2027-01-04T18:00:00Z", 30, busy)).toBe(true);
});