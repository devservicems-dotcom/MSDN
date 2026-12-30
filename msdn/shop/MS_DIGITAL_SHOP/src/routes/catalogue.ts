import { createFileRoute } from "@tanstack/react-router";

// Public catalogue rendered as plain HTML on the server (no app shell), for search engines,
// AI assistants and visitors arriving from a search. See src/lib/public-catalogue.server.ts.
export const Route = createFileRoute("/catalogue")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { catalogueResponse } = await import("@/lib/public-catalogue.server");
        return catalogueResponse(new URL(request.url).searchParams.get("q") ?? "");
      },
    },
  },
});
