import type { SupabaseClient } from "@supabase/supabase-js";

/** A unique appointment row is the shared lock for every confirmation path. */
export async function claimPreparationDelivery(client: SupabaseClient, appointmentId: string): Promise<boolean> {
  const { error } = await client.from("native_booking_notifications").insert({ appointment_id: appointmentId });
  if (!error) return true;
  if (error.code !== "23505") throw new Error("Could not claim interview confirmation.");
  // Only a known failed/skipped send may be retried; never repeat an accepted or uncertain request.
  const { data, error: retryError } = await client.from("native_booking_notifications")
    .update({ status: "requesting" }).eq("appointment_id", appointmentId)
    .in("status", ["failed", "skipped"]).select("appointment_id").maybeSingle();
  if (retryError) throw new Error("Could not retry interview confirmation.");
  return Boolean(data);
}

/** The caller supplies an atomic, appointment-keyed claim (never a person-keyed claim). */
export async function deliverPreparationOnce<T>(input: {
  appointmentId: string;
  claim: (appointmentId: string) => Promise<boolean>;
  send: () => Promise<T>;
  record: (delivery: T) => Promise<void>;
}): Promise<T | null> {
  if (!(await input.claim(input.appointmentId))) return null;
  const delivery = await input.send();
  await input.record(delivery);
  return delivery;
}
