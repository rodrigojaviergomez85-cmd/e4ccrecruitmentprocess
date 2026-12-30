import { test, expect } from "bun:test";
import { nomi4AmbienteLabel, parseNomi4Incomplete, parseNomi4PrefichaState, summarizeNomi4Catalogs, translateNomi4Error } from "./nomi4.ts";
import { matchCatalogCountry, requiredOnboardingDocs } from "./onboarding-docs.ts";
import {
  admonOnboardingEligible,
  buildOnboardingEmail,
  canEnableAutoSend,
  coachOnboardingEligible,
  onboardingEmailDedupeKey,
  onboardingSendGate,
  onboardingTokenUsable,
} from "./onboarding.ts";

const codes = (scope, country, paypal = false) => requiredOnboardingDocs({ scope, country, paypal }).map((d) => d.code);

test("documents by country for Coaches", () => {
  expect(codes("coach", "SV")).toEqual(["identidad", "titulo", "antecedentes_penales", "solvencia_policial", "cuenta_bancaria", "convenio_firmado"]);
  expect(codes("coach", "Guatemala")).toEqual(["identidad", "titulo", "antecedentes_policiacos", "antecedentes_judiciales", "renas", "cuenta_bancaria", "convenio_firmado"]);
  expect(codes("coach", "NI")).toEqual(["identidad", "titulo", "certificado_salud", "antecedentes", "cuenta_bancaria", "convenio_firmado"]);
  expect(codes("coach", "Honduras")).toEqual(["identidad", "titulo", "antecedentes", "cuenta_bancaria", "convenio_firmado"]);
});

test("documents by country for ADMON, named from the existing ADMON list", () => {
  expect(codes("admon", "EL SALVADOR")).toEqual(["identidad", "titulo", "antecedentes_penales", "solvencia_policial", "cuenta_bancaria"]);
  expect(codes("admon", "GUATEMALA")).toEqual(["identidad", "titulo", "rtu", "antecedentes_policiacos", "antecedentes_judiciales", "renas", "cuenta_bancaria"]);
  expect(codes("admon", "NICARAGUA")).toEqual(["identidad", "titulo", "certificado_salud", "certificado_conducta", "cuenta_bancaria"]);
  const gt = requiredOnboardingDocs({ scope: "admon", country: "GUATEMALA" });
  expect(gt.find((d) => d.code === "rtu")?.name).toBe("RTU");
  expect(gt.find((d) => d.code === "identidad")?.name).toBe("DPI por ambos lados");
  expect(gt.find((d) => d.code === "renas")?.name).toBe("RENAS");
});

test("PayPal drops the bank account proof and an empty country lists nothing", () => {
  expect(codes("coach", "SV", true)).not.toContain("cuenta_bancaria");
  expect(codes("admon", "EL SALVADOR", true)).not.toContain("cuenta_bancaria");
  expect(codes("coach", "")).toEqual([]);
});

test("the country is matched to the Nomi4 catalog by name, or not sent", () => {
  const paises = [{ idPais: 7, nombre: "EL SALVADOR" }, { idPais: 9, nombre: "Panamá" }];
  expect(matchCatalogCountry("SV", paises)?.idPais).toBe(7);
  expect(matchCatalogCountry("El Salvador", paises)?.idPais).toBe(7);
  expect(matchCatalogCountry("PANAMA", paises)?.idPais).toBe(9);
  expect(matchCatalogCountry("GT", paises)).toBeNull();
  expect(matchCatalogCountry("", paises)).toBeNull();
});

test("the link is created only after a real decision", () => {
  expect(coachOnboardingEligible([{ final_decision: "Retake" }, { final_decision: "Approved for Training" }])).toBe(true);
  expect(coachOnboardingEligible([])).toBe(false);
  expect(coachOnboardingEligible([{ final_decision: "Not Approved" }])).toBe(false);
  const admon = { stage: "hired", screening_decision: "Pasa", operations_decision: "Pasa", technical_decision: "Pasa" };
  expect(admonOnboardingEligible({ ...admon, polygraph_status: "approved" })).toBe(true);
  expect(admonOnboardingEligible({ ...admon, polygraph_status: "pending" })).toBe(false);
  expect(admonOnboardingEligible({ ...admon, polygraph_status: "approved", technical_decision: "No pasa" })).toBe(false);
});

test("expired, revoked and missing tokens are all unusable", () => {
  const now = Date.parse("2027-01-10T00:00:00Z");
  expect(onboardingTokenUsable({ expires_at: "2027-01-11T00:00:00Z", revoked_at: null }, now)).toBe(true);
  expect(onboardingTokenUsable({ expires_at: "2027-01-09T00:00:00Z", revoked_at: null }, now)).toBe(false);
  expect(onboardingTokenUsable({ expires_at: "2027-01-11T00:00:00Z", revoked_at: "2027-01-05T00:00:00Z" }, now)).toBe(false);
  expect(onboardingTokenUsable(null, now)).toBe(false);
});

test("one email per onboarding round", () => {
  expect(onboardingEmailDedupeKey("abc", 0)).toBe(onboardingEmailDedupeKey("abc", 0));
  expect(onboardingEmailDedupeKey("abc", 1)).not.toBe(onboardingEmailDedupeKey("abc", 0));
});

test("outside PROD only an Admin sends, and only to TEST PHASE people", () => {
  const base = { mode: "manual", autoSendEnabled: false, actorIsAdmin: true, fullName: "Ana TEST PHASE 5" };
  for (const ambiente of ["QA", "SANDBOX"]) {
    expect(onboardingSendGate({ ...base, ambiente }).ok).toBe(true);
    expect(onboardingSendGate({ ...base, ambiente, actorIsAdmin: false }).ok).toBe(false);
    expect(onboardingSendGate({ ...base, ambiente, fullName: "Ana Real" }).ok).toBe(false);
    expect(onboardingSendGate({ ...base, ambiente, mode: "auto", autoSendEnabled: true }).ok).toBe(false);
    expect(canEnableAutoSend(ambiente)).toBe(false);
  }
  expect(onboardingSendGate({ ...base, ambiente: null }).ok).toBe(false);
  expect(onboardingSendGate({ ...base, ambiente: "PROD", actorIsAdmin: false, fullName: "Ana Real" }).ok).toBe(true);
  expect(onboardingSendGate({ ...base, ambiente: "PROD", mode: "auto" }).ok).toBe(false);
  expect(onboardingSendGate({ ...base, ambiente: "PROD", mode: "auto", autoSendEnabled: true }).ok).toBe(true);
  expect(canEnableAutoSend("PROD")).toBe(true);
  expect(canEnableAutoSend(null)).toBe(false);
});

test("SANDBOX is a known test environment and unknown ones are still rejected", () => {
  const payload = (ambiente) => ({ success: true, ambiente, version: 1, data: { paises: [], conceptosBono: [], quincenas: [] } });
  expect(summarizeNomi4Catalogs(payload("SANDBOX"))).toMatchObject({ ok: true, ambiente: "SANDBOX" });
  expect(summarizeNomi4Catalogs(payload("DEV"))).toMatchObject({ ok: false, code: "RESPUESTA_INESPERADA" });
  expect(nomi4AmbienteLabel("SANDBOX")).toBe("Pruebas (Sandbox)");
  expect(nomi4AmbienteLabel("PROD")).toBe("Producción");
});

test("new Nomi4 errors translate to Spanish and keep only the two validated lists", () => {
  expect(translateNomi4Error("ESTADO_NO_PERMITE").message).toBe("Esta información ya fue enviada y no se puede cambiar.");
  expect(translateNomi4Error("FICHA_YA_CREADA").message).toBe("Esta persona ya tiene ficha en Nóminas.");
  expect(translateNomi4Error("PREFICHA_NO_EXISTE").message).toBe("No encontramos este registro en Nóminas.");
  expect(translateNomi4Error("DATOS_INCOMPLETOS").code).toBe("DATOS_INCOMPLETOS");
  expect(translateNomi4Error("SOLICITUD_INVALIDA").code).toBe("SOLICITUD_INVALIDA");
  expect(
    parseNomi4Incomplete({ success: false, codigo: "DATOS_INCOMPLETOS", campos: ["documento"], documentos: ["titulo"], valores: { documento: "0123" } }),
  ).toEqual({ campos: ["documento"], documentos: ["titulo"] });
  expect(parseNomi4Incomplete({ campos: "x" })).toEqual({ campos: [], documentos: [] });
});

test("the pre-file state keeps status only, never personal values", () => {
  const state = parseNomi4PrefichaState({
    success: true,
    ambiente: "SANDBOX",
    data: {
      referencia: "coach:1", estado: "PENDIENTE", ronda: 0, idEmpleado: null, actualizadoEn: "2027-01-01T00:00:00Z",
      datos: { estado: "PENDIENTE", motivo: null }, documentos: [{ codigo: "titulo", estado: "RECHAZADO", motivo: "Borroso" }],
      creada: true, valores: { documento: "0123" },
    },
  });
  expect(state).toEqual({
    ambiente: "SANDBOX", referencia: "coach:1", estado: "PENDIENTE", ronda: 0, idEmpleado: null,
    datos: { estado: "PENDIENTE", motivo: "" }, documentos: [{ codigo: "titulo", estado: "RECHAZADO", motivo: "Borroso" }], creada: true,
  });
  expect(parseNomi4PrefichaState({ success: true, ambiente: "DEV", data: {} })).toBeNull();
});

test("the onboarding email lists documents, link and expiry without personal data", () => {
  const email = buildOnboardingEmail({
    fullName: "Ana <b>María</b> López",
    documents: [{ code: "identidad", name: "DUI por ambos lados" }],
    url: "https://e4ccrecruitmentprocess.lovable.app/ingreso/abc",
    expiresAt: "2027-01-14T18:00:00Z",
  });
  expect(email.subject).toBe("Completa tu ingreso a E4CC");
  expect(email.html).toContain("Hola, Ana");
  expect(email.html).not.toContain("López");
  expect(email.html).toContain("DUI por ambos lados");
  expect(email.html).toContain("/ingreso/abc");
  expect(email.html).toContain("14 de enero de 2027");
  expect(email.html).toContain("no lo compartas");
});
