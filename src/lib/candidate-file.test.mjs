import { expect, test } from "bun:test";
import { agreementStatusLabel, candidateFileVisible, fileDuration, fileLabel, fileRows } from "./candidate-file.ts";

test("file rows show answered fields and hide ids and structured copies", () => {
  const rows = fileRows({
    ff_manager_id: "b33c",
    "training:schedule_struct": "{}",
    "training:schedule": "Lunes a viernes",
    main_schedule: "Fixed",
    empty: "  ",
    agrees: true,
    reasons: ["A", "B"],
  });
  expect(rows.map((r) => [r.label, r.value])).toEqual([
    ["Training schedule", "Lunes a viernes"],
    ["Main schedule", "Fixed"],
    ["Agrees", "Yes"],
    ["Reasons", "A, B"],
  ]);
  expect(fileRows(null)).toEqual([]);
});

test("labels cover verification notes and unknown keys", () => {
  expect(fileLabel("v:work_info")).toBe("Verification note · Work info");
  expect(fileLabel("why_e4cc")).toBe("Why E4CC");
});

test("the file opens only for approved or Manager-stage candidates", () => {
  const none = { interviews: [{ final_result: "Retake required" }], managerEvaluations: [], agreements: [] };
  expect(candidateFileVisible(none)).toBe(false);
  expect(candidateFileVisible({ ...none, interviews: [{ final_result: "Approved for last step" }] })).toBe(true);
  expect(candidateFileVisible({ ...none, managerEvaluations: [{}] })).toBe(true);
});

test("duration and agreement status read plainly", () => {
  expect(fileDuration(1017)).toBe("16:57");
  expect(fileDuration(0)).toBe("");
  expect(agreementStatusLabel({ document_status: "generated", email_status: "sent" })).toBe("Sent to the candidate");
  expect(agreementStatusLabel({ document_status: "superseded", email_status: "uncertain" })).toContain("replaced");
});
