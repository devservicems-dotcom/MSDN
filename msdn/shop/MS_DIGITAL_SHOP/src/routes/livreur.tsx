import { createFileRoute } from "@tanstack/react-router";
import { CourierPortalApp } from "@/components/shop/CourierPortal";

export const Route = createFileRoute("/livreur")({
  head: () => ({
    meta: [
      { title: "Espace livreur · MS CHOP" },
      { name: "description", content: "Portail indépendant des livreurs partenaires MS Digital Network." },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: CourierLanding,
});

function CourierLanding() {
  return <CourierPortalApp />;
}
