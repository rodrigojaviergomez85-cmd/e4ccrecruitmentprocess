import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { staffTier } from "./roles.ts";
import {
  canManageManagerRequisitions,
  managerRequisitionProblem,
  requisitionBranches,
  requisitionCountry,
  requisitionPositionSchema,
  requisitionTrainingSchedule,
  sortManagerRequisitions,
} from "./requisitions.ts";

const complete = {
  lobGroup: "NICARAGUA",
  countryCode: "NI",
  branch: "Las Américas",
  shift: "FULL TIME",
  contractType: "PLAZA FIJA",
  spots: 6,
  currency: "USD",
};

describe("Manager requisitions rules", () => {
  test("a specific position is required and custom job titles are accepted", () => {
    assert.equal(requisitionPositionSchema.safeParse("   ").success, false);
    assert.equal(requisitionPositionSchema.safeParse("x".repeat(201)).success, false);
    assert.equal(requisitionPositionSchema.parse(" Mantenimiento "), "Mantenimiento");
    assert.equal(requisitionPositionSchema.parse("Gerente de sucursal"), "Gerente de sucursal");
  });
  test("managers and admins create requisitions, recruitment and generalistas only read them", () => {
    assert.equal(canManageManagerRequisitions(staffTier(["manager"])), false);
    assert.equal(canManageManagerRequisitions(staffTier(["admin"])), true);
    assert.equal(canManageManagerRequisitions(staffTier(["operations_manager"])), true);
    assert.equal(canManageManagerRequisitions(staffTier(["technical_interviewer"])), true);
    assert.equal(canManageManagerRequisitions(staffTier(["recruitment"])), false);
    assert.equal(canManageManagerRequisitions(staffTier(["generalista"])), false);
    assert.equal(canManageManagerRequisitions(staffTier(["trainer"])), false);
  });

  test("an onsite LOB fixes the country and Online keeps the chosen one", () => {
    assert.equal(requisitionCountry("NICARAGUA", "SV"), "NI");
    assert.equal(requisitionCountry("EL SALVADOR", "NI"), "SV");
    assert.equal(requisitionCountry("GUATEMALA", ""), "GT");
    assert.equal(requisitionCountry("ONLINE", "HN"), "HN");
  });

  test("branches offered to the manager are the official ones of that country", () => {
    assert.deepEqual(requisitionBranches("NICARAGUA", "SV"), ["Las Américas", "Metrocentro Managua", "Las Brisas", "Masaya"]);
    assert.deepEqual(requisitionBranches("ONLINE", "NI"), ["Online"]);
    assert.deepEqual(requisitionBranches("NICARAGUA", "XX"), ["Las Américas", "Metrocentro Managua", "Las Brisas", "Masaya"]);
    assert.deepEqual(requisitionBranches("OTRA", "XX"), []);
  });

  test("a requisition without jornada, plaza, cupos or currency cannot be saved", () => {
    assert.equal(managerRequisitionProblem(complete), null);
    assert.equal(managerRequisitionProblem({ ...complete, shift: "" }), "Elige si la jornada es full time o part time.");
    assert.equal(managerRequisitionProblem({ ...complete, contractType: "" }), "Elige si la plaza es fija o temporal.");
    assert.equal(managerRequisitionProblem({ ...complete, spots: 0 }), "Pon al menos un cupo.");
    assert.equal(managerRequisitionProblem({ ...complete, spots: 2.5 }), "Pon al menos un cupo.");
    assert.equal(managerRequisitionProblem({ ...complete, currency: "EUR" }), "Elige la moneda del salario.");
    assert.equal(managerRequisitionProblem({ ...complete, branch: "  " }), "Elige la sucursal de trabajo.");
  });

  test("Training hours come from selected start and end times", () => {
    assert.equal(requisitionTrainingSchedule("", ""), "");
    assert.equal(requisitionTrainingSchedule("08:00", "17:00"), "8:00 AM - 5:00 PM");
    assert.equal(requisitionTrainingSchedule("08:00", ""), null);
    assert.equal(requisitionTrainingSchedule("17:00", "08:00"), null);
    assert.equal(requisitionTrainingSchedule("25:00", "17:00"), null);
  });

  test("open requisitions come first, then priority, then the closest deadline", () => {
    const sorted = sortManagerRequisitions([
      { status: "CERRADA", priority: "ALTA", deadline: "2026-12-01" },
      { status: "ABIERTA", priority: "BAJA", deadline: "2026-12-30" },
      { status: "ABIERTA", priority: "ALTA", deadline: "2026-12-20" },
      { status: "ABIERTA", priority: "ALTA", deadline: "2026-12-10" },
      { status: "ABIERTA", priority: "MEDIA", deadline: null },
    ]);
    assert.deepEqual(
      sorted.map((r) => `${r.status}/${r.priority}/${r.deadline ?? "-"}`),
      [
        "ABIERTA/ALTA/2026-12-10",
        "ABIERTA/ALTA/2026-12-20",
        "ABIERTA/MEDIA/-",
        "ABIERTA/BAJA/2026-12-30",
        "CERRADA/ALTA/2026-12-01",
      ],
    );
  });
});
