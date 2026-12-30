import { test, expect } from "bun:test";
import { nomi4AmbienteLabel, parseNomi4Incomplete, parseNomi4PrefichaState, summarizeNomi4Catalogs, translateNomi4Error } from "./nomi4.ts";
import { matchCatalogCountry, requiredOnboardingDocs } from "./onboarding-docs.ts";
import {
  admonOnboardingEligible,
  buildOnboardingEmail,
  buildOnboardingWhatsappMessage,
  canEnableAutoSend,
  coachOnboardingEligible,
  onboardingEmailDedupeKey,
  onboardingSendGate,
  onboardingTokenUsable,
  onboardingWhatsappUrl,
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

test("WhatsApp share uses a saved international number only when its country code is explicit", () => {
  const url = "https://e4ccrecruitmentprocess.lovable.app/ingreso/abc";
  const message = buildOnboardingWhatsappMessage({ fullName: "Ana María López", url, expiresAt: "2027-01-14T18:00:00Z" });
  expect(message).toBe(`¡Hola, Ana! Bienvenido(a) a E4CC. Completa tus datos y documentos en tu enlace personal: ${url}. Vence el 14 de enero de 2027. No lo compartas con nadie.`);
  expect(onboardingWhatsappUrl("+503 7045-0995", message)).toBe(`https://wa.me/50370450995?text=${encodeURIComponent(message)}`);
  for (const phone of ["7045-0995", "503 7045-0995", "", "+123"]) {
    expect(onboardingWhatsappUrl(phone, message)).toBe(`https://wa.me/?text=${encodeURIComponent(message)}`);
  }
});

test("the onboarding email lists documents, link and expiry without personal data", () => {
  const email = buildOnboardingEmail({
    fullName: "Ana <b>María</b> López",
    documents: [{ code: "identidad", name: "DUI por ambos lados" }],
    url: "https://e4ccrecruitmentprocess.lovable.app/ingreso/abc",
    expiresAt: "2027-01-14T18:00:00Z",
  });
  expect(email.subject).toBe("Completa tu ingreso a E4CC");
  expect(email.html).toContain("¡Hola, Ana!");
  expect(email.html).not.toContain("López");
  expect(email.html).toContain("DUI por ambos lados");
  expect(email.html).toContain("/ingreso/abc");
  expect(email.html).toContain("14 de enero de 2027");
  expect(email.html).toContain("no lo compartas");
});

// ---- Contract rules (Etapa 2) ----
const { cleanOnboardingDatos, missingOnboardingFields, onboardingFieldProblem, onboardingStepOfField, onboardingUploadProblem, sniffOnboardingFile } = await import("./onboarding-data.ts");
const { buildPrefichaRequest, mergeOnboardingDocuments, onboardingDataEditable, onboardingDocEditable } = await import("./onboarding.ts");
const { parseNomi4EstadoPreficha, parseNomi4PersonalCatalogs } = await import("./nomi4.ts");
const today = new Date("2027-01-10T12:00:00Z");
const flags = { pideMunicipio: true, aceptaPaypal: true, today };

test("the pre-file request follows the contract and uses saved data only", () => {
  const body = buildPrefichaRequest({
    scope: "coach", subjectId: "3F0C1111-2222-3333-4444-555555555555", idPais: 7,
    subject: { fullName: " Ana López ", email: "ana@example.com", phone: "", position: "Coach", branch: null, startDate: "11/01/2027" },
    documents: [{ code: "identidad", name: "Identidad (ambos lados)" }],
  });
  expect(body).toEqual({
    referencia: "coach:3f0c1111-2222-3333-4444-555555555555", tipo: "coach", idPais: 7,
    origen: { nombre: "Ana López", correo: "ana@example.com", telefono: null, puesto: "Coach", sucursal: null, fechaInicio: null },
    documentos: [{ codigo: "identidad", nombre: "Identidad (ambos lados)", requerido: true }],
  });
  expect(body.referencia).toMatch(/^(coach|admon):[0-9a-f-]{36}$/);
});

test("document names are kept here and joined to the Nomi4 status by code", () => {
  expect(mergeOnboardingDocuments(
    [{ code: "identidad", name: "DUI por ambos lados" }, { code: "titulo", name: "Título" }],
    [{ codigo: "titulo", estado: "rechazado", motivo: "Borroso" }],
  )).toEqual([
    { code: "identidad", name: "DUI por ambos lados", status: "pendiente", reason: "" },
    { code: "titulo", name: "Título", status: "rechazado", reason: "Borroso" },
  ]);
});

test("values are validated with the Nomi4 rules before sending", () => {
  expect(onboardingFieldProblem("primerNombre", "Ana <b>", today)).not.toBeNull();
  expect(onboardingFieldProblem("primerNombre", "Ana 😀", today)).not.toBeNull();
  expect(onboardingFieldProblem("primerNombre", "A".repeat(51), today)).not.toBeNull();
  expect(onboardingFieldProblem("primerNombre", "Ana María", today)).toBeNull();
  expect(onboardingFieldProblem("documentoIdentidad", "0123-4", today)).toBeNull();
  expect(onboardingFieldProblem("documentoIdentidad", "01-2", today)).not.toBeNull();
  expect(onboardingFieldProblem("documentoIdentidad", "0123#45", today)).not.toBeNull();
  expect(onboardingFieldProblem("telefono", "+503 7000-0000", today)).toBeNull();
  expect(onboardingFieldProblem("telefono", "7000 / 7111", today)).not.toBeNull();
  expect(onboardingFieldProblem("telefono", "123456", today)).not.toBeNull();
  expect(onboardingFieldProblem("fechaNacimiento", "2009-01-11", today)).not.toBeNull(); // 17
  expect(onboardingFieldProblem("fechaNacimiento", "2009-01-10", today)).toBeNull(); // 18 today
  expect(onboardingFieldProblem("fechaNacimiento", "1926-01-09", today)).not.toBeNull(); // 101
  expect(onboardingFieldProblem("fechaNacimiento", "10/01/2000", today)).not.toBeNull();
  expect(onboardingFieldProblem("metodoPago", "efectivo", today)).not.toBeNull();
  expect(onboardingFieldProblem("idBanco", 0, today)).not.toBeNull();
});

test("only known keys are sent, masked values never, and empty text clears", () => {
  const { datos, errors } = cleanOnboardingDatos(
    { primerNombre: " Ana ", documentoIdentidad: "•••• 1234", segundoNombre: "", idGenero: 2, inventado: "x", metodoPago: "banco" }, flags,
  );
  expect(errors).toEqual({});
  expect(datos).toEqual({ primerNombre: "Ana", segundoNombre: null, idGenero: 2, metodoPago: "banco" });
  expect(cleanOnboardingDatos({ idMunicipio: 5 }, { ...flags, pideMunicipio: false }).datos).toEqual({});
  expect(cleanOnboardingDatos({ metodoPago: "paypal" }, { ...flags, aceptaPaypal: false }).errors.metodoPago).toBeTruthy();
  expect(Object.keys(cleanOnboardingDatos({ telefono: "abc", primerNombre: "Ana" }, flags).errors)).toEqual(["telefono"]);
});

test("missing fields follow the payment method and count saved sensitive values", () => {
  const missing = missingOnboardingFields({ primerNombre: "Ana", metodoPago: "banco", documentoIdentidad: null }, ["documentoIdentidad"], { pideMunicipio: false });
  expect(missing).toContain("idBanco");
  expect(missing).toContain("numeroCuenta");
  expect(missing).not.toContain("documentoIdentidad");
  expect(missing).not.toContain("idMunicipio");
  expect(missing).not.toContain("correoPaypal");
  expect(missingOnboardingFields({ metodoPago: "paypal" }, [], { pideMunicipio: true })).toContain("correoPaypal");
  expect(onboardingStepOfField("direccion")).toBe(2);
  expect(onboardingStepOfField("numeroCuenta")).toBe(3);
  expect(onboardingStepOfField("otro")).toBeNull();
});

test("a document is one PDF or up to four photos, at most 10 MB, checked by real content", () => {
  const pdf = { type: "application/pdf", size: 1000 }; const jpg = { type: "image/jpeg", size: 1000 };
  expect(onboardingUploadProblem([pdf])).toBeNull();
  expect(onboardingUploadProblem([jpg, jpg, jpg, jpg])).toBeNull();
  expect(onboardingUploadProblem([jpg, jpg, jpg, jpg, jpg])).not.toBeNull();
  expect(onboardingUploadProblem([pdf, jpg])).not.toBeNull();
  expect(onboardingUploadProblem([pdf, pdf])).not.toBeNull();
  expect(onboardingUploadProblem([{ type: "image/heic", size: 10 }])).not.toBeNull();
  expect(onboardingUploadProblem([{ type: "application/pdf", size: 10_485_761 }])).toContain("10 MB");
  expect(sniffOnboardingFile(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe("pdf");
  expect(sniffOnboardingFile(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg");
  expect(sniffOnboardingFile(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe("png");
  expect(sniffOnboardingFile(new Uint8Array([0x4d, 0x5a, 0x90]))).toBeNull();
});

test("while correcting, data changes only if rejected and approved documents are locked", () => {
  expect(onboardingDataEditable("pendiente_datos", "pendiente")).toBe(true);
  expect(onboardingDataEditable("correccion", "rechazado")).toBe(true);
  expect(onboardingDataEditable("correccion", "aprobado")).toBe(false);
  expect(onboardingDataEditable("en_revision", "recibido")).toBe(false);
  expect(onboardingDocEditable("correccion", "rechazado")).toBe(true);
  expect(onboardingDocEditable("correccion", "aprobado")).toBe(false);
  expect(onboardingDocEditable("en_revision", "recibido")).toBe(false);
});

test("simulated Nomi4 replies parse per the contract", () => {
  const estado = { referencia: "coach:a", estado: "pendiente_datos", ronda: 0, idEmpleado: null, actualizadoEn: "2026-12-30T10:15:00-06:00", datos: { estado: "pendiente", motivo: null }, documentos: [{ codigo: "identidad", estado: "pendiente", motivo: null }] };
  const reply = { success: true, ambiente: "SANDBOX", data: { prefichas: [{ ...estado, valores: { primerNombre: "Ana", documentoIdentidad: "•••• 1234", idGenero: null }, yaGuardados: ["documentoIdentidad"] }], noEncontradas: ["admon:b"] } };
  const found = parseNomi4EstadoPreficha(reply, "coach:a");
  expect(found.valores.documentoIdentidad).toBe("•••• 1234");
  expect(found.yaGuardados).toEqual(["documentoIdentidad"]);
  expect(parseNomi4EstadoPreficha(reply, "admon:b")).toBe("not_found");
  expect(parseNomi4EstadoPreficha({ success: true }, "coach:a")).toBeNull();
  const o = [{ id: 1, nombre: "X" }];
  const catalogs = parseNomi4PersonalCatalogs({ success: true, ambiente: "SANDBOX", data: { generos: o, estadosCiviles: o, parentescos: o, tiposCuenta: o, entidadesPension: [], bancos: [], paisesNacimiento: o, departamentos: [{ id: 1, nombre: "D", municipios: o }], aceptaPaypal: true, pideMunicipio: false } });
  expect(catalogs.bancos).toEqual([]);
  expect(catalogs.pideMunicipio).toBe(false);
  expect(parseNomi4PersonalCatalogs({ success: true, ambiente: "SANDBOX", data: {} })).toBeNull();
});

const { remainingOnboardingSavedKeys, onboardingTempUploadProblem } = await import("./onboarding-data.ts");
const { coachOnboardingSubjectAllowed, admonOnboardingStillActive } = await import("./onboarding.ts");

test("all six country codes and names match ignoring accents and case", () => {
  const pairs = [["SV", "El Salvador"], ["GT", "Guatemala"], ["NI", "Nicaragua"], ["HN", "Honduras"], ["MX", "México"], ["CO", "Colombia"]];
  const catalog = pairs.map(([, nombre], i) => ({ idPais: i + 1, nombre }));
  for (const [code, name] of pairs) {
    expect(matchCatalogCountry(code.toLowerCase(), catalog)).toEqual(catalog.find((p) => p.nombre === name));
    expect(matchCatalogCountry(name.toUpperCase().normalize("NFD").replace(/\p{Diacritic}/gu, ""), catalog)).toEqual(catalog.find((p) => p.nombre === name));
  }
  for (const value of ["OTHER", "ONLINE", "", null]) expect(matchCatalogCountry(value, [...catalog, { nombre: "OTHER" }, { nombre: "ONLINE" }])).toBeNull();
  for (const country of ["HN", "MX", "CO"]) {
    expect(codes("coach", country)).toEqual(["identidad", "titulo", "antecedentes", "cuenta_bancaria", "convenio_firmado"]);
    expect(codes("admon", country)).toEqual(["identidad", "titulo", "cuenta_bancaria"]);
  }
});

test("bank to PayPal and back no longer counts a cleared account as saved", () => {
  const saved = remainingOnboardingSavedKeys(["numeroCuenta", "documentoIdentidad"], ["metodoPago", "idBanco", "idTipoCuenta", "numeroCuenta"]);
  expect(saved).toEqual(["documentoIdentidad"]);
  expect(missingOnboardingFields({ metodoPago: "banco", numeroCuenta: null }, saved, { pideMunicipio: false })).toContain("numeroCuenta");
  expect(cleanOnboardingDatos({ numeroCuenta: null }, flags).datos).toEqual({ numeroCuenta: null });
});

test("every edited then erased or server-rejected sensitive field loses its saved marker", () => {
  const keys = ["documentoIdentidad", "numeroCuenta", "identificacionTributaria", "numeroPension", "numeroSeguroSocial"];
  for (const key of keys) {
    const remaining = remainingOnboardingSavedKeys(keys, [key]);
    expect(remaining).not.toContain(key);
    expect(remaining).toHaveLength(4);
  }
  expect(remainingOnboardingSavedKeys(keys, ["direccion"])).toEqual(keys);
  expect(missingOnboardingFields({ documentoIdentidad: "" }, remainingOnboardingSavedKeys(keys, ["documentoIdentidad"]), { pideMunicipio: false })).toContain("documentoIdentidad");
});

test("Coaches send uses roster country scope and never permits archived people", () => {
  const candidate = { countryCode: "HN", archivedAt: null };
  expect(coachOnboardingSubjectAllowed({ ...candidate, allowedCountries: ["HN"] })).toBe(true);
  expect(coachOnboardingSubjectAllowed({ ...candidate, allowedCountries: ["SV"] })).toBe(false);
  expect(coachOnboardingSubjectAllowed({ ...candidate, allowedCountries: [] })).toBe(false);
  expect(coachOnboardingSubjectAllowed({ ...candidate, allowedCountries: null })).toBe(true);
  expect(coachOnboardingSubjectAllowed({ ...candidate, allowedCountries: null, archivedAt: "2026-12-30" })).toBe(false);
  expect(coachOnboardingSubjectAllowed({ ...candidate, allowedCountries: [], countryCode: null })).toBe(false);
});

test("ADMON dropout never receives a link; existing active statuses are unchanged", () => {
  expect(admonOnboardingStillActive("dropout")).toBe(false);
  expect(admonOnboardingStillActive("pending")).toBe(true);
  expect(admonOnboardingStillActive(null)).toBe(true);
});

test("temporary files block at 30 and a batch cannot go over 30", () => {
  expect(onboardingTempUploadProblem(29, 1)).toBeNull();
  expect(onboardingTempUploadProblem(26, 4)).toBeNull();
  expect(onboardingTempUploadProblem(30, 1)).toBe("Tienes demasiadas subidas pendientes. Intenta de nuevo más tarde.");
  expect(onboardingTempUploadProblem(31, 1)).not.toBeNull();
  expect(onboardingTempUploadProblem(29, 2)).not.toBeNull();
});


test("the email escapes first name, document names and every personal-link copy", () => {
  const email = buildOnboardingEmail({
    fullName: '<Ana> ApellidoPrivado',
    documents: [{ code: "titulo", name: '<img src=x> & "Título"' }],
    url: 'https://example.com/ingreso/demo?a=1&b="value"',
    expiresAt: "2027-01-14T18:00:00Z",
  });
  expect(email.html).toContain("&lt;Ana&gt;");
  expect(email.html).not.toContain("ApellidoPrivado");
  expect(email.html).toContain("&lt;img src=x&gt; &amp; &quot;Título&quot;");
  expect(email.html).not.toContain('<img src=x>');
  expect(email.html.match(/href="https:\/\/example.com\/ingreso\/demo\?a=1&amp;b=&quot;value&quot;"/g)).toHaveLength(3);
  expect(email.html).not.toContain('a=1&b="value"');
});
