/** Server-only pieces of the Nomi4 onboarding link: settings, tokens, environment check and temp-file cleanup. */
import { summarizeNomi4Catalogs, type Nomi4Ambiente } from "./nomi4";
import { callNomi4 } from "./nomi4.server";
import { ONBOARDING_LINK_UNAVAILABLE, onboardingTokenExpiry, onboardingTokenUsable } from "./onboarding";
import { baseUrl } from "./notify.server";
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
  if (!response.ok) return null;
  const summary = summarizeNomi4Catalogs(response.data);
  return summary.ok ? summary.ambiente : null;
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
