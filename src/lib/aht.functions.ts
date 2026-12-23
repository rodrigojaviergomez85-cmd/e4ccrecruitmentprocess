import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { staffTier } from "./roles";
import { HEARTBEAT_STALE_SECONDS, segmentSeconds, validHandleSeconds } from "./aht-rules";

const TABLES = {
  recruitment: "interview_evaluations",
  manager: "manager_evaluations",
  admon: "admon_candidates",
} as const;
const TIMER_KINDS = z.enum(["recruitment", "manager", "admon"]);

async function roles(userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.from("user_roles").select("role").eq("user_id", userId);
  const list = (data ?? []).map((r) => r.role as string);
  return {
    db: supabaseAdmin,
    tier: staffTier(list),
    canAdmon: list.some((r) =>
      ["admin", "recruitment", "manager", "operations_manager", "technical_interviewer"].includes(r),
    ),
  };
}

/** Acquires a paused segment without changing the interview's original attribution. */
export const startInterviewTimer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ kind: TIMER_KINDS, evaluationId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ context, data }) => {
    const { db, tier, canAdmon } = await roles(context.userId);
    const ok =
      data.kind === "manager"
        ? tier.isAdmin || tier.isManager
        : data.kind === "admon"
          ? tier.isAdmin || tier.isRecruitment || tier.isManager || Boolean(canAdmon)
          : tier.isAdmin || tier.isRecruitment || tier.isManager;
    if (!ok) throw new Error("You cannot start this interview timer.");
    const now = new Date().toISOString();
    const { data: current } = await db
      .from(TABLES[data.kind])
      .select("timer_owner_id")
      .eq("id", data.evaluationId)
      .maybeSingle();
    if (!current) throw new Error("Interview not found.");
    // Resume keeps any previously accumulated handle_seconds (paused time is not counted).
    const update = db
      .from(TABLES[data.kind])
      .update({
        timer_started_at: now,
        timer_ended_at: null,
        timer_last_seen_at: now,
        timer_owner_id: current?.timer_owner_id ?? context.userId,
        timer_active_user_id: context.userId,
      })
      .eq("id", data.evaluationId)
      .is("timer_started_at", null)
      .is("timer_ended_at", null);
    // Compare attribution as well as state: a concurrent first start must not be overwritten.
    const { error } = await (current.timer_owner_id
      ? update.eq("timer_owner_id", current.timer_owner_id)
      : update.is("timer_owner_id", null));
    if (error) throw new Error(error.message);
    const { data: row } = await db.from(TABLES[data.kind]).select("timer_started_at, timer_ended_at, timer_active_user_id").eq("id", data.evaluationId).maybeSingle();
    return { startedAt: row?.timer_ended_at ? null : row?.timer_started_at ?? null };
  });

/** Pauses a running timer (user left the interview page). Accumulates elapsed time into handle_seconds so it can resume later. */
export const pauseInterviewTimer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ kind: TIMER_KINDS, evaluationId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ context, data }) => {
    const { db, tier, canAdmon } = await roles(context.userId);
    const ok =
      data.kind === "manager"
        ? tier.isAdmin || tier.isManager
        : data.kind === "admon"
          ? tier.isAdmin || tier.isRecruitment || tier.isManager || Boolean(canAdmon)
          : tier.isAdmin || tier.isRecruitment || tier.isManager;
    if (!ok) throw new Error("You cannot pause this interview timer.");
    const { data: row } = await db
      .from(TABLES[data.kind])
      .select("timer_started_at, timer_ended_at, timer_last_seen_at, handle_seconds, timer_active_user_id")
      .eq("id", data.evaluationId)
      .maybeSingle();
    if (!row?.timer_started_at || row.timer_ended_at || row.timer_active_user_id !== context.userId) return { paused: false };
    const elapsed = segmentSeconds(row.timer_started_at, row.timer_last_seen_at, Date.now());
    const total = (row.handle_seconds ?? 0) + elapsed;
    const { error } = await db
      .from(TABLES[data.kind])
      .update({ timer_started_at: null, timer_ended_at: null, timer_active_user_id: null, handle_seconds: total })
      .eq("id", data.evaluationId)
      .eq("timer_active_user_id", context.userId)
      .eq("timer_started_at", row.timer_started_at)
      .is("timer_ended_at", null);
    if (error) throw new Error(error.message);
    return { paused: true, handleSeconds: total };
  });

/** Heartbeat while the interview page remains open, including background tabs; lets the server cut abandoned timers. */
export const heartbeatInterviewTimer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ kind: TIMER_KINDS, evaluationId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ context, data }) => {
    const { db, tier, canAdmon } = await roles(context.userId);
    const ok =
      data.kind === "manager"
        ? tier.isAdmin || tier.isManager
        : data.kind === "admon"
          ? tier.isAdmin || tier.isRecruitment || tier.isManager || Boolean(canAdmon)
          : tier.isAdmin || tier.isRecruitment || tier.isManager;
    if (!ok) return { ok: false };
    // Only the user who acquired this running segment may keep it alive.
    // Heartbeats never claim ownership or change the original AHT attribution.
    const { data: row } = await db
      .from(TABLES[data.kind])
      .select("timer_started_at, timer_ended_at, timer_last_seen_at, handle_seconds, timer_active_user_id")
      .eq("id", data.evaluationId)
      .maybeSingle();
    if (!row?.timer_started_at || row.timer_ended_at || row.timer_active_user_id !== context.userId) return { ok: false };
    const now = Date.now();
    const seen = row.timer_last_seen_at ?? row.timer_started_at;
    const stale = now - new Date(seen).getTime() > HEARTBEAT_STALE_SECONDS * 1000;
    const total = (row.handle_seconds ?? 0) + (stale ? segmentSeconds(row.timer_started_at, seen, now) : 0);
    // Settle the old segment before refreshing its signal; compare both timestamps
    // so concurrent heartbeats, pauses or finishing cannot revive or double-count it.
    const update = db
      .from(TABLES[data.kind])
      .update({
        timer_last_seen_at: new Date(now).toISOString(),
        ...(stale ? { timer_started_at: new Date(now).toISOString(), handle_seconds: total } : {}),
      })
      .eq("id", data.evaluationId)
      .eq("timer_active_user_id", context.userId)
      .eq("timer_started_at", row.timer_started_at)
      .is("timer_ended_at", null);
    const { data: saved, error } = await (row.timer_last_seen_at
      ? update.eq("timer_last_seen_at", row.timer_last_seen_at)
      : update.is("timer_last_seen_at", null))
      .select("timer_started_at, handle_seconds")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!saved) return { ok: false };
    return { ok: true, startedAt: saved.timer_started_at, handleSeconds: saved.handle_seconds ?? 0 };
  });

export const getAhtReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ from: z.string().optional(), to: z.string().optional() }).parse(d ?? {}))
  .handler(async ({ context, data }) => {
    const { db, tier } = await roles(context.userId);
    if (!tier.isAdmin) throw new Error("Only Admin can view AHT.");
    const range = <T extends { gte: (c: string, v: string) => T; lte: (c: string, v: string) => T }>(q: T) => {
      let r = q;
      if (data.from) r = r.gte("timer_ended_at", data.from);
      if (data.to) r = r.lte("timer_ended_at", `${data.to}T23:59:59Z`);
      return r;
    };
    const [rec, man, { data: profiles }] = await Promise.all([
      range(db.from("interview_evaluations").select("evaluator_id, decided_by, timer_owner_id, handle_seconds").not("handle_seconds", "is", null) as never) as unknown as Promise<{ data: Array<{ evaluator_id: string | null; decided_by: string | null; timer_owner_id: string | null; handle_seconds: number }> | null }>,
      range(db.from("manager_evaluations").select("evaluator_id, decided_by, timer_owner_id, handle_seconds").not("handle_seconds", "is", null) as never) as unknown as Promise<{ data: Array<{ evaluator_id: string | null; decided_by: string | null; timer_owner_id: string | null; handle_seconds: number }> | null }>,
      db.from("staff_profiles").select("user_id, full_name, email"),
    ]);
    const name = new Map((profiles ?? []).map((p) => [p.user_id, p.full_name || p.email]));
    const summarize = (rows: Array<{ evaluator_id: string | null; decided_by: string | null; timer_owner_id: string | null; handle_seconds: number }> | null) => {
      const by = new Map<string, number[]>();
      for (const r of rows ?? []) {
        if (!validHandleSeconds(r.handle_seconds)) continue;
        const id = r.timer_owner_id ?? r.decided_by ?? r.evaluator_id ?? "unknown";
        by.set(id, [...(by.get(id) ?? []), r.handle_seconds]);
      }
      return [...by.entries()]
        .map(([id, s]) => ({
          id,
          name: name.get(id) ?? "Unknown",
          count: s.length,
          avgSeconds: Math.round(s.reduce((a, b) => a + b, 0) / s.length),
          minSeconds: Math.min(...s),
          maxSeconds: Math.max(...s),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    };
    return { recruitment: summarize(rec.data), manager: summarize(man.data) };
  });
