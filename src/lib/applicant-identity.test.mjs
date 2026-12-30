import test from "node:test";
import assert from "node:assert/strict";
import { normalizeApplicantEmail, isDuplicateApplicantError } from "./applicant-identity.ts";
import { findExistingApplicant } from "./applicant-identity.server.ts";

test("same email with different case or outer spaces has one identity", () => {
  assert.equal(normalizeApplicantEmail("  Candidate@EXAMPLE.com  "), "candidate@example.com");
});
test("database duplicate is recognized without treating other failures as duplicates", () => {
  assert.equal(isDuplicateApplicantError({ message: "applicant_email_exists" }), true);
  assert.equal(isDuplicateApplicantError({ message: "Connection failed" }), false);
});
test("existing lookup prioritizes active complete file and never reads ownership tokens", async () => {
  const calls = [];
  const query = {};
  for (const method of ["select", "ilike", "order", "limit"]) query[method] = (...args) => { calls.push([method, ...args]); return query; };
  query.maybeSingle = async () => ({ data: { id: "canonical", status: "Interview" }, error: null });
  assert.deepEqual(await findExistingApplicant({ from: () => query }, " Person_%@Example.com "), { id: "canonical", status: "Interview" });
  assert.deepEqual(calls[0], ["select", "id, status"]);
  assert.deepEqual(calls[1], ["ilike", "email", "person\\_\\%@example.com"]);
  assert.deepEqual(calls[2], ["order", "archived_at", { ascending: true, nullsFirst: true }]);
  assert.deepEqual(calls[3], ["order", "submitted_at", { ascending: false, nullsFirst: false }]);
});
test("lookup failure stops creation instead of assuming no matching candidate", async () => {
  const query = {};
  for (const method of ["select", "ilike", "order", "limit"]) query[method] = () => query;
  query.maybeSingle = async () => ({ data: null, error: { message: "Connection failed" } });
  await assert.rejects(findExistingApplicant({ from: () => query }, "person@example.com"), /Connection failed/);
});