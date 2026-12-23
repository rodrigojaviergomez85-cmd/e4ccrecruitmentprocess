import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule, referralBonusAmount, hiringBonusAmount, nextCutoff, bonusInstallments, bonusStatusLabel, slideReferrer, isDueAtCutoff, INSTALLMENT_STATE_LABELS, formatPayrollName, payrollRowsForCutoff } from "./bonuses.ts";

test("certified on the 10th pays on the 14th: $200 = 50 m1, 50 m3, 100 m6", () => {
  assert.deepEqual(schedule("2026-10-10", 200).map((i) => [i.amount, i.payOn]), [[50, "2026-11-14"], [50, "2027-01-14"], [100, "2027-04-14"]]);
});
test("certified on the 22nd pays on the 28th: $100 = 50 m1, 50 m3", () => {
  assert.deepEqual(schedule("2026-10-22", 100).map((i) => [i.amount, i.payOn]), [[50, "2026-11-28"], [50, "2027-01-28"]]);
});
test("certified on the 15th still pays on the 14th; 16th on the 28th", () => {
  assert.equal(schedule("2026-10-15", 100)[0].payOn, "2026-11-14");
  assert.equal(schedule("2026-10-16", 100)[0].payOn, "2026-11-28");
});
test("referral: online $100, onsite 6+ hours $200, onsite under 6 hours $100", () => {
  assert.equal(referralBonusAmount(true, "Lunes a viernes: 9:00 AM–6:00 PM"), 100);
  assert.equal(referralBonusAmount(false, "Lunes a viernes: 9:00 AM–6:00 PM"), 200);
  assert.equal(referralBonusAmount(false, "Lunes a viernes: 5:00 PM–9:00 PM"), 100);
});
test("hiring bonus amount parsed; none = 0", () => {
  assert.equal(hiringBonusAmount("$500 — Superstar"), 500);
  assert.equal(hiringBonusAmount("No hiring bonus — PB/PB+ profile"), 0);
});
test("next cut-off", () => {
  assert.equal(nextCutoff("2026-11-16"), "2026-11-28");
  assert.equal(nextCutoff("2026-12-30"), "2027-01-14");
});
test("payments start only when certified with a date; dropouts keep the record without payments", () => {
  assert.equal(bonusInstallments("CERTIFIED", "2026-10-10", 100).length, 2);
  assert.deepEqual(bonusInstallments("CERTIFIED", null, 100), []);
  assert.deepEqual(bonusInstallments("IN TRAINING", "2026-10-10", 100), []);
  assert.deepEqual(bonusInstallments("DROP OUT BEFORE TRAINING", "2026-10-10", 100), []);
});
test("trainer's CERTIFIED shows as CERTIFICADO", () => {
  assert.equal(bonusStatusLabel("CERTIFIED"), "CERTIFICADO");
});
test("referrer comes from the first interview slide; sources are not people", () => {
  assert.equal(slideReferrer({ referred: "Yes", referrer_name: " CARLOS  ARROYO " }), "CARLOS ARROYO");
  assert.equal(slideReferrer({ referred: "No", referrer_name: "Carlos Arroyo" }), "");
  assert.equal(slideReferrer({ referred: "Yes", referrer_name: "FB " }), "");
  assert.equal(slideReferrer({ referred: "Yes", referrer_name: "NA" }), "");
});

test("each certified bonus is numbered 1-3 and starts pending; bono 3 exists only on the $200 plan", () => {
  assert.deepEqual(bonusInstallments("CERTIFIED", "2026-10-10", 200).map((i) => [i.number, i.state]), [[1, "pending"], [2, "pending"], [3, "pending"]]);
  assert.deepEqual(bonusInstallments("CERTIFIED", "2026-10-10", 100).map((i) => i.number), [1, 2]);
});
test("a bonus can be marked reported or not applicable (coach deactivated)", () => {
  const plan = bonusInstallments("CERTIFIED", "2026-10-10", 200, { 1: "reported", 2: "not_applicable" });
  assert.deepEqual(plan.map((i) => i.state), ["reported", "not_applicable", "pending"]);
  assert.equal(INSTALLMENT_STATE_LABELS.not_applicable, "No aplica — coach desactivado");
});
test("only pending bonuses are owed at a cut-off; late ones stay owed until reported", () => {
  assert.equal(isDueAtCutoff({ payOn: "2026-12-14", state: "pending" }, "2026-12-14"), true);
  assert.equal(isDueAtCutoff({ payOn: "2026-11-28", state: "pending" }, "2026-12-14"), true);
  assert.equal(isDueAtCutoff({ payOn: "2026-12-14", state: "reported" }, "2026-12-14"), false);
  assert.equal(isDueAtCutoff({ payOn: "2026-12-14", state: "not_applicable" }, "2026-12-14"), false);
  assert.equal(isDueAtCutoff({ payOn: "2026-12-28", state: "pending" }, "2026-12-14"), false);
  assert.equal(isDueAtCutoff({ payOn: "2026-12-14", state: "paid" }, "2026-12-14"), false);
  assert.equal(isDueAtCutoff({ payOn: "2026-12-14", state: "pending" }, "2026-12-14", true), false);
});
test("formats payroll employee names as Apellidos, Nombres for Vernsanet", () => {
  assert.equal(formatPayrollName("Carlos Fernando Arroyo Zúñiga"), "Arroyo Zúñiga, Carlos Fernando");
  assert.equal(formatPayrollName("Laura Lissette Ling González"), "Ling González, Laura Lissette");
  assert.equal(formatPayrollName("María José de la Cruz Pérez"), "de la Cruz Pérez, María José");
  assert.equal(formatPayrollName("Carlos Arroyo"), "Arroyo, Carlos");
});
test("payroll export for a cut-off includes only active pending or reported installments, excludes removed and paid", () => {
  const active = {
    kind: "Hiring bonus", beneficiary: "Eddy Enrique Manzanarez Hurtado", candidate: "Eddy Enrique Manzanarez Hurtado",
    country: "Nicaragua", modality: "Onsite", trainingStatus: "CERTIFIED", removed: false,
    installments: bonusInstallments("CERTIFIED", "2026-10-10", 200, { 1: "reported", 2: "paid" }),
  };
  const removed = {
    kind: "Hiring bonus", beneficiary: "Carlos Fernando Arroyo Zúñiga", candidate: "Carlos Fernando Arroyo Zúñiga",
    country: "El Salvador", modality: "Onsite", trainingStatus: "CERTIFIED", removed: true,
    installments: bonusInstallments("CERTIFIED", "2026-10-10", 500),
  };
  const out = payrollRowsForCutoff([active, removed], "2027-01-14");
  assert.equal(out.length, 1);
  assert.equal(out[0].payrollName, "Manzanarez Hurtado, Eddy Enrique");
  assert.equal(out[0].state, "Reportado a planilla");
});
