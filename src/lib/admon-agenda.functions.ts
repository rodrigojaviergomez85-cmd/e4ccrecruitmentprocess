import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireAdmonStaff } from "./admon.functions";
import { agendaSettingsInput, bookingInput, formatAgendaTime, whatsappReminderText, type AdmonAgenda, type AdmonBookingStatus } from "./admon-agenda";
import type { WeeklyHours } from "./interviews";
import { writeAudit } from "./audit.server";

const slugInput = z.object({ slug: z.string().regex(/^[a-z0-9-]{3,60}$/) });

/** Public link: agenda title and free times only. */
export const getPublicAdmonAgenda = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => slugInput.parse(d))
  .handler(async ({ data }) => {
    const { publicAgenda } = await import("./admon-agenda.server");
    return publicAgenda(data.slug);
  });

/** Public link: the candidate books one free time; capacity and duplicates are enforced in the database. */
export const bookAdmonInterview = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => bookingInput.parse(d))
  .handler(async ({ data }) => {
    const { bookAdmon } = await import("./admon-agenda.server");
    return bookAdmon(data);
  });

export type AdmonBookingRow = {
  id: string; full_name: string; email: string; phone: string; starts_at: string; status: AdmonBookingStatus; lead_id: string | null;
  when: string; whatsappText: string; messages: { kind: string; status: string; scheduled_for: string }[];
};

export const getAdmonAgendaAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db } = await requireAdmonStaff(context.userId, context.supabase, true);
    const { data: rows, error } = await db.from("admon_agendas").select("*").order("created_at").limit(1);
    const row = rows?.[0];
    if (error || !row) throw new Error("No se pudo cargar la agenda ADMON.");
    const agenda: AdmonAgenda = {
      id: row.id, slug: row.slug, title: row.title, active: row.active, timezone: row.timezone, duration_minutes: row.duration_minutes, capacity: row.capacity,
      min_notice_hours: row.min_notice_hours, max_days_ahead: row.max_days_ahead, weekly_hours: (row.weekly_hours ?? {}) as WeeklyHours,
      off_dates: row.off_dates ?? [], meeting_link: row.meeting_link,
    };
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const { data: bookings, error: bookingError } = await db.from("admon_bookings")
      .select("id, full_name, email, phone, starts_at, status, lead_id, admon_booking_messages(kind, status, scheduled_for)")
      .eq("agenda_id", agenda.id).gte("starts_at", since).order("starts_at").limit(500);
    if (bookingError) throw new Error("No se pudieron cargar las entrevistas agendadas.");
    const list: AdmonBookingRow[] = (bookings ?? []).map((b) => {
      const when = formatAgendaTime(b.starts_at, agenda.timezone);
      return {
        id: b.id, full_name: b.full_name, email: b.email, phone: b.phone, starts_at: b.starts_at, status: b.status as AdmonBookingStatus, lead_id: b.lead_id, when,
        whatsappText: whatsappReminderText({ fullName: b.full_name, title: agenda.title, when, meetingLink: agenda.meeting_link }),
        messages: (b.admon_booking_messages ?? []).map((m) => ({ kind: m.kind, status: m.status, scheduled_for: m.scheduled_for })),
      };
    });
    const { admonWhatsappConfigured } = await import("./notify.server");
    return { agenda, bookings: list, whatsappAuto: admonWhatsappConfigured() };
  });

export const saveAdmonAgenda = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => agendaSettingsInput.parse(d))
  .handler(async ({ data, context }) => {
    const { db, email } = await requireAdmonStaff(context.userId, context.supabase, true);
    const { id, ...rest } = data;
    const off_dates = [...new Set(rest.off_dates)].sort();
    const { error } = await db.from("admon_agendas").update({ ...rest, off_dates, updated_by: context.userId, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) throw new Error("No se pudo guardar la agenda.");
    await writeAudit(db, { actorId: context.userId, actorEmail: email, action: "admon.agenda.update", entityType: "admon_agenda", entityId: id, newValue: { ...rest, off_dates } });
    return { ok: true };
  });

export const setAdmonBookingStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), status: z.enum(["scheduled", "canceled", "attended", "no_show"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email } = await requireAdmonStaff(context.userId, context.supabase, true);
    const { error } = await db.from("admon_bookings").update({ status: data.status, status_by: context.userId, status_at: new Date().toISOString() }).eq("id", data.id);
    if (error) throw new Error("No se pudo actualizar la entrevista.");
    await writeAudit(db, { actorId: context.userId, actorEmail: email, action: "admon.agenda.booking_status", entityType: "admon_booking", entityId: data.id, newValue: { status: data.status } });
    return { ok: true };
  });

/** Staff opened WhatsApp with the reminder: record it so nobody sends it twice. */
export const markAdmonWhatsappSent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireAdmonStaff(context.userId, context.supabase, true);
    const { error } = await db.from("admon_booking_messages").upsert({
      booking_id: data.id, kind: "whatsapp_reminder", channel: "whatsapp", scheduled_for: new Date().toISOString(), status: "sent",
      sent_at: new Date().toISOString(), sent_by: context.userId, provider_response: "Enviado manualmente desde la plataforma",
    }, { onConflict: "booking_id,kind" });
    if (error) throw new Error("No se pudo registrar el WhatsApp.");
    return { ok: true };
  });
