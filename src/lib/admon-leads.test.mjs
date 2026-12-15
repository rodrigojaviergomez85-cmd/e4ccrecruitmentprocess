import { test, expect } from "bun:test";
import { mapAdmonLead, sheetTimestamp, deduplicateAdmonLeads, existingAdmonCandidate, cleanLeadSearch } from "./admon-leads.ts";
import { ADMON_SALES_SERVICE_POSITION } from "./admon.ts";
test("email search preserves dots and at signs", () => expect(cleanLeadSearch(" example.name@test.com ")).toBe("example.name@test.com"));
const row = () => { const r = Array(42).fill(""); r[0] = "26/11/2026 11:48:23"; r[12] = "Persona Ejemplo"; r[13] = "+505 88888888"; r[14] = "EXAMPLE@TEST.COM"; return r; };
test("sales sheet maps age, experience, CV and original filter separately", () => {
  const r = row(); r[1] = "NO APROBADO"; r[3] = "NO ENTREVISTADO"; r[25] = "20-25 años"; r[26] = "2 años o más"; r[27] = "Ventas y atención"; r[11] = "https://drive.google.com/open?id=example";
  expect(mapAdmonLead(r, 2)).toMatchObject({ position: ADMON_SALES_SERVICE_POSITION, age: "20-25 años", experience_time: "2 años o más", experience: "Ventas y atención", cv_filter: "NO APROBADO", contact_status: "NO ENTREVISTADO", email: "example@test.com" });
});
test("the Customer Service sheet name maps to the same vacancy and persistent source key", () => {
  const r = row(); r[23] = "Agente de Atención al Cliente en Español";
  const lead = mapAdmonLead(r, 2);
  expect(lead?.position).toBe(ADMON_SALES_SERVICE_POSITION);
  expect(lead?.source_key).toBe(JSON.stringify(["example@test.com", ADMON_SALES_SERVICE_POSITION]));
});
test("sales sheet timestamps use UTC-6 and full time", () => expect(sheetTimestamp("26/11/2026 11:48:23")).toBe("2026-11-26T17:48:23.000Z"));
test("pre-filled empty rows are not leads", () => { const r = Array(42).fill(""); r[3] = "NO ENTREVISTADO"; expect(mapAdmonLead(r, 3)).toBeNull(); });
test("new vacancies retain their own position", () => { const r = row(); r[24] = "MANTENIMIENTO"; expect(mapAdmonLead(r, 4)?.position).toBe("MANTENIMIENTO"); });
test("latest submission wins for repeated email and same position", () => {
  const a = mapAdmonLead(row(), 2); if (!a) throw new Error("fixture missing");
  expect(deduplicateAdmonLeads([a, { ...a, source_row: 3, submitted_at: "2026-11-27T17:00:00.000Z" }])).toHaveLength(1);
  expect(deduplicateAdmonLeads([a, { ...a, source_row: 3, submitted_at: "2026-11-27T17:00:00.000Z" }])[0]?.source_row).toBe(3);
});
test("screening reuses existing same-position candidate by normalized email", () => {
  expect(existingAdmonCandidate([{ id: "existing", email: "Example@Test.com", phone: "", position: "AGENTE DE VENTAS" }], { email: " example@test.com ", phone: "", position: "AGENTE DE VENTAS" })?.id).toBe("existing");
});
test("former Sales and Customer Service names share deduplication and candidate matching", () => {
  const sales = mapAdmonLead(row(), 2); if (!sales) throw new Error("fixture missing");
  const serviceRow = row(); serviceRow[23] = "AGENTE DE ATENCION AL CLIENTE";
  const service = mapAdmonLead(serviceRow, 3); if (!service) throw new Error("fixture missing");
  expect(sales.source_key).toBe(service.source_key);
  expect(deduplicateAdmonLeads([sales, { ...service, submitted_at: "2026-11-27T17:00:00.000Z" }])).toHaveLength(1);
  expect(existingAdmonCandidate([{ id: "existing", email: "example@test.com", phone: "", position: "AGENTE DE VENTAS" }], service)?.id).toBe("existing");
});
test("phone-only leads also share one persistent key across former vacancy names", () => {
  const salesRow = row(); salesRow[14] = "";
  const serviceRow = row(); serviceRow[14] = ""; serviceRow[23] = "AGENTE DE ATENCION AL CLIENTE";
  const sales = mapAdmonLead(salesRow, 2), service = mapAdmonLead(serviceRow, 3);
  if (!sales || !service) throw new Error("fixture missing");
  expect(sales.source_key).toBe(service.source_key);
  expect(deduplicateAdmonLeads([sales, service])).toHaveLength(1);
});
test("different position does not reuse an unrelated process", () => {
  expect(existingAdmonCandidate([{ id: "existing", email: "example@test.com", phone: "", position: "MANTENIMIENTO" }], { email: "example@test.com", phone: "", position: "AGENTE DE VENTAS" })).toBeUndefined();
});