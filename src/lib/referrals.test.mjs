import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { publicStatus, normalizeEmail, referrerEmailPlan, referralProgress } from "./referrals.ts";

describe("Referral public status", () => {
  test("unlinked referral reads Recibido", () => {
    assert.equal(publicStatus({ linked: false, appStatus: "Approved for Training" }), "Recibido");
  });
  test("closures never reveal the reason", () => {
    assert.equal(publicStatus({ linked: true, appStatus: "Not Approved – Manager Final Filter" }), "Proceso finalizado");
    assert.equal(publicStatus({ linked: true, appStatus: "No Show – Manager Final Filter" }), "Proceso finalizado");
    assert.equal(publicStatus({ linked: true, appStatus: "Approved for Training", trainingStatus: "DROP OUT DURING TRAINING" }), "Proceso finalizado");
  });
  test("training progress wins over application status", () => {
    assert.equal(publicStatus({ linked: true, appStatus: "Approved for Training", trainingStatus: "CERTIFIED" }), "Certificado");
    assert.equal(publicStatus({ linked: true, appStatus: "Approved for Training", trainingStatus: "IN TRAINING" }), "En training");
  });
  test("pipeline stages", () => {
    assert.equal(publicStatus({ linked: true, appStatus: "Retake – Email Sent" }), "Retake pendiente");
    assert.equal(publicStatus({ linked: true, appStatus: "Pending Second Filter" }), "En evaluación");
    assert.equal(publicStatus({ linked: true, appStatus: "new", hasActiveAppointment: true }), "Entrevista pendiente");
    assert.equal(publicStatus({ linked: true, appStatus: "new" }), "En contacto");
  });
  test("emails are normalized", () => {
    assert.equal(normalizeEmail("  Ana.Lopez@Gmail.com "), "ana.lopez@gmail.com");
  });
});

import { phoneKey, sameName, referralMatch } from "./referrals.ts";

describe("Referred-through-our-form reference", () => {
  test("a phone matches whatever the country code or formatting", () => {
    assert.equal(phoneKey("+503 7608-9076"), phoneKey("50376089076"));
    assert.equal(referralMatch({ name: "Otro Nombre", phones: ["+50376089076"] }, { referredName: "Juan Pérez", referredPhone: "7608 9076" }), "phone");
  });
  test("short or empty numbers never match", () => {
    assert.equal(phoneKey("12345"), "");
    assert.equal(referralMatch({ name: "A B", phones: [""] }, { referredName: "C D", referredPhone: "" }), null);
  });
  test("a full name matches ignoring accents, case and order", () => {
    assert.equal(referralMatch({ name: "josé PEREZ lópez", phones: [] }, { referredName: "José Pérez López", referredPhone: "50370000000" }), "name");
    assert.equal(sameName("Kennia Elizabeth Vasquez Castillo", "Kennia Vasquez Castillo"), true);
  });
  test("a first name plus one surname inside a longer name is not enough", () => {
    assert.equal(sameName("Maria Lopez", "Maria Fernanda Lopez Garcia"), false);
    assert.equal(sameName("Maria", "Maria"), false);
    assert.equal(referralMatch({ name: "Ana Ruiz", phones: ["50371111111"] }, { referredName: "Luis Mora", referredPhone: "50372222222" }), null);
  });
});

describe("Coach email typed in the referral form", () => {
  test("a coach with no earlier referrals gets the email saved", () => {
    assert.equal(referrerEmailPlan({ submitted: "ana@x.com", current: null, priorReferrals: 0 }), "save");
  });
  test("the same email is kept as is", () => {
    assert.equal(referrerEmailPlan({ submitted: " Ana@X.com", current: "ana@x.com", priorReferrals: 4 }), "keep");
  });
  test("a coach with earlier referrals and no email waits for staff", () => {
    assert.equal(referrerEmailPlan({ submitted: "ana@x.com", current: null, priorReferrals: 2 }), "pending");
  });
  test("a different email never replaces the saved one", () => {
    assert.equal(referrerEmailPlan({ submitted: "otro@x.com", current: "ana@x.com", priorReferrals: 0 }), "pending");
  });
});

describe("Referral process order", () => {
  const states = (p) => p.steps.map((x) => x.state).join(",");
  test("order is call, Recruitment, Manager, Training, Certification", () => {
    assert.deepEqual(referralProgress({}).steps.map((x) => x.key), ["call", "recruitment", "manager", "training", "certification"]);
  });
  test("a new referral is waiting for the call and sends nothing", () => {
    const p = referralProgress({});
    assert.equal(p.steps[0].text, "Por llamar");
    assert.equal(p.stageKey, "received");
    assert.equal(p.notify, false);
  });
  test("the call records whether they answered and whether they passed", () => {
    assert.equal(referralProgress({ callResult: "no_answer" }).headline, "Llamada: No contestó");
    assert.equal(referralProgress({ callResult: "approved" }).steps[0].state, "passed");
    assert.equal(referralProgress({ callResult: "not_approved" }).steps[0].state, "failed");
    assert.equal(referralProgress({ callResult: "not_approved" }).notify, true);
  });
  test("Recruitment result comes before the Manager interview", () => {
    assert.equal(referralProgress({ appStatus: "Not Approved – Eligible Again: 2026-12-12" }).headline, "Entrevista con Reclutamiento: No pasó");
    const p = referralProgress({ callResult: "approved", appStatus: "Pending Second Filter" });
    assert.equal(states(p), "passed,passed,current,pending,pending");
  });
  test("Manager result is told apart from Recruitment", () => {
    assert.equal(referralProgress({ appStatus: "Not Approved – Manager Final Filter" }).headline, "Entrevista con Gerente: No pasó");
    assert.equal(referralProgress({ appStatus: "No Show – Manager Final Filter" }).headline, "Entrevista con Gerente: No se presentó");
  });
  test("approved for Training, then certification last", () => {
    assert.equal(states(referralProgress({ appStatus: "Approved for Training" })), "passed,passed,passed,current,pending");
    assert.equal(referralProgress({ appStatus: "Approved for Training", trainingStatus: "IN TRAINING" }).headline, "Training: En training");
    assert.equal(referralProgress({ appStatus: "Approved for Training", trainingStatus: "CERTIFIED" }).headline, "Certificación: Certificado");
    assert.equal(referralProgress({ appStatus: "Approved for Training", trainingStatus: "DROP OUT DURING TRAINING" }).headline, "Training: No continuó");
  });
  test("being evaluated is shown but not emailed", () => {
    const p = referralProgress({ appStatus: "Interview completed" });
    assert.equal(p.headline, "Entrevista con Reclutamiento: En evaluación");
    assert.equal(p.notify, false);
  });
  test("each change of stage has its own key so the coach is emailed once per change", () => {
    const keys = [{}, { callResult: "no_answer" }, { callResult: "approved" }, { appStatus: "Pending Second Filter" }, { appStatus: "Approved for Training" }].map((i) => referralProgress(i).stageKey);
    assert.equal(new Set(keys).size, keys.length);
  });
});

import { agendaInvitePlan, stageEmailSubject } from "./referrals.ts";

describe("Agenda invite for the referred person", () => {
  const pending = { state: "pending", text: "Pendiente" };
  test("saving the email sends the booking link", () => {
    assert.equal(agendaInvitePlan({ email: "ana@gmail.com", invitedEmail: null, callResult: "approved", recruitment: pending }), "send");
    assert.equal(agendaInvitePlan({ email: "ana@gmail.com", invitedEmail: null, callResult: "", recruitment: { state: "current", text: "Por agendar entrevista" } }), "send");
  });
  test("the same email is never invited twice, a corrected email is", () => {
    assert.equal(agendaInvitePlan({ email: "Ana@gmail.com ", invitedEmail: "ana@gmail.com", callResult: "approved", recruitment: pending }), "already_sent");
    assert.equal(agendaInvitePlan({ email: "ana2@gmail.com", invitedEmail: "ana@gmail.com", callResult: "approved", recruitment: pending }), "send");
  });
  test("no invite when the call closed the process", () => {
    for (const callResult of ["not_approved", "not_interested"])
      assert.equal(agendaInvitePlan({ email: "ana@gmail.com", invitedEmail: null, callResult, recruitment: pending }), "call_closed");
  });
  test("no invite when the interview is already booked or the person went further", () => {
    assert.equal(agendaInvitePlan({ email: "ana@gmail.com", invitedEmail: null, callResult: "approved", recruitment: { state: "current", text: "Entrevista agendada" } }), "not_needed");
    assert.equal(agendaInvitePlan({ email: "ana@gmail.com", invitedEmail: null, callResult: "approved", recruitment: { state: "passed", text: "Pasó" } }), "not_needed");
  });
  test("each stage update has its own subject", () => {
    assert.notEqual(stageEmailSubject("Ana", "Llamada: No contestó"), stageEmailSubject("Ana", "Llamada: Pasó"));
  });
});
