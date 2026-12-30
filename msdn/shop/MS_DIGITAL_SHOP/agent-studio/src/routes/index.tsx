import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Bot,
  Clapperboard,
  Code2,
  FolderKanban,
  Lock,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wallet,
  Workflow,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/app/logo";
import { useAuth } from "@/hooks/use-auth";
import { PresentationVideo } from "@/components/presentation-video";

const ORIGIN = "https://ms-agent-studio.msdigitalnetwork.workers.dev";
const TITLE = "MS AGENT STUDIO — Créez vos agents IA | Imaginez. Créez. Automatisez. Réalisez.";
const DESCRIPTION =
  "MS AGENT STUDIO, le studio d’agents IA de MS DIGITAL NETWORK : créez un agent, donnez-lui une mission en français et suivez chaque étape. Rédaction, code, vidéo, automatisation, depuis votre téléphone.";

const FAQ: Array<{ q: string; a: string }> = [
  {
    q: "Qu’est-ce que MS AGENT STUDIO ?",
    a: "Un studio pour créer vos propres agents IA. Vous décrivez la mission en français, l’agent choisit le bon modèle, exécute les étapes et vous montre le résultat.",
  },
  {
    q: "Faut-il payer pour l’utiliser ?",
    a: "Le studio démarre en mode gratuit uniquement : aucune dépense n’est possible sans votre accord. Les quotas sont ceux de vos propres comptes d’IA.",
  },
  {
    q: "Que peut faire un agent ?",
    a: "Rédiger un e-book, écrire et corriger du code, analyser un dossier, préparer un script vidéo, monter une vidéo, publier un produit sur MS CHOP ou automatiser une tâche répétitive.",
  },
  {
    q: "Est-ce que cela marche sur téléphone ?",
    a: "Oui. Le studio est pensé d’abord pour le téléphone et s’installe sur l’écran d’accueil. Un guide pas à pas explique comment relier votre téléphone pour exécuter des tâches.",
  },
];

const JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      "@id": `${ORIGIN}/#app`,
      name: "MS AGENT STUDIO",
      alternateName: ["MS Agent IA", "MS Agent Studio", "MS Code"],
      url: `${ORIGIN}/`,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Android, iOS, Web",
      inLanguage: "fr",
      description: DESCRIPTION,
      slogan: "Imaginez. Créez. Automatisez. Réalisez.",
      offers: { "@type": "Offer", price: "0", priceCurrency: "XOF" },
      publisher: {
        "@type": "Organization",
        "@id": "https://msdigitalnetwork.site/#organization",
        name: "MS Digital Network",
        url: "https://msdigitalnetwork.site",
      },
    },
    {
      "@type": "FAQPage",
      "@id": `${ORIGIN}/#faq`,
      mainEntity: FAQ.map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: { "@type": "Answer", text: item.a },
      })),
    },
  ],
});

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      {
        name: "keywords",
        content:
          "MS Agent Studio, MS Agent IA, agent IA Afrique, créer un agent IA, assistant IA en français, IA Niger, automatisation IA, générateur de code IA, MS Code, créer un site avec l’IA, création vidéo IA, agent IA gratuit, MS Digital Network",
      },
      { name: "robots", content: "index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1" },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { property: "og:locale", content: "fr_FR" },
      { property: "og:site_name", content: "MS AGENT STUDIO · MS DIGITAL NETWORK" },
      { property: "og:url", content: `${ORIGIN}/` },
      { property: "og:image", content: `${ORIGIN}/media/studio-poster.jpg` },
      { property: "og:video", content: `${ORIGIN}/media/studio.mp4` },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESCRIPTION },
      { name: "twitter:image", content: `${ORIGIN}/media/studio-poster.jpg` },
    ],
    links: [{ rel: "canonical", href: `${ORIGIN}/` }],
    scripts: [{ type: "application/ld+json", children: JSON_LD }],
  }),
  component: Landing,
});

const PILLARS = [
  {
    icon: Bot,
    title: "Agents IA",
    slogan: "Une mission, un agent.",
    text: "Donnez un rôle, des consignes et des compétences. Votre agent rédige, analyse, répond et agit pour vous.",
  },
  {
    icon: Code2,
    title: "MS Code",
    slogan: "Décrivez. Il construit.",
    text: "Sites, applications et scripts créés à partir d’une simple description. L’agent écrit le code, l’explique et le corrige.",
  },
  {
    icon: Clapperboard,
    title: "Studio de création",
    slogan: "De l’idée à la vidéo.",
    text: "Scripts, storyboards, visuels, voix et montage : vos contenus prêts à publier sur vos réseaux.",
  },
  {
    icon: Workflow,
    title: "Automatisation",
    slogan: "Le travail répétitif, c’est fini.",
    text: "Reliez vos services, programmez vos tâches et laissez vos agents travailler pendant que vous avancez.",
  },
];

const PROMISES = [
  {
    icon: Wallet,
    title: "Gratuit uniquement, par défaut",
    text: "Plafond de dépense à zéro : rien ne peut être facturé sans votre autorisation.",
  },
  {
    icon: ShieldCheck,
    title: "Vous gardez la main",
    text: "Suppression, publication, envoi : l’agent s’arrête et attend votre accord.",
  },
  {
    icon: Sparkles,
    title: "Le bon modèle, tout seul",
    text: "Le studio choisit le modèle adapté à la tâche et bascule sur un autre en cas de panne.",
  },
  {
    icon: FolderKanban,
    title: "Projets et fichiers",
    text: "Vos dossiers, vos versions et vos exports rangés au même endroit.",
  },
  {
    icon: Smartphone,
    title: "Pensé pour le téléphone",
    text: "S’installe sur l’écran d’accueil. Guide pas à pas pour relier votre téléphone.",
  },
  {
    icon: Lock,
    title: "Vos clés restent les vôtres",
    text: "Vos accès sont chiffrés et ne sont jamais partagés.",
  },
];

const STEPS = [
  ["Imaginez", "Décrivez ce que vous voulez obtenir, en français, comme à un collègue."],
  ["Créez", "Choisissez un modèle d’agent prêt à l’emploi ou composez le vôtre."],
  ["Automatisez", "L’agent enchaîne les étapes et vous montre chaque action."],
  ["Réalisez", "Récupérez le résultat : texte, site, vidéo ou produit publié."],
];

function Landing() {
  const { user, loading } = useAuth();
  const enter = user ? "/dashboard" : "/auth";
  return (
    <div className="relative min-h-dvh overflow-hidden">
      <header className="absolute inset-x-0 top-0 z-20 mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Logo />
        <Button asChild variant="outline" size="sm" className="tap border-white/30 bg-black/30 backdrop-blur">
          <Link to={enter}>{user ? "Ouvrir le studio" : "Se connecter"}</Link>
        </Button>
      </header>

      <main>
        <section className="relative flex min-h-[92svh] items-end overflow-hidden">
          <video
            className="absolute inset-0 h-full w-full object-cover"
            src="/media/studio.mp4"
            poster="/media/studio-poster.jpg"
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            aria-hidden
          />
          <div
            className="absolute inset-0 bg-gradient-to-b from-background/50 via-background/40 to-background"
            aria-hidden
          />
          <div className="relative mx-auto w-full max-w-6xl px-5 pb-12 pt-32">
            <p className="animate-rise inline-flex items-center gap-2 rounded-full border border-electric/40 bg-background/60 px-3 py-1 text-xs font-medium text-electric backdrop-blur">
              <Sparkles className="size-3.5" /> Un projet de MS DIGITAL NETWORK
            </p>
            <h1
              className="animate-rise mt-5 text-[2.7rem] font-bold leading-[1.02] sm:text-6xl lg:text-7xl"
              style={{ animationDelay: "60ms" }}
            >
              Imaginez. Créez.
              <br />
              <span className="text-brand">Automatisez. Réalisez.</span>
            </h1>
            <p
              className="animate-rise mt-5 max-w-xl text-base text-foreground/85 sm:text-lg"
              style={{ animationDelay: "120ms" }}
            >
              MS AGENT STUDIO, le studio d’agents IA né en Afrique. Créez un agent, confiez-lui une
              mission en français et suivez chaque étape, depuis votre téléphone.
            </p>
            <div className="animate-rise mt-7 flex flex-wrap gap-3" style={{ animationDelay: "180ms" }}>
              <Button
                asChild
                size="lg"
                className="bg-brand tap h-14 border-0 px-7 text-base text-primary-foreground shadow-glow hover:opacity-95"
              >
                <Link to={enter}>{user ? "Ouvrir mon studio" : "Créer mon premier agent"}</Link>
              </Button>
              {!user && !loading && (
                <Button asChild size="lg" variant="outline" className="tap h-14 bg-background/50 px-7 text-base backdrop-blur">
                  <a href="#decouvrir">Découvrir le studio</a>
                </Button>
              )}
            </div>
            <p className="animate-rise mt-4 text-xs text-muted-foreground" style={{ animationDelay: "240ms" }}>
              Connexion avec votre compte MS DIGITAL NETWORK. Mode gratuit activé par défaut.
            </p>
          </div>
        </section>

        <div className="relative mx-auto max-w-6xl px-5 pb-20">
          <div className="grid-fade pointer-events-none absolute inset-0" aria-hidden />

          <section id="decouvrir" aria-labelledby="pillars" className="relative scroll-mt-6 pt-14">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-gold">Quatre ateliers</p>
            <h2 id="pillars" className="mt-2 text-3xl font-bold sm:text-4xl">
              Un seul studio pour tout créer.
            </h2>
            <div className="mt-7 grid gap-4 sm:grid-cols-2">
              {PILLARS.map((p, i) => (
                <article
                  key={p.title}
                  className="glass card-interactive animate-rise rounded-3xl p-6"
                  style={{ animationDelay: `${i * 60}ms` }}
                >
                  <div className="bg-brand mb-4 grid size-12 place-items-center rounded-2xl text-primary-foreground shadow-glow">
                    <p.icon className="size-6" />
                  </div>
                  <h3 className="text-xl font-bold">{p.title}</h3>
                  <p className="mt-1 text-sm font-semibold text-electric">{p.slogan}</p>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{p.text}</p>
                </article>
              ))}
            </div>
          </section>

          <div className="relative pt-16">
            <PresentationVideo />
          </div>

          <section aria-labelledby="steps" className="relative pt-16">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-gold">Comment ça marche</p>
            <h2 id="steps" className="mt-2 text-3xl font-bold sm:text-4xl">
              Quatre mots, quatre étapes.
            </h2>
            <ol className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map(([title, text], i) => (
                <li key={title} className="glass rounded-3xl p-5">
                  <span className="text-brand font-display text-4xl font-bold">0{i + 1}</span>
                  <h3 className="mt-2 text-lg font-bold">{title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="promises" className="relative pt-16">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-gold">Sous votre contrôle</p>
            <h2 id="promises" className="mt-2 text-3xl font-bold sm:text-4xl">
              Puissant, mais jamais sans vous.
            </h2>
            <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {PROMISES.map((f) => (
                <article key={f.title} className="glass card-interactive rounded-2xl p-5">
                  <div className="mb-3 grid size-10 place-items-center rounded-xl bg-primary/20 text-electric">
                    <f.icon className="size-5" />
                  </div>
                  <h3 className="text-sm font-semibold">{f.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{f.text}</p>
                </article>
              ))}
            </div>
          </section>

          <section aria-labelledby="faq" className="relative pt-16">
            <h2 id="faq" className="text-3xl font-bold sm:text-4xl">
              Questions fréquentes
            </h2>
            <div className="mt-6 space-y-3">
              {FAQ.map((item) => (
                <details key={item.q} className="glass group rounded-2xl px-5 py-4">
                  <summary className="cursor-pointer list-none font-semibold">{item.q}</summary>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
                </details>
              ))}
            </div>
          </section>

          <section className="bg-brand relative mt-16 overflow-hidden rounded-3xl p-8 text-center text-primary-foreground shadow-glow sm:p-12">
            <h2 className="text-3xl font-bold sm:text-4xl">Votre premier agent vous attend.</h2>
            <p className="mx-auto mt-3 max-w-lg text-sm opacity-90 sm:text-base">
              Connectez-vous avec votre compte MS DIGITAL NETWORK et lancez votre première mission.
            </p>
            <Button asChild size="lg" variant="secondary" className="tap mt-6 h-14 px-8 text-base">
              <Link to={enter}>{user ? "Ouvrir mon studio" : "Commencer maintenant"}</Link>
            </Button>
          </section>
        </div>
      </main>

      <footer className="relative border-t border-border px-5 py-8 text-center text-xs text-muted-foreground">
        <p>MS AGENT STUDIO · un projet de MS DIGITAL NETWORK</p>
        <nav aria-label="Écosystème MS DIGITAL NETWORK" className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-2">
          <a href="https://msdigitalnetwork.site/" className="hover:text-foreground">MS Digital Network</a>
          <a href="https://msdigitalnetwork.site/shop/" className="hover:text-foreground">Boutique MS CHOP</a>
          <a href="https://msdigitalnetwork.site/utilisateur/" className="hover:text-foreground">Espace Membres</a>
          <a href="https://msdigitalnetwork.site/conseils/" className="hover:text-foreground">Conseils</a>
        </nav>
      </footer>
    </div>
  );
}
