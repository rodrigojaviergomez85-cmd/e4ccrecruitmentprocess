import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPreparationEmail } from "./candidate-emails.ts";

const input = {
  fullName: "Ana Ruiz",
  interviewDate: "Monday, December 14, 2026",
  interviewTime: "9:30 AM",
  timezone: "America/Managua",
  modality: "online",
};

test("the Coaches confirmation includes a personal reschedule link", () => {
  const url = "https://e4ccrecruitmentprocess.lovable.app/schedule/personal-token";
  const mail = buildPreparationEmail({ ...input, rescheduleUrl: url });
  assert.match(mail.subject, /Interview Is Confirmed/);
  assert.ok(mail.html.includes(`href="${url}"`));
  assert.ok(mail.html.includes("Reschedule your interview"));
  assert.ok(mail.html.includes("cancel the current interview"));
  assert.ok(mail.html.includes("choose a new available time"));
});

test("a phone-call confirmation without a self-service link asks the candidate to reply", () => {
  const mail = buildPreparationEmail({ ...input, resumeUploaded: false });
  assert.ok(mail.html.includes("Need to Reschedule?"));
  assert.ok(mail.html.includes("please reply to this email"));
  assert.ok(!mail.html.includes("Reschedule your interview"));
});

test("the reschedule URL is escaped before it enters the email", () => {
  const mail = buildPreparationEmail({ ...input, rescheduleUrl: "https://example.com/schedule/token?a=1&b=2" });
  assert.ok(mail.html.includes("https://example.com/schedule/token?a=1&amp;b=2"));
  assert.ok(!mail.html.includes("https://example.com/schedule/token?a=1&b=2"));
});
