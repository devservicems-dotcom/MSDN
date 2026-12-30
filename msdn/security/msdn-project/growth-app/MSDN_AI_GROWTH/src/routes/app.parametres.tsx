import { AiBudget } from "@/components/growth/budget";
import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, CircleDashed, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { useAction, useRun } from "@/components/growth/hooks";
import { ChannelSelect } from "@/components/growth/pickers";
import { ErrorNote, Field, Loading, PageHeader, Panel } from "@/components/growth/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AppStatus, FounderSettings } from "@/lib/growth/types";

export const Route = createFileRoute("/app/parametres")({
  component: SettingsPage,
});

function Row({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-xl border border-border bg-muted/30 p-3">
      {ok ? (
        <CheckCircle2 className="mt-0.5 h-5 w-5 text-success" aria-hidden />
      ) : (
        <CircleDashed className="mt-0.5 h-5 w-5 text-warning" aria-hidden />
      )}
      <div className="min-w-0">
        <p className="font-medium text-foreground">{title}</p>
        <p className="break-words text-sm text-muted-foreground">{detail}</p>
      </div>
    </li>
  );
}

function SettingsPage() {
  const status = useAction<AppStatus>("status");
  const aiPool = useAction<{ providers: Array<{ id: string; label: string; model: string }>; entries: Array<{ id: string; provider: string; name: string; last4: string; model: string; enabled: boolean }> }>("ai.pool.get");
  const mutatePool = useRun<Record<string, unknown>, { ok: boolean; message?: string }>(
    "ai.pool.mutate",
    (result) => result.message || "Pool IA mis à jour.",
  );
  const [poolProvider, setPoolProvider] = useState("groq");
  const [poolName, setPoolName] = useState("");
  const [poolKey, setPoolKey] = useState("");
  const [poolModel, setPoolModel] = useState("");
  const settings = useAction<FounderSettings>("settings.get");
  const save = useRun<Partial<FounderSettings>, FounderSettings>(
    "settings.save",
    "Paramètres enregistrés.",
  );
  const [signature, setSignature] = useState("");
  const [timezone, setTimezone] = useState("");
  const [defaultChannelId, setDefaultChannelId] = useState("");

  useEffect(() => {
    if (settings.data) {
      setSignature(settings.data.signature);
      setTimezone(settings.data.timezone);
      setDefaultChannelId(settings.data.defaultChannelId);
    }
  }, [settings.data]);

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate({ signature, timezone, defaultChannelId });
  }

  return (
    <>
      <PageHeader
        title="Paramètres"
        description="État des connexions et réglages du Fondateur. Les secrets restent sur le serveur."
      />
      <Panel title="Fournisseurs IA & clés API">
        {aiPool.isLoading ? <Loading /> : null}
        {aiPool.error ? <ErrorNote error={aiPool.error} /> : null}
        {aiPool.data ? <>
          <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => { event.preventDefault(); mutatePool.mutate({ poolAction: "add", provider: poolProvider, name: poolName, apiKey: poolKey, model: poolModel }, { onSuccess: () => { setPoolKey(""); setPoolName(""); setPoolModel(""); } }); }}>
            <Field label="Fournisseur"><select className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={poolProvider} onChange={(e) => setPoolProvider(e.target.value)}>{aiPool.data.providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.label}</option>)}</select></Field>
            <Field label="Nom de la connexion"><Input value={poolName} onChange={(e) => setPoolName(e.target.value)} placeholder="Ex. Groq principal" required /></Field>
            <Field label="Clé API"><Input type="password" autoComplete="off" value={poolKey} onChange={(e) => setPoolKey(e.target.value)} placeholder="Colle ta clé API" required /></Field>
            <Field label="Modèle (facultatif)"><Input value={poolModel} onChange={(e) => setPoolModel(e.target.value)} placeholder={aiPool.data.providers.find((p) => p.id === poolProvider)?.model || "Modèle par défaut"} /></Field>
            <div className="md:col-span-2"><Button type="submit" disabled={mutatePool.isPending || !poolName.trim() || !poolKey.trim()}>{mutatePool.isPending ? "Vérification…" : "Tester et ajouter la clé"}</Button></div>
          </form>
          <div className="mt-5 space-y-2">
            <p className="text-sm font-medium">Ordre de priorité — la première connexion est essayée en premier.</p>
            {aiPool.data.entries.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Aucune connexion enregistrée. Ajoute une clé ci-dessus ou utilise le coffre déjà configuré dans Founder Center.</p> : aiPool.data.entries.map((entry, index) => <div key={entry.id} className="grid min-w-0 grid-cols-1 gap-3 rounded-lg border border-border p-3 sm:flex sm:flex-wrap sm:items-center">
              <div className="w-full min-w-0 sm:flex-1">
                <p className="break-normal text-sm font-semibold leading-snug">{index + 1}. {entry.name} · {aiPool.data.providers.find((p) => p.id === entry.provider)?.label || entry.provider}</p>
                <p className="mt-1 break-all text-xs text-muted-foreground">•••• {entry.last4} · {entry.model || "Modèle par défaut"}</p>
                {!entry.enabled ? <p className="mt-1 text-xs text-warning">Connexion désactivée</p> : null}
              </div>
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <Button type="button" variant="outline" size="sm" onClick={() => mutatePool.mutate({ poolAction: "test", id: entry.id })}>Tester</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => mutatePool.mutate({ poolAction: "toggle", id: entry.id, enabled: !entry.enabled })}>{entry.enabled ? "Désactiver" : "Activer"}</Button>
                <Button type="button" variant="outline" size="sm" disabled={index === 0} onClick={() => mutatePool.mutate({ poolAction: "move", id: entry.id, to: index - 1 })}>↑</Button>
                <Button type="button" variant="outline" size="sm" disabled={index === aiPool.data.entries.length - 1} onClick={() => mutatePool.mutate({ poolAction: "move", id: entry.id, to: index + 1 })}>↓</Button>
                <Button type="button" variant="destructive" size="sm" onClick={() => { if (window.confirm(`Supprimer ${entry.name} ?`)) mutatePool.mutate({ poolAction: "remove", id: entry.id }); }}>Supprimer</Button>
              </div>
            </div>)}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Maximum 50 connexions. Chaque clé est testée avant son enregistrement. Une clé reconnue mais temporairement limitée (HTTP 429) est conservée comme secours. Les connexions ajoutées ici alimentent le pool partagé MSDN ; le secret de chiffrement doit être identique sur les Workers qui utilisent ce coffre.</p>
        </> : null}
      </Panel>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Connexions">
          {status.isLoading ? <Loading /> : null}
          {status.error ? <ErrorNote error={status.error} /> : null}
          {status.data ? (
            <ul className="space-y-3">
              <Row
                ok={status.data.firebaseAdmin}
                title="Firebase Realtime Database"
                detail={
                  status.data.firebaseAdmin
                    ? "Compte de service présent. Les données sont dans Realtime Database."
                    : "Ajoute le secret FIREBASE_SERVICE_ACCOUNT_JSON : la clé JSON d’un compte de service du projet ms-digital-network (Console Firebase → Paramètres du projet → Comptes de service), et FIREBASE_DATABASE_URL si ta base n’est pas celle par défaut."
                }
              />
              <Row
                ok={status.data.cloudinary}
                title="Stockage des fichiers (Cloudinary)"
                detail={
                  status.data.cloudinary
                    ? "Cloudinary est relié : les fichiers de la bibliothèque y sont conservés."
                    : "Ajoute les secrets CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY et CLOUDINARY_API_SECRET (Cloudinary → Settings → API Keys)."
                }
              />
              <Row
                ok={status.data.telegramToken}
                title="Bot Telegram"
                detail={
                  status.data.telegramToken
                    ? `Jeton présent (${status.data.telegramTokenSource === "secret" ? "secret du serveur" : "enregistré chiffré"}).`
                    : "Ajoute le secret TELEGRAM_BOT_TOKEN (jeton donné par @BotFather), ou enregistre-le depuis la page Telegram."
                }
              />
              <Row
                ok={status.data.aiProvider !== "none"}
                title="Intelligence artificielle"
                detail={
                  status.data.aiProvider === "none"
                    ? "Ajoute GROQ_API_KEY, GEMINI_API_KEY (secours Gemini 2.5 Flash) ou LOVABLE_API_KEY. Avec AI_PROVIDER=groq, Gemini 2.5 Flash prend automatiquement le relais si Groq atteint sa limite."
                    : `Fournisseur et modèle utilisés : ${status.data.aiModel}.`
                }
              />
              <Row
                ok={status.data.taskQueueConfigured && !!status.data.taskQueueLastRunAt && Date.now() - status.data.taskQueueLastRunAt < 24 * 60 * 60_000}
                title="Planificateur D1 + Cron Cloudflare"
                detail={
                  !status.data.taskQueueConfigured
                    ? "Le binding D1 DB est absent ou la base ne répond pas. Vérifie wrangler.toml, le binding DB et le déploiement du Worker."
                    : !status.data.taskQueueLastRunAt
                      ? "Le planificateur D1 est joignable, mais aucun passage Cron n'a encore été enregistré. Attends le premier déclenchement Cloudflare ou vérifie le Cron Trigger."
                      : `Dernier passage Cron : ${new Date(status.data.taskQueueLastRunAt).toLocaleString("fr-FR")}. ${status.data.schedulerPending} tâche(s) en attente · ${status.data.schedulerFailed} échec(s). Les publications utilisent uniquement la file D1.`
                }
              />
              <Row
                ok={status.data.encryptionKey}
                title="Chiffrement du jeton enregistré"
                detail={
                  status.data.encryptionKey
                    ? "SETTINGS_ENCRYPTION_KEY présent."
                    : "Facultatif : SETTINGS_ENCRYPTION_KEY permet d’enregistrer le jeton du bot depuis l’application."
                }
              />
            </ul>
          ) : null}
          <div className="mt-4">
            <AiBudget />
            <p className="mt-2 text-xs text-muted-foreground">
              Compteur informatif : les appels sont comptés côté serveur. Les limites et crédits
              dépendent du fournisseur affiché.
            </p>
          </div>
        </Panel>

        <Panel title="Réglages du Fondateur">
          {settings.isLoading ? <Loading /> : null}
          {settings.error ? <ErrorNote error={settings.error} /> : null}
          {settings.data ? (
            <form onSubmit={submit} className="grid gap-4">
              <Field label="Signature des contenus">
                <Input value={signature} onChange={(event) => setSignature(event.target.value)} />
              </Field>
              <Field
                label="Fuseau horaire"
                hint="Les dates saisies utilisent l’heure de ton appareil."
              >
                <Input value={timezone} onChange={(event) => setTimezone(event.target.value)} />
              </Field>
              <Field label="Chaîne par défaut">
                <ChannelSelect value={defaultChannelId} onChange={setDefaultChannelId} />
              </Field>
              <p className="rounded-xl bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
                Validation humaine : toujours active. Une publication doit être approuvée par toi
                avant d’être programmée.
              </p>
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                Enregistrer
              </Button>
            </form>
          ) : null}
        </Panel>
      </div>
    </>
  );
}
