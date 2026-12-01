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
        return Response.json(await dispatchAdmonMessages());
      },
    },
  },
});
