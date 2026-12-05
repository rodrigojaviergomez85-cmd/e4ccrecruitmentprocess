import { test, expect } from "bun:test";
import { RETAKE_HOUR_CAP, buildRetakeTimeEmail, centralAmericaToday, formatRetakeSlot, groupRetakeAgenda, retakeLoad, retakeSlotProblem } from "./retake-agenda.ts";
import { buildFollowUpEmail } from "./candidate-emails.ts";
import { missingEarlyFinish } from "./evaluations.ts";

const rows = [
  { id: "a", date: "2026-12-08", time: "10:00:00", fullName: "Ana" },
  { id: "b", date: "2026-12-08", time: "10:30:00", fullName: "Beto" },
  { id: "c", date: "2026-12-08", time: "11:00:00", fullName: "Carla" },
  { id: "d", date: "2026-12-08", time: null, fullName: "Dani" },
];

test("no more than two retakes fit in the same hour", () => {
  expect(RETAKE_HOUR_CAP).toBe(2);
  const load = retakeLoad(rows);
  expect(retakeSlotProblem({ date: "2026-12-08", time: "10:30", load })).toContain("already has 2 retakes");
  expect(retakeSlotProblem({ date: "2026-12-08", time: "11:30", load })).toBeNull();
  expect(retakeSlotProblem({ date: "2026-12-09", time: "10:00", load })).toBeNull();
});

test("moving a retake inside its own hour does not count itself", () => {
  expect(retakeSlotProblem({ date: "2026-12-08", time: "10:30", load: retakeLoad(rows, "a") })).toBeNull();
});

test("a retake needs both date and time", () => {
  expect(retakeSlotProblem({ date: "2026-12-08", time: "", load: {} })).toBe("Choose the retake time.");
  expect(retakeSlotProblem({ date: "", time: "10:00", load: {} })).toBe("Choose the retake date.");
  const base = { sections: { result: { retake_reason: "x", retake_improvements: "y" } }, finalResult: "Retake required", comments: "ok", retakeDate: "2026-12-08" };
  expect(missingEarlyFinish({ ...base, retakeTime: null })).toContain("Retake time");
  expect(missingEarlyFinish({ ...base, retakeTime: "10:00" })).toEqual([]);
});

test("agenda groups by day and hour and lists retakes without a time", () => {
  const g = groupRetakeAgenda(rows);
  expect(g.days).toHaveLength(1);
  expect(g.days[0].hours.map((h) => [h.hour, h.items.length])).toEqual([["10:00", 2], ["11:00", 1]]);
  expect(g.noTime.map((r) => r.id)).toEqual(["d"]);
});

test("emails state the retake date and time in Central America time", () => {
  expect(formatRetakeSlot("2026-12-08", "14:30:00")).toBe("Tuesday, December 8, 2026 at 2:30 PM (Central America time)");
  const result = buildFollowUpEmail({ kind: "retake", fullName: "Ana Perez", areas: "Grammar", eligibleAgainDate: "2026-12-08", retakeTime: "14:30" });
  expect(result.html).toContain("Tuesday, December 8, 2026 at 2:30 PM (Central America time)");
  expect(result.html).not.toContain("Schedule my retake interview");
  const moved = buildRetakeTimeEmail({ fullName: "Ana Perez", date: "2026-12-08", time: "15:00", previous: { date: "2026-12-08", time: "14:30" } });
  expect(moved.html).toContain("3:00 PM");
  expect(moved.html).toContain("no longer applies");
});

test("today follows Central America, not UTC", () => {
  expect(centralAmericaToday(Date.parse("2026-12-06T03:00:00Z"))).toBe("2026-12-05");
});
