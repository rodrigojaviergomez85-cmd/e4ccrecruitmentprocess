import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  ADMON_APPLICATION_URL,
  admonVacancy,
  coachVacancy,
  parseVacancyQuery,
  vacancyMatches,
} from "./vacancies.ts";

const managerRow = {
  id: "req-admon-1",
  position: "AGENTE DE VENTAS Y ATENCION AL CLIENTE",
  lob_group: "NICARAGUA",
  branch: "Las Américas",
  shift: "FULL TIME",
  work_schedule: "Jornada AM",
  salary: "600.00",
  currency: "USD",
  training_branch: "Metrocentro Managua",
  training_schedule: "8:00 AM - 5:00 PM",
  contract_type: "PLAZA FIJA",
  spots: 4,
  priority: "ALTA",
  deadline: "2027-01-15",
  reason: "CRECIMIENTO",
  status: "ABIERTA",
  comments: "Internal note that must not leave the platform",
  created_by: "private-user-id",
};

describe("Respond.io vacancy API", () => {
  test("ADMON preserves specific and custom positions without guessing historical titles", () => {
    for (const position of ["Gerente", "Mantenimiento", "Gerente de sucursal", "Atención al Cliente", "Agente de ventas"]) assert.equal(admonVacancy({ ...managerRow, position }).position, position);
    assert.equal(admonVacancy({ ...managerRow, position: null }).position, null);
  });
  test("Online vacancies use the fixed class and training hours even when the saved hours are empty", () => {
    for (const agreedSchedule of ["", "   ", "Lunes a viernes: 6:30 PM–9:35 PM"]) {
      const vacancy = coachVacancy({ id: "online", group: "ONLINE", branch: "Online", waveStart: null, requestDate: null, spotType: "NEEDED", agreedSchedule }, "https://e4ccrecruitmentprocess.lovable.app");
      assert.equal(vacancy.workSchedule, "Lunes a viernes, 6:30–9:35 p. m. (UTC-6)");
      assert.equal(vacancy.trainingSchedule, "Lunes a viernes, 5:00–9:00 p. m. (UTC-6)");
      assert.equal(vacancy.position, "Coaches");
    }
  });
  test("Onsite vacancies retain the requisition hours and do not invent Training hours", () => {
    const vacancy = coachVacancy({ id: "onsite", group: "NICARAGUA", branch: "Masaya", waveStart: null, requestDate: null, spotType: "NEEDED", agreedSchedule: "7:00 AM–11:10 AM" }, "https://e4ccrecruitmentprocess.lovable.app");
    assert.equal(vacancy.workSchedule, "7:00 AM–11:10 AM");
    assert.equal(vacancy.trainingSchedule, null);
  });
  test("query filters are normalized and unsupported values are rejected", () => {
    assert.deepEqual(parseVacancyQuery(new URLSearchParams("area=admon&lob=nicaragua&branch=las%20americas")), {
      area: "admon",
      lob: "NICARAGUA",
      branch: "las americas",
    });
    assert.equal(parseVacancyQuery(new URLSearchParams("area=unknown")), null);
    assert.equal(parseVacancyQuery(new URLSearchParams("lob=UNKNOWN")), null);
  });

  test("ADMON returns conditions and only the external Google Forms application link", () => {
    const vacancy = admonVacancy(managerRow);
    assert.equal(vacancy.applicationUrl, ADMON_APPLICATION_URL);
    assert.equal(vacancy.spots, 4);
    assert.equal(vacancy.position, managerRow.position);
    assert.deepEqual(vacancy.salary, { amount: 600, currency: "USD" });
    assert.equal("comments" in vacancy, false);
    assert.equal("createdBy" in vacancy, false);
    assert.doesNotMatch(JSON.stringify(vacancy), /agendar|zoom|scheduling/i);
  });

  test("Coaches keep the existing application flow", () => {
    const vacancy = coachVacancy(
      {
        id: "spot-1",
        group: "ONLINE",
        branch: "Online",
        waveStart: "2027-01-12",
        requestDate: "2026-12-20",
        spotType: "NEEDED",
        agreedSchedule: "8:00 AM - 4:00 PM",
      },
      "https://e4ccrecruitmentprocess.lovable.app/api/public/vacancies",
    );
    assert.equal(vacancy.applicationUrl, "https://e4ccrecruitmentprocess.lovable.app/apply");
    assert.equal(vacancy.spots, 1);
  });

  test("branch filters accept official and historical spellings", () => {
    const vacancy = admonVacancy(managerRow);
    assert.equal(vacancyMatches(vacancy, { area: "admon", lob: "NICARAGUA", branch: "las americas" }), true);
    assert.equal(vacancyMatches(vacancy, { branch: "Metrocentro Managua" }), false);
    assert.equal(vacancyMatches(vacancy, { area: "coaches" }), false);
  });
});
