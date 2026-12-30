/** Pure rules for the Nomi4 onboarding link: when it is created, who may send it, token validity and the email. */
import { approvedForAdmonTraining } from "./admon-training";
import type { Nomi4Ambiente } from "./nomi4";
import type { OnboardingDoc, OnboardingScope } from "./onboarding-docs";

export const ONBOARDING_TOKEN_DAYS = 14;
export const ONBOARDING_LINK_UNAVAILABLE = "Este enlace ya no está disponible. Escríbenos para enviarte uno nuevo.";
export const ONBOARDING_TEST_MARK = "TEST PHASE";

export function onboardingReference(scope: OnboardingScope, subjectId: string): string {
  return `${scope}:${subjectId}`;
}

/** Coaches: only a real Manager decision counts; a hand-edited status does not. */
export function coachOnboardingEligible(evaluations: { final_decision: string | null }[]): boolean {
  return evaluations.some((evaluation) => evaluation.final_decision === "Approved for Training");
}

/** Manual Coaches access matches Training's country-code scope; archived people never qualify. */
export function coachOnboardingSubjectAllowed(input: { countryCode: string | null; archivedAt: string | null; allowedCountries: readonly string[] | null }): boolean {
  return !input.archivedAt && (input.allowedCountries === null || (input.countryCode !== null && input.allowedCountries.includes(input.countryCode)));
}

export function admonOnboardingStillActive(trainingStatus: string | null): boolean {
  return trainingStatus !== "dropout";
}

/** ADMON: three approved interviews and an approved polygraph. */
export function admonOnboardingEligible(candidate: Parameters<typeof approvedForAdmonTraining>[0]): boolean {
  return approvedForAdmonTraining(candidate) && candidate.polygraph_status === "approved";
}

/** A missing, expired or revoked token gets one same answer. */
export function onboardingTokenUsable(
  token: { expires_at: string; revoked_at: string | null } | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!token || token.revoked_at) return false;
  const expires = new Date(token.expires_at).getTime();
  return Number.isFinite(expires) && expires > now;
}

export function onboardingTokenExpiry(now: number = Date.now()): string {
  return new Date(now + ONBOARDING_TOKEN_DAYS * 86_400_000).toISOString();
}

/** Automatic sending may only be switched on against production. */
export function canEnableAutoSend(ambiente: Nomi4Ambiente | null): boolean {
  return ambiente === "PROD";
}

export type OnboardingSendGate = { ok: true } | { ok: false; reason: string };

/**
 * Server gate before any pre-file is created. Outside PROD only an Admin may send, and only to a
 * person whose name carries TEST PHASE, so no real data reaches a test environment.
 */
export function onboardingSendGate(input: {
  ambiente: Nomi4Ambiente | null;
  mode: "auto" | "manual";
  autoSendEnabled: boolean;
  actorIsAdmin: boolean;
  fullName: string;
}): OnboardingSendGate {
  if (!input.ambiente) return { ok: false, reason: "No se pudo confirmar el ambiente de Nóminas." };
  if (input.mode === "auto") {
    if (!input.autoSendEnabled) return { ok: false, reason: "El envío automático está apagado." };
    if (input.ambiente !== "PROD") return { ok: false, reason: "El envío automático solo funciona en Producción." };
    return { ok: true };
  }
  if (input.ambiente === "PROD") return { ok: true };
  if (!input.actorIsAdmin) return { ok: false, reason: "En ambiente de pruebas solo un Admin puede enviar el link." };
  if (!input.fullName.toUpperCase().includes(ONBOARDING_TEST_MARK))
    return { ok: false, reason: "En ambiente de pruebas solo se envía a personas con «TEST PHASE» en el nombre." };
  return { ok: true };
}

/** One link email per onboarding round; reserved before sending. */
export function onboardingEmailDedupeKey(onboardingId: string, round: number): string {
  return `link:${onboardingId}:${round}`;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);

const DATE_FORMAT = new Intl.DateTimeFormat("es", { day: "numeric", month: "long", year: "numeric", timeZone: "America/El_Salvador" });

/** «Completa tu ingreso a E4CC»: first name, document list, link and expiry. No personal data. */
export function buildOnboardingEmail(input: { fullName: string; documents: OnboardingDoc[]; url: string; expiresAt: string }) {
  const firstName = input.fullName.trim().split(/\s+/)[0] ?? "";
  const items = input.documents.map((doc) => `<li>${escapeHtml(doc.name)}</li>`).join("");
  const expires = DATE_FORMAT.format(new Date(input.expiresAt));
  const url = escapeHtml(input.url);
  return {
    subject: "Completa tu ingreso a E4CC",
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#1f2937;line-height:1.55">
<h2 style="color:#0f2a5c;margin:0 0 12px">Hola${firstName ? `, ${escapeHtml(firstName)}` : ""}</h2>
<p>¡Bienvenido(a) a E4CC! Para completar tu ingreso necesitamos que llenes tus datos personales y subas tus documentos desde tu enlace personal.</p>
<p><strong>Documentos que vas a subir:</strong></p>
<ul>${items}</ul>
<p>Puedes subir cada documento como PDF o como fotos claras tomadas con tu celular. Puedes guardar tu avance y continuar después.</p>
<p style="margin:24px 0"><a href="${url}" style="background:#0f2a5c;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;display:inline-block">Completar mi ingreso</a></p>
<p>Este enlace vence el <strong>${escapeHtml(expires)}</strong>.</p>
<p style="color:#6b7280;font-size:13px">Este enlace es personal: no lo compartas con nadie. Si no esperabas este correo, escríbenos.</p>
<p>Saludos,<br>Equipo de Reclutamiento E4CC</p>
</div>`,
  };
}

export type OnboardingDocState = OnboardingDoc & { status: string; reason: string };

/** Nomi4 returns only code, status and reason: names are kept here and joined by code. */
export function mergeOnboardingDocuments(
  known: OnboardingDoc[],
  remote: { codigo: string; estado: string; motivo: string }[],
): OnboardingDocState[] {
  const byCode = new Map(remote.map((doc) => [doc.codigo, doc]));
  return known.map((doc) => ({
    code: doc.code,
    name: doc.name,
    status: byCode.get(doc.code)?.estado ?? "pendiente",
    reason: byCode.get(doc.code)?.motivo ?? "",
  }));
}

export type OnboardingSubject = {
  fullName: string;
  email: string;
  phone: string | null;
  position: string | null;
  branch: string | null;
  startDate: string | null;
};

const clip = (value: string | null | undefined, max: number) => (value ?? "").trim().slice(0, max) || null;

/** Body of reclutamientoCrearPreficha, built from saved data only. */
export function buildPrefichaRequest(input: {
  scope: OnboardingScope;
  subjectId: string;
  idPais: number;
  subject: OnboardingSubject;
  documents: OnboardingDoc[];
}) {
  const start = input.subject.startDate ?? "";
  return {
    referencia: onboardingReference(input.scope, input.subjectId.toLowerCase()),
    tipo: input.scope,
    idPais: input.idPais,
    origen: {
      nombre: input.subject.fullName.trim().slice(0, 250),
      correo: input.subject.email.trim().slice(0, 250),
      telefono: clip(input.subject.phone, 35),
      puesto: clip(input.subject.position, 120),
      sucursal: clip(input.subject.branch, 120),
      fechaInicio: /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : null,
    },
    documentos: input.documents.map((doc) => ({ codigo: doc.code, nombre: doc.name.slice(0, 120), requerido: true })),
  };
}

/** Whether the person may still change something in this state. */
export function onboardingEditable(status: string): boolean {
  return status === "pendiente_datos" || status === "correccion";
}
/** In «correccion», data may only be changed when Nomi4 rejected it; otherwise only documents are resent. */
export function onboardingDataEditable(status: string, dataStatus: string): boolean {
  return status === "pendiente_datos" || (status === "correccion" && dataStatus === "rechazado");
}
/** Documents can be replaced until approved. */
export function onboardingDocEditable(status: string, docStatus: string): boolean {
  return onboardingEditable(status) && docStatus !== "aprobado";
}
