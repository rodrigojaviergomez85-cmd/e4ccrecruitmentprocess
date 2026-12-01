import { afterEach, describe, expect, it, vi } from "vitest";
import { admonWhatsappConfigured, sendAdmonWhatsAppViaMake } from "./notify.server.ts";

const input = { to: "+503 7777 8888", body: "TEST PHASE 2", name: "TEST PHASE 2", messageId: "message-1", bookingId: "booking-1", startsAt: "2026-12-02T15:00:00Z", meetingLink: "https://zoom.us/j/97824770369" };
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("ADMON WhatsApp via Make to Respond", () => {
  it.each([["", ""], ["true", ""], ["", "true"], ["false", "true"], ["true", "false"]])("keeps WhatsApp disabled until both confirmations: %s / %s", async (approved, ready) => {
    vi.stubEnv("MAKE_ADMON_WHATSAPP_WEBHOOK_URL", "https://example.test/whatsapp");
    vi.stubEnv("ADMON_WHATSAPP_TEMPLATE_APPROVED", approved);
    vi.stubEnv("ADMON_WHATSAPP_MAKE_READY", ready);
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    expect(admonWhatsappConfigured()).toBe(false);
    expect((await sendAdmonWhatsAppViaMake(input)).ok).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("does not use the email scenario when the WhatsApp webhook is absent", async () => {
    vi.stubEnv("MAKE_ADMON_WHATSAPP_WEBHOOK_URL", "");
    vi.stubEnv("MAKE_RECRUITMENT_WEBHOOK_URL", "https://example.test/email");
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    expect(admonWhatsappConfigured()).toBe(false);
    expect((await sendAdmonWhatsAppViaMake(input)).status).toBe("skipped");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("routes only to Respond through Make with the confirmed Zoom and deduplication key", async () => {
    vi.stubEnv("ADMON_WHATSAPP_TEMPLATE_APPROVED", "true");
    vi.stubEnv("ADMON_WHATSAPP_MAKE_READY", "true");
    vi.stubEnv("MAKE_ADMON_WHATSAPP_WEBHOOK_URL", "https://example.test/whatsapp");
    const fetch = vi.fn().mockResolvedValue(new Response("Accepted", { status: 200 })); vi.stubGlobal("fetch", fetch);
    const result = await sendAdmonWhatsAppViaMake(input);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, options] = fetch.mock.calls[0] ?? [];
    expect(url).toBe("https://example.test/whatsapp");
    expect(options.headers["Content-Type"]).toBe("application/json");
    expect(options.headers["Idempotency-Key"]).toBe("message-1");
    expect(JSON.parse(options.body)).toMatchObject({ route: "admon_whatsapp", provider: "respond", channel: "whatsapp", to: "+50377778888", meeting_link: "https://zoom.us/j/97824770369", message_id: "message-1" });
    expect(result.status).toBe("accepted");
  });
  it("does not report delivery when Make fails", async () => {
    vi.stubEnv("ADMON_WHATSAPP_TEMPLATE_APPROVED", "true");
    vi.stubEnv("ADMON_WHATSAPP_MAKE_READY", "true");
    vi.stubEnv("MAKE_ADMON_WHATSAPP_WEBHOOK_URL", "https://example.test/whatsapp");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("error", { status: 500 })));
    const result = await sendAdmonWhatsAppViaMake(input);
    expect(result.ok).toBe(false);
    expect(result.status).toBe("failed");
  });
});