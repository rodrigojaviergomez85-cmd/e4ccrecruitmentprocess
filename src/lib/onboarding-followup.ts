/** Client-safe follow-up rules; never contains personal values or stored tokens. */
import { buildOnboardingEmailDesign, onboardingEditable, type OnboardingDocState } from './onboarding';
import { staffTier } from './roles';

export const ONBOARDING_SYNC_STATES = ['pendiente_datos', 'en_revision', 'correccion', 'aprobada'] as const;
export const ONBOARDING_LABELS: Record<string, string> = { unavailable: 'No disponible', pending: 'Sin enviar', pendiente_datos: 'Link enviado', en_revision: 'En revisión', correccion: 'Por corregir', aprobada: 'Listo para ficha', ficha_creada: 'Ficha creada', cancelada: 'Cancelado' };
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
export const unavailableOnboarding = (): OnboardingSummary => ({ id: '', status: 'unavailable', round: 0, documents: [], dataStatus: '', dataReason: '', lastSyncedAt: null, lastError: null, lastEmailAt: null });
/** An optional status read must never prevent the roster from loading. */
export async function readOnboardingSummaryBatches(ids: string[], read: (batch: string[]) => Promise<Record<string, OnboardingSummary>>) {
  const unique = [...new Set(ids)];
  const result: Record<string, OnboardingSummary> = {};
  for (let i = 0; i < unique.length; i += 100) {
    const batch = unique.slice(i, i + 100);
    try { Object.assign(result, await read(batch)); }
    catch { for (const id of batch) result[id] = unavailableOnboarding(); }
  }
  return result;
}
export const onboardingMatchesFilter = (summary: OnboardingSummary | null | undefined, filter: string) => filter === 'all' || (summary?.status ?? 'pending') === filter;
const escape = (s: string) => s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] ?? c));
export function buildCorrectionEmail(input: { fullName: string; url: string; expiresAt: string; documents: OnboardingDocState[]; dataStatus: string; dataReason: string }) {
  const rejected = input.documents.filter(d => d.status === 'rechazado');
  const reasons = [...(input.dataStatus === 'rechazado' ? [{ name: 'Datos personales', reason: input.dataReason }] : []), ...rejected];
  const list = reasons.map(d => `<li><strong>${escape(d.name)}</strong>: ${escape(d.reason || 'Revisa y corrige este elemento.')}</li>`).join('');
  return { subject: 'Necesitamos una corrección para completar tu ingreso', html: buildOnboardingEmailDesign({ ...input, documents: [] }, {
    preheader: 'Revisa las correcciones solicitadas para tu ingreso.',
    intro: 'Hay algo por corregir para completar tu ingreso a E4CC.',
    description: 'Revisa únicamente lo señalado por la Generalista desde tu enlace personal.',
    button: 'Corregir mi información', steps: false,
    boxTitle: 'Corrige solo lo indicado',
    boxHtml: list ? `<ul style="margin:0;padding-left:20px;font-size:14px;line-height:24px">${list}</ul>` : '<p style="margin:0;font-size:14px;line-height:24px">Revisa las correcciones indicadas en tu enlace personal.</p>',
  }).html };
}
export function correctionWhatsapp(input: { fullName: string; url: string; expiresAt: string }) {
  const first = input.fullName.trim().split(/\s+/)[0] ?? '';
  const date = new Intl.DateTimeFormat('es', {day:'numeric',month:'long',year:'numeric',timeZone:'America/El_Salvador'}).format(new Date(input.expiresAt));
  return `¡Hola, ${first}! Hay algo por corregir para completar tu ingreso a E4CC. Revisa tus datos y documentos en tu enlace personal: ${input.url}. Vence el ${date}. No lo compartas con nadie.`;
}
export const showInitialOnboarding = (summary: OnboardingSummary | null) => !summary || summary.status === 'pending' || summary.status === 'cancelada';
export const canShareOnboarding = (summary: OnboardingSummary | null) => !!summary && (onboardingEditable(summary.status) || summary.status === "en_revision");
