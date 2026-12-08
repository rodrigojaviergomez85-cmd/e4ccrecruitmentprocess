import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { referralMatch, type ReferralNote } from "./referrals";

/**
 * Referrals that point at this candidate: linked by staff, or matching by phone or full name.
 * Read-only on purpose: it never links the referral, so bonus rows keep their identity.
 */
export async function referralNotesFor(
  db: SupabaseClient<Database>,
  candidate: { applicationId: string; name: string | null; phones: Array<string | null | undefined> },
): Promise<ReferralNote[]> {
  const { data, error } = await db
    .from("referrals")
    .select("id, application_id, referred_name, referred_phone, submitted_at, created_at, referrers(full_name, phone, employee_id)")
    .order("created_at", { ascending: true })
    .limit(5000);
  if (error) {
    console.error("referral_notes_failed", { message: error.message });
    return [];
  }
  const notes: ReferralNote[] = [];
  for (const r of data ?? []) {
    const match = r.application_id === candidate.applicationId
      ? "linked"
      : referralMatch({ name: candidate.name, phones: candidate.phones }, { referredName: r.referred_name, referredPhone: r.referred_phone });
    if (!match) continue;
    const ref = r.referrers as { full_name: string; phone: string; employee_id: string } | null;
    notes.push({
      id: r.id,
      match,
      referredName: r.referred_name,
      referrerName: ref?.full_name ?? "",
      referrerPhone: ref?.phone ?? "",
      employeeId: ref?.employee_id ?? "",
      submittedAt: r.submitted_at ?? r.created_at,
    });
  }
  return notes;
}
