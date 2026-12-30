import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { MANAGER_BUSY_MESSAGE, managerTimeBusy } from "./manager-availability";

export async function managerBusyForRange(db: SupabaseClient<Database>, managerId: string, applicationId: string, from: string, to: string) {
  const [{ data: intervals, error }, { data: settings, error: settingsError }] = await Promise.all([
    db.from("manager_second_filter_busy").select("starts_at, ends_at").eq("manager_id", managerId)
      .neq("application_id", applicationId).lt("starts_at", to).gt("ends_at", from).order("starts_at"),
    db.from("interview_settings").select("duration_minutes, buffer_minutes").eq("id", true).single(),
  ]);
  if (error || settingsError) throw new Error("Could not check the Manager's availability. Please try again.");
  return {
    busy: (intervals ?? []).flatMap((b) => b.starts_at && b.ends_at ? [{ starts_at: b.starts_at, ends_at: b.ends_at }] : []),
    durationMinutes: (settings?.duration_minutes ?? 30) + (settings?.buffer_minutes ?? 0),
  };
}

export async function assertManagerTimeFree(db: SupabaseClient<Database>, managerId: string, applicationId: string, at: string) {
  const day = Date.parse(at);
  const { busy, durationMinutes } = await managerBusyForRange(db, managerId, applicationId,
    new Date(day - 86400000).toISOString(), new Date(day + 86400000).toISOString());
  if (managerTimeBusy(at, durationMinutes, busy)) throw new Error(MANAGER_BUSY_MESSAGE);
}