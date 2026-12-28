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
