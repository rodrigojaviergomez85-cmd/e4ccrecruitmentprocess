import { test, expect } from "bun:test";
import { approvedForAdmonTraining, validateTrainingStatus, ADMON_DOCUMENTS, preparationBlocked, referenceProgress, polygraphSummary, referenceSummary, visibleInAdmonTraining, polygraphDecisionPatch } from "./admon-training.ts";
const approved = { stage: "hired", screening_decision: "Pasa", operations_decision: "Pasa", technical_decision: "Pasa" };
test("Training ADMON requires all three interviews approved", () => {
  expect(approvedForAdmonTraining(approved)).toBe(true);
  for (const key of ["screening_decision", "operations_decision", "technical_decision"]) expect(approvedForAdmonTraining({ ...approved, [key]: null })).toBe(false);
  expect(approvedForAdmonTraining({ ...approved, stage: "operations" })).toBe(false);
  expect(approvedForAdmonTraining({ ...approved, polygraph_status: "failed" })).toBe(false);
});
test("Dropout requires a reason", () => { expect(() => validateTrainingStatus("dropout", " ")).toThrow(); expect(() => validateTrainingStatus("dropout", "No puede continuar")).not.toThrow(); });
test("SV requires the two independent clearances", () => { expect(ADMON_DOCUMENTS["EL SALVADOR"]).toEqual(["DUI por ambos lados", "Título de bachillerato", "Antecedentes Penales", "Solvencia Policial"]); });
test("GT retains three clearances and RTU", () => { expect(ADMON_DOCUMENTS["GUATEMALA"]).toEqual(["DPI por ambos lados", "Título de nivel medio", "RTU", "Antecedentes Policíacos", "Antecedentes Judiciales", "RENAS"]); });
test("NI includes health and conduct certificates", () => { expect(ADMON_DOCUMENTS["NICARAGUA"]).toEqual(["Cédula por ambos lados", "Título de bachillerato", "Certificado de Salud", "Certificado de Conducta"]); });
test("accepted and requesting prevent repeat requests", () => { expect(preparationBlocked("accepted")).toBe(true); expect(preparationBlocked("requesting")).toBe(true); expect(preparationBlocked("sent")).toBe(true); expect(preparationBlocked("failed")).toBe(false); });
test("reference attempts do not count as completed reference conversations", () => { expect(referenceProgress([{}, {}, {}], [{ result: "Positiva" }, { result: "No contestó" }, { result: "Negativa" }])).toEqual({ done: 2, total: 3 }); });
test("references are recommended only when every reference has a positive call", () => {
  const screening = { references: [{}, {}] };
  expect(referenceSummary({ screening, reference_calls: [{ result: "Positiva" }, { result: "Positiva" }] })).toEqual({ state: "recommended", label: "Recomendado", done: 2, total: 2 });
  expect(referenceSummary({ screening, reference_calls: [{ result: "Positiva" }, { result: "Pendiente" }] }).state).toBe("pending");
});
test("one negative reference makes the summary not recommended", () => {
  const result = referenceSummary({ screening: { references: [{}, {}] }, reference_calls: [{ result: "Positiva" }, { result: "Negativa" }] });
  expect(result).toEqual({ state: "not_recommended", label: "No recomendado", done: 2, total: 2 });
});
test("a failed polygraph closes the process as dropout and records the reason without erasing existing comments", () => {
  expect(polygraphDecisionPatch("failed", "")).toEqual({ stage: "rejected", training_status: "dropout", training_comment: "No aprobado a Training por polígrafo" });
  expect(polygraphDecisionPatch("failed", "NO PASO POLIGRAFO").training_comment).toBe("NO PASO POLIGRAFO");
  expect(polygraphDecisionPatch("approved", "Sin cambios")).toEqual({});
});
test("a polygraph rejection stays visible as closed Training history without reopening other rejections", () => {
  const failed = { ...approved, stage: "rejected", polygraph_status: "failed" };
  expect(visibleInAdmonTraining(failed)).toBe(true);
  expect(visibleInAdmonTraining({ ...failed, polygraph_status: "approved" })).toBe(false);
  expect(visibleInAdmonTraining({ ...approved, polygraph_status: "failed" })).toBe(false);
  expect(visibleInAdmonTraining({ ...approved, stage: "rejected" })).toBe(false);
});
test("only the official polygraph field determines its result, never an editable comment", () => {
  expect(polygraphSummary({ polygraph_status: "failed" })).toEqual({ state: "failed", label: "No aprobado a Training por polígrafo" });
  expect(polygraphSummary({ polygraph_status: "approved" })).toEqual({ state: "approved", label: "Realizado · aprobado" });
  expect(polygraphSummary({ polygraph_status: "pending" }).label).toBe("Pendiente");
});
