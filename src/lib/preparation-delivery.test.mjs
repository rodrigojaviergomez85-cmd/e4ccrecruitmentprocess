import { test } from "node:test";
import assert from "node:assert/strict";
import { claimPreparationDelivery, deliverPreparationOnce } from "./preparation-delivery.server.ts";

function fixture(priorAppointments = []) {
  const claimed = new Set(priorAppointments);
  const sent = [];
  const recorded = [];
  const run = (appointmentId) => deliverPreparationOnce({
    appointmentId,
    claim: async (id) => {
      if (claimed.has(id)) return false;
      claimed.add(id);
      return true;
    },
    send: async () => { sent.push(appointmentId); return { status: "accepted" }; },
    record: async (delivery) => { recorded.push({ appointmentId, ...delivery }); },
  });
  return { run, sent, recorded };
}

test("a new appointment sends even when the same person had an earlier confirmation", async () => {
  const f = fixture(["old-appointment"]);
  await f.run("new-appointment");
  assert.deepEqual(f.sent, ["new-appointment"]);
  assert.deepEqual(f.recorded, [{ appointmentId: "new-appointment", status: "accepted" }]);
});

test("repeated requests for the same appointment send once", async () => {
  const f = fixture();
  await f.run("same-appointment");
  assert.equal(await f.run("same-appointment"), null);
  assert.equal(f.sent.length, 1);
});

test("concurrent confirmation paths must claim the same appointment before sending", async () => {
  const f = fixture();
  await Promise.all([f.run("shared-appointment"), f.run("shared-appointment"), f.run("shared-appointment")]);
  assert.equal(f.sent.length, 1);
  assert.equal(f.recorded.length, 1);
});

test("a claim failure never dispatches an untracked email", async () => {
  let sent = false;
  await assert.rejects(deliverPreparationOnce({
    appointmentId: "appointment",
    claim: async () => { throw new Error("claim unavailable"); },
    send: async () => { sent = true; },
    record: async () => {},
  }), /claim unavailable/);
  assert.equal(sent, false);
});

function claimClient(initial = []) {
  const rows = new Map(initial);
  return { rows, from: () => ({
    insert: async ({ appointment_id }) => {
      if (rows.has(appointment_id)) return { error: { code: "23505" } };
      rows.set(appointment_id, "requesting");
      return { error: null };
    },
    update: ({ status }) => ({ eq: (_, id) => ({ in: (_, allowed) => ({ select: () => ({ maybeSingle: async () => {
      if (!allowed.includes(rows.get(id))) return { data: null, error: null };
      rows.set(id, status);
      return { data: { appointment_id: id }, error: null };
    } }) }) }) }),
  }) };
}

test("the database claim retries failed and skipped confirmations atomically", async () => {
  for (const status of ["failed", "skipped"]) {
    const client = claimClient([["retry", status]]);
    const results = await Promise.all([claimPreparationDelivery(client, "retry"), claimPreparationDelivery(client, "retry")]);
    assert.deepEqual(results.sort(), [false, true]);
    assert.equal(client.rows.get("retry"), "requesting");
  }
});

test("accepted, sent and in-flight confirmations cannot be reclaimed", async () => {
  for (const status of ["accepted", "sent", "requesting"]) {
    const client = claimClient([["blocked", status]]);
    assert.equal(await claimPreparationDelivery(client, "blocked"), false);
    assert.equal(client.rows.get("blocked"), status);
  }
});

test("the real claim uses appointment identity, not earlier emails to the person", async () => {
  const client = claimClient([["old", "accepted"]]);
  assert.equal(await claimPreparationDelivery(client, "new"), true);
  assert.equal(await claimPreparationDelivery(client, "new"), false);
  assert.equal(client.rows.get("old"), "accepted");
});
