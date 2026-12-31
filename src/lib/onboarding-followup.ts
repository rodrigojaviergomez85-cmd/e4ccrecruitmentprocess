/** Client-safe follow-up rules; never contains personal values or stored tokens. */
import { buildOnboardingEmail, onboardingEditable, type OnboardingDocState } from './onboarding';
import { staffTier } from './roles';

export const ONBOARDING_SYNC_STATES = ['pendiente_datos', 'en_revision', 'correccion', 'aprobada'] as const;
export const ONBOARDING_LABELS: Record<string, string> = { pending: 'Sin enviar', pendiente_datos: 'Link enviado', en_revision: 'En revisión', correccion: 'Por corregir', aprobada: 'Listo para ficha', ficha_creada: 'Ficha creada', cancelada: 'Cancelado' };
export const onboardingLabel = (status: string | null | undefined) => ONBOARDING_LABELS[status ?? 'pending'] ?? 'Sin enviar';
export function onboardingFollowupPermissions(roles: readonly string[]) {
  const t = staffTier(roles);
  return { view: t.isAdmin || t.isManager || t.isRecruitment || t.isGeneralista, manage: t.isAdmin || t.isRecruitment || t.isGeneralista, allCountries: t.isAdmin || t.isManager };
}
export function correctionAllowed(ambiente: string | null, fullName: string, active: boolean) {
  return active && (ambiente === 'PROD' || (!!ambiente && fullName.toUpperCase().includes('TEST PHASE')));
}
export function resendReady(lastAt: string | null, now = Date.now()) {
  return !lastAt || now - Date.parse(lastAt) >= 120_000;
}
export const correctionKey = (id: string, round: number) => `correction:${id}:${round}`;
export function correctionRetry(status: string, attempts: number, lockedUntil: string | null, now = Date.now()) {
  return attempts < 3 && (status === 'failed' || (status === 'requesting' && !!lockedUntil && Date.parse(lockedUntil) < now));
}
export type OnboardingSummary = { id: string; status: string; round: number; documents: OnboardingDocState[]; dataStatus: string; dataReason: string; lastSyncedAt: string | null; lastError: string | null; lastEmailAt: string | null };
const escape = (s: string) => s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] ?? c));
export function buildCorrectionEmail(input: { fullName: string; url: string; expiresAt: string; documents: OnboardingDocState[]; dataStatus: string; dataReason: string }) {
  const rejected = input.documents.filter(d => d.status === 'rechazado');
  const reasons = [...(input.dataStatus === 'rechazado' ? [{ name: 'Datos personales', reason: input.dataReason }] : []), ...rejected];
  const list = reasons.map(d => `<li><strong>${escape(d.name)}</strong>: ${escape(d.reason || 'Revisa y corrige este elemento.')}</li>`).join('');
  const base = buildOnboardingEmail({ ...input, documents: [] });
  return { subject: 'Necesitamos una corrección para completar tu ingreso', html: base.html
    .replace('Bienvenido(a) al equipo E4CC. Estás a un paso de completar tu ingreso.', 'Hay algo por corregir para completar tu ingreso a E4CC.')
    .replace('Completa tus datos y sube tus documentos desde tu enlace personal. Puedes hacerlo desde tu celular.', () => `Revisa únicamente lo señalado por la Generalista:<ul>${list}</ul>`)
    .replaceAll('Completar mi ingreso', 'Corregir mi información')
    .replace('Ten a la mano', 'Corrige solo lo indicado')
    .replace('Completa tus datos y documentos en unos minutos.', 'Revisa las correcciones solicitadas para tu ingreso.') };
}
export function correctionWhatsapp(input: { fullName: string; url: string; expiresAt: string }) {
  const first = input.fullName.trim().split(/\s+/)[0] ?? '';
  const date = new Intl.DateTimeFormat('es', {day:'numeric',month:'long',year:'numeric',timeZone:'America/El_Salvador'}).format(new Date(input.expiresAt));
  return `¡Hola, ${first}! Hay algo por corregir para completar tu ingreso a E4CC. Revisa tus datos y documentos en tu enlace personal: ${input.url}. Vence el ${date}. No lo compartas con nadie.`;
}
export const showInitialOnboarding = (summary: OnboardingSummary | null) => !summary || summary.status === 'pending';
export const canShareOnboarding = (summary: OnboardingSummary | null) => !!summary && (onboardingEditable(summary.status) || summary.status === "en_revision");
