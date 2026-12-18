import { test, expect } from "bun:test";
import { buildRescheduledEmail, buildNoShowEmail, canMarkStageNoShow, groupOperationsAgenda, buildSecondFilterEmail, buildThanksEmail, centralAmericaIso, centralAmericaParts, formatSecondFilterWhen, stageEmailBlocked, stageEmailKey, secondFilterEmailPlan, stageNoShow, withLiveNoShows } from "./admon-stage-emails.ts";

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
  expect(canMarkStageNoShow({ operations_scheduled_at: "2026-12-04T16:30:00.000Z" }, "operations", NOW)).toBe(true);
  expect(canMarkStageNoShow({ operations_scheduled_at: "2026-12-04T17:30:00.000Z" }, "operations", NOW)).toBe(false);
  expect(canMarkStageNoShow({ operations_scheduled_at: null }, "operations", NOW)).toBe(false);
  expect(canMarkStageNoShow({ operations_scheduled_at: "2026-12-04T16:30:00.000Z", operations_no_show_at: "2026-12-04T16:50:00.000Z" }, "operations", NOW)).toBe(false);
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

import { buildThirdFilterEmail, buildThirdRescheduledEmail, thirdFilterEmailPlan, thirdFilterSlot, groupThirdFilterAgenda } from "./admon-stage-emails.ts";
const YAN = "https://zoom.us/my/yancarloslopez";
const PATY = "https://us02web.zoom.us/j/81610462158";
test("second-filter emails no longer ask for the test: it moved to the first interview booking", () => {
  const o = { fullName: "Ana", position: "AGENTE DE VENTAS", interviewer: "Christian Orellana", scheduledIso: centralAmericaIso("2026-12-11", "10:30"), meetingLink: ZOOM };
  for (const html of [buildSecondFilterEmail(o).html, buildRescheduledEmail(o).html, buildThanksEmail({ fullName: "Ana", position: "X" }).html]) expect(html).not.toContain("testgorilla");
});
test("third-filter email carries the date, the Sales Manager and that manager's own Zoom, without the test", () => {
  const iso = centralAmericaIso("2026-12-11", "15:00");
  const yan = buildThirdFilterEmail({ fullName: "Keylin Monzon", position: "AGENTE DE VENTAS", interviewer: "Yancarlos López", scheduledIso: iso, meetingLink: YAN });
  for (const part of ["Keylin Monzon", "tercer filtro", "Yancarlos López", "viernes 11 de diciembre de 2026, 3:00 p. m.", YAN]) expect(yan.html).toContain(part);
  expect(yan.html).not.toContain("testgorilla");
  const paty = buildThirdFilterEmail({ fullName: "Keylin Monzon", position: "AGENTE DE VENTAS", interviewer: "Patricia Ventura", scheduledIso: iso, meetingLink: PATY });
  expect(paty.html).toContain(PATY);
  expect(paty.html).not.toContain(YAN);
  expect(() => buildThirdFilterEmail({ fullName: "A", position: "X", interviewer: "Patricia Ventura", scheduledIso: iso, meetingLink: "" })).toThrow(/Zoom/);
  expect(buildThirdRescheduledEmail({ fullName: "A", position: "X", interviewer: "Patricia Ventura", scheduledIso: iso, meetingLink: PATY, previousIso: centralAmericaIso("2026-12-10", "09:00") }).html).toContain("jueves 10 de diciembre de 2026, 9:00 a. m.");
});
test("third filter: first the appointment email, then an update when the time or the interviewer changes, never a repeat", () => {
  const iso = centralAmericaIso("2026-12-11", "15:00");
  const row = (kind, slot, status = "accepted", requested_at = "2026-12-09T10:00:00Z") => ({ kind, dedupe_key: stageEmailKey(kind, "c1", slot), status, requested_at });
  expect(thirdFilterEmailPlan({ newIso: iso, interviewerId: "yan", emails: [] })).toEqual({ kind: "third_filter", previousIso: null });
  const told = [row("third_filter", thirdFilterSlot(iso, "yan"))];
  expect(thirdFilterEmailPlan({ newIso: iso, interviewerId: "yan", emails: told }).kind).toBe("third_filter");
  expect(thirdFilterEmailPlan({ newIso: iso, interviewerId: "paty", emails: told })).toEqual({ kind: "third_rescheduled", previousIso: null });
  const later = centralAmericaIso("2026-12-12", "09:00");
  expect(thirdFilterEmailPlan({ newIso: later, interviewerId: "yan", emails: told })).toEqual({ kind: "third_rescheduled", previousIso: iso });
  // A failed first email is retried as the appointment email, not as an update.
  expect(thirdFilterEmailPlan({ newIso: later, interviewerId: "yan", emails: [row("third_filter", thirdFilterSlot(iso, "yan"), "failed")] }).kind).toBe("third_filter");
});
test("third-filter list is ordered by day and time, with undated candidates last", () => {
  const now = new Date("2026-12-09T16:00:00Z").getTime();
  const g = groupThirdFilterAgenda([
    { id: "b", technical_scheduled_at: centralAmericaIso("2026-12-10", "14:00") },
    { id: "x", technical_scheduled_at: null },
    { id: "a", technical_scheduled_at: centralAmericaIso("2026-12-10", "09:00") },
    { id: "t", technical_scheduled_at: centralAmericaIso("2026-12-09", "16:00") },
  ], now);
  expect(g.days.map((d) => d.items.map((c) => c.id))).toEqual([["t"], ["a", "b"]]);
  expect(g.days[0].label).toContain("Hoy");
  expect(g.unscheduled.map((c) => c.id)).toEqual(["x"]);
});

import { zoomLinkToSave, canSetAdmonZoom } from "./admon-stage-emails.ts";
test("a missing Zoom link can be typed once; a saved link is never replaced", () => {
  const STEVEN = "https://us05web.zoom.us/j/81363217439?pwd=abc.1";
  expect(zoomLinkToSave({ typed: ` ${STEVEN} `, saved: null, allowed: true })).toBe(STEVEN);
  expect(zoomLinkToSave({ typed: STEVEN, saved: "", allowed: true })).toBe(STEVEN);
  expect(zoomLinkToSave({ typed: STEVEN, saved: ZOOM, allowed: true })).toBe(null);
  expect(zoomLinkToSave({ typed: STEVEN, saved: null, allowed: false })).toBe(null);
  expect(zoomLinkToSave({ typed: "zoom.us/j/1", saved: null, allowed: true })).toBe(null);
  expect(zoomLinkToSave({ typed: "", saved: null, allowed: true })).toBe(null);
});
test("Recruitment fills in any interviewer's Zoom; an Operations Manager only their own", () => {
  expect(canSetAdmonZoom({ operationsOnly: false }, "me", "steven")).toBe(true);
  expect(canSetAdmonZoom({ operationsOnly: true }, "steven", "steven")).toBe(true);
  expect(canSetAdmonZoom({ operationsOnly: true }, "me", "steven")).toBe(false);
  expect(canSetAdmonZoom({ operationsOnly: true }, "me", null)).toBe(false);
});

test("third-filter no-show follows the same rule and uses its own appointment, not the second filter's", () => {
  const c = { operations_scheduled_at: "2026-12-01T16:30:00.000Z", technical_scheduled_at: "2026-12-04T17:30:00.000Z" };
  expect(canMarkStageNoShow(c, "technical", NOW)).toBe(false);
  expect(canMarkStageNoShow({ ...c, technical_scheduled_at: "2026-12-04T16:30:00.000Z" }, "technical", NOW)).toBe(true);
  expect(canMarkStageNoShow({ technical_scheduled_at: "2026-12-04T16:30:00.000Z", technical_no_show_at: "2026-12-04T16:50:00.000Z" }, "technical", NOW)).toBe(false);
  expect(stageEmailKey("third_no_show", "c1", "2026-12-04T16:30:00.000Z")).not.toBe(stageEmailKey("no_show", "c1", "2026-12-04T16:30:00.000Z"));
});
test("no-show email asks the candidate to reply or book a new interview on the agenda link", () => {
  const link = "https://e4ccrecruitmentprocess.lovable.app/agendar/atencion-al-cliente";
  const second = buildNoShowEmail({ fullName: "Ana", position: "AGENTE DE VENTAS", interviewer: "Steven Cruz", scheduledIso: "2026-12-04T17:30:00.000Z", bookingLink: link });
  const third = buildNoShowEmail({ fullName: "Ana", position: "AGENTE DE VENTAS", interviewer: "Patricia Ventura", scheduledIso: "2026-12-04T17:30:00.000Z", filter: "third", bookingLink: link });
  for (const m of [second, third]) { expect(m.html).toContain("responde a este correo"); expect(m.html).toContain(`href="${link}"`); }
  expect(second.subject).toContain("segundo filtro");
  expect(third.subject).toContain("tercer filtro");
  expect(third.html).toContain("Patricia Ventura, de nuestra Gerencia de Ventas");
  // Without an agenda link the email still asks for a reply and carries no broken link.
  expect(buildNoShowEmail({ fullName: "Ana", position: "", interviewer: "", scheduledIso: "2026-12-04T17:30:00.000Z", filter: "third" }).html).not.toContain("href=");
});

test("a no-show stops counting once the candidate has a later appointment, even if the mark was left saved", () => {
  const stale = { technical_scheduled_at: "2026-12-15T16:30:00.000Z", technical_no_show_at: "2026-12-14T18:01:18.714Z" };
  expect(stageNoShow(stale, "technical").noShowAt).toBe(null);
  expect(withLiveNoShows(stale).technical_no_show_at).toBe(null);
  // The new appointment can itself be marked once its time arrives.
  expect(canMarkStageNoShow(stale, "technical", new Date("2026-12-15T17:00:00Z").getTime())).toBe(true);
  const missed = { technical_scheduled_at: "2026-12-10T15:00:00.000Z", technical_no_show_at: "2026-12-14T18:01:18.714Z" };
  expect(withLiveNoShows(missed).technical_no_show_at).toBe("2026-12-14T18:01:18.714Z");
  expect(withLiveNoShows({ operations_scheduled_at: null, operations_no_show_at: "2026-12-14T18:00:00Z" }).operations_no_show_at).toBe("2026-12-14T18:00:00Z");
});

import { thanksSendAfter, scheduledThanksAction, THANKS_DELAY_MINUTES } from "./admon-stage-emails.ts";
test("'No pasa' in the second or third filter sends the thank-you 30 minutes later; Screening sends now", () => {
  const now = new Date("2026-12-14T18:00:00.000Z").getTime();
  expect(THANKS_DELAY_MINUTES).toBe(30);
  expect(thanksSendAfter("operations", now)).toBe("2026-12-14T18:30:00.000Z");
  expect(thanksSendAfter("technical", now)).toBe("2026-12-14T18:30:00.000Z");
  expect(thanksSendAfter("screening", now)).toBe(null);
});
test("a waiting thank-you blocks a repeat and is dropped if the interview was reopened", () => {
  expect(stageEmailBlocked("scheduled")).toBe(true);
  expect(stageEmailBlocked("cancelled")).toBe(false);
  expect(scheduledThanksAction({ stage: "rejected", email: "a@b.com" })).toBe("send");
  expect(scheduledThanksAction({ stage: "technical", email: "a@b.com" })).toBe("cancel");
  expect(scheduledThanksAction({ stage: "rejected", email: "" })).toBe("cancel");
  expect(scheduledThanksAction(null)).toBe("cancel");
});

import { secondFilterMeetingLink, secondFilterLinkOverride, secondFilterSlot } from "./admon-stage-emails.ts";
test("second filter defaults to saved Zoom and keeps a per-interview alternate", () => {
  expect(secondFilterMeetingLink(null, ZOOM)).toBe(ZOOM);
  expect(secondFilterMeetingLink(" https://zoom.us/j/other ", ZOOM)).toBe("https://zoom.us/j/other");
});
test("a changed Zoom at the same time gets one update key and keeps the previous date", () => {
  const at = "2026-12-21T16:00:00.000Z";
  const alternate = "https://zoom.us/j/other";
  expect(secondFilterSlot(at)).toBe(at);
  expect(secondFilterSlot(at, alternate)).not.toBe(secondFilterSlot(at, ZOOM));
  const old = { kind: "second_filter", status: "accepted", requested_at: at, dedupe_key: stageEmailKey("second_filter", "candidate", secondFilterSlot(at, ZOOM)) };
  expect(secondFilterEmailPlan({ newIso: at, appointmentLink: alternate, emails: [old] })).toEqual({ kind: "rescheduled", previousIso: null });
  expect(secondFilterEmailPlan({ newIso: at, appointmentLink: ZOOM, emails: [old] })).toEqual({ kind: "second_filter", previousIso: null });
  expect(buildSecondFilterEmail({ fullName: "Test", position: "Ventas", interviewer: "Nati", scheduledIso: at, meetingLink: alternate }).html).toContain(alternate);
});

test("unchanged default keeps the legacy email claim and link-only update preserves the time", () => {
  const at = "2026-12-21T16:00:00.000Z";
  expect(secondFilterLinkOverride(ZOOM, ZOOM)).toBe(null);
  expect(secondFilterLinkOverride("https://zoom.us/j/other", ZOOM)).toBe("https://zoom.us/j/other");
  const old = { kind: "second_filter", status: "accepted", requested_at: at, dedupe_key: stageEmailKey("second_filter", "candidate", at) };
  expect(secondFilterEmailPlan({ newIso: at, appointmentLink: secondFilterLinkOverride(ZOOM, ZOOM), emails: [old] })).toEqual({ kind: "second_filter", previousIso: null });
  const email = buildRescheduledEmail({ fullName: "Test", position: "Ventas", interviewer: "Nati", scheduledIso: at, previousIso: null, meetingLink: ZOOM });
  expect(email.subject).toContain("Enlace actualizado");
  expect(email.html).toContain("la fecha y hora se mantienen");
  expect(email.html).not.toContain("ya no aplica");
});
