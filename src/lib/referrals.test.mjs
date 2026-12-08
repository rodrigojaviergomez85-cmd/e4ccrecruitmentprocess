import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { publicStatus, normalizeEmail, referrerEmailPlan } from "./referrals.ts";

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
