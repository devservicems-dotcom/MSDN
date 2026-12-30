import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { AuthProvider } from "@/components/growth/auth";
import { Toaster } from "@/components/ui/sonner";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page introuvable</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Cette page n’existe pas ou a été déplacée.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Retour à l’accueil
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Cette page ne s’est pas chargée
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Une erreur est survenue. Réessaie ou reviens à l’accueil.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Réessayer
          </button>
          <a
            href="/growth/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Retour à l’accueil
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "MSDN AI GROWTH — MS DIGITAL NETWORK" },
      { name: "description", content: "Plateforme privée de MS DIGITAL NETWORK : formations, contenus et diffusion automatique sur Telegram." },
      { name: "author", content: "MS DIGITAL NETWORK" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "theme-color", content: "#071426" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "MSDN AI Growth" },
      { property: "og:title", content: "MSDN AI GROWTH — MS DIGITAL NETWORK" },
      { property: "og:description", content: "Intelligent Growth. Automated Content. Digital Education." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/growth/favicon.svg", type: "image/svg+xml" },
      { rel: "manifest", href: "/growth/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/growth/icons/icon-192.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&family=Sora:wght@500;600;700&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useEffect(() => {
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/growth/sw.js", { scope: "/growth/", updateViaCache: "none" }).catch(() => {});

    // Après un déploiement, un onglet ouvert peut encore posséder un ancien
    // manifest et demander un chunk supprimé. Sans récupération, toute
    // navigation vers une route chargée à la demande tombe dans la boundary
    // globale. Recharge une seule fois pour obtenir le bundle courant.
    const reloadKey = "msdn-growth-chunk-reload-at";
    const recover = (event: Event) => {
      // Vite emits a CustomEvent whose payload.error contains the failed import.
      // Browsers emit unhandledrejection with reason instead. Support both shapes.
      const candidate = event as Event & {
        reason?: unknown;
        payload?: { error?: unknown };
        detail?: { error?: unknown };
      };
      const failure = candidate.reason ?? candidate.payload?.error ?? candidate.detail?.error;
      const message = failure instanceof Error
        ? failure.message
        : typeof failure === "string"
          ? failure
          : String(failure ?? "");
      if (!/dynamically imported module|importing a module script|Loading chunk|Failed to fetch|preload/i.test(message)) return;

      event.preventDefault();
      // Avoid an infinite reload loop if the deployed asset is genuinely missing.
      // sessionStorage can be blocked in private browsing, so it must never break recovery.
      let previous = 0;
      try {
        previous = Number(sessionStorage.getItem(reloadKey) ?? 0);
      } catch {
        // Continue with the visible error boundary if storage is unavailable.
      }
      const now = Date.now();
      if (previous > 0 && now - previous < 60_000) return;
      try {
        sessionStorage.setItem(reloadKey, String(now));
      } catch {
        // Reload once even when storage is unavailable.
      }
      window.location.reload();
    };
    window.addEventListener("vite:preloadError", recover);
    window.addEventListener("unhandledrejection", recover);
    return () => {
      window.removeEventListener("vite:preloadError", recover);
      window.removeEventListener("unhandledrejection", recover);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <AuthProvider>
        <Outlet />
      </AuthProvider>
      <Toaster position="top-center" richColors />
    </QueryClientProvider>
  );
}
