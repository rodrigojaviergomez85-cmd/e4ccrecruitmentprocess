import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalBranchName, countryForBranch, officialBranchName, ONSITE_BRANCHES } from "./branches.ts";
import { withAdmonBranchDisplay } from "./admon.ts";

test("official names ignore case, accents, punctuation and the E4CC prefix", () => {
  const cases = [
    ["E4CC PLAZA MUNDO", "Plaza Mundo Soyapango"],
    [" soyapango ", "Plaza Mundo Soyapango"],
    ["E4CC METROSUR", "Metrosur"],
    [" Plaza Merliot ", "Plaza Merliot"],
    ["MERLIOT", "Plaza Merliot"],
    ["  LOURDES  ", "Plaza Lourdes"],
    ["E4CC LOURDES", "Plaza Lourdes"],
    ["E4CC SANTA ANA", "Santa Ana"],
    ["METRONORTE", "Metronorte"],
    ["GALERIAS PRIMMA", "Galerías Primma"],
    ["Metrocentro Villanueva", "Metrocentro Villa Nueva"],
    ["Villa Nueva", "Metrocentro Villa Nueva"],
    ["SAN JOSE PINULA", "San José Pinula"],
    ["E4CC LAS AMERICAS (NICARAGUA)", "Las Américas"],
    ["las americas  ", "Las Américas"],
    ["E4CC METROCENTRO (NICARAGUA)", "Metrocentro Managua"],
    ["Metrocentro Nicaragua", "Metrocentro Managua"],
    ["LAS BRISAS  ", "Las Brisas"],
  ];
  for (const [alias, official] of cases) assert.equal(canonicalBranchName(alias), official);
  for (const list of Object.values(ONSITE_BRANCHES)) {
    for (const branch of list) assert.equal(canonicalBranchName(branch), branch);
  }
});

test("Merliot and Lourdes group with their Plaza names without absorbing San Marcos", () => {
  assert.equal(new Set(["Merliot", "Plaza Merliot"].map(canonicalBranchName)).size, 1);
  assert.equal(new Set(["Lourdes", "Plaza Lourdes"].map(canonicalBranchName)).size, 1);
  assert.equal(canonicalBranchName("San Marcos"), "San Marcos");
  assert.notEqual(canonicalBranchName("San Marcos"), canonicalBranchName("Plaza Merliot"));
  assert.equal(canonicalBranchName("Masaya"), "Masaya");
});

test("a bare Metrocentro needs a country and broad cities never become a guessed branch", () => {
  assert.equal(canonicalBranchName("METROCENTRO", "NI"), "Metrocentro Managua");
  assert.equal(canonicalBranchName("METROCENTRO", "GT"), "Metrocentro Villa Nueva");
  assert.equal(canonicalBranchName("METROCENTRO"), "METROCENTRO");
  assert.equal(officialBranchName("Managua", "NI"), "");
  assert.equal(officialBranchName("Guatemala City", "GT"), "");
  assert.equal(officialBranchName("+MKASNMDFKJADSNFKJSADNKJFA", "NI"), "");
});

test("origin or city aliases resolve only in the matching country", () => {
  assert.equal(officialBranchName("San Jose Pinula", "GT"), "San José Pinula");
  assert.equal(officialBranchName("Villa Nueva", "GT"), "Metrocentro Villa Nueva");
  assert.equal(officialBranchName("Lourdes", "SV"), "Plaza Lourdes");
  assert.equal(officialBranchName("San Marcos", "GT"), "");
  assert.equal(officialBranchName("online", "HN"), "Online");
});

test("Scorecard branch options and filtering group aliases without keeping origin cities", () => {
  const stored = ["Merliot", "E4CC PLAZA MERLIOT", "San Marcos", "Antiguo Cuscatlán", "+MKASNMDFKJADSNFKJSADNKJFA"];
  const rows = stored.map((branch) => ({ branch: officialBranchName(branch, "SV") || "Sin registrar" }));
  assert.deepEqual([...new Set(rows.map((r) => r.branch))].sort(), ["Plaza Merliot", "San Marcos", "Sin registrar"]);
  assert.equal(rows.filter((r) => r.branch === "Plaza Merliot").length, 2);
  assert.equal(stored[0], "Merliot");
});

test("ADMON display names preserve the raw branch for unrelated edits", () => {
  const candidate = { id: "a", branch: "E4CC MERLIOT", phone: "123" };
  const view = withAdmonBranchDisplay(candidate);
  assert.equal(view.branch, "Plaza Merliot");
  assert.equal(view.raw_branch, "E4CC MERLIOT");
  assert.equal(candidate.branch, "E4CC MERLIOT");
});

test("country detection accepts historical aliases and leaves unknown text alone", () => {
  assert.equal(countryForBranch("E4CC MERLIOT"), "SV");
  assert.equal(countryForBranch("Metrocentro Nicaragua"), "NI");
  assert.equal(countryForBranch("GALERIAS PRIMMA"), "GT");
  assert.equal(countryForBranch("METROCENTRO"), null);
  assert.equal(countryForBranch("Guatemala City"), null);
});
