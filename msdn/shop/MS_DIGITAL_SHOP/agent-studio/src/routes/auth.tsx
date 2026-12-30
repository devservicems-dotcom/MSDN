import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { getMsdnConfig } from "@/lib/msdn.functions";
import { msdnPasswordSignIn } from "@/lib/msdn-client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Logo, LogoMark } from "@/components/app/logo";
import { errMsg } from "@/components/app/ui";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Connexion MSDN — MS AGENT STUDIO" },
      {
        name: "description",
        content: "Connectez-vous à MS AGENT STUDIO avec votre compte MS DIGITAL NETWORK.",
      },
      { property: "og:title", content: "Connexion MSDN — MS AGENT STUDIO" },
      {
        property: "og:description",
        content:
          "Accédez à vos agents, fournisseurs et projets avec votre compte MS DIGITAL NETWORK.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const msdnCfg = useServerFn(getMsdnConfig);
  const { data: msdn } = useQuery({ queryKey: ["msdn-config"], queryFn: () => msdnCfg() });

  useEffect(() => {
    if (user) void navigate({ to: "/dashboard" });
  }, [user, navigate]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (!msdn?.enabled)
        throw new Error("La connexion MS DIGITAL NETWORK n'est pas encore configurée.");
      const idToken = await msdnPasswordSignIn(msdn.apiKey, email, password);
      const { error } = await db.auth.signInWithMsdnToken(idToken);
      if (error) throw new Error(error.message);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative grid min-h-dvh grid-cols-[minmax(0,1fr)] place-items-center px-4 py-10">
      <div className="grid-fade pointer-events-none absolute inset-0" aria-hidden />
      <div className="glass animate-rise relative w-full min-w-0 max-w-md rounded-3xl p-5 sm:p-8">
        <Link to="/" className="mb-6 inline-block">
          <Logo />
        </Link>
        <h1 className="text-2xl font-bold [overflow-wrap:anywhere]">Connexion MS DIGITAL NETWORK</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Utilisez vos identifiants MS DIGITAL NETWORK. Votre mot de passe est vérifié directement
          par MSDN et n'est jamais enregistré ici.
        </p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email">E-mail MSDN</Label>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={255}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">Mot de passe MSDN</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              maxLength={200}
            />
          </div>
          <Button
            type="submit"
            disabled={busy || !msdn?.enabled}
            className="bg-brand tap h-auto min-h-11 w-full whitespace-normal border-0 py-2.5 text-primary-foreground shadow-glow"
          >
            {busy ? <Loader2 className="animate-spin" /> : <LogoMark className="size-[18px] shrink-0" />}
            Se connecter avec MS DIGITAL NETWORK
          </Button>
          {msdn && !msdn.enabled && (
            <p className="text-center text-xs text-muted-foreground">
              La connexion MSDN doit d'abord être configurée par l'administrateur.
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
