import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  Eye,
  EyeOff,
  FolderOpen,
  GraduationCap,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Send,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { useAuth } from "@/components/growth/auth";
import { Brand } from "@/components/growth/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authErrorMessage, signIn } from "@/lib/growth/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Connexion Fondateur — MSDN AI GROWTH" },
      {
        name: "description",
        content:
          "MSDN AI GROWTH : la plateforme privée de MS DIGITAL NETWORK pour créer, organiser et diffuser les formations sur Telegram.",
      },
      { property: "og:title", content: "MSDN AI GROWTH — MS DIGITAL NETWORK" },
      {
        property: "og:description",
        content: "Intelligent Growth. Automated Content. Digital Education.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LoginPage,
});

const STEPS = [
  {
    icon: FolderOpen,
    title: "Tes documents",
    text: "PDF, ZIP, textes et images déposés dans la bibliothèque.",
  },
  {
    icon: GraduationCap,
    title: "Formation rédigée par l’IA",
    text: "Programme, leçons détaillées, idées pratiques et projet guidé avec l’IA.",
  },
  {
    icon: ShieldCheck,
    title: "Ta validation",
    text: "Rien ne part sans ton accord : tu relis, tu approuves.",
  },
  {
    icon: Send,
    title: "Diffusion sur Telegram",
    text: "Chaque leçon est envoyée à la date et à l’heure prévues.",
  },
];

function LoginPage() {
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (ready && user) void navigate({ to: "/app" });
  }, [ready, user, navigate]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await signIn(email.trim(), password);
    } catch (cause) {
      setError(authErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-stage relative min-h-dvh overflow-hidden bg-background">
      <div className="login-grid pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative mx-auto grid min-h-dvh w-full max-w-6xl content-start gap-6 px-5 pb-10 pt-5 lg:grid-cols-[1.05fr_0.95fr] lg:content-center lg:gap-14 lg:px-8 lg:py-10">
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 lg:col-span-2">
          <Brand />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/70 px-3 py-1 text-[11px] font-medium text-muted-foreground">
            <Lock className="h-3 w-3 text-accent" aria-hidden />
            Accès privé
          </span>
        </header>

        <section className="animate-rise lg:self-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold">
            MS Digital Network · Fondateur
          </p>
          <h1 className="mt-3 font-display text-[1.75rem] font-semibold leading-[1.08] tracking-tight text-foreground sm:text-5xl lg:text-[3.4rem]">
            Intelligent Growth.
            <br />
            <span className="text-brand-gradient">Automated Content.</span>
            <br />
            Digital Education.
          </h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
            Crée tes formations avec l’IA et diffuse-les sur Telegram, depuis un seul espace.
          </p>

          <div className="growth-illustration mt-5 block w-full max-w-sm sm:mt-6 sm:max-w-md lg:mt-7" aria-hidden="true">
            <div className="growth-illustration-glow growth-illustration-glow-one" />
            <div className="growth-illustration-glow growth-illustration-glow-two" />
            <svg className="relative z-10 h-auto w-full" viewBox="0 0 520 170" fill="none">
              <defs>
                <linearGradient id="growth-illustration-line" x1="0" y1="0" x2="520" y2="170" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#48B6FF" />
                  <stop offset="1" stopColor="#1677FF" />
                </linearGradient>
                <linearGradient id="growth-illustration-card" x1="70" y1="24" x2="450" y2="150" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#182F57" stopOpacity="0.94" />
                  <stop offset="1" stopColor="#0C1B35" stopOpacity="0.72" />
                </linearGradient>
              </defs>
              <path className="growth-illustration-path" d="M36 126C98 126 112 72 178 72s72 46 132 46 77-64 174-64" stroke="url(#growth-illustration-line)" strokeWidth="2" strokeLinecap="round" strokeDasharray="7 8" />
              <rect x="66" y="31" width="126" height="92" rx="18" fill="url(#growth-illustration-card)" stroke="#48B6FF" strokeOpacity="0.35" />
              <rect x="214" y="60" width="126" height="76" rx="18" fill="url(#growth-illustration-card)" stroke="#48B6FF" strokeOpacity="0.3" />
              <rect x="362" y="20" width="112" height="92" rx="18" fill="url(#growth-illustration-card)" stroke="#1677FF" strokeOpacity="0.5" />
              <path d="M92 91h54M92 79h37M240 102h66M240 90h45M389 76h58M389 62h33" stroke="#CDEBFF" strokeOpacity="0.72" strokeWidth="5" strokeLinecap="round" />
              <circle className="growth-illustration-node growth-illustration-node-one" cx="66" cy="31" r="6" fill="#48B6FF" />
              <circle className="growth-illustration-node growth-illustration-node-two" cx="340" cy="136" r="6" fill="#1677FF" />
              <circle className="growth-illustration-node growth-illustration-node-three" cx="474" cy="20" r="6" fill="#7EE7FF" />
              <path d="m414 47 7 7 14-16" stroke="#7EE7FF" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="growth-illustration-label">IDÉE → IA → DIFFUSION</span>
          </div>

          <ol className="relative mt-7 hidden max-w-md lg:block">
            <span
              className="absolute bottom-5 left-[17px] top-5 w-px bg-linear-to-b from-primary via-accent/50 to-transparent"
              aria-hidden
            />
            {STEPS.map((step, index) => (
              <li
                key={step.title}
                className="relative grid grid-cols-[auto_minmax(0,1fr)] gap-4 py-2.5"
              >
                <span className="relative grid h-9 w-9 place-items-center rounded-full border border-border bg-card text-accent">
                  <step.icon className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="font-display text-sm font-semibold text-foreground">
                    <span className="mr-2 tabular-nums text-muted-foreground">0{index + 1}</span>
                    {step.title}
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="animate-rise lg:self-center">
          <div className="login-card rounded-3xl p-px">
            <form
              onSubmit={(event) => void submit(event)}
              className="rounded-[calc(1.5rem-1px)] bg-card p-5 sm:p-8"
            >
              <h2 className="font-display text-xl font-semibold text-foreground sm:text-2xl">
                Connexion Fondateur
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Avec ton compte MS DIGITAL NETWORK.
              </p>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                Utilise le compte Fondateur enregistré dans Firebase Authentication. Le mot de passe Gmail/Google
                ne fonctionne ici que s’il a aussi été défini pour ce compte.
              </p>
              <label className="mt-5 grid gap-1.5 text-sm">
                <span className="font-medium text-foreground">Adresse e-mail</span>
                <span className="relative block">
                  <Mail
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                  />
                  <Input
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="fondateur@exemple.com"
                    className="h-12 pl-10"
                  />
                </span>
              </label>
              <label className="mt-4 grid gap-1.5 text-sm">
                <span className="font-medium text-foreground">Mot de passe</span>
                <span className="relative block">
                  <KeyRound
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                  />
                  <Input
                    type={show ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="h-12 pl-10 pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShow((value) => !value)}
                    aria-label={show ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    className="absolute right-1 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:text-foreground"
                  >
                    {show ? (
                      <EyeOff className="h-4 w-4" aria-hidden />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden />
                    )}
                  </button>
                </span>
              </label>
              {error ? (
                <p
                  role="alert"
                  className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-foreground"
                >
                  {error}
                </p>
              ) : null}
              <Button
                type="submit"
                // Firebase's initial observer can remain pending on mobile
                // networks. Sign-in initializes Firebase itself, so the form
                // must not become permanently inaccessible while `ready` is
                // still false.
                disabled={busy}
                aria-busy={busy}
                className="mt-6 h-12 w-full bg-brand-gradient text-base text-primary-foreground shadow-glow hover:opacity-95"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                Se connecter
                {busy ? null : <ArrowRight className="h-4 w-4" aria-hidden />}
              </Button>
              <p className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 text-success" aria-hidden />
                <span>
                  Aucune inscription possible. Seul le compte Fondateur autorisé ouvre la
                  plateforme.
                </span>
              </p>
            </form>
          </div>

          <ul className="mt-6 grid gap-0 divide-y divide-border rounded-2xl border border-border bg-card/50 lg:hidden">
            {STEPS.map((step) => (
              <li
                key={step.title}
                className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-3.5 py-3"
              >
                <step.icon className="h-4 w-4 text-accent" aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">{step.title}</p>
                  <p className="text-xs text-muted-foreground">{step.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
