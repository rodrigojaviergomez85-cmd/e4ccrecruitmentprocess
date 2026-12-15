import { afterEach, expect, it, vi } from "vitest";
import { dispatchAdmonMessages } from "./admon-agenda.server.ts";

const { from, update, query } = vi.hoisted(() => {
  const update = vi.fn();
  const query = { select: vi.fn(), eq: vi.fn(), lte: vi.fn(), lt: vi.fn(), limit: vi.fn(), update };
  for (const name of ["select", "eq", "lte", "lt"]) query[name].mockReturnValue(query);
  return { from: vi.fn().mockReturnValue(query), update, query };
});
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from } }));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("leaves paused WhatsApp pending without claiming, skipping expired bookings or sending", async () => {
  vi.stubEnv("MAKE_ADMON_WHATSAPP_WEBHOOK_URL", "https://example.test/whatsapp");
  vi.stubEnv("ADMON_WHATSAPP_TEMPLATE_APPROVED", "false");
  vi.stubEnv("ADMON_WHATSAPP_MAKE_READY", "false");
  query.limit.mockResolvedValue({ data: [{ id: "pending-reminder", channel: "whatsapp", attempts: 0, admon_bookings: null }], error: null });
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  const totals = await dispatchAdmonMessages();
  expect(totals.waiting).toBe(1);
  expect(totals.sent).toBe(0);
  expect(totals.skipped).toBe(0);
  expect(update).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("records 200 Accepted as reception only, with no sent timestamp", async () => {
  vi.stubEnv("MAKE_ADMON_WHATSAPP_WEBHOOK_URL", "https://example.test/whatsapp");
  vi.stubEnv("ADMON_WHATSAPP_TEMPLATE_APPROVED", "true");
  vi.stubEnv("ADMON_WHATSAPP_MAKE_READY", "true");
  query.limit.mockResolvedValue({ data: [{ id: "message-1", booking_id: "booking-1", kind: "whatsapp_reminder", channel: "whatsapp", attempts: 0,
    admon_bookings: { full_name: "TEST PHASE 2", phone: "+50377778888", starts_at: "2099-12-02T15:00:00Z", status: "scheduled",
      admon_agendas: { title: "Agente de Atención al Cliente en Español", timezone: "America/El_Salvador", meeting_link: "https://zoom.us/j/97824770369" } } }], error: null });
  query.select.mockImplementation((columns) => columns === "id" ? Promise.resolve({ data: [{ id: "message-1" }] }) : query);
  update.mockReturnValue(query);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Accepted", { status: 200 })));
  const totals = await dispatchAdmonMessages();
  expect(totals.accepted).toBe(1);
  expect(totals.sent).toBe(0);
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: "accepted", sent_at: null }));
  const request = vi.mocked(fetch).mock.calls[0];
  const body = String(request?.[1]?.body);
  expect(body).toContain("AGENTE DE VENTAS Y ATENCION AL CLIENTE");
  expect(body).not.toContain("Agente de Atención al Cliente en Español");
});