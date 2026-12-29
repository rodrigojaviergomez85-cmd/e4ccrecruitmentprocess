/** Server-only notification helpers. Never logs secrets or message credentials. */

export type SendResult = {
  ok: boolean;
  /** "accepted" = Make received the request; delivery not confirmed yet. */
  status: "sent" | "accepted" | "skipped" | "failed";
  detail: string;
  httpStatus?: number | null;
};

/** Temporary safety gate for TEST PHASE 3; remove only after both recipients confirm delivery. */
const TRAINING_NOTICE_SINGLE_EMAIL_TEMPORARILY_DISABLED = true;

/** One email with copies needs the Make scenario to map "cc"; until that is confirmed (TRAINING_NOTICE_SINGLE_EMAIL_READY=true) each person gets their own email so nobody is dropped. */
export function singleEmailWithCopiesReady(): boolean {
  if (TRAINING_NOTICE_SINGLE_EMAIL_TEMPORARILY_DISABLED) return false;
  return !process.env["MAKE_RECRUITMENT_WEBHOOK_URL"] || process.env["TRAINING_NOTICE_SINGLE_EMAIL_READY"] === "true";
}

export function emailConfigured(): boolean {
  return Boolean(process.env["MAKE_RECRUITMENT_WEBHOOK_URL"] ?? process.env["RESEND_API_KEY"]);
}

export function whatsappConfigured(): boolean {
  return Boolean(process.env["WHATSAPP_TOKEN"] && process.env["WHATSAPP_PHONE_NUMBER_ID"]);
}

/**
 * Delivery goes through the Make scenario connected to Microsoft 365 Outlook.
 * The webhook URL lives only in the server environment and is never logged or
 * returned to the browser. Resend stays as a fallback when Make is not set.
 */
export type MakeEmailRecipient = { address: string };

/** Make's Microsoft 365 Outlook module expects Cc as an array of { address } objects. */
export function makeRecipientList(emails: string[]): MakeEmailRecipient[] {
  return emails.map((address) => ({ address }));
}

type EmailOptions = {
  to: string | string[];
  cc?: string[];
  subject: string;
  html: string;
  candidateName?: string;
  result?: string;
  attachment?: { url: string; name: string };
};

/** One primary To; every other recipient travels in Cc as { address } objects. */
export function buildMakeEmailPayload(opts: EmailOptions) {
  const toList = Array.isArray(opts.to) ? opts.to : [opts.to];
  const primary = toList[0] ?? "";
  const ccList = [...new Set([...toList.slice(1), ...(opts.cc ?? [])])];
  const hasCopies = toList.length > 1 || (opts.cc?.length ?? 0) > 0;
  return {
    to: primary,
    ...(hasCopies ? {
      cc: makeRecipientList(ccList),
      to_list: [primary],
      cc_list: ccList,
    } : {}),
    candidate_name: opts.candidateName ?? "",
    result: opts.result ?? "notification",
    subject: opts.subject,
    html_body: opts.html,
    // Make routes on this field with mutually exclusive filters:
    // "standard" -> existing Outlook module; "with_attachment" -> download PDF, then Outlook with attachment.
    route: opts.attachment ? "with_attachment" : "standard",
    has_attachment: Boolean(opts.attachment),
    attachment_url: opts.attachment?.url ?? "",
    attachment_name: opts.attachment?.name ?? "",
  };
}

async function sendViaMake(opts: EmailOptions): Promise<SendResult | null> {
  const url = process.env["MAKE_RECRUITMENT_WEBHOOK_URL"];
  if (!url) return null;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildMakeEmailPayload(opts)),
    });
    const text = (await res.text()).slice(0, 300);
    if (!res.ok) return { ok: false, status: "failed", detail: `mail relay ${res.status}: ${text}`, httpStatus: res.status };
    return { ok: true, status: "accepted", detail: text ? `Solicitud recibida por Make: ${text}` : "Solicitud recibida por Make", httpStatus: res.status };
  } catch (err) {
    return {
      ok: false,
      status: "failed",
      httpStatus: null,
      detail: err instanceof Error ? err.message.slice(0, 300) : "mail relay error",
    };
  }
}

export async function sendEmail(opts: EmailOptions): Promise<SendResult> {
  const viaMake = await sendViaMake(opts);
  if (viaMake) return viaMake;
  // Never send an attachment-required email through a path that would drop the file.
  if (opts.attachment) return { ok: false, status: "failed", detail: "Attachment delivery requires the Make scenario" };
  const key = process.env["RESEND_API_KEY"];
  if (!key) return { ok: false, status: "skipped", detail: "Email not configured" };
  const from = process.env["EMAIL_FROM"] ?? "E4CC Recruitment <onboarding@resend.dev>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: Array.isArray(opts.to) ? opts.to : [opts.to], ...(opts.cc?.length ? { cc: opts.cc } : {}), subject: opts.subject, html: opts.html }),
    });
    const text = (await res.text()).slice(0, 500);
    if (!res.ok) return { ok: false, status: "failed", detail: `email ${res.status}: ${text}` };
    return { ok: true, status: "sent", detail: "email accepted" };
  } catch (err) {
    return {
      ok: false,
      status: "failed",
      detail: err instanceof Error ? err.message.slice(0, 300) : "email error",
    };
  }
}

export async function sendWhatsApp(opts: { to: string; body: string }): Promise<SendResult> {
  const token = process.env["WHATSAPP_TOKEN"];
  const phoneId = process.env["WHATSAPP_PHONE_NUMBER_ID"];
  if (!token || !phoneId) {
    return { ok: false, status: "skipped", detail: "WhatsApp not configured" };
  }
  try {
    const res = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: opts.to.replace(/[^0-9]/g, ""),
        type: "text",
        text: { body: opts.body },
      }),
    });
    const text = (await res.text()).slice(0, 500);
    if (!res.ok) return { ok: false, status: "failed", detail: `whatsapp ${res.status}: ${text}` };
    return { ok: true, status: "sent", detail: "whatsapp accepted" };
  } catch (err) {
    return {
      ok: false,
      status: "failed",
      detail: err instanceof Error ? err.message.slice(0, 300) : "whatsapp error",
    };
  }
}

export function admonWhatsappConfigured(): boolean {
  return Boolean(process.env["MAKE_ADMON_WHATSAPP_WEBHOOK_URL"])
    && process.env["ADMON_WHATSAPP_TEMPLATE_APPROVED"] === "true"
    && process.env["ADMON_WHATSAPP_MAKE_READY"] === "true";
}

/**
 * Dedicated Make scenario reuses its Respond connection and approved WhatsApp template.
 * Never fall back to the email webhook: its Outlook routes must remain untouched.
 * The message row ID is the idempotency key that Make must deduplicate before sending.
 */
export async function sendAdmonWhatsAppViaMake(opts: { to: string; body: string; name?: string; messageId: string; bookingId: string; startsAt: string; meetingLink: string }): Promise<SendResult> {
  const url = process.env["MAKE_ADMON_WHATSAPP_WEBHOOK_URL"];
  if (!url) return { ok: false, status: "skipped", detail: "Falta conectar Make a Respond" };
  if (!admonWhatsappConfigured()) return { ok: false, status: "skipped", detail: "WhatsApp en pausa: falta aprobación de plantilla y confirmación de Make" };
  const digits = opts.to.replace(/[^0-9]/g, "");
  if (digits.length < 10) return { ok: false, status: "failed", detail: "Número sin código de país" };
  try {
    const res = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": opts.messageId },
      body: JSON.stringify({
        route: "admon_whatsapp", provider: "respond", channel: "whatsapp", result: "admon_agenda_whatsapp_reminder",
        message_id: opts.messageId, booking_id: opts.bookingId, to: `+${digits}`, candidate_name: opts.name ?? "",
        message_body: opts.body, starts_at: opts.startsAt, meeting_link: opts.meetingLink,
      }),
    });
    if (!res.ok) return { ok: false, status: "failed", detail: `Make WhatsApp: error ${res.status}`, httpStatus: res.status };
    return { ok: true, status: "accepted", detail: "Recordatorio recibido por Make para Respond; entrega no confirmada", httpStatus: res.status };
  } catch (err) {
    return { ok: false, status: "failed", httpStatus: null, detail: "No se pudo contactar Make para WhatsApp" };
  }
}

export function baseUrl(): string {
  return (
    process.env["PUBLIC_SITE_URL"] ??
    process.env["VITE_PUBLIC_SITE_URL"] ??
    "https://e4ccrecruitmentprocess.lovable.app"
  );
}
