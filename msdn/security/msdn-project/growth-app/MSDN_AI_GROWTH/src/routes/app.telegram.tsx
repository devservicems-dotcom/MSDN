import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, Link2, Loader2, RefreshCw, Send, Trash2, XCircle } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";

import { useAction, useRun } from "@/components/growth/hooks";
import { Empty, ErrorNote, Field, Loading, PageHeader, Panel, Pill, formatDate } from "@/components/growth/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DiscoveredTelegramChat } from "@/lib/growth/telegram-discovery";
import type { Channel } from "@/lib/growth/types";

export const Route = createFileRoute("/app/telegram")({
  component: TelegramPage,
});

interface BotState {
  token: { source: "secret" | "saved" | "none"; hint: string };
  bot: { id: number; name: string; username: string } | null;
}

function TelegramPage() {
  const bot = useAction<BotState>("telegram.info");
  const channels = useAction<Array<Channel>>("channels.list");
  const saveToken = useRun<{ token: string }, { username: string }>("telegram.saveToken", (result) => `Bot @${result.username} enregistré.`);
  const add = useRun<{ chat: string }>("channels.add", "Chaîne ajoutée et vérifiée.");
  const discover = useRun<Record<string, never>, DiscoveredTelegramChat[]>("channels.discover", (result) => `${result.length} discussion(s) du bot détectée(s).`);
  const check = useRun<{ id: string }, { canPost: boolean; botIsAdmin: boolean; members: number | null }>("channels.check", (result) =>
    result.canPost ? `Vérifié : le bot peut publier${result.members ? ` · ${result.members} abonnés` : ""}.` : "Le bot ne peut pas publier dans cette chaîne.",
  );
  const test = useRun<{ id: string }>("channels.test", "Message de test confirmé par Telegram.");
  const remove = useRun<{ id: string }>("channels.remove", "Chaîne retirée.");
  const invite = useRun<{ id: string; name: string }, { link: string }>("channels.inviteLink");
  const [token, setToken] = useState("");
  const [chat, setChat] = useState("");
  const [discoveredChats, setDiscoveredChats] = useState<DiscoveredTelegramChat[] | null>(null);

  function submitToken(event: FormEvent) {
    event.preventDefault();
    saveToken.mutate({ token: token.trim() }, { onSuccess: () => setToken("") });
  }
  function submitChat(event: FormEvent) {
    event.preventDefault();
    add.mutate({ chat: chat.trim() }, { onSuccess: () => setChat("") });
  }

  return (
    <>
      <PageHeader title="Telegram Manager" description="Le bot, ses chaînes et ses groupes. Le jeton reste sur le serveur et n’est jamais affiché en entier." />
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel
          title="Bot Telegram"
          action={
            <Button size="sm" variant="ghost" onClick={() => void bot.refetch()} disabled={bot.isFetching}>
              <RefreshCw className={`h-4 w-4 ${bot.isFetching ? "animate-spin" : ""}`} aria-hidden />
              Tester
            </Button>
          }
        >
          {bot.isLoading ? <Loading /> : null}
          {bot.error ? <ErrorNote error={bot.error} /> : null}
          {bot.data ? (
            <div className="space-y-4">
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-xl bg-muted/50 p-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-white p-1.5 shadow-sm">
                  <img src="/growth/icons/platform-logos/telegram.svg" alt="Logo Telegram" width={32} height={32} decoding="async" />
                </span>
                <div className="min-w-0">
                  {bot.data.bot ? (
                    <>
                      <p className="truncate font-medium text-foreground">{bot.data.bot.name}</p>
                      <p className="truncate text-sm text-muted-foreground">@{bot.data.bot.username} · connecté</p>
                    </>
                  ) : (
                    <>
                      <p className="font-medium text-foreground">Aucun bot configuré</p>
                      <p className="text-sm text-muted-foreground">Ajoute le jeton fourni par @BotFather.</p>
                    </>
                  )}
                </div>
              </div>
              {bot.data.token.source !== "none" ? (
                <p className="text-sm text-muted-foreground">
                  Jeton : <span className="font-mono text-foreground">{bot.data.token.hint}</span> ·{" "}
                  {bot.data.token.source === "secret" ? "secret du serveur" : "enregistré chiffré"}
                </p>
              ) : null}
              <form onSubmit={submitToken} className="grid gap-3">
                <Field label="Nouveau jeton du bot" hint="Il est chiffré avant d’être enregistré. Tu peux aussi le placer dans le secret TELEGRAM_BOT_TOKEN.">
                  <Input type="password" autoComplete="off" value={token} onChange={(event) => setToken(event.target.value)} placeholder="123456789:AA…" />
                </Field>
                <Button type="submit" variant="secondary" disabled={token.trim() === "" || saveToken.isPending}>
                  {saveToken.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  Enregistrer et tester
                </Button>
              </form>
            </div>
          ) : null}
        </Panel>

        <Panel title="Ajouter une chaîne ou un groupe">
          <form onSubmit={submitChat} className="grid gap-3">
            <Field label="Nom public ou ID d’un groupe privé" hint="Public : @machaine ou t.me/machaine. Privé : saisis l’ID numérique -100…; le bot doit déjà être dans le groupe. Un lien d’invitation t.me/+… ne permet pas à Telegram de retrouver l’ID.">
              <Input value={chat} onChange={(event) => setChat(event.target.value)} placeholder="@msdigitalnetwork" />
            </Field>
            <Button type="submit" disabled={chat.trim() === "" || add.isPending} className="bg-brand-gradient text-primary-foreground hover:opacity-95">
              {add.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              Vérifier et ajouter
            </Button>
          </form>
          <div className="mt-3 space-y-2">
            <Button
              type="button"
              variant="secondary"
              disabled={!bot.data?.bot || discover.isPending}
              onClick={() => discover.mutate({}, { onSuccess: setDiscoveredChats })}
            >
              {discover.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
              Détecter les groupes via le bot
            </Button>
            <p className="text-xs text-muted-foreground">
              Pour un groupe privé, ajoute le bot, puis envoie /id@{bot.data?.bot?.username || "nom_du_bot"} dans ce groupe avant la détection.
            </p>
          </div>
          {discoveredChats !== null ? (
            <div className="mt-3 space-y-2 rounded-xl border border-border bg-muted/30 p-3">
              {discoveredChats.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Aucun groupe récent détecté. Envoie /id@{bot.data?.bot?.username || "nom_du_bot"} dans le groupe privé, puis relance la détection. Si ce bot utilise un webhook, l’ID doit être fourni par son récepteur.
                </p>
              ) : (
                discoveredChats.map((item) => (
                  <div key={item.chatId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                      <p className="text-xs text-muted-foreground">{item.type === "channel" ? "Chaîne" : "Groupe privé ou public"} · {item.chatId}</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={add.isPending}
                      onClick={() => add.mutate({ chat: item.chatId }, { onSuccess: () => setDiscoveredChats(null) })}
                    >
                      Vérifier et ajouter
                    </Button>
                  </div>
                ))
              )}
            </div>
          ) : null}
        </Panel>
      </div>

      <Panel title="Chaînes et groupes" className="mt-5">
        {channels.isLoading ? <Loading /> : null}
        {channels.error ? <ErrorNote error={channels.error} /> : null}
        {channels.data && channels.data.length === 0 ? <Empty title="Aucune chaîne enregistrée" hint="Ajoute ta première chaîne Telegram ci-dessus." /> : null}
        <ul className="space-y-3">
          {(channels.data ?? []).map((channel) => (
            <li key={channel.id} className="rounded-xl border border-border bg-muted/30 p-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">{channel.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {channel.username ? `@${channel.username} · ` : ""}
                    {channel.kind === "channel" ? "Chaîne" : "Groupe"} · {channel.chatId}
                  </p>
                </div>
                <Pill tone={channel.canPost ? "good" : "bad"}>
                  {channel.canPost ? <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden /> : <XCircle className="mr-1 h-3 w-3" aria-hidden />}
                  {channel.canPost ? "Peut publier" : "Ne peut pas publier"}
                </Pill>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Bot administrateur : {channel.botIsAdmin ? "oui" : "non"} · Dernière vérification : {formatDate(channel.checkedAt)}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={check.isPending} onClick={() => check.mutate({ id: channel.id })}>
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                  Vérifier
                </Button>
                <Button size="sm" variant="secondary" disabled={test.isPending} onClick={() => test.mutate({ id: channel.id })}>
                  <Send className="h-3.5 w-3.5" aria-hidden />
                  Envoyer un test
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={invite.isPending}
                  onClick={() =>
                    invite.mutate(
                      { id: channel.id, name: "MSDN" },
                      {
                        onSuccess: (result) => {
                          void navigator.clipboard.writeText(result.link).catch(() => undefined);
                          toast.success("Lien d’invitation créé et copié.", { description: result.link });
                        },
                      },
                    )
                  }
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden />
                  Lien d’invitation
                </Button>
                <Button size="sm" variant="ghost" className="text-destructive" disabled={remove.isPending} onClick={() => remove.mutate({ id: channel.id })}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  Retirer
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
