/** Server functions for the Nomi4 onboarding link: staff sending and the public /ingreso form. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { staffTier } from "./roles";
import { onboardingFollowupPermissions } from "./onboarding-followup";

const scope = z.enum(["coach", "admon"]);
const token = z.string().min(1).max(200);
const code = z.string().regex(/^[a-z_]{2,40}$/);

/** Admin, Recruitment and Generalista accounts that are active. */
async function onboardingStaff(userId: string, authDb: { from: typeof import("@/integrations/supabase/client").supabase.from }, viewOnly = false) {
  const [{ data: roles, error }, { data: profile }] = await Promise.all([
    authDb.from("user_roles").select("role").eq("user_id", userId),
    authDb.from("staff_profiles").select("active, email").eq("user_id", userId).maybeSingle(),
  ]);
  const tier = staffTier((roles ?? []).map((row) => row.role as string));
  if (error || profile?.active !== true || !(viewOnly ? onboardingFollowupPermissions((roles ?? []).map(r => r.role as string)).view : onboardingFollowupPermissions((roles ?? []).map(r => r.role as string)).manage))
    throw new Error("No tienes permiso para enviar el link de ingreso.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: countries, error: countryError } = await supabaseAdmin.from("staff_countries").select("country_code").eq("user_id", userId);
  if (countryError) throw new Error("No pudimos verificar tus países de acceso.");
  return { isAdmin: tier.isAdmin, allCountries: tier.isAdmin || (viewOnly && tier.isManager), email: profile.email ?? null, allowedCountries: tier.isAdmin ? null : (countries ?? []).map((country) => country.country_code) };
}

/** Manual «Enviar link de ingreso». The person is re-read on the server and must still match what was confirmed. */
export const sendOnboardingLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ scope, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const actor = await onboardingStaff(context.userId, context.supabase);
    const { startOnboarding } = await import("./onboarding.server");
    return startOnboarding({
      scope: data.scope,
      subjectId: data.id,
      actorId: context.userId,
      actorEmail: actor.email,
      mode: "manual",
      actorIsAdmin: actor.isAdmin,
      allowedCountries: actor.allowedCountries,
    });
  });

/** Issues another token under exactly the same staff permissions as sending; never sends email. */
export const copyOnboardingLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ scope, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const actor = await onboardingStaff(context.userId, context.supabase);
    const { copyOnboardingLinkForStaff } = await import("./onboarding.server");
    return copyOnboardingLinkForStaff({
      scope: data.scope,
      subjectId: data.id,
      actorId: context.userId,
      actorEmail: actor.email,
      actorIsAdmin: actor.isAdmin,
      allowedCountries: actor.allowedCountries,
    });
  });

// Public: the personal token is the only credential, checked in every handler.

export const getOnboardingForm = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ token }).parse(d))
  .handler(async ({ data }) => {
    const { loadOnboardingForm } = await import("./onboarding.server");
    return loadOnboardingForm(data.token);
  });

export const saveOnboardingStep = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z.object({ token, enviar: z.boolean(), values: z.record(z.union([z.string().max(600), z.number(), z.null()])) }).parse(d),
  )
  .handler(async ({ data }) => {
    const { saveOnboardingForm } = await import("./onboarding.server");
    return saveOnboardingForm(data.token, data.values, data.enviar);
  });

export const requestOnboardingUploads = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z.object({ token, code, files: z.array(z.object({ type: z.string().max(40), size: z.number().int().positive() })).min(1).max(4) }).parse(d),
  )
  .handler(async ({ data }) => {
    const { requestOnboardingUpload } = await import("./onboarding.server");
    return requestOnboardingUpload(data.token, data.code, data.files);
  });

export const submitOnboardingFile = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ token, code, paths: z.array(z.string().max(160)).min(1).max(4) }).parse(d))
  .handler(async ({ data }) => {
    const { submitOnboardingDocument } = await import("./onboarding.server");
    return submitOnboardingDocument(data.token, data.code, data.paths);
  });

export const getOnboardingStaffDetail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ scope, id: z.string().uuid(), refresh: z.boolean().default(false) }).parse(d))
  .handler(async ({ data, context }) => {
    const actor = await onboardingStaff(context.userId, context.supabase, !data.refresh);
    const { onboardingStaffDetail } = await import("./onboarding.server");
    return onboardingStaffDetail({ scope: data.scope, subjectId: data.id, actorId: context.userId, actorEmail: actor.email, actorIsAdmin: actor.allCountries, allowedCountries: actor.allowedCountries }, data.refresh);
  });
export const resendOnboardingLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ scope, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const actor = await onboardingStaff(context.userId, context.supabase);
    const { resendOnboardingForStaff } = await import("./onboarding.server");
    return resendOnboardingForStaff({ scope: data.scope, subjectId: data.id, actorId: context.userId, actorEmail: actor.email, actorIsAdmin: actor.isAdmin, allowedCountries: actor.allowedCountries });
  });
