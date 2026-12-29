import { test, expect } from "bun:test";
import { buildMakeEmailPayload, makeRecipientList } from "./notify.server.ts";

test("Make receives one primary To and every other recipient as { address } in Cc", () => {
  const payload = buildMakeEmailPayload({
    to: ["rrhh@e4ccglobal.com", "kennia.vasquez@e4ccglobal.com"],
    cc: ["morena.lemus@e4ccglobal.com"],
    subject: "TEST PHASE 3",
    html: "<p>Test</p>",
  });
  expect(makeRecipientList(["a@example.com"])).toEqual([{ address: "a@example.com" }]);
  expect(payload.to).toBe("rrhh@e4ccglobal.com");
  expect(payload.cc).toEqual([
    { address: "kennia.vasquez@e4ccglobal.com" },
    { address: "morena.lemus@e4ccglobal.com" },
  ]);
  expect(payload.to_list).toEqual(["rrhh@e4ccglobal.com"]);
  expect(payload.cc_list).toEqual(["kennia.vasquez@e4ccglobal.com", "morena.lemus@e4ccglobal.com"]);
  expect(payload.route).toBe("standard");
});

test("the TEST PHASE 3 shape keeps Kennia primary and Morena in Cc", () => {
  const payload = buildMakeEmailPayload({
    to: "kennia.vasquez@e4ccglobal.com",
    cc: ["morena.lemus@e4ccglobal.com"],
    subject: "TEST PHASE 3",
    html: "<p>Test</p>",
  });
  expect(payload.to).toBe("kennia.vasquez@e4ccglobal.com");
  expect(payload.cc).toEqual([{ address: "morena.lemus@e4ccglobal.com" }]);
});

test("single-recipient email keeps the existing Make payload shape", () => {
  const payload = buildMakeEmailPayload({ to: "kennia.vasquez@e4ccglobal.com", subject: "Test", html: "<p>Test</p>" });
  expect(payload.to).toBe("kennia.vasquez@e4ccglobal.com");
  expect("cc" in payload).toBe(false);
  expect("to_list" in payload).toBe(false);
});
