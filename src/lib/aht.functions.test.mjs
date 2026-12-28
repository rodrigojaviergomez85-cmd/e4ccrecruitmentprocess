import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { HEARTBEAT_STALE_SECONDS, segmentSeconds, validHandleSeconds } from "./aht-rules.ts";
import { stopInterviewTimer } from "./aht.server.ts";

// Execute the real handlers with an in-memory query adapter: no live interviews are modified.
const source = readFileSync(process.env.AHT_SOURCE ?? new URL("./aht.functions.ts", import.meta.url), "utf8")
  .replace(/^import .*;\n/gm, "")
  .replace(/async function roles\(userId: string\) \{[\s\S]*?\n\}/, "")
  .replace(/export const /g, "const ");
const js = new Bun.Transpiler({ loader: "ts" }).transformSync(source);
const build = new Function("createServerFn", "requireSupabaseAuth", "z", "roles", "segmentSeconds", "validHandleSeconds", "HEARTBEAT_STALE_SECONDS", `${js}\nreturn {startInterviewTimer, pauseInterviewTimer, heartbeatInterviewTimer};`);

function setup(kind) {
  const row = { id: "interview", timer_owner_id: null, timer_active_user_id: null, timer_started_at: null, timer_ended_at: null, timer_last_seen_at: null, handle_seconds: 0 };
  const db = {
    from(table) {
      assert.equal(table, kind === "admon" ? "admon_candidates" : kind === "manager" ? "manager_evaluations" : "interview_evaluations");
      const filters = [];
      let values;
      const query = {
        select() { return this; },
        update(value) { values = value; return this; },
        eq(key, value) { filters.push(() => row[key] === value); return this; },
        is(key, value) { filters.push(() => row[key] === value); return this; },
        not(key, op, value) { filters.push(() => row[key] !== value); return this; },
        async maybeSingle() {
          const matches = filters.every((f) => f());
          if (matches && values) Object.assign(row, values);
          return { data: matches ? { ...row } : null, error: null };
        },
        then(resolve, reject) {
          if (filters.every((f) => f()) && values) Object.assign(row, values);
          return Promise.resolve({ error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const createServerFn = () => ({ middleware() { return this; }, inputValidator() { return this; }, handler(fn) { return fn; } });
  const handlers = build(createServerFn, {}, z, async () => ({ db, tier: { isRecruitment: true, isManager: true } }), segmentSeconds, validHandleSeconds, HEARTBEAT_STALE_SECONDS);
  const call = (fn, userId) => handlers[fn]({ context: { userId }, data: { kind, evaluationId: row.id } });
  const ageSegment = (seconds) => {
    const timestamp = new Date(Date.now() - seconds * 1000).toISOString();
    row.timer_started_at = timestamp;
    row.timer_last_seen_at = timestamp;
  };
  return { row, db, call, ageSegment };
}

const timerTable = (kind) => kind === "admon" ? "admon_candidates" : kind === "manager" ? "manager_evaluations" : "interview_evaluations";
for (const kind of ["recruitment", "manager", "admon"]) {
  test(`${kind}: returning after ten minutes settles the abandoned gap exactly once`, async () => {
    const { row, db, call, ageSegment } = setup(kind);
    await call("startInterviewTimer", "A");
    await call("pauseInterviewTimer", "A");
    await call("startInterviewTimer", "B");
    ageSegment(1800);
    row.handle_seconds = 120;
    row.timer_last_seen_at = new Date(new Date(row.timer_started_at).getTime() + 300_000).toISOString();
    const results = await Promise.all([call("heartbeatInterviewTimer", "B"), call("heartbeatInterviewTimer", "B")]);
    assert.equal(results.filter((r) => r.ok).length, 1);
    const result = results.find((r) => r.ok);
    assert.equal(result.handleSeconds, 420);
    assert.equal(result.startedAt, row.timer_started_at);
    assert.equal(row.timer_owner_id, "A");
    assert.equal(row.timer_active_user_id, "B");
    await stopInterviewTimer(db, timerTable(kind), row.id);
    assert.equal(row.handle_seconds, 420);
  });
  test(`${kind}: a heartbeat within ten minutes keeps the uninterrupted segment`, async () => {
    const { row, call, ageSegment } = setup(kind);
    await call("startInterviewTimer", "A");
    ageSegment(540);
    const started = row.timer_started_at;
    await call("heartbeatInterviewTimer", "A");
    assert.equal(row.timer_started_at, started);
    await call("pauseInterviewTimer", "A");
    assert.equal(row.handle_seconds, 540);
  });
  for (const finish of [false, true]) {
    test(`${kind}: colleague's four-minute resumed session counts on ${finish ? "finish" : "pause"} without transferring attribution`, async () => {
      const { row, db, call, ageSegment } = setup(kind);
      await call("startInterviewTimer", "A");
      ageSegment(120);
      await call("pauseInterviewTimer", "A");
      assert.equal(row.handle_seconds, 120);
      await call("startInterviewTimer", "B");
      ageSegment(240);
      await call("heartbeatInterviewTimer", "B");
      if (finish) await stopInterviewTimer(db, timerTable(kind), row.id);
      else await call("pauseInterviewTimer", "B");
      assert.equal(row.handle_seconds, 360);
      assert.equal(row.timer_owner_id, "A");
      assert.equal(row.timer_active_user_id, null);
      if (finish) {
        await stopInterviewTimer(db, timerTable(kind), row.id);
        assert.equal(row.handle_seconds, 360, "retry must not count the finished segment twice");
      }
    });
  }
  test(`${kind}: visiting a running interview cannot steal control, heartbeat or pause it`, async () => {
    const { row, call, ageSegment } = setup(kind);
    await call("startInterviewTimer", "A");
    ageSegment(240);
    const before = { ...row };
    await call("startInterviewTimer", "B");
    await call("heartbeatInterviewTimer", "B");
    await call("pauseInterviewTimer", "B");
    assert.deepEqual(row, before);
  });
  test(`${kind}: prior interviewer cannot heartbeat or pause the colleague's resumed segment`, async () => {
    const { row, call, ageSegment } = setup(kind);
    await call("startInterviewTimer", "A");
    await call("pauseInterviewTimer", "A");
    await call("startInterviewTimer", "B");
    ageSegment(240);
    const before = { ...row };
    await call("heartbeatInterviewTimer", "A");
    await call("pauseInterviewTimer", "A");
    assert.deepEqual(row, before);
  });
  test(`${kind}: finished paused interviews cannot resume`, async () => {
    const { row, call } = setup(kind);
    row.timer_ended_at = new Date().toISOString();
    const result = await call("startInterviewTimer", "A");
    assert.equal(result.startedAt, null);
    assert.equal(row.timer_started_at, null);
  });

  for (const failRead of [false, true]) {
    test(`${kind}: finish reports a ${failRead ? "read" : "save"} failure instead of silently succeeding`, async () => {
      const query = {
        select() { return this; }, eq() { return this; }, is() { return this; }, update() { return this; },
        async maybeSingle() { return { data: { timer_started_at: new Date().toISOString(), handle_seconds: 120, timer_ended_at: null }, error: failRead ? { message: "read failed" } : null }; },
        then(resolve, reject) { return Promise.resolve({ error: { message: "save failed" } }).then(resolve, reject); },
      };
      await assert.rejects(stopInterviewTimer({ from: () => query }, timerTable(kind), "interview"), failRead ? /Could not read/ : /Could not save/);
    });
  }
}