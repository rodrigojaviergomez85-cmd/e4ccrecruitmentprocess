import { test, expect } from "bun:test";
import { buildRescheduledEmail, buildNoShowEmail, canMarkNoShow, groupOperationsAgenda, buildSecondFilterEmail, buildThanksEmail, centralAmericaIso, centralAmericaParts, formatSecondFilterWhen, stageEmailBlocked, stageEmailKey, secondFilterEmailPlan } from "./admon-stage-emails.ts";

const ZOOM = "https://zoom.us/j/94385056876";
test("second-filter time is typed and shown in Central America time", () => {
  const iso = centralAmericaIso("2026-12-04", "10:30");
  expect(iso).toBe("2026-12-04T16:30:00.000Z");
  expect(formatSecondFilterWhen(iso)).toBe("viernes 4 de diciembre de 2026, 10:30 a. m.");
  expect(formatSecondFilterWhen(centralAmericaIso("2026-12-07", "14:00"))).toBe("lunes 7 de diciembre de 2026, 2:00 p. m.");
  expect(centralAmericaParts(iso)).toEqual({ date: "2026-12-04", time: "10:30" });
  expect(() => centralAmericaIso("2026-12-04", "")).toThrow();
  expect(() => centralAmericaIso("2026-02-31", "10:00")).toThrow();
});
test("approval email names the Operations Manager, the date and time, and his Zoom", () => {
  const m = buildSecondFilterEmail({ fullName: "Génesis Barrios", position: "AGENTE DE VENTAS", interviewer: "Christian Orellana", scheduledIso: centralAmericaIso("2026-12-04", "10:30"), meetingLink: ZOOM });
  expect(m.subject).toContain("segundo filtro");
  for (const part of ["Génesis Barrios", "Gerente de Operaciones, Christian Orellana", "viernes 4 de diciembre de 2026, 10:30 a. m.", ZOOM, "Agente de Ventas"]) expect(m.html).toContain(part);
});
test("approval email is refused without the manager's Zoom link", () => {
  expect(() => buildSecondFilterEmail({ fullName: "A", position: "X", interviewer: "Otro Gerente", scheduledIso: centralAmericaIso("2026-12-04", "10:30"), meetingLink: "" })).toThrow(/Zoom/);
});
test("thank-you email thanks the candidate and carries no interview details", () => {
  const m = buildThanksEmail({ fullName: "Ana <b>", position: "AGENTE DE VENTAS" });
  expect(m.html).toContain("agradecerte");
  expect(m.html).toContain("Ana &lt;b&gt;");
  expect(m.html).not.toContain("zoom");
});
test("one email per candidate and appointment: same time is blocked, a new time is a new email", () => {
  const a = stageEmailKey("second_filter", "c1", "2026-12-04T16:30:00.000Z");
  expect(stageEmailKey("second_filter", "c1", "2026-12-04T16:30:00.000Z")).toBe(a);
  expect(stageEmailKey("second_filter", "c1", "2026-12-07T17:00:00.000Z")).not.toBe(a);
  expect(stageEmailKey("thanks", "c1")).toBe("thanks:c1");
  expect(["requesting", "accepted", "sent"].map(stageEmailBlocked)).toEqual([true, true, true]);
  expect([stageEmailBlocked("failed"), stageEmailBlocked(undefined)]).toEqual([false, false]);
});

const NOW = new Date("2026-12-04T17:00:00.000Z").getTime(); // viernes 4 dic, 11:00 a. m. Centroamérica
test("no-show only once the interview time has arrived, and only once per appointment", () => {
  expect(canMarkNoShow({ operations_scheduled_at: "2026-12-04T16:30:00.000Z" }, NOW)).toBe(true);
  expect(canMarkNoShow({ operations_scheduled_at: "2026-12-04T17:30:00.000Z" }, NOW)).toBe(false);
  expect(canMarkNoShow({ operations_scheduled_at: null }, NOW)).toBe(false);
  expect(canMarkNoShow({ operations_scheduled_at: "2026-12-04T16:30:00.000Z", operations_no_show_at: "2026-12-04T16:50:00.000Z" }, NOW)).toBe(false);
});
test("no-show follow-up invites the candidate to reschedule and is keyed to that appointment", () => {
  const m = buildNoShowEmail({ fullName: "César Baltodano", position: "AGENTE DE VENTAS", interviewer: "Christian Orellana", scheduledIso: "2026-12-04T17:30:00.000Z" });
  for (const part of ["César Baltodano", "Christian Orellana", "viernes 4 de diciembre de 2026, 11:30 a. m.", "responde a este correo"]) expect(m.html).toContain(part);
  expect(stageEmailKey("no_show", "c1", "2026-12-04T17:30:00.000Z")).not.toBe(stageEmailKey("no_show", "c1", "2026-12-07T17:30:00.000Z"));
  expect(stageEmailKey("no_show", "c1", "2026-12-04T17:30:00.000Z")).not.toBe(stageEmailKey("second_filter", "c1", "2026-12-04T17:30:00.000Z"));
});
test("pending interviews are grouped by day in time order, with no-shows and undated apart", () => {
  const g = groupOperationsAgenda([
    { id: "mon", operations_scheduled_at: "2026-12-07T17:00:00.000Z" },
    { id: "late", operations_scheduled_at: "2026-12-04T20:00:00.000Z" },
    { id: "early", operations_scheduled_at: "2026-12-04T16:00:00.000Z" },
    { id: "none", operations_scheduled_at: null },
    { id: "absent", operations_scheduled_at: "2026-12-03T16:00:00.000Z", operations_no_show_at: "2026-12-03T17:00:00.000Z" },
  ], NOW);
  expect(g.days.map((d) => d.label)).toEqual(["Hoy · viernes 4 de diciembre", "lunes 7 de diciembre"]);
  expect(g.days[0].items.map((c) => c.id)).toEqual(["early", "late"]);
  expect(g.noShows.map((c) => c.id)).toEqual(["absent"]);
  expect(g.unscheduled.map((c) => c.id)).toEqual(["none"]);
});

test("a rescheduled second filter emails the new time and Zoom once per new appointment", () => {
  const next = centralAmericaIso("2026-12-09", "15:00");
  const mail = buildRescheduledEmail({ fullName: "Ana Ruiz", position: "AGENTE DE VENTAS", interviewer: "Christian Orellana", previousIso: centralAmericaIso("2026-12-04", "11:30"), scheduledIso: next, meetingLink: ZOOM });
  expect(mail.subject).toContain("reagendado");
  expect(mail.html).toContain("miércoles 9 de diciembre de 2026, 3:00 p. m.");
  expect(mail.html).toContain("viernes 4 de diciembre de 2026, 11:30 a. m.");
  expect(mail.html).toContain(ZOOM);
  expect(() => buildRescheduledEmail({ fullName: "Ana", position: "", interviewer: "X", scheduledIso: next, meetingLink: "" })).toThrow();
  expect(stageEmailKey("rescheduled", "c1", next)).toBe(`rescheduled:c1:${next}`);
  expect(stageEmailKey("rescheduled", "c1", next)).not.toBe(stageEmailKey("second_filter", "c1", next));
});

test("the approval email goes first; a reschedule notice only after the candidate was told a date", () => {
  const first = centralAmericaIso("2026-12-04", "11:30"), next = centralAmericaIso("2026-12-09", "15:00");
  const row = (kind, iso, status, requested_at) => ({ kind, dedupe_key: stageEmailKey(kind, "c1", iso), status, requested_at });
  // A date saved but never emailed, then changed: still the approval, not "rescheduled".
  expect(secondFilterEmailPlan({ newIso: next, emails: [] })).toEqual({ kind: "second_filter", previousIso: null });
  expect(secondFilterEmailPlan({ newIso: next, emails: [row("second_filter", first, "failed", "2026-12-01T10:00:00Z")] }).kind).toBe("second_filter");
  // Approved for one time, then moved: reschedule notice naming the time the candidate was told.
  const approved = [row("second_filter", first, "accepted", "2026-12-01T10:00:00Z")];
  expect(secondFilterEmailPlan({ newIso: next, emails: approved })).toEqual({ kind: "rescheduled", previousIso: first });
  expect(secondFilterEmailPlan({ newIso: first, emails: approved }).kind).toBe("second_filter");
  // A failed reschedule notice is retried as a reschedule even though the new time is already saved.
  expect(secondFilterEmailPlan({ newIso: next, emails: [...approved, row("rescheduled", next, "failed", "2026-12-02T10:00:00Z")] })).toEqual({ kind: "rescheduled", previousIso: first });
});
