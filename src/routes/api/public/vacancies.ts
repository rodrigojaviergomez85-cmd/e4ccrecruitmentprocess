import { createFileRoute } from "@tanstack/react-router";

import { parseVacancyQuery } from "@/lib/vacancies";

/**
 * Read-only vacancy feed for the Respond.io AI Recruitment Agent.
 * ADMON returns only its external Google Forms application link, never a scheduling link.
 */
export const Route = createFileRoute("/api/public/vacancies")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env["RESPOND_IO_VACANCIES_TOKEN"];
        if (!secret) return new Response("Server configuration error", { status: 500 });
        const token = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
        if (!token) return new Response("Unauthorized", { status: 401 });
        const { createHash, timingSafeEqual } = await import("node:crypto");
        const digest = (value: string) => createHash("sha256").update(value).digest();
        if (!timingSafeEqual(digest(token), digest(secret))) return new Response("Unauthorized", { status: 401 });

        const filters = parseVacancyQuery(new URL(request.url).searchParams);
        if (!filters) return Response.json({ error: "Invalid query parameters" }, { status: 400 });

        try {
          const { readVacancies } = await import("@/lib/vacancies.server");
          const vacancies = await readVacancies(filters, request.url);
          return Response.json(
            { count: vacancies.length, vacancies },
            { headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          console.error("vacancies_read_failed", { message: error instanceof Error ? error.message : String(error) });
          return Response.json({ error: "Could not load vacancies" }, { status: 500 });
        }
      },
    },
  },
});
