import { test, expect, mock } from "bun:test";

let catalogResponse = null; let fileRow; let inserts = []; let updates = []; let touched = [];
let subject; let folderFiles = []; let listError = null; let targets = []; let removed = []; let nomiCalls = 0; let multipartCalls = 0; let multipartOk = true;
const id = "11111111-2222-3333-4444-555555555555";
const row = { id, reference: `coach:${id}`, status: "pendiente_datos", data_status: "pendiente", documents: [{ code: "identidad", name: "Identidad", status: "pendiente" }], submitted_at: null };
const query = (data) => {
  const q = { select: () => q, eq: () => q, update: (value) => { updates.push(value); return q; }, insert: (value) => { inserts.push(value); return q; }, maybeSingle: async () => ({ data }), then: (resolve) => Promise.resolve({ data }).then(resolve) };
  return q;
};
const bucket = {
  list: async () => ({ data: folderFiles, error: listError }),
  createSignedUploadUrl: async (path) => { targets.push(path); return { data: { token: "mock" } }; },
  download: async () => ({ data: new Blob(["%PDF-mock"]) }),
  remove: async (paths) => { removed.push(...paths); return { error: null }; },
};
const db = { from: (table) => { touched.push(table); return query(table === "applications" || table === "admon_candidates" ? subject : table === "onboarding_settings" ? { auto_send: false } : table === "onboarding_tokens" ? { id: "token", onboarding_id: id, expires_at: "2099-01-01", revoked_at: null } : table === "onboarding_files" ? fileRow : table === "user_roles" ? [{ role: "admin" }] : row); }, storage: { from: () => bucket } };
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: db }));
mock.module("./notify.server", () => ({ baseUrl: () => "https://example.com", sendEmail: async () => { throw new Error("No real emails in this test"); } }));
mock.module("./scheduling.server", () => ({ randomToken: async () => "mock", sha256Hex: async () => "hashed-mock" }));
mock.module("./nomi4.server", () => ({
  callNomi4: async (path) => { nomiCalls++; if (path === "reclutamientoEstadoPrefichas" && catalogResponse) return { ok:true, data:{ success:true, ambiente:catalogResponse.data.ambiente, data:{prefichas:[{referencia:row.reference,estado:fileRow.status,ronda:1,idEmpleado:null,datos:{estado:"pendiente",motivo:""},documentos:[]}],noEncontradas:[]}} }; if (catalogResponse) return catalogResponse; throw new Error("Nomi4 must not be called for blocked subjects"); },
  callNomi4Multipart: async () => {
    multipartCalls++;
    return multipartOk ? { ok: true, data: { success: true, ambiente: "SANDBOX", data: { referencia: row.reference, estado: "pendiente_datos", ronda: 0, idEmpleado: null, actualizadoEn: "2026-12-30", datos: { estado: "pendiente", motivo: null }, documentos: [{ codigo: "identidad", estado: "recibido", motivo: null }] } } } : { ok: false, code: "API_NO_DISPONIBLE", message: "Prueba" };
  },
}));
const { copyOnboardingLinkForStaff, startOnboarding, requestOnboardingUpload, submitOnboardingDocument } = await import("./onboarding.server.ts");
const reset = () => { catalogResponse = null; fileRow = { ...row, last_synced_at: "2026-12-30" }; inserts = []; updates = []; touched = []; subject = { full_name: "Mock", email: "mock@example.com", phone: "", country_code: "HN", archived_at: null, manager_evaluations: [{ final_decision: "Approved for Training" }] }; folderFiles = []; listError = null; targets = []; removed = []; nomiCalls = 0; multipartCalls = 0; multipartOk = true; };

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

const copyInput = { scope: "coach", subjectId: id, actorId: id, actorIsAdmin: true };
const readyToCopy = (ambiente = "SANDBOX") => {
  reset(); subject.full_name = "TEST PHASE MOCK";
  catalogResponse = { ok: true, data: { success: true, ambiente, version: 1, data: { paises: [{ idPais: 1, nombre: "Honduras", simboloMoneda: "L" }], conceptosBono: [], quincenas: [] } } };
};

test("copy rejects country mismatch, archived Coaches and ADMON dropout before provider access", async () => {
  readyToCopy();
  await expect(copyOnboardingLinkForStaff({ ...copyInput, actorIsAdmin: false, allowedCountries: ["SV"] })).rejects.toThrow("No tienes acceso");
  subject.archived_at = "2026-12-30";
  await expect(copyOnboardingLinkForStaff(copyInput)).rejects.toThrow("todavía no cumple");
  subject = { ...subject, stage: "hired", screening_decision: "Pasa", operations_decision: "Pasa", technical_decision: "Pasa", polygraph_status: "approved", training_status: "dropout" };
  await expect(copyOnboardingLinkForStaff({ ...copyInput, scope: "admon" })).rejects.toThrow("todavía no cumple");
  expect(nomiCalls).toBe(0); expect(inserts).toEqual([]);
});

test("copy enforces sandbox Admin and TEST PHASE gate", async () => {
  readyToCopy();
  await expect(copyOnboardingLinkForStaff({ ...copyInput, actorIsAdmin: false, allowedCountries: ["HN"] })).rejects.toThrow("solo un Admin");
  subject.full_name = "Real Person";
  await expect(copyOnboardingLinkForStaff(copyInput)).rejects.toThrow("TEST PHASE");
  expect(inserts).toEqual([]);
});

test("copy requires a confirmed pre-file and refuses all submitted/closed states", async () => {
  readyToCopy(); fileRow = null;
  await expect(copyOnboardingLinkForStaff(copyInput)).rejects.toThrow("Primero envía el link de ingreso.");
  fileRow = { ...row, last_synced_at: null };
  await expect(copyOnboardingLinkForStaff(copyInput)).rejects.toThrow("Primero envía el link de ingreso.");
  for (const status of ["en_revision", "aprobada", "ficha_creada", "cancelada"]) {
    fileRow = { ...row, last_synced_at: "2026-12-30", status };
    await expect(copyOnboardingLinkForStaff(copyInput)).rejects.toThrow("Esta persona ya envió su información; no necesita un link nuevo.");
  }
  expect(inserts).toEqual([]);
});

test("copy issues additional hash-only links for both editable states without touching emails or old tokens; audits no secret", async () => {
  readyToCopy();
  for (const status of ["pendiente_datos", "correccion"]) {
    fileRow.status = status;
    const result = await copyOnboardingLinkForStaff(copyInput);
    expect(result.url).toBe("https://example.com/ingreso/mock");
    expect(Date.parse(result.expiresAt)).toBeGreaterThan(Date.now());
  }
  expect(touched).not.toContain("onboarding_emails");
  const tokens = inserts.filter((value) => "token_hash" in value);
  expect(tokens).toHaveLength(2);
  expect(tokens.every((value) => value.token_hash === "hashed-mock")).toBe(true);
  expect(updates.every(value => "last_synced_at" in value)).toBe(true);
  expect(tokens.every((value) => Object.keys(value).sort().join() === "expires_at,onboarding_id,token_hash")).toBe(true);
  const audits = inserts.filter((value) => value.action === "onboarding.link_copied");
  expect(audits).toHaveLength(2);
  for (const audit of audits) {
    expect(audit.actor_id).toBe(id);
    expect(audit.new_value).toEqual({ reference: `coach:${id}` });
    expect(JSON.stringify(audit)).not.toContain("mock");
    expect(JSON.stringify(audit)).not.toContain("https://");
    expect(JSON.stringify(audit)).not.toContain("token");
  }
});

test("production permits country-authorized Recruitment/Generalista without TEST PHASE", async () => {
  readyToCopy("PROD"); subject.full_name = "Real Person";
  expect((await copyOnboardingLinkForStaff({ ...copyInput, actorIsAdmin: false, allowedCountries: ["HN"] })).url).toBe("https://example.com/ingreso/mock");
});
