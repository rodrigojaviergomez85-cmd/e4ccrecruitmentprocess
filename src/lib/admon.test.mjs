import { test, expect } from "bun:test";
import { nextStage } from "./admon.ts";
test("screening pass goes to Operations Manager interview", () => expect(nextStage("screening", true)).toBe("operations"));
test("operations pass goes to technical interview", () => expect(nextStage("operations", true)).toBe("technical"));
test("technical pass means hired", () => expect(nextStage("technical", true)).toBe("hired"));
test("any 'no pasa' ends the process", () => { for (const s of ["screening","operations","technical"]) expect(nextStage(s, false)).toBe("rejected"); });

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

import { admonAccess, canEditAdmonStage, canReopenAdmonStage, canSeeAdmonCandidate } from "./admon.ts";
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

tr("Generalistas get the whole ADMON module without academic staff access", () => {
  const gen = admonAccess({ isStaff: false, isGeneralista: true, isOperationsManager: false, isTechnicalInterviewer: false });
  assertR.deepEqual(gen, admonAccess({ isStaff: true, isOperationsManager: false, isTechnicalInterviewer: false }));
  assertR.equal(gen.operationsOnly, false);
  assertR.equal(canEditAdmonStage(gen, "me", "technical", cand({ stage: "technical", technical_interviewer: "x" })), true);
  assertR.equal(admonAccess({ isStaff: false, isGeneralista: false, isOperationsManager: false, isTechnicalInterviewer: false }), null);
});
