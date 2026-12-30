import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Loader2, WandSparkles } from "lucide-react";
import { openAssistant } from "@/lib/client-actions";
import { Button } from "@/components/ui/button";
import { errMsg } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/assistant")({
  validateSearch: (s: Record<string, unknown>): { fresh?: boolean } =>
    s["fresh"] === true || s["fresh"] === "1" || s["fresh"] === 1 ? { fresh: true } : {},
  head: () => ({
    meta: [
      { title: "Assistant MS — MS AGENT STUDIO" },
      {
        name: "description",
        content: "Discutez avec l'Assistant MS pour créer et configurer vos agents.",
      },
      { property: "og:title", content: "Assistant MS — MS AGENT STUDIO" },
      { property: "og:description", content: "Créez et configurez vos agents par la discussion." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AssistantEntry,
});

function AssistantEntry() {
  const { fresh } = Route.useSearch();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    openAssistant(fresh === true)
      .then((id) => {
        if (alive)
          void navigate({
            to: "/chat/$conversationId",
            params: { conversationId: id },
            replace: true,
          });
      })
      .catch((e) => alive && setError(errMsg(e)));
    return () => {
      alive = false;
    };
  }, [fresh, navigate]);
  return (
    <div className="grid min-h-[50vh] place-items-center text-center" role="status">
      {error ? (
        <div className="max-w-sm space-y-3">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" onClick={() => window.location.reload()}>
            Réessayer
          </Button>
        </div>
      ) : (
        <div className="space-y-3 text-muted-foreground">
          <WandSparkles className="mx-auto size-8 text-electric" />
          <p className="flex items-center justify-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" /> Ouverture de l'Assistant MS…
          </p>
        </div>
      )}
    </div>
  );
}
