import { test, expect } from "bun:test";
import { operationsHiringDetails } from "./admon.ts";
import { admonCountryCc, admonNoticePlace, buildTrainingNoticeEmail, noticeDate, noticeSchedule, singleNoticeEnvelope, trainingNoticeBlocked, trainingNoticeKey, trainingNoticeRecipients } from "./training-notice.ts";

const generalistas = ["rrhh@e4ccglobal.com", "rh.nicaragua@e4ccglobal.com", "Hellen.Garcia@e4ccglobal.com"];
const fixed = ["glenda.cortez@e4ccglobal.com", "morena.lemus@e4ccglobal.com", "kennia.vasquez@e4ccglobal.com"];

test("ADMON El Salvador and Nicaragua copy Christian Orellana; Guatemala copies Steven Cruz", () => {
  expect(admonCountryCc("EL SALVADOR")).toEqual(["christian.orellana@e4ccglobal.com"]);
  expect(admonCountryCc("Nicaragua")).toEqual(["christian.orellana@e4ccglobal.com"]);
  expect(admonCountryCc("GUATEMALA")).toEqual(["steven.cruz@e4ccglobal.com"]);
  expect(admonCountryCc("")).toEqual([]);
  expect(admonCountryCc("HONDURAS")).toEqual([]);
});

test("ADMON Online copies Natali Baños and Jonathan Martinez, not the country leads", () => {
  const r = trainingNoticeRecipients({ scope: "admon", country: "Online", generalistas });
  expect(r.cc).toEqual([...fixed, "natali.banos@e4ccglobal.com", "jonathan.martinez@e4ccglobal.com"]);
  expect(trainingNoticeRecipients({ scope: "coach", country: "Online", generalistas }).cc).toEqual(fixed);
});

test("ADMON approved by Natali Baños or Jonathan Martinez copies both and sets LOB to ONLINE even when country is blank or onsite", () => {
  const blank = trainingNoticeRecipients({ scope: "admon", country: "", branch: "", generalistas, managerEmail: "Natali.Banos@e4ccglobal.com" });
  expect(blank.cc).toEqual([...fixed, "natali.banos@e4ccglobal.com", "jonathan.martinez@e4ccglobal.com"]);
  const blankPlace = admonNoticePlace({ country: "", branch: "", interviewerEmail: "natali.banos@e4ccglobal.com" });
  expect(blankPlace).toEqual({ lob: "ONLINE", country: "" });
  const blankMail = buildTrainingNoticeEmail({ scope: "admon", fullName: "Irma Díaz", position: "AGENTE DE VENTAS Y ATENCION AL CLIENTE", ...blankPlace, branch: "", recipients: blank });
  expect(blankMail.subject).toBe("E4CC — Listo(a) para polígrafo: Irma Díaz (ADMON · ONLINE)");
  expect(blankMail.html).toContain(">LOB<");
  expect(blankMail.html).toContain("<strong>ONLINE</strong>");
  expect(blankMail.html).toContain("natali.banos@e4ccglobal.com");
  expect(blankMail.html).toContain("jonathan.martinez@e4ccglobal.com");

  const withCountry = trainingNoticeRecipients({ scope: "admon", country: "EL SALVADOR", branch: "", generalistas, managerEmail: "jonathan.martinez@e4ccglobal.com" });
  expect(withCountry.cc).toEqual([...fixed, "natali.banos@e4ccglobal.com", "jonathan.martinez@e4ccglobal.com"]);
  const withCountryPlace = admonNoticePlace({ country: "EL SALVADOR", branch: "", interviewerEmail: "jonathan.martinez@e4ccglobal.com" });
  expect(withCountryPlace).toEqual({ lob: "ONLINE", country: "EL SALVADOR" });
  const withCountryMail = buildTrainingNoticeEmail({ scope: "admon", fullName: "Irma Díaz", position: "AGENTE DE VENTAS Y ATENCION AL CLIENTE", ...withCountryPlace, branch: "", recipients: withCountry });
  expect(withCountryMail.subject).toBe("E4CC — Listo(a) para polígrafo: Irma Díaz (ADMON · ONLINE · EL SALVADOR)");
  expect(withCountryMail.html).toContain(">LOB<");
  expect(withCountryMail.html).toContain(">País<");
  expect(withCountryMail.html).toContain("<strong>EL SALVADOR</strong>");

  expect(admonNoticePlace({ country: "ONLINE", branch: "", interviewerEmail: null })).toEqual({ lob: "ONLINE", country: "" });
});

test("the single email sends to Generalistas with everyone else copied, and always has a recipient", () => {
  const r = trainingNoticeRecipients({ scope: "admon", country: "ONLINE", generalistas });
  const people = [...r.to.map((email) => ({ email, role: "to" })), ...r.cc.map((email) => ({ email, role: "cc" }))];
  expect(singleNoticeEnvelope(people)).toEqual(r);
  expect(singleNoticeEnvelope([{ email: "Steven.Cruz@e4ccglobal.com", role: "cc" }])).toEqual({ to: ["steven.cruz@e4ccglobal.com"], cc: [] });
});

test("ADMON notice goes to every Generalista with Glenda, Morena, Kennia and the country lead copied", () => {
  const r = trainingNoticeRecipients({ scope: "admon", country: "GUATEMALA", generalistas });
  expect(r.to).toEqual(["rrhh@e4ccglobal.com", "rh.nicaragua@e4ccglobal.com", "hellen.garcia@e4ccglobal.com"]);
  expect(r.cc).toEqual([...fixed, "steven.cruz@e4ccglobal.com"]);
  expect(trainingNoticeRecipients({ scope: "admon", country: "NICARAGUA", generalistas }).cc).toEqual([...fixed, "christian.orellana@e4ccglobal.com"]);
});

test("Coaches notice copies the candidate's Country Manager, never the ADMON country lead", () => {
  const r = trainingNoticeRecipients({ scope: "coach", country: "Guatemala", generalistas, managerEmail: "Bradley.Quinonez@e4ccglobal.com" });
  expect(r.to).toHaveLength(3);
  expect(r.cc).toEqual([...fixed, "bradley.quinonez@e4ccglobal.com"]);
  expect(trainingNoticeRecipients({ scope: "coach", country: "Guatemala", generalistas, managerEmail: null }).cc).toEqual(fixed);
});

test("nobody receives the notice twice", () => {
  const r = trainingNoticeRecipients({ scope: "coach", country: "El Salvador", generalistas: [...generalistas, "RRHH@e4ccglobal.com", "glenda.cortez@e4ccglobal.com"], managerEmail: "morena.lemus@e4ccglobal.com" });
  const all = [...r.to, ...r.cc];
  expect(new Set(all).size).toBe(all.length);
  expect(r.cc).toEqual(["morena.lemus@e4ccglobal.com", "kennia.vasquez@e4ccglobal.com"]);
});

test("one notice per person and candidate; only a failed one can be retried", () => {
  expect(trainingNoticeKey("coach", "a1", "RRHH@e4ccglobal.com")).toBe("coach:a1:rrhh@e4ccglobal.com");
  expect(trainingNoticeKey("admon", "a1", "rrhh@e4ccglobal.com")).not.toBe(trainingNoticeKey("coach", "a1", "rrhh@e4ccglobal.com"));
  expect(["requesting", "accepted", "sent"].map(trainingNoticeBlocked)).toEqual([true, true, true]);
  expect(trainingNoticeBlocked("failed")).toBe(false);
});

test("Coaches notice shows start date, training schedule, country and training branch from the agreement", () => {
  const recipients = trainingNoticeRecipients({ scope: "coach", country: "El Salvador", generalistas, managerEmail: "cesar.gomez@e4ccglobal.com" });
  const m = buildTrainingNoticeEmail({ scope: "coach", fullName: "Ana <López>", country: "El Salvador", branch: "San Marcos", startDate: "2026-12-21", schedule: "Lunes a viernes: 8:00 AM–12:00 PM", modality: "Onsite", lob: "Kids", recipients });
  expect(m.subject).toBe("E4CC — Pasa a Training: Ana <López> (Coaches · El Salvador)");
  for (const text of ["21/12/2026", "Lunes a viernes: 8:00 AM–12:00 PM", "El Salvador", "San Marcos", "Ana &lt;López&gt;", "cesar.gomez@e4ccglobal.com", "rrhh@e4ccglobal.com"]) expect(m.html).toContain(text);
  expect(noticeDate("pendiente")).toBe("pendiente");
});

test("ADMON notice shows position, country and branch, and no empty rows", () => {
  const recipients = trainingNoticeRecipients({ scope: "admon", country: "NICARAGUA", generalistas });
  const m = buildTrainingNoticeEmail({ scope: "admon", fullName: "Luis Pérez", position: "AGENTE DE VENTAS", country: "NICARAGUA", branch: "", recipients });
  expect(m.subject).toBe("E4CC — Listo(a) para polígrafo: Luis Pérez (ADMON · NICARAGUA)");
  expect(m.html).toContain("ya pasó los tres procesos de ADMON");
  expect(m.html).not.toContain("Tipo de plaza");
  expect(m.html).toContain("AGENTE DE VENTAS");
  expect(m.html).not.toContain("Sucursal");
  expect(m.html).not.toContain("Inicio de Training");
});

test("an Online candidate shows the fixed Online training hours even if onsite hours were typed before", () => {
  const fixed = "Lunes a viernes, 5:00–9:00 p. m. (UTC-6)";
  expect(noticeSchedule(true, "Lunes a viernes: 8:00 AM–12:00 PM", fixed)).toBe(fixed);
  expect(noticeSchedule(true, "", fixed)).toBe(fixed);
  expect(noticeSchedule(false, " Lunes a viernes: 8:00 AM–12:00 PM ", fixed)).toBe("Lunes a viernes: 8:00 AM–12:00 PM");
});

test("ADMON notice carries what the second filter set: TEMPORAL or PLAZA FIJA, next Training start, hours and details", () => {
  const recipients = trainingNoticeRecipients({ scope: "admon", country: "GUATEMALA", generalistas });
  const second = operationsHiringDetails({ contract_type: "plaza fija", training_start: "2027-01-11", training_schedule: " Lunes a viernes, 8:00 AM – 5:00 PM ", hiring_details: "Inicia en sucursal Zona 10", childhood: "no debe salir" });
  expect(second).toEqual({ contractType: "PLAZA FIJA", trainingStart: "2027-01-11", trainingSchedule: "Lunes a viernes, 8:00 AM – 5:00 PM", details: "Inicia en sucursal Zona 10" });
  const m = buildTrainingNoticeEmail({ scope: "admon", fullName: "Ana Ruiz", position: "AGENTE DE VENTAS", country: "GUATEMALA", branch: "Zona 10", ...second, recipients });
  expect(m.html).toContain("PLAZA FIJA");
  expect(m.html).toContain("11/01/2027");
  expect(m.html).toContain("Lunes a viernes, 8:00 AM – 5:00 PM");
  expect(m.html).toContain("Inicia en sucursal Zona 10");
  expect(m.html).not.toContain("no debe salir");
});

test("only TEMPORAL or PLAZA FIJA count as a chosen position type", () => {
  expect(operationsHiringDetails({ contract_type: "TEMPORAL" }).contractType).toBe("TEMPORAL");
  expect(operationsHiringDetails({ contract_type: "medio tiempo" }).contractType).toBe("");
  expect(operationsHiringDetails(null).contractType).toBe("");
});
