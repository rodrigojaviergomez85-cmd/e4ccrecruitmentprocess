import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { writeAudit } from "./audit.server";
import { staffTier } from "./roles";
import { bonusInstallments, hiringBonusAmount, referralBonusAmount, slideReferrer } from "./bonuses";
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
  installments: { month: number; amount: number; payOn: string }[]; status: string;
};

/** One row per bonus of every candidate approved for Training; payments appear once the Trainer certifies. */
export const listBonuses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db } = await requireBonusStaff(context.userId);
    const [{ data: apps, error }, { data: refs }] = await Promise.all([
      db.from("applications")
        .select("id, full_name, email, country, recruitment_progress(work_modality), training_roster(status, certification, wave_start, outcome_at, agreed_schedule), interview_evaluations(attempt_number, hiring_bonus, final_result, sections, is_test), manager_evaluations(attempt_number, final_decision, evidence)")
        .eq("status", "Approved for Training").is("archived_at", null).limit(5000),
      db.from("referrals").select("id, application_id, referred_email, bonus_status, referrers(full_name)").limit(5000),
    ]);
    if (error) throw new Error(error.message);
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
      if (hb) rows.push({ ...base, key: `h-${a.id}`, kind: "Hiring bonus", beneficiary: a.full_name, total: hb, installments: bonusInstallments(trainingStatus, certifiedOn, hb), status: "" });
      const refAmount = referralBonusAmount(/online/i.test(modality), r?.agreed_schedule || evidence[TRAINING_KEYS.schedule]);
      const email = a.email.trim().toLowerCase();
      const linked = (refs ?? []).filter((ref) => (ref.application_id ? ref.application_id === a.id : ref.referred_email?.trim().toLowerCase() === email));
      for (const ref of linked) {
        const referrer = (ref.referrers as { full_name?: string } | null)?.full_name ?? "—";
        rows.push({ ...base, key: `r-${ref.id}`, kind: "Referido", beneficiary: referrer, total: refAmount, installments: bonusInstallments(trainingStatus, certifiedOn, refAmount), status: ref.bonus_status });
      }
      // The referrer written on the first interview slide counts when the Referrals module has no record for this candidate.
      const slide = linked.length ? "" : slideReferrer((ev?.sections as Record<string, Record<string, unknown>> | null)?.["candidate"]);
      if (slide) rows.push({ ...base, key: `e-${a.id}`, kind: "Referido", beneficiary: slide, total: refAmount, installments: bonusInstallments(trainingStatus, certifiedOn, refAmount), status: "" });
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
