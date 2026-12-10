import { test, expect } from "bun:test";
import { ageLevel, buildActivities, daysInStage, funnel, inAgendaView, matchesCandidateFilter, periodRange, referenceState, trainingReady, trainingStarted } from "./admon-board.ts";

const NOW = new Date("2026-12-09T18:00:00Z").getTime(); // 12:00 in Central America
const cand = (o = {}) => ({
  id: "c1", full_name: "Ana", email: "ana@x.com", phone: "50370000001", cv_link: "", country: "NICARAGUA", branch: "", position: "AGENTE DE VENTAS",
  stage: "screening", screening: {}, operations: {}, technical: {}, screening_by: null, screening_decision: null, screening_at: null,
  operations_interviewer: null, operations_decision: null, operations_at: null, technical_interviewer: null, technical_decision: null, technical_at: null,
  created_at: "2026-12-01T15:00:00Z", reference_calls: [], training_status: "pending", training_comment: "", ...o,
});
const booking = (o = {}) => ({ id: "b1", full_name: "Ana", email: "ana@x.com", phone: "", starts_at: "2026-12-08T15:00:00Z", status: "scheduled", lead_id: null, ...o });
const viewer = { me: "u1", operationsOnly: false, canScreen: true, seesAll: false };

test("a past appointment without a result is late, never an automatic no-show", () => {
  const [a] = buildActivities([cand({ stage: "operations", screening_decision: "Pasa", operations_scheduled_at: "2026-12-08T15:00:00Z" })], [], NOW).filter((x) => x.kind === "operations");
  expect(a.status).toBe("overdue");
  expect(inAgendaView(a, "atrasadas", NOW)).toBe(true);
  expect(inAgendaView(a, "no_show", NOW)).toBe(false);
});

test("a completed interview leaves the pending and late views", () => {
  const [a] = buildActivities([cand({ stage: "technical", screening_decision: "Pasa", operations_decision: "Pasa", operations_scheduled_at: "2026-12-08T15:00:00Z" })], [], NOW).filter((x) => x.kind === "operations");
  expect(a.status).toBe("done");
  for (const view of ["atrasadas", "sin_agendar", "proximas", "resultado"]) expect(inAgendaView(a, view, NOW)).toBe(false);
  expect(inAgendaView(a, "completadas", NOW)).toBe(true);
});

test("a booking and the file of the same person make one first-interview activity", () => {
  const list = buildActivities([cand({ screening_decision: "Pasa", stage: "operations" })], [booking()], NOW).filter((x) => x.kind === "screening");
  expect(list.length).toBe(1);
  expect(list[0].status).toBe("done");
  expect(list[0].candidateId).toBe("c1");
});

test("canceled bookings are not agenda activities", () => {
  expect(buildActivities([], [booking({ status: "canceled" })], NOW).length).toBe(0);
});

test("a person who booked again shows only the latest booking as late", () => {
  const list = buildActivities([], [booking({ id: "old", starts_at: "2026-12-07T15:00:00Z" }), booking({ id: "new", starts_at: "2026-12-08T15:00:00Z" })], NOW);
  expect(list.map((a) => a.bookingId)).toEqual(["new"]);
  expect(list[0].status).toBe("overdue");
});

test("today lists only what is dated today; people without a date stay in Sin agendar", () => {
  const list = buildActivities([
    cand({ id: "a", stage: "operations", screening_decision: "Pasa", operations_scheduled_at: "2026-12-09T21:00:00Z" }),
    cand({ id: "b", email: "b@x.com", phone: "", stage: "operations", screening_decision: "Pasa" }),
  ], [], NOW).filter((x) => x.kind === "operations");
  expect(list.filter((a) => inAgendaView(a, "hoy", NOW)).map((a) => a.candidateId)).toEqual(["a"]);
  expect(list.filter((a) => inAgendaView(a, "sin_agendar", NOW)).map((a) => a.candidateId)).toEqual(["b"]);
});

test("second-filter no-show waits to be rescheduled and is not late", () => {
  const [a] = buildActivities([cand({ stage: "operations", screening_decision: "Pasa", operations_scheduled_at: "2026-12-08T15:00:00Z", operations_no_show_at: "2026-12-08T16:00:00Z" })], [], NOW).filter((x) => x.kind === "operations");
  expect(a.status).toBe("no_show");
});

test("waiting time: 0-1 days in time, 2-3 follow up, 4-6 high priority, 7 or more critical", () => {
  expect([0, 1, 2, 3, 4, 6, 7, 30].map(ageLevel)).toEqual(["ok", "ok", "follow", "follow", "high", "high", "critical", "critical"]);
  expect(daysInStage(cand({ created_at: "2026-12-02T15:00:00Z" }), NOW)).toBe(7);
  expect(daysInStage(cand({ stage: "rejected" }), NOW)).toBe(null);
});

test("passing the third filter is not starting Training", () => {
  const passed = cand({ stage: "hired", screening_decision: "Pasa", operations_decision: "Pasa", technical_decision: "Pasa" });
  expect(trainingReady(passed)).toBe(true);
  expect(trainingStarted(passed)).toBe(false);
  expect(trainingStarted({ ...passed, training_status: "in_training" })).toBe(true);
  expect(matchesCandidateFilter(passed, "started", viewer, NOW)).toBe(false);
});

test("funnel percentages use the people who reached the previous step", () => {
  const steps = funnel([
    cand({ screening_decision: "Pasa", operations_decision: "Pasa", technical_decision: "Pasa", stage: "hired", training_status: "in_training" }),
    cand({ screening_decision: "Pasa", operations_decision: "No pasa", stage: "rejected" }),
    cand({ screening_decision: "No pasa", stage: "rejected" }),
    cand(),
  ]);
  expect(steps.map((s) => s.count)).toEqual([4, 2, 1, 1, 1]);
  expect(steps.map((s) => s.rate)).toEqual([null, 50, 50, 100, 100]);
  expect(steps[1].stopped).toBe(1);
  expect(steps[1].open).toBe(1);
});

test("logged reference calls wait for review instead of counting as approved", () => {
  const c = cand({ screening: { references: [{ boss: "A" }, { boss: "B" }] }, reference_calls: [{ result: "Positiva", comment: "" }, { result: "No contestó", comment: "" }] });
  expect(referenceState(c)).toEqual({ state: "progress", total: 2, done: 1, attempts: 2 });
  expect(referenceState({ ...c, reference_calls: [{ result: "Positiva", comment: "" }, { result: "Negativa", comment: "" }] }).state).toBe("review");
});

test("a Dropout leaves active and late queues but stays in Desistimientos, not No aprobados", () => {
  const dropped = cand({ stage: "rejected", dropout_at: "2026-12-09T17:00:00Z", dropout_reason: "no_response", training_status: "dropout" });
  expect(matchesCandidateFilter(dropped, "active", viewer, NOW)).toBe(false);
  expect(matchesCandidateFilter(dropped, "rejected", viewer, NOW)).toBe(false);
  expect(matchesCandidateFilter(dropped, "dropout", viewer, NOW)).toBe(true);
  expect(buildActivities([dropped], [booking()], NOW)).toEqual([]);
});

test("a Dropout counts as stopped at the filter where the process closed", () => {
  const steps = funnel([cand({ stage: "rejected", screening_decision: "Pasa", dropout_at: "2026-12-09T17:00:00Z" })]);
  expect(steps[1].stopped).toBe(0);
  expect(steps[2].stopped).toBe(1);
  expect(steps[2].open).toBe(0);
});

test("this month starts and ends at Central America midnight", () => {
  const [from, to] = periodRange("month", NOW);
  expect(new Date(from).toISOString()).toBe("2026-12-01T06:00:00.000Z");
  expect(new Date(to).toISOString()).toBe("2027-01-01T06:00:00.000Z");
  expect(periodRange("all", NOW)).toBe(null);
});

test("third-filter no-show waits to be rescheduled, is not late, and shows in the No show filter", () => {
  const c = cand({ stage: "technical", screening_decision: "Pasa", operations_decision: "Pasa", technical_scheduled_at: "2026-12-08T15:00:00Z", technical_no_show_at: "2026-12-08T16:00:00Z" });
  const [a] = buildActivities([c], [], NOW).filter((x) => x.kind === "technical");
  expect(a.status).toBe("no_show");
  expect(inAgendaView(a, "atrasadas", NOW)).toBe(false);
  expect(matchesCandidateFilter(c, "no_show", viewer, NOW)).toBe(true);
  expect(matchesCandidateFilter({ ...c, technical_no_show_at: null }, "no_show", viewer, NOW)).toBe(false);
});

test("a booking made after a filter no-show is a pending new date, not a finished first interview", () => {
  const c = cand({ stage: "operations", screening_decision: "Pasa", operations_scheduled_at: "2026-12-08T15:00:00Z", operations_no_show_at: "2026-12-08T16:00:00Z" });
  const list = buildActivities([c], [booking({ starts_at: "2026-12-10T15:00:00Z" })], NOW);
  const b = list.find((x) => x.bookingId);
  expect(b.status).toBe("scheduled");
  expect(b.rebooked).toBe(true);
  // The booking from before the no-show stays the completed first interview.
  const old = buildActivities([c], [booking()], NOW).find((x) => x.bookingId);
  expect(old.status).toBe("done");
  expect(old.rebooked).toBeUndefined();
  // Marking attendance on the new booking keeps it as a new date, not a finished or hidden first interview.
  const again = (status) => buildActivities([c], [booking({ starts_at: "2026-12-09T15:00:00Z", status })], NOW).find((x) => x.bookingId);
  expect(again("attended").status).toBe("review");
  expect(again("attended").rebooked).toBe(true);
  expect(again("no_show").status).toBe("no_show");
});
