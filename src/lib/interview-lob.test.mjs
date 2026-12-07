import { test } from "node:test";
import assert from "node:assert/strict";
import { lobToSync } from "./interview-lob.ts";

test("an interview marked Onsite replaces Online on the candidate's file", () => {
  assert.equal(lobToSync("Onsite", "online"), "onsite");
  assert.equal(lobToSync("onsite", null), "onsite");
  assert.equal(lobToSync("online", "onsite"), "online");
});
test("nothing changes when they already match or the interview has no LOB", () => {
  assert.equal(lobToSync("onsite", "onsite"), null);
  assert.equal(lobToSync("", "online"), null);
  assert.equal(lobToSync(undefined, "online"), null);
});
