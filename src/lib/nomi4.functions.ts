/** Authenticated Admin-only server functions for the Nomi4 payroll integration. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import {
  summarizeNomi4Catalogs,
  type Nomi4Ambiente,
  type Nomi4CatalogCountrySummary,
  type Nomi4ErrorCode,
} from "./nomi4";

export type Nomi4ConnectionTestResult =
  | {
      connected: true;
      configured: true;
      ambiente: Nomi4Ambiente;
      totalPaises: number;
      paises: Nomi4CatalogCountrySummary[];
    }
  | {
      connected: false;
      configured: boolean;
      code: Nomi4ErrorCode;
      message: string;
    };

async function requireActiveAdmin(
  userId: string,
  userDb: { from: typeof import("@/integrations/supabase/client").supabase.from },
) {
  const [{ data: roles }, { data: ownProfile }] = await Promise.all([
    userDb.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin"),
    userDb.from("staff_profiles").select("active, email").eq("user_id", userId).maybeSingle(),
  ]);
  if (!roles?.length) throw new Error("Solo administradores activos pueden probar esta conexión.");
  if (ownProfile && ownProfile.active === false) throw new Error("Tu cuenta está desactivada.");
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const { data: profile, error } = await db
    .from("staff_profiles")
    .select("active, email")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || profile?.active !== true) throw new Error("Solo administradores activos pueden probar esta conexión.");
  return { db, email: profile.email ?? null };
}

/** Read-only connectivity check against Nomi4 reclutamientoCatalogos. */
export const testNomi4Connection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<Nomi4ConnectionTestResult> => {
    const { db, email } = await requireActiveAdmin(context.userId, context.supabase);
    const [{ callNomi4 }, { writeAudit }] = await Promise.all([
      import("./nomi4.server"),
      import("./audit.server"),
    ]);

    const recordAudit = (entry: { connected: boolean; code: Nomi4ErrorCode | "OK"; ambiente: Nomi4Ambiente | null }) =>
      writeAudit(db as never, {
        actorId: context.userId,
        actorEmail: email,
        action: "nomi4.connection_tested",
        entityType: "integration",
        entityId: "nomi4",
        newValue: entry,
      });

    const response = await callNomi4("reclutamientoCatalogos", {});
    if (!response.ok) {
      await recordAudit({ connected: false, code: response.code, ambiente: null });
      return {
        connected: false,
        configured: response.code !== "NO_CONFIGURADO",
        code: response.code,
        message: response.message,
      };
    }

    const summary = summarizeNomi4Catalogs(response.data);
    if (!summary.ok) {
      await recordAudit({ connected: false, code: summary.code, ambiente: null });
      return {
        connected: false,
        configured: true,
        code: summary.code,
        message: summary.message,
      };
    }

    await recordAudit({ connected: true, code: "OK", ambiente: summary.ambiente });
    return {
      connected: true,
      configured: true,
      ambiente: summary.ambiente,
      totalPaises: summary.totalPaises,
      paises: summary.paises,
    };
  });

export type OnboardingAutoSendState = { autoSend: boolean };

/** Admin-only: whether the onboarding link is sent automatically on hire. */
export const getOnboardingAutoSend = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<OnboardingAutoSendState> => {
    await requireActiveAdmin(context.userId, context.supabase);
    const { readOnboardingAutoSend } = await import("./onboarding.server");
    return { autoSend: await readOnboardingAutoSend() };
  });

/** Admin-only switch. Turning it on is refused unless Nomi4 itself reports PROD. */
export const setOnboardingAutoSend = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ enabled: z.boolean() }).parse(d))
  .handler(async ({ data, context }): Promise<OnboardingAutoSendState> => {
    const { db, email } = await requireActiveAdmin(context.userId, context.supabase);
    const [{ currentNomi4Ambiente }, { canEnableAutoSend }, { writeAudit }] = await Promise.all([
      import("./onboarding.server"),
      import("./onboarding"),
      import("./audit.server"),
    ]);
    let ambiente: Nomi4Ambiente | null = null;
    if (data.enabled) {
      ambiente = await currentNomi4Ambiente();
      if (!canEnableAutoSend(ambiente))
        throw new Error(
          ambiente
            ? "El envío automático solo se puede encender cuando la conexión es de Producción."
            : "No se pudo confirmar el ambiente de Nóminas. Prueba la conexión e intenta de nuevo.",
        );
    }
    const { error } = await db
      .from("onboarding_settings")
      .update({ auto_send: data.enabled, updated_by: context.userId, updated_at: new Date().toISOString() })
      .eq("id", true);
    if (error) throw new Error("No se pudo guardar el cambio.");
    await writeAudit(db as never, {
      actorId: context.userId,
      actorEmail: email,
      action: "onboarding.auto_send_changed",
      entityType: "integration",
      entityId: "nomi4",
      newValue: { auto_send: data.enabled, ambiente },
    });
    return { autoSend: data.enabled };
  });
