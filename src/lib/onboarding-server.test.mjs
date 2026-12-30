import { test, expect, mock } from "bun:test";

let subject; let folderFiles = []; let listError = null; let targets = []; let removed = []; let nomiCalls = 0; let multipartCalls = 0; let multipartOk = true;
const id = "11111111-2222-3333-4444-555555555555";
const row = { id, reference: `coach:${id}`, status: "pendiente_datos", data_status: "pendiente", documents: [{ code: "identidad", name: "Identidad", status: "pendiente" }], submitted_at: null };
const query = (data) => {
  const q = { select: () => q, eq: () => q, update: () => q, maybeSingle: async () => ({ data }), then: (resolve) => Promise.resolve({ data }).then(resolve) };
  return q;
};
const bucket = {
  list: async () => ({ data: folderFiles, error: listError }),
  createSignedUploadUrl: async (path) => { targets.push(path); return { data: { token: "mock" } }; },
  download: async () => ({ data: new Blob(["%PDF-mock"]) }),
  remove: async (paths) => { removed.push(...paths); return { error: null }; },
};
const db = { from: (table) => query(table === "applications" || table === "admon_candidates" ? subject : table === "onboarding_settings" ? { auto_send: false } : table === "onboarding_tokens" ? { id: "token", onboarding_id: id, expires_at: "2099-01-01", revoked_at: null } : row), storage: { from: () => bucket } };
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: db }));
mock.module("./notify.server", () => ({ baseUrl: () => "https://example.com", sendEmail: async () => { throw new Error("No real emails in this test"); } }));
mock.module("./scheduling.server", () => ({ randomToken: async () => "mock", sha256Hex: async () => "mock" }));
mock.module("./nomi4.server", () => ({
  callNomi4: async () => { nomiCalls++; throw new Error("Nomi4 must not be called for blocked subjects"); },
  callNomi4Multipart: async () => {
    multipartCalls++;
    return multipartOk ? { ok: true, data: { success: true, ambiente: "SANDBOX", data: { referencia: row.reference, estado: "pendiente_datos", ronda: 0, idEmpleado: null, actualizadoEn: "2026-12-30", datos: { estado: "pendiente", motivo: null }, documentos: [{ codigo: "identidad", estado: "recibido", motivo: null }] } } } : { ok: false, code: "API_NO_DISPONIBLE", message: "Prueba" };
  },
}));
const { startOnboarding, requestOnboardingUpload, submitOnboardingDocument } = await import("./onboarding.server.ts");
const reset = () => { subject = { full_name: "Mock", email: "mock@example.com", phone: "", country_code: "HN", archived_at: null, manager_evaluations: [{ final_decision: "Approved for Training" }] }; folderFiles = []; listError = null; targets = []; removed = []; nomiCalls = 0; multipartCalls = 0; multipartOk = true; };

test("country mismatch and archived Coaches stop before any Nomi4 call", async () => {
  reset();
  expect((await startOnboarding({ scope: "coach", subjectId: id, actorId: id, mode: "manual", allowedCountries: ["SV"] })).status).toBe("blocked");
  expect(nomiCalls).toBe(0);
  subject.archived_at = "2026-12-30";
  expect((await startOnboarding({ scope: "coach", subjectId: id, actorId: id, mode: "manual", actorIsAdmin: true })).status).toBe("blocked");
  expect(nomiCalls).toBe(0);
});

test("ADMON dropout stops before any Nomi4 call", async () => {
  reset(); subject = { ...subject, stage: "hired", screening_decision: "Pasa", operations_decision: "Pasa", technical_decision: "Pasa", polygraph_status: "approved", training_status: "dropout" };
  expect((await startOnboarding({ scope: "admon", subjectId: id, actorId: id, mode: "manual", actorIsAdmin: true })).status).toBe("blocked");
  expect(nomiCalls).toBe(0);
});

test("30 temporary files refuse targets and list errors fail closed", async () => {
  reset(); folderFiles = Array.from({ length: 30 }, (_, i) => ({ name: `file${i}` }));
  await expect(requestOnboardingUpload("a".repeat(64), "identidad", [{ type: "image/jpeg", size: 100 }])).rejects.toThrow("Tienes demasiadas subidas pendientes");
  expect(targets).toHaveLength(0);
  folderFiles = []; listError = { message: "mock" };
  await expect(requestOnboardingUpload("a".repeat(64), "identidad", [{ type: "image/jpeg", size: 100 }])).rejects.toThrow("No pudimos revisar");
  expect(targets).toHaveLength(0);
});

test("successful document confirmation removes older copies only of that document", async () => {
  reset(); const path = `${id}/identidad__aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pdf`;
  folderFiles = [{ name: path.split("/")[1] }, { name: "identidad__older.jpg" }, { name: "titulo__keep.pdf" }];
  const result = await submitOnboardingDocument("a".repeat(64), "identidad", [path]);
  expect(result.ok).toBe(true);
  expect(multipartCalls).toBe(1);
  expect(removed).toContain(`${id}/identidad__older.jpg`);
  expect(removed).not.toContain(`${id}/titulo__keep.pdf`);
});

test("failed document confirmation preserves older copies", async () => {
  reset(); multipartOk = false;
  const path = `${id}/identidad__aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pdf`;
  folderFiles = [{ name: "identidad__older.jpg" }];
  expect((await submitOnboardingDocument("a".repeat(64), "identidad", [path])).ok).toBe(false);
  expect(removed).toEqual([path]);
});
