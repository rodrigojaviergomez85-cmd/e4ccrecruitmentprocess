import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { writeAudit } from "./audit.server";
import {
  REQUISITION_CONTRACT_TYPES,
  REQUISITION_CURRENCIES,
  REQUISITION_LOB_GROUPS,
  REQUISITION_PRIORITIES,
  REQUISITION_REASONS,
  REQUISITION_SHIFTS,
  REQUISITION_STATUSES,
  canManageManagerRequisitions,
  managerRequisitionProblem,
  requisitionCountry,
  requisitionPositionSchema,
  sortManagerRequisitions,
} from "./requisitions";
import { staffTier } from "./roles";

async function ctxFor(userId: string, userDb: { from: typeof import("@/integrations/supabase/client").supabase.from }) {
  const [{ data: roles }, { data: profile }] = await Promise.all([
    userDb.from("user_roles").select("role").eq("user_id", userId),
    userDb.from("staff_profiles").select("active, email").eq("user_id", userId).maybeSingle(),
  ]);
  const tier = staffTier((roles ?? []).map((r) => r.role as string));
  if (!tier.canSignIn) throw new Error("You do not have access.");
  if (profile && profile.active === false) throw new Error("Your account is deactivated.");
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { data: fullProfile, error: profileError } = await db
    .from("staff_profiles")
    .select("active, email, full_name")
    .eq("user_id", userId)
    .maybeSingle();
  if (profileError) throw new Error("Could not verify your access.");
  if (fullProfile?.active === false) throw new Error("Your account is deactivated.");
  return { db, tier, email: fullProfile?.email ?? null };
}

export type ManagerRequisitionRow = {
  id: string;
  area: string;
  position: string | null;
  countryCode: string;
  lobGroup: string;
  branch: string;
  location: string;
  shift: string;
  workSchedule: string;
  salary: number | null;
  currency: string;
  trainingBranch: string;
  trainingSchedule: string;
  contractType: string;
  spots: number;
  priority: string;
  deadline: string | null;
  reason: string;
  comments: string;
  status: string;
  createdBy: string | null;
  createdByName: string;
  createdAt: string;
};

export const listManagerRequisitions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = await ctxFor(context.userId, context.supabase);
    const { data, error } = await ctx.db
      .from("manager_requisitions")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    const ids = [...new Set((data ?? []).map((r) => r.created_by).filter(Boolean))] as string[];
    const { data: staff } = ids.length
      ? await ctx.db.from("staff_profiles").select("user_id, full_name").in("user_id", ids)
      : { data: [] as { user_id: string; full_name: string }[] };
    const names = new Map((staff ?? []).map((p) => [p.user_id, p.full_name]));
    const rows: ManagerRequisitionRow[] = (data ?? []).map((r) => ({
      id: r.id,
      area: r.area,
      position: r.position,
      countryCode: r.country_code,
      lobGroup: r.lob_group,
      branch: r.branch,
      location: r.location,
      shift: r.shift,
      workSchedule: r.work_schedule,
      salary: r.salary === null ? null : Number(r.salary),
      currency: r.currency,
      trainingBranch: r.training_branch,
      trainingSchedule: r.training_schedule,
      contractType: r.contract_type,
      spots: r.spots,
      priority: r.priority,
      deadline: r.deadline,
      reason: r.reason,
      comments: r.comments,
      status: r.status,
      createdBy: r.created_by,
      createdByName: (r.created_by && names.get(r.created_by)) || "",
      createdAt: r.created_at,
    }));
    return { rows: sortManagerRequisitions(rows), canManage: canManageManagerRequisitions(ctx.tier) };
  });

const positionInput = requisitionPositionSchema;

const requisitionInput = z.object({
  position: positionInput,
  lobGroup: z.enum(REQUISITION_LOB_GROUPS),
  countryCode: z.string().max(8),
  branch: z.string().max(200),
  location: z.string().max(300),
  shift: z.enum(REQUISITION_SHIFTS),
  workSchedule: z.string().max(300),
  salary: z.number().min(0).max(1000000).nullable(),
  currency: z.enum(REQUISITION_CURRENCIES),
  trainingBranch: z.string().max(200),
  trainingSchedule: z.string().max(300),
  contractType: z.enum(REQUISITION_CONTRACT_TYPES),
  spots: z.number().int().min(1).max(200),
  priority: z.enum(REQUISITION_PRIORITIES),
  deadline: z.string().max(20).nullable(),
  reason: z.enum(REQUISITION_REASONS),
  comments: z.string().max(4000),
});

export const createManagerRequisition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => requisitionInput.parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await ctxFor(context.userId, context.supabase);
    if (!canManageManagerRequisitions(ctx.tier)) throw new Error("Solo los gerentes pueden agregar requisiciones.");
    const country = requisitionCountry(data.lobGroup, data.countryCode);
    const problem = managerRequisitionProblem({ ...data, countryCode: country });
    if (problem) throw new Error(problem);
    const { error } = await ctx.db.from("manager_requisitions").insert({
      area: "admon",
      position: data.position,
      country_code: country,
      lob_group: data.lobGroup,
      branch: data.branch.trim(),
      location: data.location.trim(),
      shift: data.shift,
      work_schedule: data.workSchedule.trim(),
      salary: data.salary,
      currency: data.currency,
      training_branch: data.trainingBranch.trim(),
      training_schedule: data.trainingSchedule.trim(),
      contract_type: data.contractType,
      spots: data.spots,
      priority: data.priority,
      deadline: data.deadline || null,
      reason: data.reason,
      comments: data.comments.trim(),
      created_by: context.userId,
    });
    if (error) throw new Error(error.message);
    await writeAudit(ctx.db as never, {
      actorId: context.userId,
      actorEmail: ctx.email,
      action: "manager_requisition.created",
      entityType: "manager_requisition",
      entityId: null,
      newValue: { ...data, country_code: country },
    });
    return { ok: true };
  });

export const setManagerRequisitionStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), status: z.enum(REQUISITION_STATUSES) }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await ctxFor(context.userId, context.supabase);
    if (!canManageManagerRequisitions(ctx.tier)) throw new Error("Solo los gerentes pueden cerrar requisiciones.");
    const { error } = await ctx.db
      .from("manager_requisitions")
      .update({ status: data.status })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    await writeAudit(ctx.db as never, {
      actorId: context.userId,
      actorEmail: ctx.email,
      action: `manager_requisition.${data.status.toLowerCase()}`,
      entityType: "manager_requisition",
      entityId: data.id,
      newValue: { status: data.status },
    });
    return { ok: true };
  });

export const deleteManagerRequisition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await ctxFor(context.userId, context.supabase);
    if (!canManageManagerRequisitions(ctx.tier)) throw new Error("Solo los gerentes pueden eliminar requisiciones.");
    const { data: row, error: readError } = await ctx.db
      .from("manager_requisitions")
      .select("id, created_by")
      .eq("id", data.id)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!row) throw new Error("Esa requisición ya no existe.");
    if (row.created_by !== context.userId && !ctx.tier.isAdmin) throw new Error("Solo quien la creó o un administrador pueden eliminarla.");
    const { error } = await ctx.db.from("manager_requisitions").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    await writeAudit(ctx.db as never, {
      actorId: context.userId,
      actorEmail: ctx.email,
      action: "manager_requisition.deleted",
      entityType: "manager_requisition",
      entityId: data.id,
      oldValue: row,
    });
    return { ok: true };
  });

/** Historical requisitions can be classified without recreating them or changing their conditions. */
export const setManagerRequisitionPosition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), position: positionInput }).parse(d))
  .handler(async ({ context, data }) => {
    const ctx = await ctxFor(context.userId, context.supabase);
    if (!canManageManagerRequisitions(ctx.tier)) throw new Error("Solo los gerentes pueden cambiar la posición.");
    const { data: row, error: readError } = await ctx.db.from("manager_requisitions").select("id, position").eq("id", data.id).maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!row) throw new Error("Esa requisición ya no existe.");
    const { error } = await ctx.db.from("manager_requisitions").update({ position: data.position }).eq("id", data.id);
    if (error) throw new Error(error.message);
    await writeAudit(ctx.db as never, { actorId: context.userId, actorEmail: ctx.email, action: "manager_requisition.position_changed", entityType: "manager_requisition", entityId: data.id, oldValue: { position: row.position }, newValue: { position: data.position } });
    return { ok: true };
  });
