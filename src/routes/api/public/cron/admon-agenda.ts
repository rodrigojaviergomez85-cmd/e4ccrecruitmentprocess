import { createFileRoute } from "@tanstack/react-router";

import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/** Scheduled sender for ADMON agenda follow-ups and reminders. Each message row is claimed and sent once. */
export const Route = createFileRoute("/api/public/cron/admon-agenda")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;
        const { dispatchAdmonMessages } = await import("@/lib/admon-agenda.server");
        // The delayed "No pasa" thank-you emails ride on the same schedule; one failing never blocks the other.
        const { dispatchScheduledAdmonThanks } = await import("@/lib/admon-stage-emails.server");
        const [agenda, thanks] = await Promise.allSettled([dispatchAdmonMessages(), dispatchScheduledAdmonThanks()]);
        if (agenda.status === "rejected") throw agenda.reason;
        return Response.json({ ...agenda.value, thanks: thanks.status === "fulfilled" ? thanks.value : { error: true } });
      },
    },
  },
});
