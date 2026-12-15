import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { writeAudit } from "./audit.server";
import { canSeeAdmonCandidate, type AdmonStage } from "./admon";
import { requireAdmonStaff } from "./admon.functions";
import { CV_BUCKET, CV_MAX_BYTES, CV_TYPES, canAttachAdmonCv, cvFileProblem, type AdmonCvFile } from "./admon-cv";

const mime = z.string().refine((v) => Boolean(CV_TYPES[v]), "Usa una foto o un PDF.");
const cvPath = z.string().min(40).max(120).regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.[a-z]{3,4}$/);
const ownerCols = "stage, screening_by, operations_interviewer, technical_interviewer, polygraph_status, cv_files";
type Row = { stage: AdmonStage; screening_by: string | null; operations_interviewer: string | null; technical_interviewer: string | null; polygraph_status: string | null; cv_files: unknown };
const filesOf = (row: Row) => (Array.isArray(row.cv_files) ? (row.cv_files as AdmonCvFile[]) : []);

async function load(userId: string, authDb: Parameters<typeof requireAdmonStaff>[1], id: string, write: boolean) {
  const ctx = await requireAdmonStaff(userId, authDb);
  const { data, error } = await ctx.db.from("admon_candidates").select(ownerCols).eq("id", id).maybeSingle();
  const row = data as Row | null;
  if (error || !row || !canSeeAdmonCandidate(ctx.access, userId, row)) throw new Error("Candidato no encontrado.");
  if (write && !canAttachAdmonCv(ctx.access, row.stage)) throw new Error("Solo puedes adjuntar el CV durante el screening.");
  return { ...ctx, row, files: filesOf(row) };
}

/** Step 1: a one-time upload target inside the candidate's private folder. */
export const requestAdmonCvUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), type: mime, size: z.number().int().positive().max(CV_MAX_BYTES) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, files } = await load(context.userId, context.supabase, data.id, true);
    const problem = cvFileProblem(data, files.length);
    if (problem) throw new Error(problem);
    const path = `${data.id}/${crypto.randomUUID()}.${CV_TYPES[data.type]}`;
    const { data: signed, error } = await db.storage.from(CV_BUCKET).createSignedUploadUrl(path);
    if (error) throw new Error("No se pudo preparar la subida.");
    return { path, token: signed.token };
  });

/** Step 2: records the uploaded file on the candidate once it is really in storage. */
export const attachAdmonCv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), path: cvPath, name: z.string().trim().min(1).max(200), type: mime }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, files } = await load(context.userId, context.supabase, data.id, true);
    if (!data.path.startsWith(`${data.id}/`)) throw new Error("Archivo inválido.");
    if (files.some((f) => f.path === data.path)) return { ok: true };
    const fileName = data.path.slice(data.id.length + 1);
    const { data: found } = await db.storage.from(CV_BUCKET).list(data.id, { search: fileName, limit: 1 });
    const stored = found?.find((f) => f.name === fileName);
    if (!stored) throw new Error("El archivo no terminó de subir. Intenta de nuevo.");
    const size = Number((stored.metadata as { size?: number } | null)?.size ?? 0);
    const problem = cvFileProblem({ type: data.type, size: size || 1 }, files.length);
    if (problem) { await db.storage.from(CV_BUCKET).remove([data.path]); throw new Error(problem); }
    const next: AdmonCvFile[] = [...files, { path: data.path, name: data.name, type: data.type, size, by: context.userId, at: new Date().toISOString() }];
    const { error } = await db.from("admon_candidates").update({ cv_files: next } as never).eq("id", data.id);
    if (error) throw new Error(error.message);
    await writeAudit(db, { actorId: context.userId, actorEmail: email, action: "admon.cv.attach", entityType: "admon_candidate", entityId: data.id, newValue: { name: data.name } });
    return { ok: true };
  });

export const removeAdmonCv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), path: cvPath }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, files } = await load(context.userId, context.supabase, data.id, true);
    const file = files.find((f) => f.path === data.path);
    if (!file) return { ok: true };
    const { error } = await db.from("admon_candidates").update({ cv_files: files.filter((f) => f.path !== data.path) } as never).eq("id", data.id);
    if (error) throw new Error(error.message);
    await db.storage.from(CV_BUCKET).remove([data.path]);
    await writeAudit(db, { actorId: context.userId, actorEmail: email, action: "admon.cv.remove", entityType: "admon_candidate", entityId: data.id, oldValue: { name: file.name } });
    return { ok: true };
  });

/** Short-lived link to open one attached file; only for people who can see the candidate. */
export const getAdmonCvLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), path: cvPath }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, files } = await load(context.userId, context.supabase, data.id, false);
    if (!files.some((f) => f.path === data.path)) throw new Error("Archivo no encontrado.");
    const { data: signed, error } = await db.storage.from(CV_BUCKET).createSignedUrl(data.path, 600);
    if (error || !signed) throw new Error("No se pudo abrir el archivo.");
    return { url: signed.signedUrl };
  });
