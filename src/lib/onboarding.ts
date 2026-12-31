/** Pure rules for the Nomi4 onboarding link: when it is created, who may send it, token validity and the email. */
import logo from "../assets/e4cc-logo.png.asset.json";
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

/** A WhatsApp number is used only when the saved phone explicitly starts with an international + code. */
export function onboardingWhatsappNumber(phone: string): string | null {
  const value = phone.trim();
  if (!value.startsWith("+")) return null;
  const digits = value.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

export function buildOnboardingWhatsappMessage(input: { fullName: string; url: string; expiresAt: string }): string {
  const firstName = input.fullName.trim().split(/\s+/)[0] ?? "";
  const expires = DATE_FORMAT.format(new Date(input.expiresAt));
  return `¡Hola${firstName ? `, ${firstName}` : ""}! Bienvenido(a) a E4CC. Completa tus datos y documentos en tu enlace personal: ${input.url}. Vence el ${expires}. No lo compartas con nadie.`;
}

export function onboardingWhatsappUrl(phone: string, message: string): string {
  const number = onboardingWhatsappNumber(phone);
  return `https://wa.me/${number ?? ""}?text=${encodeURIComponent(message)}`;
}

/** «Completa tu ingreso a E4CC»: first name, document list, link and expiry. No personal data. */
export function buildOnboardingEmail(input: { fullName: string; documents: OnboardingDoc[]; url: string; expiresAt: string }) {
  return buildOnboardingEmailDesign(input);
}

/** Shared table-based design; each email supplies its own content, never HTML replacements. */
export function buildOnboardingEmailDesign(input: { fullName: string; documents: OnboardingDoc[]; url: string; expiresAt: string }, design: {
  preheader?: string; intro?: string; description?: string; button?: string; steps?: boolean; boxTitle?: string; boxHtml?: string;
} = {}) {
  const firstName = input.fullName.trim().split(/\s+/)[0] ?? "";
  const items = input.documents.map((doc) => `<tr><td width="22" valign="top" style="width:22px;padding:5px 0;color:#f47721;font-size:18px;line-height:24px">&#10003;</td><td style="padding:5px 0;color:#243449;font-size:14px;line-height:24px">${escapeHtml(doc.name)}</td></tr>`).join("");
  const expires = DATE_FORMAT.format(new Date(input.expiresAt));
  const url = escapeHtml(input.url);
  return {
    subject: "Completa tu ingreso a E4CC",
    html: `<!doctype html>
<html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f3f5f8;font-family:Arial,Helvetica,sans-serif;color:#243449">
<div style="display:none;font-size:1px;line-height:1px;color:#f3f5f8;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${escapeHtml(design.preheader ?? "Completa tus datos y documentos en unos minutos.")}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;background-color:#f3f5f8"><tr><td align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff">
<tr><td align="center" style="padding:24px;border-bottom:4px solid #f47721"><img src="${escapeHtml(new URL(logo.url, "https://e4ccrecruitmentprocess.lovable.app").href)}" width="180" alt="E4CC" style="display:block;width:180px;max-width:100%;height:auto;border:0;color:#12345a;font-size:24px;font-weight:bold"></td></tr>
<tr><td bgcolor="#12345a" style="background-color:#12345a;padding:28px 24px;color:#ffffff"><h1 style="margin:0 0 12px;font-size:26px;line-height:34px;color:#ffffff">¡Hola${firstName ? `, ${escapeHtml(firstName)}` : ""}!</h1><p style="margin:0;font-size:16px;line-height:26px;color:#ffffff">${escapeHtml(design.intro ?? "Bienvenido(a) al equipo E4CC. Estás a un paso de completar tu ingreso.")}</p></td></tr>
<tr><td style="padding:26px 24px 16px"><p style="margin:0;font-size:16px;line-height:26px">${escapeHtml(design.description ?? "Completa tus datos y sube tus documentos desde tu enlace personal. Puedes hacerlo desde tu celular.")}</p></td></tr>
<tr><td align="center" style="padding:8px 24px 28px">
<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${url}" style="height:52px;v-text-anchor:middle;width:250px" arcsize="12%" strokecolor="#f47721" fillcolor="#f47721"><w:anchorlock/><center style="color:#12345a;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold">${escapeHtml(design.button ?? "Completar mi ingreso")}</center></v:roundrect><![endif]-->
<!--[if !mso]><!--><a href="${url}" style="display:inline-block;background-color:#f47721;border:1px solid #f47721;border-radius:6px;color:#12345a;font-size:16px;font-weight:bold;line-height:52px;text-align:center;text-decoration:none;width:250px;max-width:100%;mso-hide:all">${escapeHtml(design.button ?? "Completar mi ingreso")}</a><!--<![endif]-->
</td></tr>
${design.steps === false ? "" : `<tr><td style="padding:0 24px 24px"><h2 style="margin:0 0 14px;color:#12345a;font-size:20px;line-height:28px">Así de fácil</h2><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${["Llena tus datos", "Sube tus documentos", "Revisa y envía"].map((step, i) => `<tr><td width="32" style="padding:6px 0;color:#12345a;font-weight:bold;font-size:16px;line-height:24px">${i + 1}.</td><td style="padding:6px 0;font-size:15px;line-height:24px">${step}</td></tr>`).join("")}</table></td></tr>`}
<tr><td style="padding:0 24px 20px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f5f7fa" style="background-color:#f5f7fa"><tr><td style="padding:20px"><h2 style="margin:0 0 10px;color:#12345a;font-size:18px;line-height:26px">${escapeHtml(design.boxTitle ?? "Ten a la mano")}</h2>${design.boxHtml ?? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${items}</table>`}</td></tr></table></td></tr>
<tr><td style="padding:0 24px 24px"><p style="margin:0;font-size:14px;line-height:24px">Puedes subir un PDF o fotos claras, con buena luz y sin cortes. Si no terminas hoy, guarda tu avance y vuelve con este mismo enlace.</p></td></tr>
<tr><td style="padding:0 24px 24px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#fff3e9" style="background-color:#fff3e9;border-left:4px solid #f47721"><tr><td style="padding:16px"><p style="margin:0 0 6px;color:#12345a;font-weight:bold;font-size:15px;line-height:24px">Tu enlace vence el ${escapeHtml(expires)}</p><p style="margin:0;font-size:14px;line-height:22px">Es personal: no lo compartas con nadie.</p></td></tr></table></td></tr>
<tr><td style="padding:0 24px 28px"><p style="margin:0 0 16px;font-size:14px;line-height:24px">¿Tienes dudas? Escríbele a tu contacto de Reclutamiento.</p><p style="margin:0;color:#12345a;font-size:15px;line-height:24px;font-weight:bold">Equipo de Reclutamiento E4CC</p></td></tr>
<tr><td style="padding:20px 24px;border-top:1px solid #e2e8f0;background-color:#f5f7fa"><p style="margin:0 0 12px;font-size:12px;line-height:20px;color:#526174">Si no esperabas este correo, ignóralo y avísanos.</p><p style="margin:0 0 6px;font-size:12px;line-height:20px;color:#526174">Si el botón no funciona, copia y pega este enlace</p><p style="margin:0;font-size:12px;line-height:20px;word-break:break-all;overflow-wrap:anywhere"><a href="${url}" style="color:#12345a;text-decoration:underline;word-break:break-all">${url}</a></p></td></tr>
</table><!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`,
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

/** Append camera/gallery selections atomically; a rejected selection leaves the draft untouched. */
export function appendOnboardingPhotos<T extends { type: string }>(current: readonly T[], picked: readonly T[]):
  { ok: true; photos: T[]; pdf: T | null } | { ok: false; message: string } {
  const combined = [...current, ...picked];
  const pdfs = combined.filter((file) => file.type === "application/pdf");
  if (pdfs.length && (current.length > 0 || combined.length !== 1))
    return { ok: false, message: "Sube un solo PDF o varias fotos, no ambos." };
  if (pdfs.length) return { ok: true, photos: [], pdf: pdfs[0] ?? null };
  if (combined.length > 4) return { ok: false, message: "Puedes agregar hasta 4 fotos por documento." };
  if (combined.some((file) => !["image/jpeg", "image/png"].includes(file.type)))
    return { ok: false, message: "Usa un PDF o fotos JPG o PNG." };
  return { ok: true, photos: combined, pdf: null };
}

export function onboardingPendingPhotosMessage(documents: readonly { code: string; name: string }[], pending: Record<string, readonly unknown[]>): string | null {
  const names = documents.filter((doc) => (pending[doc.code]?.length ?? 0) > 0).map((doc) => doc.name);
  return names.length ? `Tienes fotos sin subir en: ${names.join(", ")}.` : null;
}
