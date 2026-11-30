import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalBranchName } from "./branches.ts";

test("Lourdes and Plaza Lourdes identify the same branch", () => {
  assert.equal(canonicalBranchName("Plaza Lourdes"), "Lourdes");
  assert.equal(canonicalBranchName("  LOURDES  "), "Lourdes");
  const branches = ["Lourdes", "Plaza Lourdes"].map(canonicalBranchName);
  assert.equal(new Set(branches).size, 1);
  assert.equal(branches.filter((branch) => branch === "Lourdes").length, 2);
  assert.equal(canonicalBranchName("San Marcos"), "San Marcos");
});