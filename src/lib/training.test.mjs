import { describe, test } from "node:test";
import assert from "node:assert/strict";
const expect = (actual) => ({ toBe: (expected) => assert.equal(actual, expected), toEqual: (expected) => assert.deepEqual(actual, expected) });
import { trainingGroup, trainingPermissions, trainingSearchMatches, approvalBlocked, documentsPercent, requisitionSummary, byNewestApproval, trainingShift, requisitionShifts, agreementSchedule, requisitionOptions } from "./training.ts";
import { staffTier } from "./roles.ts";

describe("Training Tracker rules", () => {
  test("Generalistas verify documents without recruitment or training edits", () => {
    expect(trainingPermissions(["generalista"])).toEqual({ canEditDocuments: true, canEditReferences: false, canEditTraining: false, canManageRequisitions: false, trainingOnly: true });
    expect(staffTier(["generalista"]).isStaff).toBe(false);
  });
  test("Recruitment owns reference calls, not document verification", () => {
    expect(trainingPermissions(["recruitment"]).canEditReferences).toBe(true);
    expect(trainingPermissions(["recruitment"]).canEditDocuments).toBe(false);
  });
  test("Trainers cannot verify references or documents", () => {
    expect(trainingPermissions(["trainer"])).toEqual({ canEditDocuments: false, canEditReferences: false, canEditTraining: true, canManageRequisitions: false, trainingOnly: true });
  });
  test("Online has priority over country; onsite groups use countries", () => {
    expect(trainingGroup("online", "GT")).toBe("ONLINE");
    expect(trainingGroup("onsite", "SV")).toBe("EL SALVADOR");
    expect(trainingGroup("onsite", "NI")).toBe("NICARAGUA");
    expect(trainingGroup("onsite", "GT")).toBe("GUATEMALA");
  });
  test("Search accepts official and historical branch spellings, with or without accents", () => {
    const row = { fullName: "Ana López", email: "ana@example.com", branch: "Las Americas", countryCode: "NI" };
    expect(trainingSearchMatches("Las Américas", row)).toBe(true);
    expect(trainingSearchMatches("las americas", row)).toBe(true);
    expect(trainingSearchMatches("ANA LOPEZ", row)).toBe(true);
    expect(trainingSearchMatches("Metrocentro Managua", { ...row, branch: "Metrocentro Nicaragua" })).toBe(true);
    expect(trainingSearchMatches("Santa Ana", row)).toBe(false);
  });
  test("Approval remains blocked until references are done and recommended", () => {
    expect(approvalBlocked("pending")).toBe(true);
    expect(approvalBlocked("not_recommended")).toBe(true);
    expect(approvalBlocked("done")).toBe(false);
  });
  test("Only required received documents count toward completeness", () => {
    expect(documentsPercent(["DUI", "Diploma"], { DUI: true, Diploma: false, Other: true })).toBe(50);
    expect(documentsPercent(["DUI", "Diploma"], { DUI: true, Diploma: true })).toBe(100);
  });
});
describe("requisitions", () => {
  test("only full staff manage requisitions", () => {
    expect(trainingPermissions(["recruitment"]).canManageRequisitions).toBe(true);
    expect(trainingPermissions(["generalista"]).canManageRequisitions).toBe(false);
  });
  test("spots stay open until filled", () => {
    expect(requisitionSummary([{ filledApplicationId: "a" }, { filledApplicationId: null }, { filledApplicationId: null }])).toEqual({ total: 3, filled: 1, open: 2 });
  });
});

import { openSpots as _os, weeklyMinimum as _wm, certificationFromStatus as _cf } from "./training.ts";
import { test as _t2, expect as _e2 } from "bun:test";
_t2("a drop out before training reopens its requisition spot", () => {
  const spots = [1, 2, 3].map((i) => ({ id: String(i), group: "ONLINE", waveStart: "2026-11-16", spotType: "NEEDED", agreedSchedule: "", branch: "Online", requestDate: null }));
  const rows = [{ group: "ONLINE", waveStart: "2026-11-16", status: "RECLUTADO" }, { group: "ONLINE", waveStart: "2026-11-16", status: "DROP OUT BEFORE TRAINING" }];
  _e2(_os(spots, rows).length).toBe(2);
});
_t2("weekly minimum spreads open spots over weeks until the wave", () => {
  _e2(_wm(22, "2026-11-16", "2026-10-20")).toBe(6);
});
_t2("certified in the status dropdown counts as certification", () => {
  _e2(_cf("CERTIFIED")).toBe("CERTIFIED");
  _e2(_cf("IN TRAINING")).toBe("PENDIENTE");
});
import { statusSummary as _ss } from "./training.ts";
_t2("status summary counts open spots as pending and gives percentages", () => {
  const s = _ss([{ status: "IN TRAINING" }, { status: "RECLUTADO" }, { status: "IN TRAINING" }], 1);
  _e2(s.total).toBe(4);
  _e2(s.items.find((i) => i.status === "IN TRAINING").pct).toBe(50);
  _e2(s.items.find((i) => i.status === "PENDIENTE DE RECLUTAR").count).toBe(1);
});

import { trainingDocList as _tdl, paymentComplete as _pc, compactDocuments as _cd } from "./training.ts";
describe("country document requirements", () => {
  test("Cuenta bancaria is a delivery checkbox for every Coach country", () => {
    for (const country of ["SV", "GT", "NI", "HN", null]) {
      assert.ok(_tdl(country).includes("Cuenta bancaria"));
      const delivered = _cd({ "Cuenta bancaria": true, "Convenio firmado": true }, _tdl(country));
      assert.equal(delivered["Cuenta bancaria"], true);
      assert.equal(delivered["Convenio firmado"], true);
      assert.equal(_cd({ "Cuenta bancaria": false }, _tdl(country))["Cuenta bancaria"], false);
      assert.notEqual(_cd({}, _tdl(country))["Cuenta bancaria"], true);
    }
  });
  test("Cuenta bancaria delivery is independent of payment data and counts toward documents", () => {
    assert.equal(_cd({ __payment: { method: "bank", bankName: "Banco", bankAccount: "123" } }, _tdl("NI"))["Cuenta bancaria"], undefined);
    assert.equal(_cd({ "Cuenta bancaria": true }, _tdl("NI"))["Datos de pago"], false);
    assert.equal(documentsPercent(["Cuenta bancaria", "Convenio firmado"], { "Cuenta bancaria": true, "Convenio firmado": true }), 100);
    assert.equal(documentsPercent(["Cuenta bancaria", "Convenio firmado"], { "Cuenta bancaria": false, "Convenio firmado": true }), 50);
  });
  test("GT has 3 solvencias, SV 2, others 1 record", () => {
    expect(_tdl("GT").length).toBe(7);
    expect(_tdl("SV").length).toBe(6);
    expect(_tdl("HN").length).toBe(5);
  });
  test("NI requires health certificate and payment data", () => {
    assert.ok(_tdl("NI").includes("Certificado de Salud"));
    assert.ok(_tdl("NI").includes("Datos de pago"));
  });
  test("one payment option is enough", () => {
    expect(_pc({ method: "paypal", paypalEmail: "a@b.com", bankName: "", bankAccount: "" })).toBe(true);
    expect(_pc({ method: "bank", paypalEmail: "", bankName: "BAC", bankAccount: "" })).toBe(false);
    expect(_pc({ method: "bank", paypalEmail: "", bankName: "BAC", bankAccount: "123" })).toBe(true);
  });
  test("solvencias are saved individually", () => {
    const d = _cd({ RENAS: true, "Antecedentes Judiciales": false }, _tdl("GT"));
    expect(d.RENAS).toBe(true);
    expect(d["Antecedentes Judiciales"]).toBe(false);
  });
  test("roster lists the most recently approved candidates first", () => {
    const rows = [
      { fullName: "Jairo Isaías", approvedAt: "2026-11-30T10:00:00Z" },
      { fullName: "Carlos Fernando", approvedAt: "2026-10-19T09:00:00Z" },
      { fullName: "Laura Lissette", approvedAt: "2026-10-19T14:30:00Z" },
      { fullName: "Ana Sin Fecha", approvedAt: null },
    ];
    expect([...rows].sort(byNewestApproval).map((r) => r.fullName)).toEqual([
      "Jairo Isaías",
      "Laura Lissette",
      "Carlos Fernando",
      "Ana Sin Fecha",
    ]);
  });
});

describe("Training shift and requisition choice", () => {
  test("Morning-only schedules read as AM, even with Saturdays", () => {
    expect(trainingShift("Lunes a viernes: 7:00 AM–11:00 AM / Sábado: 8:00 AM–12:00 PM (Nicaragua time (GMT-6))")).toBe("AM");
    expect(trainingShift("Lunes a viernes: 7:00 AM–2:00 PM")).toBe("AM");
  });
  test("Afternoon schedules read as PM", () => {
    expect(trainingShift("Lunes a viernes: 1:40 PM–8:00 PM / Domingo: 8:00 AM–5:00 PM")).toBe("PM");
    expect(trainingShift("Lunes a viernes, 5:00–9:00 p. m. (UTC-6)")).toBe("PM");
  });
  test("Morning through afternoon reads as FULL TIME", () => {
    expect(trainingShift("Lunes a viernes: 9:00 AM–6:00 PM / Sábado: 8:00 AM–12:00 PM")).toBe("FULL TIME");
    expect(trainingShift("Lun-Vie 8am-5pm")).toBe("FULL TIME");
  });
  test("Texts without hours keep their AM/PM word; empty stays empty", () => {
    expect(trainingShift("AM + WKNDS")).toBe("AM");
    expect(trainingShift("")).toBe("");
  });
  test("The shift uses the Manager's agreement class hours", () => {
    const schedule = agreementSchedule({ online: false, managerClassSchedule: "Lunes a viernes: 7:00 AM–11:00 AM / Sábado: 8:00 AM–12:00 PM" });
    expect(schedule).toBe("Lunes a viernes: 7:00 AM–11:00 AM / Sábado: 8:00 AM–12:00 PM");
    expect(trainingShift(schedule)).toBe("AM");
  });
  test("Missing class hours stay empty rather than substituting training hours", () => {
    expect(agreementSchedule({ online: false, managerClassSchedule: "" })).toBe("");
    expect(agreementSchedule({ online: false })).toBe("");
  });
  test("Online uses the fixed agreement class hours, not the training hours", () => {
    const schedule = agreementSchedule({ online: true, managerClassSchedule: "Lunes a viernes: 7:00 AM–11:00 AM" });
    expect(schedule).toBe("Lunes a viernes, 6:30–9:35 p. m. (UTC-6)");
    expect(trainingShift(schedule)).toBe("PM");
  });
  test("Requisition choices: same LOB, own wave first, with free spots per request date", () => {
    const spot = (group, waveStart, requestDate) => ({ group, waveStart, requestDate, spotType: "NEEDED", agreedSchedule: "", branch: "" });
    const spots = [spot("NICARAGUA", "2026-12-07", "2026-11-20"), spot("NICARAGUA", "2026-12-07", "2026-11-20"), spot("NICARAGUA", "2026-12-20", "2026-12-01"), spot("ONLINE", "2026-12-07", "2026-11-20")];
    for (const s of spots) s.branch = "Masaya";
    expect(requisitionOptions(spots, [spots[1]], "NICARAGUA", "2026-12-07", "Masaya")).toEqual([
      { key: "2026-12-07|2026-11-20", waveStart: "2026-12-07", requestDate: "2026-11-20", total: 2, open: 1 },
      { key: "2026-12-20|2026-12-01", waveStart: "2026-12-20", requestDate: "2026-12-01", total: 1, open: 0 },
    ]);
    expect(requisitionOptions(spots, [], "NICARAGUA", "2026-12-09", "Masaya").map((o) => o.waveStart)).toEqual(["2026-12-20", "2026-12-07"]);
  });
  test("San Marcos only lists and counts its own requisitions, not Lourdes or Merliot", () => {
    const spot = (branch, waveStart, requestDate) => ({ group: "EL SALVADOR", branch, waveStart, requestDate, spotType: "NEEDED", agreedSchedule: "" });
    const spots = [spot("San Marcos", "2026-12-07", "2026-11-30"), spot("San Marcos", "2026-12-07", "2026-11-30"), spot("Lourdes", "2026-12-07", "2026-11-30"), spot("Merliot", "2026-12-07", "2026-11-09"), spot("San Marcos", "2026-11-23", "2026-10-27")];
    expect(requisitionOptions(spots, spots.slice(1), "EL SALVADOR", "2026-12-07", " san marcos ")).toEqual([
      { key: "2026-12-07|2026-11-30", waveStart: "2026-12-07", requestDate: "2026-11-30", total: 2, open: 1 },
      { key: "2026-11-23|2026-10-27", waveStart: "2026-11-23", requestDate: "2026-10-27", total: 1, open: 1 },
    ]);
  });
  test("Branch aliases match and a missing branch does not list other branches", () => {
    const spots = [{ group: "EL SALVADOR", branch: "Plaza Lourdes", waveStart: "2026-12-07", requestDate: "2026-11-30", spotType: "NEEDED", agreedSchedule: "" }];
    expect(requisitionOptions(spots, spots, "EL SALVADOR", null, "Lourdes").length).toBe(1);
    expect(requisitionOptions(spots, spots, "EL SALVADOR", null, null)).toEqual([]);
  });
});

const _spot = (id, o = {}) => ({ id, group: "NICARAGUA", branch: "Las Americas", waveStart: "2026-11-23", requestDate: "2026-11-05", spotType: "NEEDED", agreedSchedule: "", ...o });
const _hire = (o = {}) => ({ group: "NICARAGUA", branch: "Las Americas", waveStart: "2026-12-07", status: "IN TRAINING", approvedAt: "2026-12-01T15:00:00Z", ...o });
_t2("people recruited or in training after the requisition was entered fill it, whatever start date the Manager gave", () => {
  const spots = Array.from({ length: 16 }, (_, i) => _spot(String(i)));
  const rows = [_hire({ status: "RECLUTADO" }), _hire(), _hire(), _hire(), _hire()];
  _e2(_os(spots, rows).length).toBe(11);
});
_t2("a certified coach counts only when hired after the requisition was entered", () => {
  const spots = [_spot("a"), _spot("b"), _spot("c")];
  _e2(_os(spots, [_hire({ status: "CERTIFIED", approvedAt: "2026-11-16T10:00:00Z" })]).length).toBe(2);
  _e2(_os(spots, [_hire({ status: "CERTIFIED", approvedAt: "2026-10-20T10:00:00Z", waveStart: "2026-10-19" })]).length).toBe(3);
  // The recorded hiring date wins over the approval date.
  _e2(_os(spots, [_hire({ status: "CERTIFIED", approvedAt: "2026-10-20T10:00:00Z", hiringDate: "2026-11-10", waveStart: "2026-10-19" })]).length).toBe(2);
});
_t2("a hire never fills another branch's requisition, and a no show still frees the spot", () => {
  const spots = [_spot("a", { branch: "Masaya" }), _spot("b", { branch: "Masaya" })];
  _e2(_os(spots, [_hire()]).length).toBe(2);
  _e2(_os(spots, [_hire({ branch: "Masaya" }), _hire({ branch: "Masaya", status: "NO SHOW" })]).length).toBe(1);
});
_t2("Lourdes and Plaza Lourdes are one branch, and the hire takes a spot of their own shift first", () => {
  const am = "Lunes a viernes: 7:00 AM–11:10 AM", pm = "Lunes a viernes: 3:40 PM–7:50 PM";
  const spots = [_spot("am", { group: "EL SALVADOR", branch: "Plaza Lourdes", agreedSchedule: am }), _spot("pm", { group: "EL SALVADOR", branch: "Plaza Lourdes", agreedSchedule: pm })];
  const left = _os(spots, [_hire({ group: "EL SALVADOR", branch: "Lourdes", agreedSchedule: pm })]);
  _e2(left.map((s) => s.id)).toEqual(["am"]);
});

_t2("a drop out during training or a not certified coach reopens the spot", () => {
  const spots = [_spot("a"), _spot("b"), _spot("c")];
  _e2(_os(spots, [_hire(), _hire({ status: "DROP OUT DURING TRAINING" }), _hire({ status: "NOT CERTIFIED" })]).length).toBe(2);
});

_t2("Merliot aliases share requisitions but Edith's current San Marcos branch fills only San Marcos", () => {
  const spots = [
    _spot("merliot", { group: "EL SALVADOR", branch: "Merliot" }),
    _spot("plaza", { group: "EL SALVADOR", branch: "Plaza Merliot" }),
    _spot("san-marcos", { group: "EL SALVADOR", branch: "San Marcos" }),
  ];
  const left = _os(spots, [_hire({ group: "EL SALVADOR", branch: "San Marcos", status: "RECLUTADO" })]);
  _e2(left.map((s) => s.id)).toEqual(["merliot", "plaza"]);
  _e2(_os(spots, [_hire({ group: "EL SALVADOR", branch: "Merliot" }), _hire({ group: "EL SALVADOR", branch: "Plaza Merliot" })]).map((s) => s.id)).toEqual(["san-marcos"]);
});

_t2("a full-day coach fills one AM and one PM position", () => {
  const spots = [_spot("am", { agreedSchedule: "7:00 AM–11:00 AM" }), _spot("pm", { agreedSchedule: "3:40 PM–7:50 PM" })];
  _e2(_os(spots, [_hire({ agreedSchedule: "9:10 AM–7:50 PM" })]).length).toBe(0);
});
_t2("confirmed dual coverage fills two positions even with an old PM-only agreement", () => {
  const spots = [_spot("am", { agreedSchedule: "7:00 AM–11:00 AM" }), _spot("pm", { agreedSchedule: "3:40 PM–7:50 PM" })];
  _e2(_os(spots, [_hire({ agreedSchedule: "3:40 PM–7:50 PM", coversBothShifts: true })]).length).toBe(0);
});
_t2("dual coverage cannot take two AM positions or reuse a filled position", () => {
  const spots = [_spot("am1", { agreedSchedule: "7:00 AM–11:00 AM" }), _spot("am2", { agreedSchedule: "7:00 AM–11:00 AM" }), _spot("pm", { agreedSchedule: "3:40 PM–7:50 PM" })];
  _e2(_os(spots, [_hire({ coversBothShifts: true })]).map((s) => s.id)).toEqual(["am2"]);
});
_t2("single-shift coaches still fill only one position; released dual coverage reopens both", () => {
  const spots = [_spot("am", { agreedSchedule: "7:00 AM–11:00 AM" }), _spot("pm", { agreedSchedule: "3:40 PM–7:50 PM" })];
  _e2(_os(spots, [_hire({ agreedSchedule: "3:40 PM–7:50 PM" })]).map((s) => s.id)).toEqual(["am"]);
  for (const status of ["NO SHOW", "DROP OUT DURING TRAINING", "NOT CERTIFIED"]) {
    _e2(_os(spots, [_hire({ coversBothShifts: true, status })]).length).toBe(2);
  }
});

_t2("coverage summary counts full-day and confirmed coaches in both shifts", () => {
  _e2(requisitionShifts("9:10 AM–7:50 PM")).toEqual(["AM", "PM"]);
  _e2(requisitionShifts("3:40 PM–7:50 PM", true)).toEqual(["AM", "PM"]);
  _e2(requisitionShifts("3:40 PM–7:50 PM")).toEqual(["PM"]);
});

_t2("dual coverage preserves one legacy unclassified spot without inventing its shift", () => {
  _e2(_os([_spot("a"), _spot("b")], [_hire({ coversBothShifts: true })]).length).toBe(1);
  const spots = [_spot("am", { agreedSchedule: "7:00 AM–11:00 AM" }), _spot("unknown")];
  _e2(_os(spots, [_hire({ coversBothShifts: true })]).map((s) => s.id)).toEqual(["unknown"]);
});
