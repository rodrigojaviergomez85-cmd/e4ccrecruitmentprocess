/** Server-only ADMON agenda: slots, booking and candidate messages. Tables have no browser grants. */
import type { WeeklyHours } from "./interviews";
import { admonEmail, admonSlots, formatAgendaTime, whatsappReminderText, type AdmonAgenda } from "./admon-agenda";
import { emailRowStatus } from "./email-status";
import { admonWhatsappConfigured, sendEmail, sendAdmonWhatsAppViaMake } from "./notify.server";
import { canonicalAdmonPosition } from "./admon";

async function db() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}
type Db = Awaited<ReturnType<typeof db>>;

function toAgenda(row: Record<string, unknown>): AdmonAgenda {
  return {
    id: row["id"] as string, slug: row["slug"] as string, title: canonicalAdmonPosition(row["title"] as string), active: row["active"] as boolean,
    timezone: row["timezone"] as string, duration_minutes: row["duration_minutes"] as number, capacity: row["capacity"] as number,
    min_notice_hours: row["min_notice_hours"] as number, max_days_ahead: row["max_days_ahead"] as number,
    weekly_hours: (row["weekly_hours"] ?? {}) as WeeklyHours, off_dates: (row["off_dates"] ?? []) as string[], meeting_link: (row["meeting_link"] ?? "") as string,
  };
}

export async function agendaBySlug(slug: string): Promise<AdmonAgenda | null> {
  const client = await db();
  const { data, error } = await client.from("admon_agendas").select("*").eq("slug", slug).maybeSingle();
  if (error) throw new Error("No se pudo cargar la agenda.");
  return data ? toAgenda(data) : null;
}

async function freeSlots(client: Db, agenda: AdmonAgenda) {
  const { data, error } = await client.from("admon_bookings").select("starts_at").eq("agenda_id", agenda.id).eq("status", "scheduled").gte("starts_at", new Date().toISOString());
  if (error) throw new Error("No se pudieron cargar los horarios.");
  const booked: Record<string, number> = {};
  for (const b of data ?? []) { const iso = new Date(b.starts_at).toISOString(); booked[iso] = (booked[iso] ?? 0) + 1; }
  return admonSlots(agenda, booked, Date.now());
}

/** What the public link shows: never any candidate data. */
export async function publicAgenda(slug: string) {
  const agenda = await agendaBySlug(slug);
  if (!agenda) return null;
  return { title: agenda.title, active: agenda.active, timezone: agenda.timezone, durationMinutes: agenda.duration_minutes, slots: agenda.active ? await freeSlots(await db(), agenda) : [] };
}

export async function bookAdmon(input: { slug: string; startIso: string; fullName: string; email: string; prefix: string; phone: string }) {
  const client = await db();
  const agenda = await agendaBySlug(input.slug);
  if (!agenda?.active) throw new Error("Esta agenda no está disponible por el momento.");
  const start = new Date(input.startIso).toISOString();
  if (!(await freeSlots(client, agenda)).some((s) => s.startIso === start)) throw new Error("Esa hora ya no está disponible. Elige otra, por favor.");
  // Link the booking to the approved lead when the email matches; the link stays usable without one.
  const { data: lead } = await client.from("admon_leads").select("id").eq("email", input.email).order("submitted_at", { ascending: false }).limit(1).maybeSingle();
  const { data: id, error } = await client.rpc("book_admon_slot", {
    p_agenda: agenda.id, p_name: input.fullName, p_email: input.email, p_phone: `+${input.prefix}${input.phone}`, p_start: start, p_lead: (lead?.id ?? null) as unknown as string,
  });
  if (error) {
    if (error.message.includes("ALREADY_BOOKED")) throw new Error("Ya tienes una entrevista agendada con este correo. Revisa tu correo de confirmación o respóndelo para cambiarla.");
    if (error.message.includes("SLOT_FULL")) throw new Error("Esa hora se acaba de ocupar. Elige otra, por favor.");
    throw new Error("No pudimos agendar tu entrevista. Inténtalo de nuevo.");
  }
  await dispatchAdmonMessages(id as string);
  return { startIso: start, when: formatAgendaTime(start, agenda.timezone), meetingLink: agenda.meeting_link, title: agenda.title };
}

/**
 * Sends every due message once. Email rows are claimed before sending so overlapping runs cannot
 * duplicate them. WhatsApp stays pending without claims until both the template
 * approval and Make readiness have been explicitly confirmed.
 */
export async function dispatchAdmonMessages(bookingId?: string) {
  const client = await db();
  let query = client.from("admon_booking_messages")
    .select("id, kind, channel, attempts, booking_id, admon_bookings(full_name, email, phone, starts_at, status, admon_agendas(title, timezone, meeting_link))")
    .eq("status", "pending").lte("scheduled_for", new Date().toISOString()).lt("attempts", 3).limit(100);
  if (bookingId) query = query.eq("booking_id", bookingId);
  const { data: due, error } = await query;
  if (error) throw new Error(error.message);
  const totals = { processed: (due ?? []).length, accepted: 0, sent: 0, skipped: 0, failed: 0, waiting: 0 };
  for (const row of due ?? []) {
    if (row.channel === "whatsapp" && !admonWhatsappConfigured()) { totals.waiting += 1; continue; }
    const booking = Array.isArray(row.admon_bookings) ? row.admon_bookings[0] : row.admon_bookings;
    const agenda = booking && (Array.isArray(booking.admon_agendas) ? booking.admon_agendas[0] : booking.admon_agendas);
    const over = !booking || !agenda || booking.status !== "scheduled" || (row.kind !== "confirmation" && new Date(booking.starts_at).getTime() < Date.now());
    if (over) {
      await client.from("admon_booking_messages").update({ status: "skipped", provider_response: "La cita ya no está activa" }).eq("id", row.id).eq("status", "pending");
      totals.skipped += 1;
      continue;
    }
    const info = { fullName: booking.full_name, title: canonicalAdmonPosition(agenda.title), when: formatAgendaTime(booking.starts_at, agenda.timezone), meetingLink: agenda.meeting_link };
    const { data: claimed } = await client.from("admon_booking_messages").update({ attempts: row.attempts + 1 })
      .eq("id", row.id).eq("status", "pending").eq("attempts", row.attempts).select("id");
    if (!claimed?.length) continue;
    let result: { ok: boolean; status: string; detail: string };
    if (row.channel === "whatsapp") result = await sendAdmonWhatsAppViaMake({ to: booking.phone, body: whatsappReminderText(info), name: booking.full_name, messageId: row.id, bookingId: row.booking_id, startsAt: booking.starts_at, meetingLink: agenda.meeting_link });
    else {
      const mail = admonEmail(row.kind as "confirmation" | "followup_1" | "followup_2", info);
      result = await sendEmail({ to: booking.email, subject: mail.subject, html: mail.html, candidateName: booking.full_name, result: `admon_agenda_${row.kind}` });
    }
    const status = emailRowStatus(result);
    // A failed attempt stays pending for the next run until three attempts are used.
    const final = status === "failed" && row.attempts + 1 < 3 ? "pending" : status;
    await client.from("admon_booking_messages").update({ status: final, sent_at: status === "sent" ? new Date().toISOString() : null, provider_response: result.detail.slice(0, 300) }).eq("id", row.id);
    if (status === "accepted") totals.accepted += 1; else if (status === "sent") totals.sent += 1; else if (status === "skipped") totals.skipped += 1; else totals.failed += 1;
  }
  return totals;
}
