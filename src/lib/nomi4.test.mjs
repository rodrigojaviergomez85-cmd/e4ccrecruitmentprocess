import { test, expect } from "bun:test";
import {
  isValidNomi4BaseUrl,
  NOMI4_ERROR_MESSAGES,
  summarizeNomi4Catalogs,
  translateNomi4Error,
} from "./nomi4.ts";

test("summarizeNomi4Catalogs parses a valid QA or PROD response without hardcoded IDs", () => {
  const result = summarizeNomi4Catalogs({
    success: true,
    ambiente: "QA",
    version: 1,
    data: {
      paises: [
        { idPais: 91, nombre: "EL SALVADOR", simboloMoneda: "$" },
        { idPais: 92, nombre: "GUATEMALA", simboloMoneda: "Q" },
      ],
      conceptosBono: [
        { idConceptoPais: 501, idPais: 91, nombre: "Bono por Referido" },
        { idConceptoPais: 502, idPais: 91, nombre: "Bono Especial" },
        { idConceptoPais: 601, idPais: 92, nombre: "Bono Referidos GT" },
      ],
      quincenas: [
        { id: 40, codigo: "Q1" },
        { id: 41, codigo: "Q2" },
      ],
    },
  });
  expect(result).toEqual({
    ok: true,
    ambiente: "QA",
    totalPaises: 2,
    paises: [
      { nombre: "EL SALVADOR", simboloMoneda: "$", conceptosBono: ["Bono por Referido", "Bono Especial"] },
      { nombre: "GUATEMALA", simboloMoneda: "Q", conceptosBono: ["Bono Referidos GT"] },
    ],
  });

  const prod = summarizeNomi4Catalogs({
    success: true,
    ambiente: "PROD",
    version: 1,
    data: { paises: [], conceptosBono: [], quincenas: [] },
  });
  expect(prod).toEqual({ ok: true, ambiente: "PROD", totalPaises: 0, paises: [] });
});

test("countries without bonus concepts are valid and return an empty concept list", () => {
  const result = summarizeNomi4Catalogs({
    success: true,
    ambiente: "PROD",
    version: 1,
    data: {
      paises: [
        { idPais: 10, nombre: "MEXICO", simboloMoneda: "$" },
        { idPais: 11, nombre: "COSTA RICA", simboloMoneda: "₡" },
      ],
      conceptosBono: [],
      quincenas: [{ id: 1, codigo: "Q1" }],
    },
  });
  expect(result).toEqual({
    ok: true,
    ambiente: "PROD",
    totalPaises: 2,
    paises: [
      { nombre: "MEXICO", simboloMoneda: "$", conceptosBono: [] },
      { nombre: "COSTA RICA", simboloMoneda: "₡", conceptosBono: [] },
    ],
  });
});

test("unknown ambiente is rejected as an unexpected response", () => {
  const result = summarizeNomi4Catalogs({
    success: true,
    ambiente: "STAGING",
    version: 1,
    data: { paises: [], conceptosBono: [], quincenas: [] },
  });
  expect(result).toEqual({
    ok: false,
    code: "RESPUESTA_INESPERADA",
    message: NOMI4_ERROR_MESSAGES.RESPUESTA_INESPERADA,
  });
});

test("incomplete payloads are rejected as an unexpected response", () => {
  expect(summarizeNomi4Catalogs({ success: true, ambiente: "QA", version: 1, data: { paises: [] } })).toEqual({
    ok: false,
    code: "RESPUESTA_INESPERADA",
    message: NOMI4_ERROR_MESSAGES.RESPUESTA_INESPERADA,
  });
  expect(summarizeNomi4Catalogs(null)).toEqual({
    ok: false,
    code: "RESPUESTA_INESPERADA",
    message: NOMI4_ERROR_MESSAGES.RESPUESTA_INESPERADA,
  });
});

test("every Nomi4 error code translates to its exact Spanish message", () => {
  const expected = [
    ["NO_CONFIGURADO", "Falta configurar la conexión con Nóminas"],
    ["ORIGEN_REQUERIDO", "Falta el origen de la conexión. Revisa la configuración."],
    ["LLAVE_INVALIDA", "Nóminas rechazó la llave de acceso."],
    ["AMBIENTE_NO_COINCIDE", "La llave no corresponde a este ambiente."],
    ["ERROR_INTERNO", "Nóminas tuvo un problema al consultar la información. Intenta de nuevo."],
    ["TIEMPO_AGOTADO", "Nóminas tardó demasiado en responder. Intenta de nuevo."],
    ["SIN_CONEXION", "No se pudo conectar con Nóminas."],
    ["RESPUESTA_INESPERADA", "Nóminas respondió en un formato no esperado."],
  ];
  for (const [code, message] of expected) {
    expect(translateNomi4Error(code)).toEqual({ code, message });
  }
  expect(translateNomi4Error("OTRO_ERROR")).toEqual({
    code: "RESPUESTA_INESPERADA",
    message: "Nóminas respondió en un formato no esperado.",
  });
  expect(summarizeNomi4Catalogs({ success: false, codigo: "LLAVE_INVALIDA", message: "raw" })).toEqual({
    ok: false,
    code: "LLAVE_INVALIDA",
    message: "Nóminas rechazó la llave de acceso.",
  });
  expect(summarizeNomi4Catalogs({ success: false, codigo: "ORIGEN_REQUERIDO" })).toEqual({
    ok: false,
    code: "ORIGEN_REQUERIDO",
    message: "Falta el origen de la conexión. Revisa la configuración.",
  });
  expect(summarizeNomi4Catalogs({ success: false, codigo: "AMBIENTE_NO_COINCIDE" })).toEqual({
    ok: false,
    code: "AMBIENTE_NO_COINCIDE",
    message: "La llave no corresponde a este ambiente.",
  });
  expect(summarizeNomi4Catalogs({ success: false, codigo: "ERROR_INTERNO" })).toEqual({
    ok: false,
    code: "ERROR_INTERNO",
    message: "Nóminas tuvo un problema al consultar la información. Intenta de nuevo.",
  });
});

test("only https:// base URLs without credentials are accepted", () => {
  expect(isValidNomi4BaseUrl("https://nomina.e4cc.com/API/")).toBe(true);
  expect(isValidNomi4BaseUrl("http://nomina.e4cc.com/API/")).toBe(false);
  expect(isValidNomi4BaseUrl("https://user:pass@nomina.e4cc.com/API/")).toBe(false);
  expect(isValidNomi4BaseUrl("")).toBe(false);
});