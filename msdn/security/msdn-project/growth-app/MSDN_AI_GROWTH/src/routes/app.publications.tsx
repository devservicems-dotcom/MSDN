import { createFileRoute } from "@tanstack/react-router";
import { CalendarClock, Check, Loader2, Pencil, Plus, RefreshCw, RotateCcw, Send, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";

import { useAction, useRun } from "@/components/growth/hooks";
import { AssetPicker, ChannelSelect } from "@/components/growth/pickers";
import { Empty, ErrorNote, Field, Loading, PageHeader, Panel, RichText, StatusBadge, formatDate, toLocalInput } from "@/components/growth/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { KIND_LABELS, POST_STATUSES, STATUS_LABELS } from "@/lib/growth/types";
import type { Channel, InlineButton, Post, PostKind, PostStatus } from "@/lib/growth/types";

export const Route = createFileRoute("/app/publications")({
  component: PostsPage,
});

interface Draft {
  id: string;
  title: string;
  channelId: string;
  kind: PostKind;
  text: string;
  mediaAssetIds: Array<string>;
  mediaUrl: string;
  buttons: Array<InlineButton>;
}

const BLANK: Draft = { id: "", title: "", channelId: "", kind: "text", text: "", mediaAssetIds: [], mediaUrl: "", buttons: [] };

function PostsPage() {
  const posts = useAction<Array<Post>>("posts.list", {}, { refetchInterval: 45_000 });
  const channels = useAction<Array<Channel>>("channels.list");
  const save = useRun<object, { id: string }>("posts.save", "Publication enregistrée.");
  const setStatus = useRun<{ id: string; status: PostStatus }>("posts.setStatus");
  const scheduleOne = useRun<{ id: string; scheduledAt: number }>("posts.schedule", "Publication programmée.");
  const publish = useRun<{ id: string }, { ok: boolean; error: string }>("posts.publishNow", (result) => (result.ok ? "Publiée : Telegram a confirmé l’envoi." : `Échec : ${result.error}`));
  const retry = useRun<{ id: string }, { ok: boolean; error: string }>("posts.retry", (result) => (result.ok ? "Publiée : Telegram a confirmé l’envoi." : `Échec : ${result.error}`));
  const remove = useRun<{ id: string }>("posts.delete", "Publication supprimée.");
  const runDue = useRun<object, { due: number; published: number; failed: number; plansPublished?: number; plansFailed?: number }>(
    "tasks.runDueNow",
    (result) => `${result.due} tâche(s) à échéance · ${result.published} publication(s) confirmée(s) · ${result.failed} échec(s)${(result.plansPublished ?? 0) > 0 ? ` · ${result.plansPublished} via Planificateur IA` : ""}${(result.plansFailed ?? 0) > 0 ? ` · ${result.plansFailed} plan(s) en erreur` : ""}.`,
  );
  const [filter, setFilter] = useState<PostStatus | "ALL">("ALL");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [scheduling, setScheduling] = useState<Post | null>(null);
  const [when, setWhen] = useState(() => toLocalInput(Date.now() + 3600_000));

  const channelName = useMemo(() => {
    const map = new Map<string, string>();
    for (const channel of channels.data ?? []) map.set(channel.id, channel.title);
    return map;
  }, [channels.data]);
  const rows = (posts.data ?? []).filter((post) => filter === "ALL" || post.status === filter);
  const busy = publish.isPending || retry.isPending || setStatus.isPending;

  function edit(post: Post) {
    setDraft({
      id: post.id,
      title: post.title,
      channelId: post.channelId,
      kind: post.kind,
      text: post.text,
      mediaAssetIds: post.mediaAssetIds,
      mediaUrl: post.mediaUrls[0] ?? "",
      buttons: post.buttons,
    });
  }

  return (
    <>
      <PageHeader
        title="Publications"
        description="Rien n’est marqué « Publiée » sans confirmation de Telegram. Le déclenchement manuel traite aussi les plans IA arrivés à échéance."
        actions={
          <>
            <Button variant="secondary" disabled={runDue.isPending} onClick={() => runDue.mutate({})}>
              <RefreshCw className={`h-4 w-4 ${runDue.isPending ? "animate-spin" : ""}`} aria-hidden />
              Traiter les tâches arrivées à échéance
            </Button>
            <Button onClick={() => setDraft(BLANK)} className="bg-brand-gradient text-primary-foreground shadow-glow hover:opacity-95">
              <Plus className="h-4 w-4" aria-hidden />
              Nouvelle publication
            </Button>
          </>
        }
      />

      <div className="-mx-4 mb-4 overflow-x-auto px-4">
        <div className="flex w-max gap-2">
          {(["ALL", ...POST_STATUSES] as const).map((status) => {
            const count = status === "ALL" ? (posts.data ?? []).length : (posts.data ?? []).filter((post) => post.status === status).length;
            return (
              <button
                key={status}
                type="button"
                onClick={() => setFilter(status)}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${filter === status ? "border-primary bg-primary/20 text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                {status === "ALL" ? "Toutes" : STATUS_LABELS[status]} · {count}
              </button>
            );
          })}
        </div>
      </div>

      <Panel>
        {posts.isLoading ? <Loading /> : null}
        {posts.error ? <ErrorNote error={posts.error} /> : null}
        {posts.data && rows.length === 0 ? <Empty title="Aucune publication ici" hint="Crée une publication ou prépare celles d’une formation." /> : null}
        <ul className="space-y-3">
          {rows.map((post) => (
            <li key={post.id} className="rounded-xl border border-border bg-muted/30 p-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">{post.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {KIND_LABELS[post.kind]} · {channelName.get(post.channelId) ?? "Chaîne non choisie"}
                    {post.status === "PUBLISHED" ? ` · envoyée le ${formatDate(post.publishedAt)}` : post.scheduledAt ? ` · prévue le ${formatDate(post.scheduledAt)}` : ""}
                  </p>
                </div>
                <StatusBadge status={post.status} />
              </div>
              <p className="mt-2 line-clamp-2 whitespace-pre-wrap text-sm text-muted-foreground">{post.text}</p>
              {post.error ? <p className="mt-2 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-xs text-foreground">Erreur : {post.error}{post.attempts > 0 ? ` · ${post.attempts} essai(s)` : ""}</p> : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {!["PUBLISHED", "PUBLISHING"].includes(post.status) ? (
                  <Button size="sm" variant="secondary" onClick={() => edit(post)}>
                    <Pencil className="h-3.5 w-3.5" aria-hidden />
                    Modifier
                  </Button>
                ) : null}
                {["DRAFT", "REVIEW"].includes(post.status) ? (
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => setStatus.mutate({ id: post.id, status: "APPROVED" })}>
                    <Check className="h-3.5 w-3.5" aria-hidden />
                    Approuver
                  </Button>
                ) : null}
                {["APPROVED", "SCHEDULED"].includes(post.status) ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setScheduling(post);
                      setWhen(toLocalInput(post.scheduledAt ?? Date.now() + 3600_000));
                    }}
                  >
                    <CalendarClock className="h-3.5 w-3.5" aria-hidden />
                    {post.status === "SCHEDULED" ? "Changer la date" : "Programmer"}
                  </Button>
                ) : null}
                {["DRAFT", "REVIEW", "APPROVED", "SCHEDULED"].includes(post.status) ? (
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm("Publier maintenant sur Telegram ?")) publish.mutate({ id: post.id });
                    }}
                  >
                    {publish.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Send className="h-3.5 w-3.5" aria-hidden />}
                    Publier maintenant
                  </Button>
                ) : null}
                {post.status === "FAILED" ? (
                  <Button size="sm" disabled={busy} onClick={() => retry.mutate({ id: post.id })}>
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                    Réessayer
                  </Button>
                ) : null}
                {post.status === "SCHEDULED" ? (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setStatus.mutate({ id: post.id, status: "CANCELLED" })}>
                    <X className="h-3.5 w-3.5" aria-hidden />
                    Annuler la programmation
                  </Button>
                ) : null}
                {post.status === "CANCELLED" ? (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setStatus.mutate({ id: post.id, status: "DRAFT" })}>
                    Remettre en brouillon
                  </Button>
                ) : null}
                {post.status !== "PUBLISHING" ? (
                  <Button size="sm" variant="ghost" className="text-destructive" disabled={remove.isPending} onClick={() => remove.mutate({ id: post.id })}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    Supprimer
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      <Dialog open={draft !== null} onOpenChange={(open) => (open ? undefined : setDraft(null))}>
        <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Modifier la publication" : "Nouvelle publication"}</DialogTitle>
          </DialogHeader>
          {draft ? (
            <div className="grid gap-4">
              <Field label="Titre (pour toi)">
                <Input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Chaîne">
                  <ChannelSelect value={draft.channelId} onChange={(channelId) => setDraft({ ...draft, channelId })} />
                </Field>
                <Field label="Type">
                  <Select value={draft.kind} onValueChange={(value) => setDraft({ ...draft, kind: value as PostKind })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(KIND_LABELS) as Array<PostKind>).map((kind) => (
                        <SelectItem key={kind} value={kind}>
                          {KIND_LABELS[kind]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Field label={draft.kind === "text" ? "Texte" : "Légende"} hint="**texte** donne du gras. Une légende de plus de 1 000 caractères part dans un second message.">
                <Textarea rows={9} value={draft.text} onChange={(event) => setDraft({ ...draft, text: event.target.value })} />
              </Field>
              {draft.kind !== "text" ? (
                <div className="grid gap-3">
                  <p className="text-sm font-medium text-foreground">Fichiers de la bibliothèque</p>
                  <AssetPicker
                    value={draft.mediaAssetIds}
                    onChange={(mediaAssetIds) => setDraft({ ...draft, mediaAssetIds })}
                    categories={draft.kind === "document" ? ["pdf", "zip", "docx", "txt"] : draft.kind === "video" ? ["video"] : ["image"]}
                    max={draft.kind === "album" ? 10 : 1}
                  />
                  <Field label="Ou adresse https du média">
                    <Input value={draft.mediaUrl} onChange={(event) => setDraft({ ...draft, mediaUrl: event.target.value })} placeholder="https://…" />
                  </Field>
                </div>
              ) : null}
              <div className="grid gap-2">
                <p className="text-sm font-medium text-foreground">Boutons sous le message</p>
                {draft.buttons.map((button, index) => (
                  <div key={`button-${index}`} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] gap-2">
                    <Input placeholder="Texte" value={button.text} onChange={(event) => setDraft({ ...draft, buttons: draft.buttons.map((item, position) => (position === index ? { ...item, text: event.target.value } : item)) })} />
                    <Input placeholder="https://…" value={button.url} onChange={(event) => setDraft({ ...draft, buttons: draft.buttons.map((item, position) => (position === index ? { ...item, url: event.target.value } : item)) })} />
                    <Button size="icon" variant="ghost" aria-label="Retirer le bouton" onClick={() => setDraft({ ...draft, buttons: draft.buttons.filter((_, position) => position !== index) })}>
                      <X className="h-4 w-4" aria-hidden />
                    </Button>
                  </div>
                ))}
                <Button size="sm" variant="secondary" className="w-fit" onClick={() => setDraft({ ...draft, buttons: [...draft.buttons, { text: "", url: "" }] })}>
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                  Ajouter un bouton
                </Button>
              </div>
              <div className="rounded-xl border border-border bg-muted/30 p-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Aperçu</p>
                <RichText text={draft.text || "…"} />
                {draft.buttons.filter((button) => button.text).length > 0 ? (
                  <div className="mt-3 grid gap-1.5">
                    {draft.buttons.filter((button) => button.text).map((button, index) => (
                      <span key={`preview-${index}`} className="rounded-lg bg-primary/20 px-3 py-1.5 text-center text-sm text-accent">
                        {button.text}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDraft(null)}>
              Fermer
            </Button>
            <Button
              disabled={save.isPending || !draft || (draft.text.trim() === "" && draft.kind === "text")}
              onClick={() => {
                if (!draft) return;
                save.mutate(
                  {
                    ...(draft.id ? { id: draft.id } : {}),
                    title: draft.title || draft.text.slice(0, 60),
                    channelId: draft.channelId,
                    kind: draft.kind,
                    text: draft.text,
                    mediaAssetIds: draft.kind === "text" ? [] : draft.mediaAssetIds,
                    mediaUrls: draft.kind !== "text" && draft.mediaUrl.trim() ? [draft.mediaUrl.trim()] : [],
                    buttons: draft.buttons,
                  },
                  { onSuccess: () => setDraft(null) },
                );
              }}
            >
              Enregistrer le brouillon
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={scheduling !== null} onOpenChange={(open) => (open ? undefined : setScheduling(null))}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Programmer la publication</DialogTitle>
          </DialogHeader>
          <Field label="Date et heure">
            <Input type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setScheduling(null)}>
              Fermer
            </Button>
            <Button
              disabled={scheduleOne.isPending}
              onClick={() => {
                if (scheduling) scheduleOne.mutate({ id: scheduling.id, scheduledAt: new Date(when).getTime() }, { onSuccess: () => setScheduling(null) });
              }}
            >
              Programmer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
