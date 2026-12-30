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
import { CONFIRM_COUNTRY_MESSAGE, matchCatalogCountry, requiredOnboardingDocs, type OnboardingDoc, type OnboardingScope } from "./onboarding-docs";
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

/** Reads the hired person from saved records only; nothing from the browser. */
async function loadSubject(db: Db, scope: OnboardingScope, subjectId: string) {
  if (scope === "coach") {
    const { data } = await db
      .from("applications")
      .select("full_name, email, phone, phone_e164, country, country_code, archived_at, manager_evaluations(final_decision), training_roster(branch, wave_start)")
      .eq("id", subjectId)
      .maybeSingle();
    if (!data) return null;
    const roster = (Array.isArray(data.training_roster) ? data.training_roster[0] : data.training_roster) ?? null;
    return {
      eligible: coachOnboardingEligible(data.manager_evaluations ?? []) && !data.archived_at,
      countryCode: data.country_code,
      archivedAt: data.archived_at,
      country: data.country_code || data.country,
      subject: {
        fullName: data.full_name,
        email: data.email,
        phone: data.phone_e164 || data.phone,
        position: "Coach",
        branch: roster?.branch ?? null,
        startDate: roster?.wave_start ?? null,
      } satisfies OnboardingSubject,
    };
  }
  const { data } = await db.from("admon_candidates").select("*").eq("id", subjectId).maybeSingle();
  if (!data) return null;
  return {
    eligible: admonOnboardingEligible(data) && admonOnboardingStillActive(data.training_status),
    countryCode: null,
    archivedAt: null,
    country: data.country,
    subject: {
      fullName: data.full_name,
      email: data.email,
      phone: data.phone,
      position: data.position,
      branch: data.branch,
      startDate: null,
    } satisfies OnboardingSubject,
  };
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
  await db.from("onboarding_files").update(patch).eq("id", row.id);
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
  if (input.scope === "coach" && input.mode === "manual" && !coachOnboardingSubjectAllowed({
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
export async function copyOnboardingLinkForStaff(input: Omit<OnboardingRequest, "mode">): Promise<{ url: string; expiresAt: string }> {
  const db = await admin();
  const prepared = await prepareOnboardingRequest(db, { ...input, mode: "manual" }, false);
  if (!prepared.ok) throw new Error(prepared.detail);
  const reference = onboardingReference(input.scope, input.subjectId.toLowerCase());
  const { data: row, error } = await db.from("onboarding_files").select("*").eq("reference", reference).maybeSingle();
  if (error) throw new Error("No se pudo consultar el ingreso.");
  if (!row || !row.last_synced_at) throw new Error("Primero envía el link de ingreso.");
  if (!onboardingEditable(row.status)) throw new Error("Esta persona ya envió su información; no necesita un link nuevo.");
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
  return { url: onboardingUrl(token), expiresAt };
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

  // Reserve the email before sending so two requests can never both send it.
  const dedupeKey = onboardingEmailDedupeKey(row.id, state.ronda);
  const claim = await db.from("onboarding_emails").insert({ onboarding_id: row.id, dedupe_key: dedupeKey, kind: "link", to_email: synced.email ?? row.email });
  if (claim.error) {
    if (claim.error.code !== "23505") return { ok: false, status: "failed", detail: "No se pudo registrar el correo." };
    const { data: retry } = await db
      .from("onboarding_emails")
      .update({ status: "requesting", detail: "" })
      .eq("dedupe_key", dedupeKey)
      .eq("status", "failed")
      .select("id")
      .maybeSingle();
    if (!retry) {
      const alreadySent: StartOnboardingResult = { ok: true, status: "already_sent", detail: "El link de ingreso ya se había enviado." };
      // A lost or expired link must stay replaceable: staff may resend once no working link is outstanding.
      if (input.mode !== "manual") return alreadySent;
      const [{ data: tokens }, { data: claimed }] = await Promise.all([
        db.from("onboarding_tokens").select("expires_at, revoked_at").eq("onboarding_id", row.id),
        db.from("onboarding_emails").select("created_at").eq("dedupe_key", dedupeKey).maybeSingle(),
      ]);
      if (!claimed || (tokens ?? []).some((item) => onboardingTokenUsable(item))) return alreadySent;
      // Compare-and-swap on the claim time so only one of two simultaneous resends wins.
      const { data: reclaimed } = await db
        .from("onboarding_emails")
        .update({ status: "requesting", detail: "", created_at: new Date().toISOString() })
        .eq("dedupe_key", dedupeKey)
        .eq("created_at", claimed.created_at)
        .select("id")
        .maybeSingle();
      if (!reclaimed) return alreadySent;
    }
  }

  const { token, expiresAt } = await issueOnboardingToken(row.id);
  const url = onboardingUrl(token);
  const message = buildOnboardingEmail({ fullName: loaded.subject.fullName, documents, url, expiresAt });
  const delivery = await sendEmail({ to: loaded.subject.email.trim(), ...message, candidateName: loaded.subject.fullName, result: "onboarding_link" });
  const status = delivery.ok ? delivery.status : "failed";
  await db.from("onboarding_emails").update({ status, detail: delivery.ok ? "" : "No se pudo solicitar el correo." }).eq("dedupe_key", dedupeKey);
  const { writeAudit } = await import("./audit.server");
  await writeAudit(db as never, {
    actorId: input.actorId,
    actorEmail: input.actorEmail ?? null,
    action: "onboarding.link_requested",
    entityType: "onboarding",
    entityId: row.id,
    newValue: { reference, mode: input.mode, ambiente: state.ambiente, email_status: status },
  });
  return delivery.ok
    ? { ok: true, status: "sent", detail: "Link de ingreso solicitado.", share: { url, expiresAt } }
    : { ok: false, status: "failed", detail: "La pre-ficha se creó, pero no se pudo enviar el correo. Intenta de nuevo." };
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
