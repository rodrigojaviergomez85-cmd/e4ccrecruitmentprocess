import { test, expect } from "bun:test";
import { buildSecondFilterEmail, buildThanksEmail, centralAmericaIso, centralAmericaParts, formatSecondFilterWhen, stageEmailBlocked, stageEmailKey } from "./admon-stage-emails.ts";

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
