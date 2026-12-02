import { test } from "node:test";
import assert from "node:assert/strict";
import { CV_MAX_FILES, canAttachAdmonCv, cvFileProblem } from "./admon-cv.ts";

test("CV attachments accept photos and PDF up to 10 MB", () => {
  assert.equal(cvFileProblem({ type: "image/jpeg", size: 3_000_000 }, 0), null);
  assert.equal(cvFileProblem({ type: "application/pdf", size: 10 * 1024 * 1024 }, 0), null);
  assert.ok(cvFileProblem({ type: "image/jpeg", size: 10 * 1024 * 1024 + 1 }, 0));
  assert.ok(cvFileProblem({ type: "application/zip", size: 100 }, 0));
  assert.ok(cvFileProblem({ type: "", size: 100 }, 0));
});
test("a candidate holds a limited number of CV files", () => {
  assert.ok(cvFileProblem({ type: "image/png", size: 100 }, CV_MAX_FILES));
  assert.equal(cvFileProblem({ type: "image/png", size: 100 }, CV_MAX_FILES - 1), null);
});
test("Operations Managers attach the CV only while the candidate is in screening", () => {
  const ops = { operationsOnly: true, canScreen: true };
  assert.equal(canAttachAdmonCv(ops, "screening"), true);
  assert.equal(canAttachAdmonCv(ops, "operations"), false);
  assert.equal(canAttachAdmonCv({ operationsOnly: true, canScreen: false }, "screening"), false);
  assert.equal(canAttachAdmonCv({ operationsOnly: false, canScreen: true }, "hired"), true);
});
