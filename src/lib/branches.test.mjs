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

test("Merliot and Plaza Merliot identify one branch, separate from San Marcos", () => {
  assert.equal(canonicalBranchName(" Plaza Merliot "), "Merliot");
  assert.equal(canonicalBranchName("MERLIOT"), "Merliot");
  assert.equal(new Set(["Merliot", "Plaza Merliot"].map(canonicalBranchName)).size, 1);
  assert.notEqual(canonicalBranchName("San Marcos"), canonicalBranchName("Plaza Merliot"));
});