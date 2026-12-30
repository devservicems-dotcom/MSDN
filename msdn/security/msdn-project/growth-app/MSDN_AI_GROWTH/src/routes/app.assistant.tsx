import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUp, CheckCircle2, Plus, Sparkles, Square, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";

import { RichText } from "@/components/growth/ui";
import { Button } from "@/components/ui/button";
import { chatStream } from "@/lib/growth/client";

export const Route = createFileRoute("/app/assistant")({
  component: AssistantPage,
});

interface ToolNote {
  label: string;
  ok: boolean;
}
interface Message {
  role: "user" | "assistant";
  content: string;
  tools: Array<ToolNote>;
  error?: string;
}

const SUGGESTIONS = [
  "Crée un guide pratique détaillé sur le marketing digital, sans quiz.",
  "Active un planificateur IA pour publier chaque jour sur ma chaîne Telegram.",
  "Vérifie les publications échouées.",
  "Prépare une annonce de lancement pour MSDN.",
  "Où en sont mes formations ?",
];

function AssistantPage() {
  const client = useQueryClient();
  const [messages, setMessages] = useState<Array<Message>>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  async function send(text: string) {
    const question = text.trim();
    if (question === "" || busy) return;
    const history: Array<Message> = [...messages, { role: "user", content: question, tools: [] }];
    setMessages([...history, { role: "assistant", content: "", tools: [] }]);
    setInput("");
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    const patch = (change: (message: Message) => Message) =>
      setMessages((current) => current.map((message, index) => (index === current.length - 1 ? change(message) : message)));
    try {
      await chatStream(
        history.map((message) => ({ role: message.role, content: message.content })),
        (event) => {
          if (event.type === "text") patch((message) => ({ ...message, content: message.content + event.delta }));
          else if (event.type === "tool") patch((message) => ({ ...message, tools: [...message.tools, { label: event.label, ok: event.ok }] }));
          else patch((message) => ({ ...message, error: event.message }));
        },
        controller.signal,
      );
    } catch (error) {
      if (!controller.signal.aborted) {
        patch((message) => ({ ...message, error: error instanceof Error ? error.message : "L’assistant n’a pas pu répondre." }));
      }
    } finally {
      setBusy(false);
      abort.current = null;
      void client.invalidateQueries({ queryKey: ["growth"] });
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(input);
  }
  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send(input);
    }
  }

  const empty = messages.length === 0;
  return (
    <div className="mx-auto flex min-h-[calc(100dvh-13rem)] w-full max-w-3xl flex-col lg:min-h-[calc(100dvh-6rem)]">
      <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <p className="truncate text-sm text-muted-foreground">
          <Sparkles className="mr-1.5 inline h-4 w-4 text-accent" aria-hidden />
          Assistant · Groq gpt-oss-20b
        </p>
        {empty ? null : (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setMessages([])}>
            <Plus className="h-4 w-4" aria-hidden />
            Nouvelle conversation
          </Button>
        )}
      </div>

      <div className="flex-1">
        {empty ? (
          <div className="flex h-full flex-col items-center justify-center py-10 text-center">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-gradient text-primary-foreground shadow-glow">
              <Sparkles className="h-6 w-6" aria-hidden />
            </span>
            <h1 className="mt-5 font-display text-3xl font-semibold tracking-tight text-foreground">Bonjour, Fondateur.</h1>
            <p className="mt-2 max-w-md text-sm text-muted-foreground">
              Demande-moi de créer une formation, de vérifier tes publications ou de préparer un contenu. J’agis sur les vraies données de la plateforme.
            </p>
            <div className="mt-6 grid w-full gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => void send(suggestion)}
                  className="rounded-2xl border border-border bg-card px-4 py-3 text-left text-sm text-foreground transition-colors hover:border-accent/60"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-6 pb-6">
            {messages.map((message, index) =>
              message.role === "user" ? (
                <div key={`m-${index}`} className="flex justify-end">
                  <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-sm text-foreground">{message.content}</p>
                </div>
              ) : (
                <div key={`m-${index}`} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
                  <span className="mt-0.5 grid h-7 w-7 place-items-center rounded-lg bg-brand-gradient text-primary-foreground">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    {message.tools.length > 0 ? (
                      <ul className="mb-2 flex flex-wrap gap-1.5">
                        {message.tools.map((tool, position) => (
                          <li key={`t-${position}`} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs ${tool.ok ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"}`}>
                            {tool.ok ? <CheckCircle2 className="h-3 w-3" aria-hidden /> : <XCircle className="h-3 w-3" aria-hidden />}
                            {tool.label}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {message.content.trim() !== "" ? <RichText text={message.content.trim()} /> : null}
                    {message.content.trim() === "" && !message.error && busy && index === messages.length - 1 ? (
                      <p className="flex items-center gap-1.5 text-sm text-muted-foreground" role="status">
                        <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
                        Réflexion en cours…
                      </p>
                    ) : null}
                    {message.error ? <p className="mt-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-foreground">{message.error}</p> : null}
                  </div>
                </div>
              ),
            )}
            <div ref={end} />
          </div>
        )}
      </div>

      <form onSubmit={submit} className="sticky bottom-20 rounded-3xl border border-border bg-card p-2 shadow-panel lg:bottom-4">
        <label htmlFor="assistant-input" className="sr-only">
          Message pour l’assistant
        </label>
        <textarea
          id="assistant-input"
          ref={inputRef}
          rows={2}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={onKey}
          placeholder="Écris ta demande…"
          className="block max-h-48 w-full resize-none bg-transparent px-3 py-2 text-sm text-foreground outline-hidden placeholder:text-muted-foreground"
        />
        <div className="flex flex-wrap gap-1.5 px-2 pb-2" aria-label="Stickers rapides">
          {(["✨", "🚀", "💡", "🎯", "👏", "📚"] as const).map((sticker) => (
            <button key={sticker} type="button" aria-label={`Ajouter ${sticker}`} onClick={() => setInput((value) => `${value}${value.endsWith(" ") || value === "" ? "" : " "}${sticker} `)} className="rounded-lg border border-border bg-muted/50 px-2 py-1 text-base hover:bg-primary/10">{sticker}</button>
          ))}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-1 pb-1">
          <p className="truncate px-2 text-xs text-muted-foreground">Entrée pour envoyer · Maj + Entrée pour une nouvelle ligne</p>
          {busy ? (
            <Button type="button" size="icon" variant="secondary" aria-label="Arrêter" onClick={() => abort.current?.abort()}>
              <Square className="h-4 w-4" aria-hidden />
            </Button>
          ) : (
            <Button type="submit" size="icon" aria-label="Envoyer" disabled={input.trim() === ""} className="bg-brand-gradient text-primary-foreground hover:opacity-95">
              <ArrowUp className="h-4 w-4" aria-hidden />
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
