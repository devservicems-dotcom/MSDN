import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  CheckCircle2,
  Globe,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  Terminal,
  Trash2,
  XCircle,
} from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { deleteRunner, saveRunner, testRunner } from "@/lib/connectors.functions";
import { BUILTIN_TOOLS } from "@/lib/core/tools";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, errMsg, fmtDate, PageHeader, Pill, Section } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/tools")({
  head: () => ({
    meta: [
      { title: "Outils et intégrations — MS AGENT STUDIO" },
      {
        name: "description",
        content:
          "Outils intégrés des agents et environnements d'exécution distants : terminal, FFmpeg, navigateur.",
      },
      { property: "og:title", content: "Outils et intégrations — MS AGENT STUDIO" },
      { property: "og:description", content: "Outils et environnements d'exécution." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Tools,
});

interface RunnerForm {
  id?: string;
  name: string;
  baseUrl: string;
  token: string;
}

function Tools() {
  const qc = useQueryClient();
  const save = useServerFn(saveRunner);
  const test = useServerFn(testRunner);
  const del = useServerFn(deleteRunner);
  const [form, setForm] = useState<RunnerForm | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const { data: runners, isLoading } = useQuery({
    queryKey: ["runners"],
    queryFn: async () => (await db.from("runners").select("*").order("created_at")).data ?? [],
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["runners"] });
  const runTest = async (id: string) => {
    setTesting(id);
    try {
      const r = await test({ data: { id } });
      if (r.ok) toast.success("Environnement joignable. Capacités mises à jour.");
      else toast.error(r.error);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setTesting(null);
      refresh();
    }
  };
  const submit = useMutation({
    mutationFn: async (f: RunnerForm) => {
      const r = await save({
        data: {
          ...(f.id ? { id: f.id } : {}),
          name: f.name,
          baseUrl: f.baseUrl,
          ...(f.token ? { token: f.token } : {}),
        },
      });
      if (!r.ok) throw new Error(r.error);
      return r.id;
    },
    onSuccess: async (id) => {
      setForm(null);
      refresh();
      await runTest(id as string);
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const anyRunner = (runners ?? []).some((r) => r.enabled && r.last_test_status === "ok");
  const caps = (r: { capabilities: unknown }) =>
    typeof r.capabilities === "object" && r.capabilities !== null && !Array.isArray(r.capabilities)
      ? (r.capabilities as Record<string, unknown>)
      : {};
  const anyBrowser = (runners ?? []).some((r) => r.enabled && caps(r)["browser"] === true);
  const anyFfmpeg = (runners ?? []).some((r) => r.enabled && caps(r)["ffmpeg"] === true);

  return (
    <>
      <PageHeader
        eyebrow="Capacités"
        title="Outils et intégrations"
        description="Ce que vos agents peuvent réellement faire. Un outil indisponible est signalé à l'agent, qui doit l'annoncer au lieu de simuler un résultat."
      />
      <Section
        title="Outils intégrés"
        hint="À autoriser agent par agent, dans la configuration de l'agent."
      >
        <ul className="grid gap-3 md:grid-cols-2">
          {BUILTIN_TOOLS.map((t) => {
            const ready =
              t.requires === "none" ||
              t.requires === "project" ||
              (t.requires === "runner" && anyRunner) ||
              (t.requires === "runner_browser" && anyBrowser);
            return (
              <li key={t.id} className="rounded-xl border border-border bg-surface/60 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{t.label}</h3>
                  {ready ? (
                    <Pill tone="ok">Opérationnel</Pill>
                  ) : (
                    <Pill tone="warn">Nécessite configuration</Pill>
                  )}
                </div>
                <p className="mt-1.5 text-sm text-muted-foreground">{t.description}</p>
                {!ready && (
                  <p className="mt-2 text-xs text-warning">
                    {t.requires === "runner_browser"
                      ? "Connectez un environnement d'exécution disposant d'un navigateur."
                      : "Connectez un environnement d'exécution ci-dessous."}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </Section>

      <div className="mt-4">
        <Section title="Capacités média" hint="Création vidéo, animation, montage et audio.">
          <ul className="grid gap-3 md:grid-cols-3">
            <li className="rounded-xl border border-border bg-surface/60 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Montage, encodage, export MP4</h3>
                {anyFfmpeg ? (
                  <Pill tone="ok">Opérationnel</Pill>
                ) : (
                  <Pill tone="warn">Nécessite configuration</Pill>
                )}
              </div>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Par FFmpeg, dans votre environnement d'exécution : assemblage, voix off,
                sous-titres, mixage, conversion.
              </p>
            </li>
            <li className="rounded-xl border border-border bg-surface/60 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Vidéo animée par code</h3>
                {anyRunner ? (
                  <Pill tone="ok">Opérationnel</Pill>
                ) : (
                  <Pill tone="info">Code seul</Pill>
                )}
              </div>
              <p className="mt-1.5 text-sm text-muted-foreground">
                L'agent écrit les animations (HTML/CSS, GSAP, Three.js, Remotion). Le rendu en vidéo
                exige l'environnement d'exécution ; sans lui, seul le code est livré.
              </p>
            </li>
            <li className="rounded-xl border border-border bg-surface/60 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Voix, images et vidéos générées par IA</h3>
                <Pill>Non intégré</Pill>
              </div>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Aucun service de synthèse vocale ou de génération d'images/vidéos n'est branché
                nativement. Vous pouvez en ajouter un par un connecteur REST dans MS Connector Hub ;
                son coût est celui de votre compte.
              </p>
            </li>
          </ul>
        </Section>
      </div>

      <div className="mt-4">
        <Section
          title="Environnements d'exécution"
          hint="Un service que vous hébergez (fourni avec la plateforme, dossier runner/) : vrai terminal Linux, FFmpeg et navigateur, isolés dans un conteneur."
          actions={
            <Button
              onClick={() => setForm({ name: "", baseUrl: "", token: "" })}
              className="bg-brand tap border-0 text-primary-foreground"
            >
              <Plus /> Ajouter
            </Button>
          }
        >
          <div className="mb-4 flex flex-col gap-3 rounded-xl border border-electric/25 bg-electric/5 p-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium text-foreground">Connecter un téléphone Android</p>
              <p className="mt-1">
                Téléchargez le connecteur Termux séparément. Ce ZIP contient uniquement le Runner
                et son guide d'installation, jamais le code source de MS AGENT STUDIO.
              </p>
            </div>
            <a
              href="/downloads/ms-agent-studio-runner-termux.zip"
              download
              className="inline-flex shrink-0 items-center justify-center rounded-lg bg-brand px-3 py-2 font-semibold text-primary-foreground hover:opacity-90"
            >
              Télécharger le Runner Android
            </a>
          </div>
          <div className="mb-4 rounded-xl border border-electric/25 bg-electric/5 p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Pourquoi un service séparé ?</p>
            <p className="mt-1">
              La plateforme tourne sur Cloudflare Workers, qui ne peut pas exécuter de commandes,
              FFmpeg ni un navigateur. Le runner se lance avec Docker sur une machine de votre
              choix, puis s'expose en HTTPS. Guide complet : fichier <code>runner/README.md</code>{" "}
              de l'archive livrée.
            </p>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-background/70 p-2 font-mono text-[11px]">
              docker run -d -p 8787:8787 -e RUNNER_TOKEN=&quot;$(openssl rand -hex 32)&quot; --cpus
              2 --memory 2g --pids-limit 256 ms-runner
            </pre>
          </div>
          {isLoading ? (
            <div className="skeleton-shimmer h-20 rounded-xl" />
          ) : !runners?.length ? (
            <EmptyState
              icon={Server}
              title="Aucun environnement d'exécution"
              text="Sans environnement, vos agents travaillent sur les fichiers, le web et vos connecteurs, mais ne peuvent ni exécuter de code, ni rendre une vidéo, ni prendre de capture."
            />
          ) : (
            <ul className="grid gap-3 lg:grid-cols-2">
              {runners.map((r) => {
                const c = caps(r);
                return (
                  <li key={r.id} className="rounded-xl border border-border bg-surface/60 p-4">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{r.name}</p>
                        <p className="truncate font-mono text-xs text-muted-foreground">
                          {r.base_url}
                        </p>
                      </div>
                      <Switch
                        checked={r.enabled}
                        aria-label={`Activer ${r.name}`}
                        onCheckedChange={async (v) => {
                          await db.from("runners").update({ enabled: v }).eq("id", r.id);
                          refresh();
                        }}
                      />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {r.last_test_status === "ok" ? (
                        <Pill tone="ok">
                          <CheckCircle2 className="size-3" /> Joignable {fmtDate(r.last_test_at)}
                        </Pill>
                      ) : r.last_test_status === "error" ? (
                        <Pill tone="error">
                          <XCircle className="size-3" /> Injoignable
                        </Pill>
                      ) : (
                        <Pill>Jamais testé</Pill>
                      )}
                      <Pill tone={c["exec"] ? "ok" : "muted"}>
                        <Terminal className="size-3" /> Terminal
                      </Pill>
                      <Pill tone={c["ffmpeg"] ? "ok" : "muted"}>
                        FFmpeg {c["ffmpeg"] ? "" : "absent"}
                      </Pill>
                      <Pill tone={c["browser"] ? "ok" : "muted"}>
                        <Globe className="size-3" /> Navigateur {c["browser"] ? "" : "absent"}
                      </Pill>
                      {typeof c["node"] === "string" && <Pill>Node {c["node"]}</Pill>}
                      {typeof c["python"] === "string" && <Pill>{c["python"]}</Pill>}
                    </div>
                    {r.last_error && (
                      <p className="mt-2 text-xs text-destructive">{r.last_error}</p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={testing === r.id}
                        onClick={() => void runTest(r.id)}
                      >
                        {testing === r.id ? <Loader2 className="animate-spin" /> : <RefreshCw />}{" "}
                        Tester
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setForm({ id: r.id, name: r.name, baseUrl: r.base_url, token: "" })
                        }
                      >
                        <Pencil /> Modifier
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        onClick={async () => {
                          const x = await del({ data: { id: r.id } });
                          if (x.ok) toast.success("Environnement supprimé.");
                          else toast.error(x.error);
                          refresh();
                        }}
                      >
                        <Trash2 /> Supprimer
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-4 text-xs text-muted-foreground">
            Besoin d'une API, d'un serveur MCP, de GitHub ou de Cloudflare ? Rendez-vous dans{" "}
            <Link to="/connectors" className="text-electric hover:underline">
              MS Connector Hub
            </Link>
            .
          </p>
        </Section>
      </div>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {form?.id ? "Modifier l'environnement" : "Nouvel environnement d'exécution"}
            </DialogTitle>
            <DialogDescription>
              L'adresse doit être en HTTPS public. Le jeton est chiffré et n'est jamais réaffiché.
            </DialogDescription>
          </DialogHeader>
          {form && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                submit.mutate(form);
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="rn">Nom</Label>
                <Input
                  id="rn"
                  required
                  maxLength={80}
                  placeholder="Mon runner"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ru">Adresse (https)</Label>
                <Input
                  id="ru"
                  required
                  placeholder="https://runner.exemple.com"
                  value={form.baseUrl}
                  onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rt">
                  Jeton d'accès (RUNNER_TOKEN){" "}
                  {form.id && <span className="text-muted-foreground">— vide pour conserver</span>}
                </Label>
                <Input
                  id="rt"
                  type="password"
                  autoComplete="off"
                  required={!form.id}
                  minLength={form.id ? undefined : 24}
                  value={form.token}
                  onChange={(e) => setForm({ ...form, token: e.target.value })}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setForm(null)}>
                  Annuler
                </Button>
                <Button
                  type="submit"
                  disabled={submit.isPending}
                  className="bg-brand border-0 text-primary-foreground"
                >
                  {submit.isPending && <Loader2 className="animate-spin" />}Enregistrer et tester
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
