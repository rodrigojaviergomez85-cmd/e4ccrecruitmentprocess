import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { HEARTBEAT_STALE_SECONDS, segmentSeconds, validHandleSeconds } from "./aht-rules.ts";

describe("AHT timer rules", () => {
  const start = "2026-10-21T16:00:00Z";
  test("a forgotten open interview adds at most 90 minutes", () => {
    assert.equal(segmentSeconds(start, null, Date.parse("2026-10-28T18:00:00Z")), 5400);
  });
  test("a heartbeat gap of 10 minutes still counts as active", () => {
    assert.equal(HEARTBEAT_STALE_SECONDS, 600);
    assert.equal(
      segmentSeconds(start, "2026-10-21T16:20:00Z", Date.parse("2026-10-21T16:30:00Z")),
      1800,
    );
  });
  test("without heartbeat for >10 min, time stops at last heartbeat", () => {
    assert.equal(
      segmentSeconds(start, "2026-10-21T16:20:00Z", Date.parse("2026-10-21T16:30:01Z")),
      1200,
    );
  });
  test("durations over 3 hours are excluded from AHT", () => {
    assert.equal(validHandleSeconds(608586), false);
    assert.equal(validHandleSeconds(10800), true);
  });
});
