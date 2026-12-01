/** Server-only notification helpers. Never logs secrets or message credentials. */

export type SendResult = {
  ok: boolean;
  /** "accepted" = Make received the request; delivery not confirmed yet. */
  status: "sent" | "accepted" | "skipped" | "failed";
  detail: string;
  httpStatus?: number | null;
};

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
async function sendViaMake(opts: {
  to: string;
  subject: string;
  html: string;
  candidateName?: string;
  result?: string;
  attachment?: { url: string; name: string };
}): Promise<SendResult | null> {
  const url = process.env["MAKE_RECRUITMENT_WEBHOOK_URL"];
  if (!url) return null;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: opts.to,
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
      }),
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

export async function sendEmail(opts: {
  to: string;
  subject: string;
  html: string;
  candidateName?: string;
  result?: string;
  attachment?: { url: string; name: string };
}): Promise<SendResult> {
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
      body: JSON.stringify({ from, to: [opts.to], subject: opts.subject, html: opts.html }),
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

export function respondConfigured(): boolean {
  return Boolean(process.env["RESPOND_IO_API_TOKEN"]);
}

/**
 * WhatsApp through the team's Respond.io workspace: the contact is created or updated first,
 * then the message is sent. With RESPOND_IO_WHATSAPP_TEMPLATE set, an approved template carries
 * the text as its single body variable (required when the candidate has not written in 24 hours).
 */
export async function sendRespondWhatsApp(opts: { to: string; body: string; name?: string }): Promise<SendResult> {
  const token = process.env["RESPOND_IO_API_TOKEN"];
  if (!token) return { ok: false, status: "skipped", detail: "Respond no está conectado" };
  const digits = opts.to.replace(/[^0-9]/g, "");
  if (digits.length < 10) return { ok: false, status: "failed", detail: "Número sin código de país" };
  const contact = `https://api.respond.io/v2/contact/${encodeURIComponent(`phone:+${digits}`)}`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const template = process.env["RESPOND_IO_WHATSAPP_TEMPLATE"];
  const channelId = Number(process.env["RESPOND_IO_CHANNEL_ID"]);
  const message = template
    ? { type: "whatsapp_template", template: { name: template, languageCode: process.env["RESPOND_IO_TEMPLATE_LANGUAGE"] ?? "es", components: [{ type: "body", parameters: [{ type: "text", text: opts.body }] }] } }
    : { type: "text", text: opts.body };
  try {
    const [firstName = "", ...rest] = (opts.name ?? "").trim().split(/\s+/);
    const saved = await fetch(contact.replace("/contact/", "/contact/create_or_update/"), {
      method: "POST", headers, body: JSON.stringify({ firstName: firstName || "Candidato", lastName: rest.join(" "), phone: `+${digits}` }),
    });
    if (!saved.ok) return { ok: false, status: "failed", detail: `Respond contacto ${saved.status}: ${(await saved.text()).slice(0, 200)}`, httpStatus: saved.status };
    const res = await fetch(`${contact}/message`, {
      method: "POST", headers, body: JSON.stringify({ ...(Number.isFinite(channelId) && channelId > 0 ? { channelId } : {}), message }),
    });
    const text = (await res.text()).slice(0, 300);
    if (!res.ok) return { ok: false, status: "failed", detail: `Respond ${res.status}: ${text}`, httpStatus: res.status };
    return { ok: true, status: "sent", detail: "Enviado por Respond", httpStatus: res.status };
  } catch (err) {
    return { ok: false, status: "failed", httpStatus: null, detail: err instanceof Error ? err.message.slice(0, 300) : "Respond error" };
  }
}

export function baseUrl(): string {
  return (
    process.env["PUBLIC_SITE_URL"] ??
    process.env["VITE_PUBLIC_SITE_URL"] ??
    "https://e4ccrecruitmentprocess.lovable.app"
  );
}
