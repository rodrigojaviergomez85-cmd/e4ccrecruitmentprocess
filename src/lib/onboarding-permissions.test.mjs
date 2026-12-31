import { test, expect, mock } from "bun:test";
let copied = [];
mock.module("@tanstack/react-start", () => ({ createServerFn: () => ({ middleware(value) { this.auth = value; return this; }, inputValidator(value) { this.validate = value; return this; }, handler(value) { return { auth: this.auth, run: value }; } }) }));
mock.module("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: "required-session" }));
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: () => ({ select() { return this; }, eq: async () => ({ data: [{ country_code: "SV" }], error: null }) }) } }));
mock.module("./onboarding.server", () => ({ copyOnboardingLinkForStaff: async (value) => { copied.push(value); return { url: "https://example.com/ingreso/fake", expiresAt: "2099-01-01" }; }, onboardingStaffDetail: async (value, refresh) => ({ actor: value, refresh }), resendOnboardingForStaff: async value => ({ actor: value }) }));
const { copyOnboardingLink, getOnboardingStaffDetail, resendOnboardingLink } = await import("./onboarding.functions.ts");
const authDb = (roles, active) => ({ from(table) { const data = table === "user_roles" ? roles.map(role => ({ role })) : { active, email: "staff@example.com" }; return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data }), then: (resolve) => Promise.resolve({ data, error: null }).then(resolve) }; } });
const run = (roles, active = true) => copyOnboardingLink.run({ data: { scope: "admon", id: "11111111-2222-3333-4444-555555555555" }, context: { userId: "actor", supabase: authDb(roles, active) } });
test("copy uses session middleware and rejects inactive or unauthorized roles", async () => {
  copied = []; expect(copyOnboardingLink.auth).toEqual(["required-session"]);
  for (const roles of [[], ["manager"], ["trainer"], ["operations_manager"], ["technical_interviewer"]]) await expect(run(roles)).rejects.toThrow("No tienes permiso");
  for (const role of ["admin", "recruitment", "generalista"]) await expect(run([role], false)).rejects.toThrow("No tienes permiso");
  expect(copied).toEqual([]);
});
test("active Admin, Recruitment and Generalista share server-derived actor and country permissions", async () => {
  copied = [];
  for (const role of ["admin", "recruitment", "generalista"]) {
    await run([role]);
    expect(copied.at(-1).actorId).toBe("actor");
    expect(copied.at(-1).actorIsAdmin).toBe(role === "admin");
    expect(copied.at(-1).allowedCountries).toEqual(role === "admin" ? null : ["SV"]);
  }
  expect(copied).toHaveLength(3);
});

test("Manager reads details across countries but cannot update, resend or copy", async () => {
  const context = { userId: "actor", supabase: authDb(["manager"], true) };
  const data = { scope: "coach", id: "11111111-2222-3333-4444-555555555555", refresh: false };
  const result = await getOnboardingStaffDetail.run({ data, context });
  expect(result.actor.actorIsAdmin).toBe(true);
  await expect(getOnboardingStaffDetail.run({ data: { ...data, refresh: true }, context })).rejects.toThrow("No tienes permiso");
  await expect(resendOnboardingLink.run({ data, context })).rejects.toThrow("No tienes permiso");
});
test("Generalista can read and update with only server-derived assigned countries", async () => {
  const context = { userId: "actor", supabase: authDb(["generalista"], true) };
  const data = { scope: "coach", id: "11111111-2222-3333-4444-555555555555", refresh: true };
  const result = await getOnboardingStaffDetail.run({ data, context });
  expect(result.actor.allowedCountries).toEqual(["SV"]);expect(result.actor.actorIsAdmin).toBe(false);expect(result.refresh).toBe(true);
  expect((await resendOnboardingLink.run({ data, context })).actor.allowedCountries).toEqual(["SV"]);
  for (const role of ["trainer", "applicant", "operations_manager", "technical_interviewer"]) await expect(getOnboardingStaffDetail.run({ data: { ...data, refresh: false }, context: { ...context, supabase: authDb([role], true) } })).rejects.toThrow("No tienes permiso");
});
