import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { writeAudit } from "./audit.server";
import { staffTier } from "./roles";
import { INSTALLMENT_STATES, bonusInstallments, hiringBonusAmount, referralBonusAmount, slideReferrer, type InstallmentReport, type InstallmentState } from "./bonuses";
import { TRAINING_KEYS } from "./manager-scorecard";

async function requireBonusStaff(userId: string) {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const [{ data: roles }, { data: profile }] = await Promise.all([
    db.from("user_roles").select("role").eq("user_id", userId),
    db.from("staff_profiles").select("active, email").eq("user_id", userId).maybeSingle(),
  ]);
  const tier = staffTier((roles ?? []).map((r) => r.role as string));
  if (!tier.isStaff || profile?.active === false) throw new Error("Staff access required.");
  return { db, email: profile?.email ?? null };
}

export type BonusRow = {
  key: string; applicationId: string; kind: "Hiring bonus" | "Referido"; beneficiary: string; candidate: string;
  country: string; modality: string; trainingStart: string | null; trainingStatus: string; certifiedOn: string | null; total: number;
  removed: boolean; removedAt: string | null;
  installments: { number: number; month: number; amount: number; payOn: string; state: InstallmentState; reportedAt: string | null; paidAt: string | null }[]; status: string;
};

/** One row per bonus of every candidate approved for Training; payments appear once the Trainer certifies. */
export const listBonuses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db } = await requireBonusStaff(context.userId);
    const [{ data: apps, error }, { data: refs }, { data: reports }, { data: removals }] = await Promise.all([
      db.from("applications")
        .select("id, full_name, email, country, recruitment_progress(work_modality), training_roster(status, certification, wave_start, outcome_at, agreed_schedule), interview_evaluations(attempt_number, hiring_bonus, final_result, sections, is_test), manager_evaluations(attempt_number, final_decision, evidence)")
        .eq("status", "Approved for Training").is("archived_at", null).limit(5000),
      db.from("referrals").select("id, application_id, referred_email, bonus_status, referrers(full_name)").limit(5000),
      db.from("bonus_installment_reports").select("bonus_key, installment, state, reported_at, paid_at, updated_at").limit(10000),
      db.from("bonus_removals").select("bonus_key, removed_at").limit(10000),
    ]);
    if (error) throw new Error(error.message);
    const statesByKey = new Map<string, Record<number, InstallmentReport>>();
    for (const rep of reports ?? []) {
      const m = statesByKey.get(rep.bonus_key) ?? {};
      m[rep.installment] = {
        state: rep.state as InstallmentState,
        reportedAt: rep.reported_at ?? (rep.state === "reported" ? rep.updated_at : null),
        paidAt: rep.paid_at ?? (rep.state === "paid" ? rep.updated_at : null),
      };
      statesByKey.set(rep.bonus_key, m);
    }
    const removedByKey = new Map((removals ?? []).map((r) => [r.bonus_key, r.removed_at]));
    const plan = (key: string, status: string, certifiedOn: string | null, amount: number) => bonusInstallments(status, certifiedOn, amount, statesByKey.get(key));
    const removal = (key: string) => ({ removed: removedByKey.has(key), removedAt: removedByKey.get(key) ?? null });
    const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
    const rows: BonusRow[] = [];
    for (const a of apps ?? []) {
      const ev = [...(a.interview_evaluations ?? [])]
        .filter((e) => e.final_result === "Approved for last step" && !e.is_test)
        .sort((x, y) => (y.attempt_number ?? 0) - (x.attempt_number ?? 0))[0];
      const mgr = [...(a.manager_evaluations ?? [])]
        .filter((e) => e.final_decision === "Approved for Training")
        .sort((x, y) => (y.attempt_number ?? 0) - (x.attempt_number ?? 0))[0];
      const evidence = (mgr?.evidence as Record<string, string> | null) ?? {};
      const r = one(a.training_roster);
      const modality = one(a.recruitment_progress)?.work_modality ?? "";
      const trainingStatus = r?.certification === "CERTIFIED" || r?.certification === "NOT CERTIFIED" ? r.certification : (r?.status ?? "RECLUTADO");
      const certifiedOn = trainingStatus === "CERTIFIED" ? (r?.outcome_at ?? null) : null;
      const base = { applicationId: a.id, candidate: a.full_name, country: a.country, modality, trainingStart: r?.wave_start ?? (evidence[TRAINING_KEYS.startDate] || null), trainingStatus, certifiedOn };
      const hb = hiringBonusAmount(ev?.hiring_bonus);
      if (hb) rows.push({ ...base, ...removal(`h-${a.id}`), key: `h-${a.id}`, kind: "Hiring bonus", beneficiary: a.full_name, total: hb, installments: plan(`h-${a.id}`, trainingStatus, certifiedOn, hb), status: "" });
      const refAmount = referralBonusAmount(/online/i.test(modality), r?.agreed_schedule || evidence[TRAINING_KEYS.schedule]);
      const email = a.email.trim().toLowerCase();
      const linked = (refs ?? []).filter((ref) => (ref.application_id ? ref.application_id === a.id : ref.referred_email?.trim().toLowerCase() === email));
      for (const ref of linked) {
        const referrer = (ref.referrers as { full_name?: string } | null)?.full_name ?? "—";
        rows.push({ ...base, ...removal(`r-${ref.id}`), key: `r-${ref.id}`, kind: "Referido", beneficiary: referrer, total: refAmount, installments: plan(`r-${ref.id}`, trainingStatus, certifiedOn, refAmount), status: ref.bonus_status });
      }
      // The referrer written on the first interview slide counts when the Referrals module has no record for this candidate.
      const slide = linked.length ? "" : slideReferrer((ev?.sections as Record<string, Record<string, unknown>> | null)?.["candidate"]);
      if (slide) rows.push({ ...base, ...removal(`e-${a.id}`), key: `e-${a.id}`, kind: "Referido", beneficiary: slide, total: refAmount, installments: plan(`e-${a.id}`, trainingStatus, certifiedOn, refAmount), status: "" });
    }
    return rows.sort((x, y) => (y.trainingStart ?? "").localeCompare(x.trainingStart ?? "") || x.candidate.localeCompare(y.candidate));
  });

/** Records the real certification date that starts the bonus count. */
export const setCertificationDate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ applicationId: z.string().uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email } = await requireBonusStaff(context.userId);
    const { error } = await db.from("training_roster").update({ outcome_at: data.date, updated_by: context.userId }).eq("application_id", data.applicationId).eq("certification", "CERTIFIED");
    if (error) throw new Error(error.message);
    await writeAudit(db as never, { actorId: context.userId, actorEmail: email, action: "training.certification_date_set", entityType: "training_roster", entityId: data.applicationId, applicationId: data.applicationId, newValue: { outcome_at: data.date } });
    return { ok: true };
  });

/** Marks one installment (bono 1–3) of a certified candidate as reported, not applicable (coach deactivated) or back to pending. */
export const setInstallmentState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    bonusKey: z.string().regex(/^[hre]-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
    applicationId: z.string().uuid(),
    installment: z.number().int().min(1).max(3),
    state: z.enum(INSTALLMENT_STATES),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email } = await requireBonusStaff(context.userId);
    const id = data.bonusKey.slice(2);
    if (data.bonusKey.startsWith("r-")) {
      const { data: ref } = await db.from("referrals").select("id").eq("id", id).maybeSingle();
      if (!ref) throw new Error("No se encontró el bono de referido.");
    } else if (id !== data.applicationId) throw new Error("El bono no corresponde a este candidato.");
    const { data: roster } = await db.from("training_roster").select("certification").eq("application_id", data.applicationId).maybeSingle();
    if (roster?.certification !== "CERTIFIED") throw new Error("Solo se pueden marcar los bonos de candidatos certificados.");
    const now = new Date().toISOString();
    const { data: prev } = await db
      .from("bonus_installment_reports")
      .select("reported_at, paid_at")
      .eq("bonus_key", data.bonusKey)
      .eq("installment", data.installment)
      .maybeSingle();
    const reported_at =
      data.state === "reported"
        ? (prev?.reported_at ?? now)
        : data.state === "paid"
          ? (prev?.reported_at ?? now)
          : null;
    const paid_at = data.state === "paid" ? (prev?.paid_at ?? now) : null;
    const { error } = data.state === "pending"
      ? await db.from("bonus_installment_reports").delete().eq("bonus_key", data.bonusKey).eq("installment", data.installment)
      : await db.from("bonus_installment_reports").upsert({
          bonus_key: data.bonusKey,
          application_id: data.applicationId,
          installment: data.installment,
          state: data.state,
          reported_at,
          paid_at,
          updated_by: context.userId,
          updated_at: now,
        }, { onConflict: "bonus_key,installment" });
    if (error) throw new Error(error.message);
    await writeAudit(db as never, { actorId: context.userId, actorEmail: email, action: "bonus.installment_state_set", entityType: "bonus_installment", entityId: `${data.bonusKey}#${data.installment}`, applicationId: data.applicationId, newValue: { state: data.state } });
    return { ok: true };
  });

/** Removes a bonus from active payroll when the person is no longer active (reversible, works even without certification date). */
export const setBonusRemoved = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    bonusKey: z.string().regex(/^[hre]-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
    applicationId: z.string().uuid(),
    removed: z.boolean(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email } = await requireBonusStaff(context.userId);
    const id = data.bonusKey.slice(2);
    if (data.bonusKey.startsWith("r-")) {
      const { data: ref } = await db.from("referrals").select("id").eq("id", id).maybeSingle();
      if (!ref) throw new Error("No se encontró el bono de referido.");
    } else if (id !== data.applicationId) throw new Error("El bono no corresponde a este candidato.");
    const { error } = data.removed
      ? await db.from("bonus_removals").upsert({
          bonus_key: data.bonusKey,
          application_id: data.applicationId,
          reason: "inactive",
          removed_by: context.userId,
          removed_at: new Date().toISOString(),
        }, { onConflict: "bonus_key" })
      : await db.from("bonus_removals").delete().eq("bonus_key", data.bonusKey);
    if (error) throw new Error(error.message);
    await writeAudit(db as never, { actorId: context.userId, actorEmail: email, action: "bonus.removed_set", entityType: "bonus_removal", entityId: data.bonusKey, applicationId: data.applicationId, newValue: { removed: data.removed } });
    return { ok: true };
  });
