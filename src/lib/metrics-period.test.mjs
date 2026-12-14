import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cleanMetricMonths, metricPeriodMatches } from "./metrics-period.ts";

describe("Recruitment Metrics selected months", () => {
  it("keeps the current-month range and excludes other months", () => {
    assert.equal(metricPeriodMatches("2026-12-14", "month", [], "2026-12-01", "2026-12-14"), true);
    assert.equal(metricPeriodMatches("2026-11-28", "month", [], "2026-12-01", "2026-12-14"), false);
  });
  it("combines separate months without including the month between", () => {
    const dates = ["2026-10-01", "2026-10-31", "2026-11-15", "2026-12-01", "2026-12-31", "2027-01-01"];
    assert.deepEqual(dates.filter((d) => metricPeriodMatches(d, "months", ["2026-10", "2026-12"], "", "")), ["2026-10-01", "2026-10-31", "2026-12-01", "2026-12-31"]);
  });
  it("distinguishes years, works for wave dates and excludes undated rows", () => {
    assert.equal(metricPeriodMatches("2025-12-09", "months", ["2026-12"], "", ""), false);
    assert.equal(metricPeriodMatches("2026-12-07", "months", ["2026-12"], "", ""), true);
    assert.equal(metricPeriodMatches(null, "months", ["2026-12"], "", ""), false);
  });
  it("uses local time for timestamps and no selection means no results", () => {
    assert.equal(metricPeriodMatches("2026-12-01T02:00:00Z", "months", ["2026-11"], "", ""), true);
    assert.equal(metricPeriodMatches("2026-12-09", "months", [], "", ""), false);
  });
  it("deduplicates selected months without counting a candidate twice", () => {
    assert.deepEqual(cleanMetricMonths(["2026-12", "2026-10", "2026-12", "2026-13", "invalid"]), ["2026-10", "2026-12"]);
    assert.equal(["2026-12-14"].filter((d) => metricPeriodMatches(d, "months", ["2026-12", "2026-12"], "", "")).length, 1);
  });
});