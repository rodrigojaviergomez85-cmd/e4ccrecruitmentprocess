import { test } from "node:test";
import assert from "node:assert/strict";
import { applicantSearchPattern, applicantSearchTerm, collectApplicantMatches, matchesApplicantSearch } from "./applicant-search.ts";

const andy = { full_name: "Andy Marcelo Regalado Mejia", email: "andy@example.com", phone: null };
test("Andy can be found with the accented spelling shown in Applicants", () => {
  assert.equal(matchesApplicantSearch(andy, "Andy Marcelo Regalado MejiÁ"), true);
});
test("a stored accented name can be found without accents", () => {
  assert.equal(matchesApplicantSearch({ ...andy, full_name: "Andy Marcelo Regalado Mejía" }, "Andy Marcelo Regalado Mejia"), true);
});
test("case and repeated whitespace do not hide a candidate", () => {
  assert.equal(matchesApplicantSearch(andy, "  ANDY   Marcelo  "), true);
});
test("broad database patterns still reject unrelated names", () => {
  assert.equal(matchesApplicantSearch({ ...andy, full_name: "Ando Marcelo Regalado Mejia" }, andy.full_name), false);
});
test("email and phone remain searchable", () => {
  assert.equal(matchesApplicantSearch(andy, "ANDY@EXAMPLE.COM"), true);
  assert.equal(matchesApplicantSearch({ ...andy, phone: "+503 7777 8888" }, "7777 8888"), true);
});
test("database search folds accented letters without injecting filter syntax", () => {
  assert.equal(applicantSearchPattern("MejiÁ"), "m_j__");
  assert.equal(applicantSearchTerm("Andy%,(Marcelo)\\"), "AndyMarcelo");
});
test("an older exact match is found after 500 broad non-matches", async () => {
  const candidates = [...Array.from({ length: 500 }, () => ({ ...andy, full_name: "Other Person" })), { ...andy, full_name: "Ana" }];
  const pages = [];
  const result = await collectApplicantMatches(async (from, to) => {
    pages.push([from, to]);
    return candidates.slice(from, to + 1);
  }, (candidate) => matchesApplicantSearch(candidate, "Ana"));
  assert.deepEqual(result.map((candidate) => candidate.full_name), ["Ana"]);
  assert.deepEqual(pages, [[0, 499], [500, 999]]);
});