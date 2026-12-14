import { test, expect } from "bun:test";
import { admonCountryCc, buildTrainingNoticeEmail, noticeDate, noticeSchedule, trainingNoticeBlocked, trainingNoticeKey, trainingNoticeRecipients } from "./training-notice.ts";

const generalistas = ["rrhh@e4ccglobal.com", "rh.nicaragua@e4ccglobal.com", "Hellen.Garcia@e4ccglobal.com"];
const fixed = ["glenda.cortez@e4ccglobal.com", "morena.lemus@e4ccglobal.com", "kennia.vasquez@e4ccglobal.com"];

test("ADMON El Salvador and Nicaragua copy Christian Orellana; Guatemala copies Steven Cruz", () => {
  expect(admonCountryCc("EL SALVADOR")).toBe("christian.orellana@e4ccglobal.com");
  expect(admonCountryCc("Nicaragua")).toBe("christian.orellana@e4ccglobal.com");
  expect(admonCountryCc("GUATEMALA")).toBe("steven.cruz@e4ccglobal.com");
  expect(admonCountryCc("")).toBe(null);
  expect(admonCountryCc("HONDURAS")).toBe(null);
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
  expect(m.subject).toBe("E4CC — Pasa a Training: Luis Pérez (ADMON · NICARAGUA)");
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
