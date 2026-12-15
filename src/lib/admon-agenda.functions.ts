import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireAdmonStaff } from "./admon.functions";
import { agendaSettingsInput, bookingInput, formatAgendaTime, whatsappReminderText, type AdmonAgenda, type AdmonBookingStatus } from "./admon-agenda";
import type { WeeklyHours } from "./interviews";
import { writeAudit } from "./audit.server";
import { bookingScreeningCandidate, bookingScreeningCv } from "./admon-booking-screening";
import { ADMON_SALES_SERVICE_POSITION, canonicalAdmonPosition } from "./admon";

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
      id: row.id, slug: row.slug, title: canonicalAdmonPosition(row.title), active: row.active, timezone: row.timezone, duration_minutes: row.duration_minutes, capacity: row.capacity,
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

/** Open the booked person's interview without sending messages or changing attendance. */
export const startAdmonBookingScreening = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, email, canScreen } = await requireAdmonStaff(context.userId, context.supabase, true);
    if (!canScreen) throw new Error("No tienes permiso para iniciar Screening.");
    const { data: booking, error } = await db.from("admon_bookings").select("id, full_name, email, phone, lead_id, status, admon_agendas(title)").eq("id", data.id).single();
    if (error || !booking) throw new Error("No se encontró la cita.");
    if (booking.status === "canceled") throw new Error("Esta cita está cancelada.");
    const leadQuery = db.from("admon_leads").select("id, candidate_id, full_name, email, phone, country, branch, position, cv_link");
    const { data: leads, error: leadError } = booking.lead_id
      ? await leadQuery.eq("id", booking.lead_id).limit(1)
      : await leadQuery.eq("email", booking.email).order("submitted_at", { ascending: false }).limit(1);
    if (leadError) throw new Error("No se pudo consultar el CV de Leads.");
    const lead = leads?.[0];
    let candidate: { id: string; cv_link: string } | undefined;
    if (lead?.candidate_id) {
      const { data: linked, error: linkedError } = await db.from("admon_candidates").select("id, cv_link").eq("id", lead.candidate_id).maybeSingle();
      if (linkedError) throw new Error("No se pudo consultar el expediente.");
      candidate = linked ?? undefined;
    }
    for (let from = 0; !candidate; from += 500) {
      const { data: rows, error: findError } = await db.from("admon_candidates").select("id, email, phone, source_lead_id, cv_link").order("created_at", { ascending: false }).order("id").range(from, from + 499);
      if (findError) throw new Error("No se pudo buscar el expediente existente.");
      candidate = bookingScreeningCandidate({ ...booking, lead_id: lead?.id ?? booking.lead_id }, rows ?? []);
      if (!rows || rows.length < 500) break;
    }
    if (!candidate) {
      // The booking UUID is stable: repeated/concurrent clicks on this appointment create one file.
      const { data: created, error: createError } = await db.from("admon_candidates").insert({
        id: booking.id, full_name: lead?.full_name || booking.full_name, email: booking.email, phone: booking.phone,
        country: lead?.country ?? "", branch: lead?.branch ?? "", position: canonicalAdmonPosition(lead?.position || booking.admon_agendas?.title || ADMON_SALES_SERVICE_POSITION),
        cv_link: bookingScreeningCv("", lead?.cv_link), source_lead_id: lead?.id ?? null, created_by: context.userId,
      }).select("id, cv_link").single();
      if (createError) {
        if (createError.code !== "23505") throw new Error("No se pudo abrir la entrevista.");
        let winner = db.from("admon_candidates").select("id, cv_link");
        winner = lead ? winner.eq("source_lead_id", lead.id) : winner.eq("id", booking.id);
        const { data: existing } = await winner.maybeSingle();
        if (!existing) throw new Error("Actualiza la agenda e intenta nuevamente.");
        candidate = existing;
      } else candidate = created;
    }
    if (!candidate) throw new Error("No se pudo abrir el expediente.");
    const cv = bookingScreeningCv(candidate.cv_link, lead?.cv_link);
    if (cv && !candidate.cv_link) {
      const { error: cvError } = await db.from("admon_candidates").update({ cv_link: cv }).eq("id", candidate.id).eq("cv_link", "");
      if (cvError) throw new Error("No se pudo guardar el enlace del CV.");
    }
    await writeAudit(db, { actorId: context.userId, actorEmail: email, action: "admon.agenda.open_screening", entityType: "admon_candidate", entityId: candidate.id, details: { bookingId: booking.id } });
    return { id: candidate.id };
  });

/** Legacy action must never treat opening a WhatsApp link as proof of sending. */
export const markAdmonWhatsappSent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context }) => {
    await requireAdmonStaff(context.userId, context.supabase, true);
    throw new Error("No se puede marcar WhatsApp como enviado sin confirmación de Respond.");
  });
