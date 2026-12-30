import { createFileRoute } from "@tanstack/react-router";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export const Route = createFileRoute("/api/public/shop-cloud-sign")({
  server: {
    handlers: {
      GET: async () => {
        const { cloudinaryStatus } = await import("@/lib/cloudinary.server");
        return Response.json(await cloudinaryStatus(), NO_STORE);
      },
      POST: async ({ request }) => {
        const { signCloudinaryUpload } = await import("@/lib/cloudinary.server");
        const { shopResponse } = await import("@/lib/firebase-admin.server");
        return shopResponse(async () =>
          Response.json(await signCloudinaryUpload(request), NO_STORE),
        );
      },
    },
  },
});
