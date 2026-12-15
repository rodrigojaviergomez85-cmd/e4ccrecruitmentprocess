import { test, expect } from "bun:test";
import { ADMON_SALES_SERVICE_POSITION, SCREENING_SECTIONS, canonicalAdmonPosition, isSalesPosition, nextStage } from "./admon.ts";
test("screening pass goes to Operations Manager interview", () => expect(nextStage("screening", true)).toBe("operations"));
test("operations pass goes to technical interview", () => expect(nextStage("operations", true)).toBe("technical"));
test("technical pass means hired", () => expect(nextStage("technical", true)).toBe("hired"));
test("any 'no pasa' ends the process", () => { for (const s of ["screening","operations","technical"]) expect(nextStage(s, false)).toBe("rejected"); });

test("Sales and Customer Service are one canonical ADMON vacancy", () => {
  for (const oldName of ["AGENTE DE VENTAS", "AGENTE DE ATENCION AL CLIENTE", "Agente de Atención al Cliente en Español", ADMON_SALES_SERVICE_POSITION]) {
    expect(canonicalAdmonPosition(oldName)).toBe(ADMON_SALES_SERVICE_POSITION);
    expect(isSalesPosition(oldName)).toBe(true);
  }
  expect(canonicalAdmonPosition("MANTENIMIENTO")).toBe("MANTENIMIENTO");
  expect(isSalesPosition("MANTENIMIENTO")).toBe(false);
});
test("the unified vacancy always includes HDHI and the sales roleplay", () => {
  const section = SCREENING_SECTIONS.find((s) => s.salesOnly);
  expect(section?.title).toBe("HDHI y Roleplay — Ventas y Atención al Cliente");
  expect(section?.fields.map((f) => f.key)).toEqual(["hdhi_pass", "hdhi_notes", "roleplay", "roleplay_pass"]);
  expect(isSalesPosition("GERENTE DE VENTAS")).toBe(true);
});

import { matchesResult } from "./admon.ts";
import { test as tr } from "node:test";
import assertR from "node:assert/strict";
tr("result filters: training approval requires passing the technical interview", () => {
  const c = { screening_decision: "Pasa", operations_decision: "Pasa", technical_decision: null };
  assertR.equal(matchesResult(c, "interviewed"), true);
  assertR.equal(matchesResult(c, "passed_screening"), true);
  assertR.equal(matchesResult(c, "passed_operations"), true);
  assertR.equal(matchesResult(c, "approved_training"), false);
  assertR.equal(matchesResult({ screening_decision: "No pasa", operations_decision: null, technical_decision: null }, "passed_screening"), false);
});

import { admonAccess, admonBookingMatchesCandidate, admonDropoutSendsThanks, admonDropoutStage, canCloseAdmonProcess, canEditAdmonPolygraph, canEditAdmonStage, canReopenAdmonStage, canSeeAdmonCandidate, dropoutLabel } from "./admon.ts";
const ops = admonAccess({ isStaff: false, isOperationsManager: true, isTechnicalInterviewer: false });
const tech = admonAccess({ isStaff: false, isOperationsManager: false, isTechnicalInterviewer: true });
const cand = (o) => ({ stage: "screening", screening_by: null, operations_interviewer: null, technical_interviewer: null, ...o });
tr("every Operations Manager can do ADMON screening", () => {
  assertR.equal(ops.canScreen, true);
  assertR.equal(canSeeAdmonCandidate(ops, "me", cand({})), true);
  assertR.equal(canEditAdmonStage(ops, "me", "screening", cand({})), true);
});
tr("Operations Managers still evaluate only the Operations interviews assigned to them", () => {
  const other = cand({ stage: "operations", screening_by: "x", operations_interviewer: "other" });
  assertR.equal(canSeeAdmonCandidate(ops, "me", other), false);
  assertR.equal(canEditAdmonStage(ops, "me", "operations", other), false);
  assertR.equal(canEditAdmonStage(ops, "me", "operations", cand({ stage: "operations", operations_interviewer: "me" })), true);
  assertR.equal(canEditAdmonStage(ops, "me", "technical", cand({ stage: "technical", technical_interviewer: "me" })), false);
});
tr("an Operations Manager reopens only the screening they closed", () => {
  assertR.equal(canReopenAdmonStage(ops, "me", "screening", cand({ stage: "operations", screening_by: "me" })), true);
  assertR.equal(canReopenAdmonStage(ops, "me", "screening", cand({ stage: "operations", screening_by: "x" })), false);
});
tr("Sales Managers do not screen; other roles get no ADMON access", () => {
  assertR.equal(tech.canScreen, false);
  assertR.equal(canEditAdmonStage(tech, "me", "screening", cand({})), false);
  assertR.equal(admonAccess({ isStaff: false, isOperationsManager: false, isTechnicalInterviewer: false }), null);
});

tr("only Generalistas can record the ADMON polygraph", () => {
  assertR.equal(canEditAdmonPolygraph({ isGeneralista: true }), true);
  assertR.equal(canEditAdmonPolygraph({ isGeneralista: false }), false);
});

tr("only the person allowed to evaluate the current stage can close it as Dropout", () => {
  assertR.equal(canCloseAdmonProcess(ops, "me", cand({ stage: "screening" })), true);
  assertR.equal(canCloseAdmonProcess(ops, "me", cand({ stage: "operations", operations_interviewer: "me" })), true);
  assertR.equal(canCloseAdmonProcess(ops, "me", cand({ stage: "operations", operations_interviewer: "other" })), false);
  assertR.equal(canCloseAdmonProcess(ops, "me", cand({ stage: "rejected" })), false);
  assertR.equal(canCloseAdmonProcess(tech, "me", cand({ stage: "technical", technical_interviewer: "other" })), true);
});

tr("a booking with a formatted phone matches the same candidate when closing reminders", () => {
  const booking = { lead_id: null, email: "otro@example.com", phone: "+505 8159-9118" };
  assertR.equal(admonBookingMatchesCandidate(booking, { source_lead_id: null, email: "archivo@example.com", phone: "50581599118" }), true);
  assertR.equal(admonBookingMatchesCandidate(booking, { source_lead_id: null, email: "archivo@example.com", phone: "50570000000" }), false);
});

tr("Dropout reasons stay distinct from a failed interview and closed Dropouts cannot reopen a stage", () => {
  assertR.equal(dropoutLabel({ dropout_at: "2026-12-10T15:00:00Z", dropout_reason: "no_response" }), "Dejó de contestar");
  assertR.equal(dropoutLabel({ dropout_at: "2026-12-10T15:00:00Z", dropout_reason: "withdrew" }), "Dijo que no continuará");
  assertR.equal(dropoutLabel({ dropout_at: null, dropout_reason: "no_response" }), null);
  assertR.equal(admonDropoutStage({ stage: "rejected", screening_decision: "Pasa", operations_decision: null, technical_decision: null, dropout_at: "2026-12-10T15:00:00Z" }), "operations");
  assertR.equal(admonDropoutSendsThanks("no_show"), true);
  assertR.equal(admonDropoutSendsThanks("no_response"), false);
  assertR.equal(admonDropoutSendsThanks("withdrew"), false);
  assertR.equal(canReopenAdmonStage(ops, "me", "screening", cand({ stage: "rejected", screening_by: "me", dropout_at: "2026-12-10T15:00:00Z" })), false);
});

tr("Generalistas get the whole ADMON module without academic staff access", () => {
  const gen = admonAccess({ isStaff: false, isGeneralista: true, isOperationsManager: false, isTechnicalInterviewer: false });
  assertR.deepEqual(gen, admonAccess({ isStaff: true, isOperationsManager: false, isTechnicalInterviewer: false }));
  assertR.equal(gen.operationsOnly, false);
  assertR.equal(canEditAdmonStage(gen, "me", "technical", cand({ stage: "technical", technical_interviewer: "x" })), true);
  assertR.equal(canReopenAdmonStage(gen, "me", "technical", cand({ stage: "rejected", polygraph_status: "failed" })), false);
  assertR.equal(admonAccess({ isStaff: false, isGeneralista: false, isOperationsManager: false, isTechnicalInterviewer: false }), null);
});

import { stageBucket, failedStage, findOpenDuplicate } from "./admon.ts";
const dec = (o) => ({ stage: "screening", screening_decision: null, operations_decision: null, technical_decision: null, ...o });
tr("each filter lists who waits for it, who it did not approve and who it approved", () => {
  assertR.equal(stageBucket(dec({}), "screening"), "pending");
  const stopped = dec({ stage: "rejected", screening_decision: "No pasa" });
  assertR.equal(stageBucket(stopped, "screening"), "failed");
  assertR.equal(stageBucket(stopped, "operations"), null);
  assertR.equal(failedStage(stopped), "screening");
  const later = dec({ stage: "rejected", screening_decision: "Pasa", operations_decision: "No pasa" });
  assertR.equal(stageBucket(later, "screening"), "passed");
  assertR.equal(stageBucket(later, "operations"), "failed");
  assertR.equal(failedStage(later), "operations");
  assertR.equal(stageBucket(dec({ stage: "operations", screening_decision: "Pasa" }), "operations"), "pending");
  assertR.equal(failedStage(dec({ stage: "operations", screening_decision: "Pasa" })), null);
});
tr("a person with an open or approved process cannot get a second file, but a not-approved one can apply again", () => {
  const open = [{ stage: "screening", email: "honey@x.com", phone: "+502 3607 4185" }, { stage: "hired", email: "a@x.com", phone: "+50581599118" }, { stage: "rejected", email: "lucia@x.com", phone: "+505 7699 7467" }];
  assertR.equal(findOpenDuplicate(open, { email: " Honey@X.com ", phone: "" }), open[0]);
  assertR.equal(findOpenDuplicate(open, { email: "a@x.col", phone: "505 8159-9118" }), open[1]);
  assertR.equal(findOpenDuplicate(open, { email: "lucia@x.com", phone: "+505 7699 7467" }), undefined);
  assertR.equal(findOpenDuplicate(open, { email: "", phone: "PRUEBA -" }), undefined);
});

import { playerTier, technicalCloseBlock, PLAYER_TIER_TONE } from "./admon.ts";
tr("third-filter classification: A is green, B yellow, C red, and anything else is no classification", () => {
  assertR.deepEqual(PLAYER_TIER_TONE, { "A PLAYER": "green", "B PLAYER": "yellow", "C PLAYER": "red" });
  assertR.equal(playerTier({ player_tier: "a player " }), "A PLAYER");
  assertR.equal(playerTier({ player_tier: "D PLAYER" }), null);
  assertR.equal(playerTier(null), null);
});
tr("a C PLAYER does not pass; A and B may pass or not; closing needs a classification", () => {
  assertR.match(technicalCloseBlock({ player_tier: "C PLAYER" }, "pass"), /no pasa/i);
  assertR.equal(technicalCloseBlock({ player_tier: "C PLAYER" }, "fail"), null);
  for (const tier of ["A PLAYER", "B PLAYER"]) for (const finish of ["pass", "fail"]) assertR.equal(technicalCloseBlock({ player_tier: tier }, finish), null);
  for (const finish of ["pass", "fail"]) assertR.match(technicalCloseBlock({}, finish), /A PLAYER, B PLAYER o C PLAYER/);
});

tr("ADMON managers consult all third-filter approvals without new edit rights", async () => {
  const { canViewAdmonOnboarding, canManageAdmonOnboarding } = await import("./admon.ts");
  for (const access of [ops, tech, admonAccess({ isStaff: true, isOperationsManager: false, isTechnicalInterviewer: false })]) {
    assertR.equal(canViewAdmonOnboarding(access), true);
    assertR.equal(canSeeAdmonCandidate(access, "me", cand({ stage: "hired", operations_interviewer: "other", technical_interviewer: "other" })), true);
    assertR.equal(canSeeAdmonCandidate(access, "me", cand({ stage: "rejected", polygraph_status: "failed" })), true);
  }
  assertR.equal(canManageAdmonOnboarding(ops), false);
  assertR.equal(canManageAdmonOnboarding(tech), false);
  assertR.equal(canViewAdmonOnboarding(null), false);
  assertR.equal(canManageAdmonOnboarding(null), false);
  assertR.equal(canManageAdmonOnboarding(admonAccess({ isStaff: true, isOperationsManager: false, isTechnicalInterviewer: false })), true);
  assertR.equal(canSeeAdmonCandidate(ops, "me", cand({ stage: "operations", operations_interviewer: "other" })), false);
  assertR.equal(canSeeAdmonCandidate(ops, "me", cand({ stage: "rejected" })), false);
  assertR.equal(canEditAdmonStage(ops, "me", "technical", cand({ stage: "hired", technical_interviewer: "other" })), false);
});
