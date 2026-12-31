/** Server-only pieces of the Nomi4 onboarding link: settings, tokens, pre-file creation, the public form and temp-file cleanup. */
import type { Database } from "@/integrations/supabase/types";

import {
  parseNomi4Countries,
  parseNomi4EstadoPreficha,
  parseNomi4PersonalCatalogs,
  parseNomi4PrefichaState,
  type Nomi4Ambiente,
  type Nomi4PersonalCatalogs,
  type Nomi4PrefichaState,
} from "./nomi4";
import { callNomi4, callNomi4Multipart, type Nomi4CallResult } from "./nomi4.server";
import {
  ONBOARDING_LINK_UNAVAILABLE,
  admonOnboardingEligible,
  buildOnboardingEmail,
  buildPrefichaRequest,
  coachOnboardingEligible,
  coachOnboardingSubjectAllowed,
  admonOnboardingStillActive,
  mergeOnboardingDocuments,
  onboardingDataEditable,
  onboardingDocEditable,
  onboardingEditable,
  onboardingEmailDedupeKey,
  onboardingReference,
  onboardingSendGate,
  onboardingTokenExpiry,
  onboardingTokenUsable,
  type OnboardingDocState,
  type OnboardingSubject,
} from "./onboarding";
import {
  ONBOARDING_DOC_MAX_BYTES,
  ONBOARDING_FILE_TYPES,
  ONBOARDING_MAX_PHOTOS,
  cleanOnboardingDatos,
  onboardingUploadProblem,
  onboardingTempUploadProblem,
  sniffOnboardingFile,
} from "./onboarding-data";
import { CONFIRM_COUNTRY_MESSAGE, onboardingCountryKey, matchCatalogCountry, requiredOnboardingDocs, type OnboardingDoc, type OnboardingScope } from "./onboarding-docs";
import { ONBOARDING_SYNC_STATES, correctionAllowed, correctionKey, buildCorrectionEmail, readOnboardingSummaryBatches, type OnboardingSummary } from "./onboarding-followup";
import { baseUrl, sendEmail } from "./notify.server";
import { randomToken, sha256Hex } from "./scheduling.server";

export const ONBOARDING_BUCKET = "onboarding-uploads";
const TEMP_MAX_AGE_MS = 24 * 3_600_000;

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export async function readOnboardingAutoSend(): Promise<boolean> {
  const db = await admin();
  const { data } = await db.from("onboarding_settings").select("auto_send").eq("id", true).maybeSingle();
  return data?.auto_send === true;
}

/** The environment Nomi4 itself reports; null when it could not be confirmed. */
export async function currentNomi4Ambiente(): Promise<Nomi4Ambiente | null> {
  const response = await callNomi4("reclutamientoCatalogos", {});
  return (response.ok ? parseNomi4Countries(response.data)?.ambiente : null) ?? null;
}

/** Issues a fresh 32-byte link token; only its hash is stored. Never reuses the /process token. */
export async function issueOnboardingToken(onboardingId: string): Promise<{ token: string; expiresAt: string }> {
  const db = await admin();
  const token = await randomToken();
  const expiresAt = onboardingTokenExpiry();
  const { error } = await db
    .from("onboarding_tokens")
    .insert({ onboarding_id: onboardingId, token_hash: await sha256Hex(token), expires_at: expiresAt });
  if (error) throw new Error("No se pudo crear el enlace de ingreso.");
  return { token, expiresAt };
}

export function onboardingUrl(token: string): string {
  return `${baseUrl()}/ingreso/${token}`;
}

/** Resolves a raw token; unknown, expired and revoked links fail with the same message. */
export async function resolveOnboardingToken(token: string): Promise<{ onboardingId: string; tokenId: string }> {
  const db = await admin();
  const { data } = /^[0-9a-f]{64}$/.test(token)
    ? await db
        .from("onboarding_tokens")
        .select("id, onboarding_id, expires_at, revoked_at")
        .eq("token_hash", await sha256Hex(token))
        .maybeSingle()
    : { data: null };
  if (!onboardingTokenUsable(data)) throw new Error(ONBOARDING_LINK_UNAVAILABLE);
  return { onboardingId: data!.onboarding_id, tokenId: data!.id };
}

/** Removes temporary uploads older than 24 hours. Paths are `<onboardingId>/<file>`. */
export async function cleanupOnboardingUploads(now: number = Date.now()): Promise<number> {
  const db = await admin();
  const bucket = db.storage.from(ONBOARDING_BUCKET);
  const { data: folders } = await bucket.list("", { limit: 200 });
  let removed = 0;
  for (const folder of folders ?? []) {
    const { data: files } = await bucket.list(folder.name, { limit: 200 });
    const stale = (files ?? [])
      .filter((file) => file.created_at && now - new Date(file.created_at).getTime() > TEMP_MAX_AGE_MS)
      .map((file) => `${folder.name}/${file.name}`);
    if (!stale.length) continue;
    const { error } = await bucket.remove(stale);
    if (!error) removed += stale.length;
  }
  return removed;
}

// ---------------------------------------------------------------------------
// Creating the pre-file and sending the link
// ---------------------------------------------------------------------------

type Db = Awaited<ReturnType<typeof admin>>;
type FileRow = Database["public"]["Tables"]["onboarding_files"]["Row"];

export type StartOnboardingResult = {
  ok: boolean;
  status: "sent" | "already_sent" | "skipped" | "blocked" | "failed";
  detail: string;
  /** Only the just-issued link can be shared; stored tokens are hashes and cannot be recovered. */
  share?: { url: string; expiresAt: string };
};

type CoachSource = Pick<Database["public"]["Tables"]["applications"]["Row"], "full_name" | "email" | "phone" | "phone_e164" | "country" | "country_code" | "archived_at"> & {
  manager_evaluations: { final_decision: string | null }[];
  training_roster: { branch: string | null; wave_start: string | null; status: string | null }[] | { branch: string | null; wave_start: string | null; status: string | null } | null;
};
const COACH_SUBJECT_FIELDS = "id, full_name, email, phone, phone_e164, country, country_code, archived_at, manager_evaluations(final_decision), training_roster(branch, wave_start, status)" as const;
function coachSubject(data: CoachSource) {
  const roster = (Array.isArray(data.training_roster) ? data.training_roster[0] : data.training_roster) ?? null;
  const eligible = coachOnboardingEligible(data.manager_evaluations ?? []) && !data.archived_at && !/drop|no show|not certified/i.test(roster?.status ?? "");
  return { eligible, cancellationReason: data.archived_at ? "Archivado en Reclutamiento" : /drop/i.test(roster?.status ?? "") ? "Dropout en Reclutamiento" : /no show/i.test(roster?.status ?? "") ? "No show en Training" : /not certified/i.test(roster?.status ?? "") ? "No certificado en Training" : "Aprobación del Manager retirada",
    countryCode: data.country_code, archivedAt: data.archived_at, country: data.country_code || data.country,
    subject: { fullName: data.full_name, email: data.email, phone: data.phone_e164 || data.phone, position: "Coach", branch: roster?.branch ?? null, startDate: roster?.wave_start ?? null } satisfies OnboardingSubject };
}
function admonSubject(data: Database["public"]["Tables"]["admon_candidates"]["Row"]) {
  return { eligible: admonOnboardingEligible(data) && admonOnboardingStillActive(data.training_status),
    cancellationReason: data.training_status === "dropout" ? "Dropout en Reclutamiento" : data.polygraph_status !== "approved" ? "Polígrafo no aprobado" : "Entrevista reabierta en Reclutamiento",
    countryCode: onboardingCountryKey(data.country), archivedAt: null, country: data.country,
    subject: { fullName: data.full_name, email: data.email, phone: data.phone, position: data.position, branch: data.branch, startDate: null } satisfies OnboardingSubject };
}
type LoadedSubject = ReturnType<typeof coachSubject> | ReturnType<typeof admonSubject>;
/** Failed and missing reads are not evidence that eligibility was withdrawn. */
async function loadSubject(db: Db, scope: OnboardingScope, subjectId: string): Promise<LoadedSubject | null> {
  if (scope === "coach") {
    const { data, error } = await db.from("applications").select(COACH_SUBJECT_FIELDS).eq("id", subjectId).maybeSingle();
    if (error) throw new Error("LECTURA_PERSONA_FALLIDA");
    return data ? coachSubject(data) : null;
  }
  const { data, error } = await db.from("admon_candidates").select("*").eq("id", subjectId).maybeSingle();
  if (error) throw new Error("LECTURA_PERSONA_FALLIDA");
  return data ? admonSubject(data) : null;
}
/** One grouped read per scope, never one person per pre-file during a sweep. */
async function loadSubjectBatch(db: Db, rows: FileRow[]) {
  const loaded = new Map<string, LoadedSubject>();
  for (const scope of ["coach", "admon"] as const) {
    const ids = [...new Set(rows.filter(r => r.scope === scope).map(r => r.subject_id))];
    if (!ids.length) continue;
    try {
      if (scope === "coach") {
        const { data, error } = await db.from("applications").select(COACH_SUBJECT_FIELDS).in("id", ids);
        if (error) continue;
        for (const person of data ?? []) loaded.set(`coach:${person.id}`, coachSubject(person));
      } else {
        const { data, error } = await db.from("admon_candidates").select("*").in("id", ids);
        if (error) continue;
        for (const person of data ?? []) loaded.set(`admon:${person.id}`, admonSubject(person));
      }
    } catch { /* Unknown subjects are never cancellation candidates. */ }
  }
  return loaded;
}
type CancelActor = { actorId: string | null; actorEmail?: string | null };
async function cancelLoadedOnboarding(db: Db, row: FileRow, loaded: LoadedSubject, actor: CancelActor) {
  if (loaded.eligible) return;
  if (row.status === "ficha_creada") return;
  if (!ONBOARDING_SYNC_STATES.some(status => status === row.status)) return;
  // Revoke locally first, even when the remote cancellation fails or times out.
  const { error } = await db.from("onboarding_tokens").update({ revoked_at: new Date().toISOString() }).eq("onboarding_id", row.id).is("revoked_at", null);
  if (error) { await noteError(db, row.id, "REVOCACION_FALLIDA"); return; }
  try {
    const response = await callNomi4("reclutamientoCancelarPreficha", { referencia: row.reference, motivo: loaded.cancellationReason });
    if (!response.ok && response.code === "FICHA_YA_CREADA") {
      const { error: saveError } = await db.from("onboarding_files").update({ status: "ficha_creada", last_error: null, last_synced_at: new Date().toISOString() }).eq("id", row.id);
      if (saveError) throw new Error("SAVE_FAILED");
      return;
    }
    if (!response.ok) { await noteError(db, row.id, response.code); return; }
    const state = parseNomi4PrefichaState(response.data);
    if (!state || state.referencia !== row.reference || !["cancelada", "ficha_creada"].includes(state.estado)) { await noteError(db, row.id, "RESPUESTA_INESPERADA"); return; }
    await syncFile(db, row, state);
    if (state.estado === "cancelada") {
      const { writeAudit } = await import("./audit.server");
      await writeAudit(db as never, { ...actor, action: "onboarding.cancelled", entityType: "onboarding", entityId: row.id, newValue: { reference: row.reference, reason: loaded.cancellationReason, status: state.estado } });
    }
  } catch { await noteError(db, row.id, "CANCELACION_FALLIDA"); }
}
/** Post-save best effort: must never undo or block the primary action or its emails. */
export async function cancelOnboardingIfNeeded(scope: OnboardingScope, id: string, actor: CancelActor) {
  try {
    const db = await admin();
    const loaded = await loadSubject(db, scope, id);
    if (!loaded || loaded.eligible) return;
    const { data: row, error } = await db.from("onboarding_files").select("*").eq("reference", onboardingReference(scope, id)).maybeSingle();
    if (error || !row) return;
    await cancelLoadedOnboarding(db, row, loaded, actor);
  } catch { /* The next sync retries. No personal data in logs. */ }
}

/** Saves the status Nomi4 reports. Only code, name, status and reason of each document are kept. */
async function syncFile(db: Db, row: Pick<FileRow, "id" | "documents" | "submitted_at">, state: Nomi4PrefichaState, extra: Partial<FileRow> = {}) {
  const known = (Array.isArray(row.documents) ? row.documents : []) as unknown as OnboardingDoc[];
  const documents = mergeOnboardingDocuments(known, state.documentos);
  const patch = {
    status: state.estado,
    round: state.ronda,
    documents: documents as never,
    data_status: state.datos.estado,
    data_reason: state.datos.motivo,
    nomi4_employee_id: state.idEmpleado,
    last_synced_at: new Date().toISOString(),
    last_error: null,
    submitted_at: row.submitted_at ?? (state.estado === "en_revision" ? new Date().toISOString() : null),
    ...extra,
  };
  const { error } = await db.from("onboarding_files").update(patch).eq("id", row.id);
  if (error) throw new Error("No se pudo guardar el estado de ingreso.");
  return { ...patch, documents };
}

/** A short code-only note; never a value the person typed. */
async function noteError(db: Db, id: string, code: string) {
  await db.from("onboarding_files").update({ last_error: code.slice(0, 120) }).eq("id", id);
}

type OnboardingRequest = {
  scope: OnboardingScope;
  subjectId: string;
  actorId: string | null;
  actorEmail?: string | null;
  mode: "auto" | "manual";
  actorIsAdmin?: boolean;
  allowedCountries?: readonly string[] | null;
};

/** Shared saved-person, country and environment checks for sending and copying. */
async function prepareOnboardingRequest(db: Db, input: OnboardingRequest, autoSendEnabled: boolean) {
  const loaded = await loadSubject(db, input.scope, input.subjectId);
  if (!loaded?.eligible) return { ok: false as const, status: "blocked" as const, detail: "Esta persona todavía no cumple la regla para recibir el link de ingreso." };
  if (input.mode === "manual" && !coachOnboardingSubjectAllowed({
    countryCode: loaded.countryCode,
    archivedAt: loaded.archivedAt,
    allowedCountries: input.actorIsAdmin === true ? null : (input.allowedCountries ?? []),
  })) return { ok: false as const, status: "blocked" as const, detail: "No tienes acceso al país de esta persona." };
  if (!loaded.subject.email.trim()) return { ok: false as const, status: "blocked" as const, detail: "Falta el correo de la persona." };

  const catalog = await callNomi4("reclutamientoCatalogos", {});
  const countries = catalog.ok ? parseNomi4Countries(catalog.data) : null;
  const gate = onboardingSendGate({
    ambiente: countries?.ambiente ?? null,
    mode: input.mode,
    autoSendEnabled,
    actorIsAdmin: input.actorIsAdmin === true,
    fullName: loaded.subject.fullName,
  });
  if (!gate.ok || !countries) return { ok: false as const, status: "blocked" as const, detail: gate.ok ? "No se pudo confirmar el ambiente de Nóminas." : gate.reason };

  const pais = matchCatalogCountry(loaded.country, countries.paises);
  const documents = requiredOnboardingDocs({ scope: input.scope, country: loaded.country });
  if (!pais || !documents.length) return { ok: false as const, status: "blocked" as const, detail: CONFIRM_COUNTRY_MESSAGE };

  return { ok: true as const, loaded, countries, pais, documents };
}

/** Creates an additional personal link without sending or modifying any email claim. */
export async function copyOnboardingLinkForStaff(input: Omit<OnboardingRequest, "mode">): Promise<{ url: string; expiresAt: string; status: string }> {
  const db = await admin();
  const prepared = await prepareOnboardingRequest(db, { ...input, mode: "manual" }, false);
  if (!prepared.ok) throw new Error(prepared.detail);
  const reference = onboardingReference(input.scope, input.subjectId.toLowerCase());
  const { data: row, error } = await db.from("onboarding_files").select("*").eq("reference", reference).maybeSingle();
  if (error) throw new Error("No se pudo consultar el ingreso.");
  if (!row || !row.last_synced_at) throw new Error("Primero envía el link de ingreso.");
  const fresh = await refreshOnboardingFile(db, row);
  if (!fresh.ok) throw new Error("No se pudo confirmar el estado actual en Nóminas. Intenta de nuevo.");
  if (!onboardingEditable(fresh.state.estado)) throw new Error("Esta persona ya envió su información; no necesita un link nuevo.");
  const { token, expiresAt } = await issueOnboardingToken(row.id);
  const { writeAudit } = await import("./audit.server");
  await writeAudit(db as never, {
    actorId: input.actorId,
    actorEmail: input.actorEmail ?? null,
    action: "onboarding.link_copied",
    entityType: "onboarding",
    entityId: row.id,
    newValue: { reference },
  });
  return { url: onboardingUrl(token), expiresAt, status: fresh.state.estado };
}

/**
 * Creates (or re-reads) the Nomi4 pre-file and emails the personal link once.
 * Never throws for business reasons: callers keep their own decision and emails whatever happens here.
 */
export async function startOnboarding(input: OnboardingRequest): Promise<StartOnboardingResult> {
  const db = await admin();
  const autoSendEnabled = await readOnboardingAutoSend();
  // Automatic sends stop here while the switch is off, before any call to Nomi4.
  if (input.mode === "auto" && !autoSendEnabled) return { ok: false, status: "skipped", detail: "El envío automático está apagado." };

  const prepared = await prepareOnboardingRequest(db, input, autoSendEnabled);
  if (!prepared.ok) return prepared;
  const { loaded, pais, documents } = prepared;

  const reference = onboardingReference(input.scope, input.subjectId.toLowerCase());
  let { data: row } = await db.from("onboarding_files").select("*").eq("reference", reference).maybeSingle();
  if (!row) {
    const created = await db
      .from("onboarding_files")
      .insert({
        reference,
        scope: input.scope,
        subject_id: input.subjectId,
        country: pais.nombre,
        nomi4_country_id: pais.idPais,
        email: loaded.subject.email.trim(),
        documents: documents as never,
        created_by: input.actorId,
      })
      .select("*")
      .maybeSingle();
    row = created.data ?? (await db.from("onboarding_files").select("*").eq("reference", reference).maybeSingle()).data;
    if (!row) return { ok: false, status: "failed", detail: "No se pudo registrar el ingreso." };
  }

  const reactivating = row.status === "cancelada";
  // Safe to repeat: Nomi4 never duplicates a pre-file for the same reference.
  const response = await callNomi4(
    "reclutamientoCrearPreficha",
    buildPrefichaRequest({ scope: input.scope, subjectId: input.subjectId, idPais: pais.idPais, subject: loaded.subject, documents }),
  );
  if (!response.ok) {
    await noteError(db, row.id, response.code);
    // A country change after documents arrived is refused by Nomi4: the saved country stays as it was.
    const detail = response.code === "ESTADO_NO_PERMITE" ? "Nóminas ya recibió información de esta persona: no se puede cambiar el país." : response.message;
    return { ok: false, status: "failed", detail };
  }
  const state = parseNomi4PrefichaState(response.data);
  if (!state || state.referencia !== reference) {
    await noteError(db, row.id, "RESPUESTA_INESPERADA");
    return { ok: false, status: "failed", detail: "Nóminas respondió en un formato no esperado." };
  }
  // Nomi4 may have switched country and document list: keep ours in step with what was just sent.
  const synced = await syncFile(db, { ...row, documents: documents as never }, state, {
    country: pais.nombre,
    nomi4_country_id: pais.idPais,
    email: loaded.subject.email.trim(),
  });
  if (!onboardingEditable(state.estado)) return { ok: true, status: "skipped", detail: "Esta persona ya envió su información; no necesita un link nuevo." };

  if (reactivating) return sendFollowupEmail(db, row, loaded.subject, state, { manual: input.mode === "manual", key: `reactivation:${row.id}:${state.ronda}:${crypto.randomUUID()}`, actor: input, reactivating: true });
  if (state.estado === "correccion") return sendFollowupEmail(db, row, loaded.subject, state, { manual: false, actor: input });
  let key = onboardingEmailDedupeKey(row.id, state.ronda);
  let manual = false;
  const { data: existing } = await db.from("onboarding_emails").select("status").eq("dedupe_key", key).maybeSingle();
  if (existing && existing.status !== "failed" && input.mode === "manual") {
    const { data: tokens } = await db.from("onboarding_tokens").select("expires_at, revoked_at").eq("onboarding_id", row.id);
    if ((tokens ?? []).some(item => onboardingTokenUsable(item))) return { ok: true, status: "already_sent", detail: "El link de ingreso ya se había enviado." };
    key = `link:${row.id}:${state.ronda}:resend:${crypto.randomUUID()}`;
    manual = true;
  }
  return sendFollowupEmail(db, row, loaded.subject, state, { manual, key, actor: input });
}

/** Automatic path used right after a hiring decision: logs and swallows every failure. */
export async function autoStartOnboarding(scope: OnboardingScope, subjectId: string, actorId: string, actorEmail: string | null) {
  try {
    const result = await startOnboarding({ scope, subjectId, actorId, actorEmail, mode: "auto" });
    if (!result.ok && result.status !== "skipped") console.error("onboarding_auto_start", { scope, status: result.status });
  } catch (error) {
    console.error("onboarding_auto_start_failed", { scope, message: error instanceof Error ? error.name : "error" });
  }
}

// ---------------------------------------------------------------------------
// Public page /ingreso/$token
// ---------------------------------------------------------------------------

export type OnboardingForm =
  | { available: false }
  | { available: true; ready: false; message: string }
  | {
      available: true;
      ready: true;
      scope: OnboardingScope;
      country: string;
      status: string;
      dataStatus: string;
      dataReason: string;
      documents: OnboardingDocState[];
      catalogs: Nomi4PersonalCatalogs;
      /** The person's own values straight from Nomi4 (sensitive ones masked). Never stored here. */
      valores: Record<string, string | number | null>;
      yaGuardados: string[];
    };

async function sessionRow(token: string) {
  const { onboardingId } = await resolveOnboardingToken(token);
  const db = await admin();
  const { data: row } = await db.from("onboarding_files").select("*").eq("id", onboardingId).maybeSingle();
  if (!row) throw new Error(ONBOARDING_LINK_UNAVAILABLE);
  return { db, row };
}

const TRY_LATER = "No pudimos conectar con Nóminas en este momento. Intenta de nuevo en unos minutos.";

export async function loadOnboardingForm(token: string): Promise<OnboardingForm> {
  let session: Awaited<ReturnType<typeof sessionRow>>;
  try {
    session = await sessionRow(token);
  } catch {
    return { available: false };
  }
  const { db, row } = session;
  if (row.nomi4_country_id === null) return { available: true, ready: false, message: TRY_LATER };
  const [catalogResponse, stateResponse] = await Promise.all([
    callNomi4("reclutamientoCatalogosPersonales", { idPais: row.nomi4_country_id }),
    callNomi4("reclutamientoEstadoPrefichas", { referencias: [row.reference], incluirDatos: true }),
  ]);
  const catalogs = catalogResponse.ok ? parseNomi4PersonalCatalogs(catalogResponse.data) : null;
  const state = stateResponse.ok ? parseNomi4EstadoPreficha(stateResponse.data, row.reference) : null;
  if (!catalogs || !state || state === "not_found") {
    await noteError(db, row.id, state === "not_found" ? "PREFICHA_NO_EXISTE" : !stateResponse.ok ? stateResponse.code : !catalogResponse.ok ? catalogResponse.code : "RESPUESTA_INESPERADA");
    return { available: true, ready: false, message: TRY_LATER };
  }
  const synced = await syncFile(db, row, state);
  return {
    available: true,
    ready: true,
    scope: row.scope === "admon" ? "admon" : "coach",
    country: row.country,
    status: synced.status,
    dataStatus: synced.data_status,
    dataReason: synced.data_reason,
    documents: synced.documents,
    catalogs,
    valores: state.valores,
    yaGuardados: state.yaGuardados,
  };
}

export type OnboardingSaveResult =
  | { ok: true; status: string; dataStatus: string; dataReason: string; documents: OnboardingDocState[] }
  | { ok: false; available: boolean; code: string; message: string; campos: string[]; documentos: string[] };

const unavailable = (): OnboardingSaveResult => ({ ok: false, available: false, code: "ENLACE", message: ONBOARDING_LINK_UNAVAILABLE, campos: [], documentos: [] });

async function failed(db: Db, id: string, response: Extract<Nomi4CallResult, { ok: false }>): Promise<OnboardingSaveResult> {
  if (response.code !== "DATOS_INCOMPLETOS") await noteError(db, id, response.code);
  return {
    ok: false,
    available: true,
    code: response.code,
    message: response.message,
    campos: response.campos ?? [],
    documentos: response.documentos ?? [],
  };
}

async function succeeded(db: Db, row: FileRow, data: unknown): Promise<OnboardingSaveResult> {
  const state = parseNomi4PrefichaState(data);
  if (!state) {
    await noteError(db, row.id, "RESPUESTA_INESPERADA");
    return { ok: false, available: true, code: "RESPUESTA_INESPERADA", message: TRY_LATER, campos: [], documentos: [] };
  }
  const synced = await syncFile(db, row, state);
  return { ok: true, status: synced.status, dataStatus: synced.data_status, dataReason: synced.data_reason, documents: synced.documents };
}

/** Saves one step (`enviar:false`) or the final send (`enviar:true`). Values pass through; nothing is stored here. */
export async function saveOnboardingForm(token: string, values: Record<string, unknown>, enviar: boolean): Promise<OnboardingSaveResult> {
  let session: Awaited<ReturnType<typeof sessionRow>>;
  try {
    session = await sessionRow(token);
  } catch {
    return unavailable();
  }
  const { db, row } = session;
  // Country flags are enforced by Nomi4 itself; here only the shared format rules run.
  const { datos, errors } = cleanOnboardingDatos(values, { pideMunicipio: true, aceptaPaypal: true });
  const invalid = Object.keys(errors);
  if (invalid.length)
    return { ok: false, available: true, code: "DATOS_INCOMPLETOS", message: "Hay valores que no son válidos. Revisa lo marcado.", campos: invalid, documentos: [] };
  // While correcting, data can only change when Nomi4 rejected it; otherwise only documents are resent.
  const body = onboardingDataEditable(row.status, row.data_status) ? datos : {};
  if (!enviar && !Object.keys(body).length)
    return { ok: true, status: row.status, dataStatus: row.data_status, dataReason: row.data_reason, documents: row.documents as unknown as OnboardingDocState[] };
  const response = await callNomi4("reclutamientoGuardarDatos", { referencia: row.reference, enviar, datos: body });
  return response.ok ? succeeded(db, row, response.data) : failed(db, row.id, response);
}

const uploadPath = (onboardingId: string, code: string, ext: string) => `${onboardingId}/${code}__${crypto.randomUUID()}.${ext}`;
const UPLOAD_PATH = /^[0-9a-f-]{36}\/[a-z_]{2,40}__[0-9a-f-]{36}\.(pdf|jpg|png)$/;

function editableDoc(row: FileRow, code: string) {
  const doc = (row.documents as unknown as OnboardingDocState[]).find((item) => item.code === code);
  return doc && onboardingDocEditable(row.status, doc.status) ? doc : null;
}

/** One-time upload targets; the server decides every path, inside this person's folder. */
export async function requestOnboardingUpload(token: string, code: string, files: { type: string; size: number }[]) {
  const { db, row } = await sessionRow(token);
  if (!editableDoc(row, code)) throw new Error("Este documento ya no se puede cambiar.");
  const problem = onboardingUploadProblem(files);
  if (problem) throw new Error(problem);
  const bucket = db.storage.from(ONBOARDING_BUCKET);
  const { data: pending, error: listError } = await bucket.list(row.id, { limit: 30 });
  if (listError || !pending) throw new Error("No pudimos revisar las subidas pendientes. Intenta de nuevo.");
  const limitProblem = onboardingTempUploadProblem(pending.length, files.length);
  if (limitProblem) throw new Error(limitProblem);
  const targets: { path: string; token: string }[] = [];
  for (const file of files) {
    const path = uploadPath(row.id, code, ONBOARDING_FILE_TYPES[file.type] ?? "pdf");
    const { data, error } = await bucket.createSignedUploadUrl(path);
    if (error || !data) throw new Error("No se pudo preparar la subida. Intenta de nuevo.");
    targets.push({ path, token: data.token });
  }
  return targets;
}

/** Checks the real files, joins photos into one PDF, sends it to Nomi4 and always deletes the temporary copies. */
export async function submitOnboardingDocument(token: string, code: string, paths: string[]): Promise<OnboardingSaveResult> {
  let session: Awaited<ReturnType<typeof sessionRow>>;
  try {
    session = await sessionRow(token);
  } catch {
    return unavailable();
  }
  const { db, row } = session;
  const reject = (message: string): OnboardingSaveResult => ({ ok: false, available: true, code: "ARCHIVO", message, campos: [], documentos: [code] });
  const mine = paths.filter((path) => UPLOAD_PATH.test(path) && path.startsWith(`${row.id}/${code}__`));
  const bucket = db.storage.from(ONBOARDING_BUCKET);
  try {
    if (!editableDoc(row, code)) return reject("Este documento ya no se puede cambiar.");
    if (!mine.length || mine.length !== paths.length || mine.length > ONBOARDING_MAX_PHOTOS) return reject("Archivo no válido. Súbelo de nuevo.");
    // Capture only older copies now; do not delete a new parallel upload created while Nomi4 responds.
    const { data: olderFiles, error: olderError } = await bucket.list(row.id, { limit: 100, search: `${code}__` });
    if (olderError || !olderFiles) return reject("No pudimos revisar las subidas pendientes. Intenta de nuevo.");
    const olderPaths = olderFiles.filter((item) => item.name.startsWith(`${code}__`)).map((item) => `${row.id}/${item.name}`);
    const parts: { kind: "pdf" | "jpg" | "png"; bytes: Uint8Array }[] = [];
    let total = 0;
    for (const path of mine) {
      const { data } = await bucket.download(path);
      if (!data) return reject("El archivo no terminó de subir. Intenta de nuevo.");
      const bytes = new Uint8Array(await data.arrayBuffer());
      total += bytes.byteLength;
      const kind = sniffOnboardingFile(bytes);
      if (!kind) return reject("Usa un PDF o fotos JPG o PNG.");
      if (total > ONBOARDING_DOC_MAX_BYTES) return reject("El documento pesa más de 10 MB. Usa fotos más livianas o un PDF más pequeño.");
      parts.push({ kind, bytes });
    }
    const pdfs = parts.filter((part) => part.kind === "pdf");
    if (pdfs.length > 1 || (pdfs.length === 1 && parts.length > 1)) return reject("Sube un solo PDF, o hasta 4 fotos.");
    let file = pdfs[0]?.bytes;
    if (!file) {
      const { PDFDocument } = await import("pdf-lib");
      const pdf = await PDFDocument.create();
      for (const part of parts) {
        const image = part.kind === "jpg" ? await pdf.embedJpg(part.bytes) : await pdf.embedPng(part.bytes);
        pdf.addPage([image.width, image.height]).drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
      }
      file = await pdf.save();
    }
    if (file.byteLength > ONBOARDING_DOC_MAX_BYTES) return reject("El documento pesa más de 10 MB. Usa fotos más livianas o un PDF más pequeño.");
    const form = new FormData();
    form.set("referencia", row.reference);
    form.set("codigo", code);
    form.set("archivo", new Blob([file as BlobPart], { type: "application/pdf" }), `${code}.pdf`);
    const response = await callNomi4Multipart("reclutamientoSubirDocumento", form);
    if (!response.ok) return await failed(db, row.id, response);
    const result = await succeeded(db, row, response.data);
    if (result.ok && olderPaths.length) await bucket.remove(olderPaths);
    return result;
  } catch {
    return reject("No pudimos procesar el archivo. Intenta con otro.");
  } finally {
    if (mine.length) await bucket.remove(mine);
  }
}

/** Refresh without fetching or storing personal values. Failures never replace the known status. */
async function refreshOnboardingFile(db: Db, row: FileRow) {
  try {
    const response = await callNomi4('reclutamientoEstadoPrefichas', { referencias: [row.reference], incluirDatos: false });
    const state = response.ok ? parseNomi4EstadoPreficha(response.data, row.reference) : null;
    if (!state || state === 'not_found') {
      await noteError(db, row.id, state === 'not_found' ? 'PREFICHA_NO_EXISTE' : !response.ok ? response.code : 'RESPUESTA_INESPERADA');
      return { ok: false as const };
    }
    const synced = await syncFile(db, row, state);
    return { ok: true as const, state, row: { ...row, ...synced } as FileRow };
  } catch {
    await noteError(db, row.id, 'SINCRONIZACION_FALLIDA');
    return { ok: false as const };
  }
}

async function sendFollowupEmail(db: Db, row: FileRow, subject: OnboardingSubject, state: Nomi4PrefichaState, options: { manual: boolean; key?: string; actor?: OnboardingRequest; reactivating?: boolean }): Promise<StartOnboardingResult> {
  if (!onboardingEditable(state.estado)) return { ok: false, status: 'blocked', detail: 'Esta persona ya envió su información; no necesita un link nuevo.' };
  // Confirmed by the state endpoint, not by configuration or an auto-send flag.
  if (!correctionAllowed(state.ambiente, subject.fullName, true)) return { ok: false, status: 'blocked', detail: 'En ambiente de pruebas solo se envía a personas con «TEST PHASE» en el nombre.' };
  const correction = state.estado === 'correccion';
  let key = options.key ?? (options.manual ? `${correction ? 'correction' : 'link'}:${row.id}:${state.ronda}:resend:${crypto.randomUUID()}` : correctionKey(row.id, state.ronda));
  if (correction && options.manual && !options.reactivating) {
    const canonical = correctionKey(row.id, state.ronda);
    const { data: prior } = await db.from('onboarding_emails').select('status, attempts').eq('dedupe_key', canonical).maybeSingle();
    if (prior?.status === 'requesting') return { ok: true, status: 'already_sent', detail: 'Ya hay una solicitud de corrección en proceso. Espera antes de reenviar.' };
    if (!prior || (prior.status === 'failed' && prior.attempts < 3)) key = canonical;
  }
  const { data: claim, error } = await db.rpc('claim_onboarding_email', { p_id: row.id, p_key: key, p_kind: correction ? 'correction' : 'link', p_to: subject.email.trim(), p_manual: options.manual });
  if (error) return { ok: false, status: 'blocked', detail: error.message.includes('onboarding_resend_cooldown') ? 'Espera al menos 2 minutos entre envíos.' : 'No se pudo reservar el correo de ingreso.' };
  if (!claim) return { ok: true, status: 'already_sent', detail: 'Ya existe una solicitud de este correo; no se enviará otra.' };
  let share: { url: string; expiresAt: string } | undefined;
  let accepted = false;
  try {
    const issued = await issueOnboardingToken(row.id);
    share = { url: onboardingUrl(issued.token), expiresAt: issued.expiresAt };
    const docs = mergeOnboardingDocuments(row.documents as unknown as OnboardingDoc[], state.documentos);
    const message = correction ? buildCorrectionEmail({ fullName: subject.fullName, ...share, documents: docs, dataStatus: state.datos.estado, dataReason: state.datos.motivo }) : buildOnboardingEmail({ fullName: subject.fullName, documents: docs, ...share });
    const delivery = await sendEmail({ to: subject.email.trim(), ...message, candidateName: subject.fullName, result: correction ? 'onboarding_correction' : 'onboarding_link' });
    accepted = delivery.ok;
    const { error: saveError } = await db.from('onboarding_emails').update({ status: accepted ? 'accepted' : 'failed', detail: accepted ? 'Recibido por Make' : 'No se pudo solicitar el correo.', locked_until: null }).eq('id', claim);
    if (saveError) return { ok: false, status: 'failed', detail: 'Solicitud realizada; no se pudo confirmar su registro. Revisa el estado antes de reintentar.' };
  } catch {
    await db.from('onboarding_emails').update({ status: 'failed', detail: 'No se pudo solicitar el correo.', locked_until: null }).eq('id', claim);
  }
  const { writeAudit } = await import('./audit.server');
  await writeAudit(db as never, { actorId: options.actor?.actorId ?? null, actorEmail: options.actor?.actorEmail ?? null, action: options.manual ? 'onboarding.link_resent' : correction ? 'onboarding.correction_requested' : 'onboarding.link_requested', entityType: 'onboarding', entityId: row.id, newValue: { reference: row.reference, round: state.ronda, email_status: accepted ? 'accepted' : 'failed' } });
  return accepted && share ? { ok: true, status: 'sent', detail: 'Recibido por Make; entrega no confirmada.', share } : { ok: false, status: 'failed', detail: 'No se pudo solicitar el correo. Puedes reintentar.' };
}

/** Bounded sweep; the oldest updated rows are processed first so every active pre-file gets a turn. */
export async function syncOnboarding(subject?: { scope: OnboardingScope; id: string }, sendCorrections = true) {
  const db = await admin();
  let query = db.from('onboarding_files').select('*').in('status', [...ONBOARDING_SYNC_STATES]).not('last_synced_at', 'is', null).order('updated_at').order('id').limit(100);
  if (subject) query = query.eq('scope', subject.scope).eq('subject_id', subject.id);
  const { data: rows, error } = await query;
  if (error) throw new Error('No se pudo consultar el seguimiento de ingreso.');
  if (!rows?.length) return { updated: 0, failed: 0 };
  const subjects = await loadSubjectBatch(db, rows);
  const cancellations = rows.filter(row => subjects.get(row.reference)?.eligible === false);
  if (cancellations.length > 10) {
    for (const row of cancellations) await noteError(db, row.id, 'CANCELACION_FRENO_MAS_DE_10');
    const { writeAudit } = await import('./audit.server');
    await writeAudit(db as never, { actorId: null, action: 'onboarding.cancellation_safety_stop', entityType: 'onboarding', newValue: { count: cancellations.length, error: 'CANCELACION_FRENO_MAS_DE_10' } });
    // Do not refresh over the diagnostic or send correction emails to these subjects.
  }
  const skipped = new Set(cancellations.map(row => row.id));
  if (cancellations.length <= 10) for (const row of cancellations) await cancelLoadedOnboarding(db, row, subjects.get(row.reference)!, { actorId: null });
  const activeRows = rows.filter(row => !skipped.has(row.id));
  if (!activeRows.length) return { updated: 0, failed: cancellations.length > 10 ? cancellations.length : 0 };
  let updated = 0; let failed = 0; let correctionRequests = 0;
  let response: Nomi4CallResult;
  try { response = await callNomi4('reclutamientoEstadoPrefichas', { referencias: activeRows.map(r => r.reference), incluirDatos: false }); }
  catch { response = { ok: false, code: 'SIN_CONEXION', message: 'No se pudo conectar.', httpStatus: null }; }
  for (const row of activeRows) {
    const state = response.ok ? parseNomi4EstadoPreficha(response.data, row.reference) : null;
    if (!state || state === 'not_found') {
      await noteError(db, row.id, state === 'not_found' ? 'PREFICHA_NO_EXISTE' : !response.ok ? response.code : 'RESPUESTA_INESPERADA');
      failed++; continue;
    }
    try {
      await syncFile(db, row, state); updated++;
      if (sendCorrections && state.estado === 'correccion' && correctionRequests < 10) {
        const loaded = subjects.get(row.reference);
        if (loaded?.eligible && loaded.subject.email.trim() && correctionAllowed(state.ambiente, loaded.subject.fullName, true)) { correctionRequests++; await sendFollowupEmail(db, row, loaded.subject, state, { manual: false }); }
      }
    } catch { await noteError(db, row.id, 'SINCRONIZACION_FALLIDA'); failed++; }
  }
  return { updated, failed };
}

export async function resendOnboardingForStaff(input: Omit<OnboardingRequest, 'mode'>) {
  const db = await admin();
  const prepared = await prepareOnboardingRequest(db, { ...input, mode: 'manual' }, false);
  if (!prepared.ok) return prepared;
  const { data: row } = await db.from('onboarding_files').select('*').eq('reference', onboardingReference(input.scope, input.subjectId)).maybeSingle();
  if (!row || !row.last_synced_at) return { ok: false, status: 'blocked' as const, detail: 'Primero envía el link de ingreso.' };
  const refreshed = await refreshOnboardingFile(db, row);
  if (!refreshed.ok) return { ok: false, status: 'failed' as const, detail: 'No se pudo confirmar el estado actual en Nóminas.' };
  return sendFollowupEmail(db, refreshed.row, prepared.loaded.subject, refreshed.state, { manual: true, actor: { ...input, mode: 'manual' } });
}

function summary(row: FileRow): OnboardingSummary {
  return { id: row.id, status: row.status, round: row.round, documents: row.documents as unknown as OnboardingDocState[], dataStatus: row.data_status, dataReason: row.data_reason, lastSyncedAt: row.last_synced_at, lastError: row.last_error, lastEmailAt: row.last_email_requested_at };
}
/** Called only with visible IDs; bounded, optional reads never take down Training. */
export async function onboardingSummaries(scope: OnboardingScope, ids: string[]): Promise<Record<string, OnboardingSummary>> {
  if (!ids.length) return {};
  return readOnboardingSummaryBatches(ids, async batch => {
    const db = await admin();
    const { data, error } = await db.from('onboarding_files').select('*').eq('scope', scope).in('subject_id', batch);
    if (error) throw new Error('No se pudo cargar el estado de ingreso.');
    return Object.fromEntries((data ?? []).map(row => [row.subject_id, summary(row)]));
  });
}
/** Checks country before disclosing even document names/reasons; never returns values or file URLs. */
export async function onboardingStaffDetail(input: Omit<OnboardingRequest, 'mode'>, refresh: boolean) {
  const db = await admin();
  const loaded = await loadSubject(db, input.scope, input.subjectId);
  if (!loaded || (!coachOnboardingSubjectAllowed({ countryCode: loaded.countryCode, archivedAt: loaded.archivedAt, allowedCountries: input.actorIsAdmin ? null : (input.allowedCountries ?? []) }))) throw new Error('No tienes acceso a esta persona.');
  if (refresh) {
    if (!loaded.eligible) throw new Error('Esta persona no está activa para ingreso.');
    await syncOnboarding({ scope: input.scope, id: input.subjectId });
  }
  const states = await onboardingSummaries(input.scope, [input.subjectId]);
  const current = states[input.subjectId] ?? null;
  if (current?.status === 'unavailable') throw new Error('No se pudo cargar el estado de ingreso.');
  const { data: emails, error } = current ? await db.from('onboarding_emails').select('kind, status, detail, created_at').eq('onboarding_id', current.id).order('created_at', { ascending: false }).limit(1) : { data: [], error: null };
  if (error) throw new Error('No se pudo cargar el resultado del correo.');
  return { summary: current, lastEmail: emails?.[0] ?? null, eligible: loaded.eligible };
}
