import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeApplicantEmail } from "./applicant-identity";

/** Only trusted server callers use this lookup. Never returns ownership tokens. */
export async function findExistingApplicant(db: SupabaseClient, email: string) {
  const { data, error } = await db.from("applications")
    .select("id, status")
    .ilike("email", normalizeApplicantEmail(email).replace(/[\\%_]/g, (c) => `\\${c}`))
    .order("archived_at", { ascending: true, nullsFirst: true })
    .order("submitted_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return data as { id: string; status: string } | null;
}