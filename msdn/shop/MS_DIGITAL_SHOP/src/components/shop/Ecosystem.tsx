import type { ReactElement } from "react";
import {
  ArrowUpRight,
  Bot,
  BrainCircuit,
  Landmark,
  Newspaper,
  Smartphone,
  UserRound,
  Globe,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

// Every MSDN application mentions the others with a redirect button.
// Keep this list in sync with the "Écosystème" block of the member, founder and AI Manager apps.
interface EcosystemApp {
  name: string;
  description: string;
  action: string;
  url: string;
  icon: LucideIcon;
  restricted: boolean;
}

export const ECOSYSTEM_APPS: Array<EcosystemApp> = [
  {
    name: "MS Digital Network · Espace Membres",
    description: "Votre compte, vos Pass, formations, e-books, réseau, messages et portefeuille.",
    action: "Ouvrir mon espace",
    url: "https://msdigitalnetwork.site/utilisateur/",
    icon: UserRound,
    restricted: false,
  },
  {
    name: "MSDN Web Builder",
    description: "Créez, hébergez et mettez à jour vos sites et applications web avec votre compte MSDN.",
    action: "Ouvrir Web Builder",
    url: "https://msdigitalnetwork.site/builder/",
    icon: Globe,
    restricted: false,
  },
  {
    name: "Conseils & actualités",
    description: "Guides pour lancer et développer un business en ligne au Niger et en Afrique.",
    action: "Lire les guides",
    url: "https://msdigitalnetwork.site/conseils/",
    icon: Newspaper,
    restricted: false,
  },
  {
    name: "Applications & projets",
    description: "Les applications et projets publiés par l’équipe MS Digital Network.",
    action: "Voir les applications",
    url: "https://msdigitalnetwork.site/applications/",
    icon: Smartphone,
    restricted: false,
  },
  {
    name: "Connecteur Claude (IA)",
    description: "Vendeurs : reliez l’assistant Claude à votre boutique depuis « Ma boutique ».",
    action: "Voir le guide vendeur",
    url: "https://msdigitalnetwork.site/conseils/vendre-produits-digitaux-mobile-money/",
    icon: Bot,
    restricted: false,
  },
  {
    name: "Centre Fondateur",
    description: "Pilotage, validations, finances et Growth Engine. Réservé à la direction.",
    action: "Accès direction",
    url: "https://msdn-fondateur.msdigitalnetwork.workers.dev/fondateur/",
    icon: Landmark,
    restricted: true,
  },
  {
    name: "MSDN AI Manager",
    description: "Centre de contrôle assisté par IA. Réservé au Fondateur.",
    action: "Accès direction",
    url: "https://msdigitalnetwork.site/ia/",
    icon: BrainCircuit,
    restricted: true,
  },
];

export function EcosystemSection({ compact = false }: { compact?: boolean }): ReactElement {
  return (
    <section className="space-y-4" aria-label="Applications MS Digital Network">
      <div className={compact ? "space-y-1" : "space-y-2 text-center"}>
        {!compact && (
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
            L’écosystème MSDN
          </p>
        )}
        <h2 className={compact ? "text-xl font-bold" : "text-2xl font-extrabold sm:text-4xl"}>
          Toutes les applications MS Digital Network
        </h2>
        <p className="text-sm text-muted-foreground">
          Un seul compte, plusieurs applications reliées. Domaine officiel unique :
          msdigitalnetwork.site.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ECOSYSTEM_APPS.filter((app) => !app.restricted).map((app) => (
          <article
            key={app.name}
            className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4 transition duration-300 hover:-translate-y-1 hover:border-primary/50 hover:shadow-glow"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-secondary text-primary">
              <app.icon className="h-5 w-5" aria-hidden />
            </span>
            <h3 className="text-base font-bold leading-snug">{app.name}</h3>
            {app.restricted && (
              <span className="self-start rounded-full border border-border bg-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-foreground">
                Réservé à la direction
              </span>
            )}
            <p className="flex-1 text-sm text-muted-foreground">{app.description}</p>
            <a
              href={app.url}
              rel={app.restricted ? "nofollow noopener" : "noopener"}
              className={
                app.restricted
                  ? "inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-border px-4 text-sm font-semibold text-foreground transition hover:border-primary/60"
                  : "inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-brand px-4 text-sm font-semibold text-primary-foreground shadow-glow transition hover:opacity-90"
              }
            >
              {app.action} <ArrowUpRight className="h-4 w-4" aria-hidden />
            </a>
          </article>
        ))}
      </div>
    </section>
  );
}
