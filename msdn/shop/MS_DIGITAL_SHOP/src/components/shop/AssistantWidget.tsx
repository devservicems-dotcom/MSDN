import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import { LifeBuoy, Loader2, LogIn, Send, Sparkles, Wand2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { askAi, draftProduct } from "@/lib/shop-ai-client";
import type { ChatMessage, ProductDraft } from "@/lib/shop-ai-client";
import { push, ref, set } from "firebase/database";
import { db, SHOP_ROOT } from "@/lib/firebase";
import { useShop } from "./ShopContext";

const WELCOME =
  "Bonjour ! Je suis l’assistant MS Digital Shop. Demandez-moi un produit, un conseil d’achat, ou comment suivre une livraison et faire une réclamation.";
const SUGGESTIONS = [
  "Quels ebooks me conseillez-vous ?",
  "Comment suivre ma livraison ?",
  "Comment faire une réclamation ?",
];
const STORE_SUGGESTIONS = [
  "Que vendez-vous ?",
  "Quel produit me conseillez-vous ?",
  "Comment se passe la livraison ?",
];
const PRODUCT_SUGGESTIONS = [
  "À qui ce produit est-il destiné ?",
  "Que contient ce produit ?",
  "Comment se passe l’achat et la livraison ?",
];
const THINKING_MESSAGES = [
  "L’IA prépare une réponse…",
  "Je consulte les informations utiles…",
  "Je formule une réponse claire…",
];

interface ThreadProps {
  welcome: string;
  suggestions: Array<string>;
  ask: (messages: Array<ChatMessage>) => Promise<{ ok: boolean; text: string }>;
  onEscalate?: (messages: Array<ChatMessage>) => Promise<boolean>;
}

// Fil de discussion partagé par l'assistant général et l'assistant de chaque boutique.
export function ChatThread({ welcome, suggestions, ask, onEscalate }: ThreadProps): ReactElement {
  const [messages, setMessages] = useState<Array<ChatMessage>>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [thinkingIndex, setThinkingIndex] = useState(0);
  const [sent, setSent] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer: number | undefined;
    if (busy) {
      timer = window.setInterval(() => {
        setThinkingIndex((index) => (index + 1) % THINKING_MESSAGES.length);
      }, 1400);
    } else {
      setThinkingIndex(0);
    }
    return () => {
      if (timer !== undefined) {
        window.clearInterval(timer);
      }
    };
  }, [busy]);
  useEffect(() => {
    const box = list.current;
    if (box !== null) {
      box.scrollTop = box.scrollHeight;
    }
  }, [messages, busy]);

  async function send(text: string): Promise<void> {
    const content = text.trim();
    if (content === "" || busy) {
      return;
    }
    const next: Array<ChatMessage> = [...messages, { role: "user", content }];
    setMessages(next);
    setDraft("");
    setBusy(true);
    const result = await ask(next.slice(-10));
    setBusy(false);
    setMessages([...next, { role: "assistant", content: result.text }]);
  }

  return (
    <>
      <div ref={list} className="min-h-40 flex-1 space-y-2 overflow-y-auto p-3 text-sm">
        <p className="mr-8 rounded-2xl rounded-bl-sm bg-secondary px-3 py-2">{welcome}</p>
        {messages.length === 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {suggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => {
                  void send(suggestion);
                }}
                className="rounded-full border border-border px-3 py-1 text-xs font-medium text-primary hover:bg-secondary"
              >
                {suggestion}
              </button>
            ))}
          </div>
        )}
        {messages.map((message, index) => (
          <p
            key={`${String(index)}-${message.role}`}
            className={
              message.role === "user"
                ? "ml-8 whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-primary-foreground"
                : "mr-8 whitespace-pre-wrap break-words rounded-2xl rounded-bl-sm bg-secondary px-3 py-2"
            }
          >
            {message.content}
          </p>
        ))}
        {busy && (
          <p className="mr-8 flex items-center gap-2 rounded-2xl bg-secondary px-3 py-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> {THINKING_MESSAGES[thinkingIndex]}
          </p>
        )}
        {onEscalate !== undefined && messages.length > 0 && !busy && (
          <div className="pt-1">
            {sent ? (
              <p className="text-xs font-medium text-primary">
                ✓ Demande transmise au support. Réponse dans « Assistance ».
              </p>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  void onEscalate(messages).then((ok) => {
                    if (ok) {
                      setSent(true);
                    }
                  });
                }}
              >
                <LifeBuoy /> Transmettre au support
              </Button>
            )}
          </div>
        )}
      </div>
      <form
        className="flex gap-2 border-t border-border p-3"
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft);
        }}
      >
        <Input
          aria-label="Votre question"
          placeholder="Écrivez votre question…"
          maxLength={1200}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
        <Button
          type="submit"
          size="icon"
          aria-label="Envoyer"
          disabled={busy || draft.trim() === ""}
        >
          <Send />
        </Button>
      </form>
    </>
  );
}

// Bulle d'assistant IA, visible pour les comptes connectés.
// `raised` : sur une fiche produit, la bulle passe au-dessus de la barre « Ajouter / Acheter maintenant »
// pour ne jamais masquer le bouton d'achat sur téléphone.
export function AssistantWidget({ raised = false }: { raised?: boolean } = {}): ReactElement {
  const [open, setOpen] = useState(false);
  const { user } = useShop();
  useEffect(() => {
    const show = () => {
      setOpen(true);
    };
    window.addEventListener("msdn-open-assistant", show);
    return () => {
      window.removeEventListener("msdn-open-assistant", show);
    };
  }, []);
  if (!open) {
    return (
      <button
        type="button"
        aria-label="Ouvrir l’assistant IA"
        onClick={() => {
          setOpen(true);
        }}
        className={`fixed right-3 z-40 flex h-12 w-12 lg:h-14 lg:w-14 items-center justify-center rounded-full bg-brand text-primary-foreground shadow-glow transition hover:scale-105 lg:bottom-6 lg:right-6 ${raised ? "bottom-[9.75rem]" : "bottom-20"}`}
      >
        <Sparkles className="h-6 w-6" />
      </button>
    );
  }
  return (
    <section
      aria-label="Assistant IA"
      className="fixed inset-x-3 bottom-24 z-40 flex max-h-[70dvh] flex-col overflow-hidden rounded-3xl border-2 border-border bg-card shadow-glow sm:inset-x-auto sm:right-6 sm:w-96 lg:bottom-6"
    >
      <header className="flex items-center gap-2 bg-brand px-4 py-3 text-primary-foreground">
        <Sparkles className="h-5 w-5" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-sm font-bold">Assistant MS Digital Shop</p>
          <p className="text-[11px] opacity-80">Aide IA · répond à partir des infos de l’app</p>
        </div>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Fermer l’assistant"
          className="text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground"
          onClick={() => {
            setOpen(false);
          }}
        >
          <X />
        </Button>
      </header>
      <ChatThread
        welcome={WELCOME}
        suggestions={SUGGESTIONS}
        ask={(messages) => askAi({ mode: "assistant", messages })}
        onEscalate={async (messages) => {
          if (!user) {
            toast.error("Connectez-vous pour contacter le support.");
            return false;
          }
          try {
            const r = push(ref(db(), `${SHOP_ROOT}/support/${user.uid}`));
            if (!r.key) {
              throw new Error();
            }
            const question = messages.filter((m) => m.role === "user").at(-1)?.content ?? "";
            await set(r, {
              id: r.key,
              subject: `Assistant : ${question.slice(0, 80)}`,
              message: messages
                .map((m) => `${m.role === "user" ? "Membre" : "Assistant"} : ${m.content}`)
                .join("\n\n")
                .slice(0, 4000),
              status: "open",
              createdAt: Date.now(),
            });
            toast.success("Votre demande a été transmise au support");
            return true;
          } catch {
            toast.error("La demande n’a pas pu être transmise.");
            return false;
          }
        }}
      />
    </section>
  );
}

// Assistant d'accueil affiché sur la page de chaque boutique : il ne parle que de cette boutique.
export function StoreAssistant({
  storeId,
  storeName,
  onLogin,
}: {
  storeId: string;
  storeName: string;
  onLogin?: (() => void) | undefined;
}): ReactElement {
  const { user } = useShop();
  const welcome = `Bienvenue chez ${storeName} ! Je suis l’assistant de la boutique. Dites-moi ce que vous cherchez, je vous conseille parmi nos produits.`;
  return (
    <section
      aria-label={`Assistant de la boutique ${storeName}`}
      className="flex max-h-[28rem] flex-col overflow-hidden rounded-3xl border border-border bg-card"
    >
      <header className="flex items-center gap-2 bg-brand px-4 py-3 text-primary-foreground">
        <Sparkles className="h-5 w-5 shrink-0" />
        <div className="min-w-0">
          <p className="truncate font-display text-sm font-bold">Assistant de {storeName}</p>
          <p className="text-[11px] opacity-80">Répond à vos questions, jour et nuit</p>
        </div>
      </header>
      {user === null ? (
        <div className="space-y-3 p-4 text-sm">
          <p className="rounded-2xl rounded-bl-sm bg-secondary px-3 py-2">{welcome}</p>
          {onLogin !== undefined && (
            <Button size="sm" className="bg-brand text-primary-foreground" onClick={onLogin}>
              <LogIn /> Se connecter pour discuter
            </Button>
          )}
        </div>
      ) : (
        <ChatThread
          key={storeId}
          welcome={welcome}
          suggestions={STORE_SUGGESTIONS}
          ask={(messages) => askAi({ mode: "store", storeId, messages })}
        />
      )}
    </section>
  );
}

export function ProductAssistant({
  productId,
  productTitle,
  onLogin,
}: {
  productId: string;
  productTitle: string;
  onLogin?: (() => void) | undefined;
}): ReactElement {
  const { user } = useShop();
  const welcome = `Une question sur « ${productTitle} » ? Je peux vous aider à partir des informations de cette fiche.`;
  return (
    <section
      aria-label={`Assistant IA pour ${productTitle}`}
      className="flex max-h-[28rem] flex-col overflow-hidden rounded-3xl border border-border bg-card"
    >
      <header className="flex items-center gap-2 bg-brand px-4 py-3 text-primary-foreground">
        <Sparkles className="h-5 w-5 shrink-0" />
        <div className="min-w-0">
          <p className="truncate font-display text-sm font-bold">Une question sur ce produit ?</p>
          <p className="text-[11px] opacity-80">Assistant IA de la fiche produit</p>
        </div>
      </header>
      {user === null ? (
        <div className="space-y-3 p-4 text-sm">
          <p className="rounded-2xl rounded-bl-sm bg-secondary px-3 py-2">{welcome}</p>
          {onLogin !== undefined && (
            <Button size="sm" className="bg-brand text-primary-foreground" onClick={onLogin}>
              <LogIn /> Se connecter pour discuter
            </Button>
          )}
        </div>
      ) : (
        <ChatThread
          key={productId}
          welcome={welcome}
          suggestions={PRODUCT_SUGGESTIONS}
          ask={(messages) => askAi({ mode: "product_chat", productId, messages })}
        />
      )}
    </section>
  );
}

// Vendeur : l'IA prépare toute la fiche produit à partir de l'explication libre.
export function AiProductDraft({
  onDraft,
}: {
  onDraft: (draft: ProductDraft) => void;
}): ReactElement {
  const [explanation, setExplanation] = useState("");
  const [busy, setBusy] = useState(false);
  async function create(): Promise<void> {
    setBusy(true);
    const result = await draftProduct(explanation.trim());
    setBusy(false);
    if (result.ok) {
      onDraft(result.draft);
      toast.success(
        "Fiche préparée par l’IA. Vérifiez le prix, ajoutez la photo, puis enregistrez.",
      );
    } else {
      toast.error(result.message);
    }
  }
  return (
    <div className="space-y-2 rounded-2xl border border-dashed border-primary/40 bg-secondary/50 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Wand2 className="h-4 w-4 text-primary" /> Créer le produit avec l’IA
      </p>
      <Textarea
        aria-label="Expliquez votre produit"
        rows={3}
        maxLength={1500}
        placeholder="Expliquez votre produit avec vos mots : ce que c’est, pour qui, le prix… L’IA remplit le titre, la description, le type et le prix."
        value={explanation}
        onChange={(event) => {
          setExplanation(event.target.value);
        }}
      />
      <Button
        type="button"
        size="sm"
        disabled={busy || explanation.trim().length < 10}
        onClick={() => {
          void create();
        }}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} Créer avec l’IA
      </Button>
    </div>
  );
}

// Vendeur : rédige la description du produit à partir du titre et des notes déjà saisies.
export function AiDescriptionButton({
  title,
  type,
  notes,
  onText,
}: {
  title: string;
  type: string;
  notes: string;
  onText: (text: string) => void;
}): ReactElement {
  const [busy, setBusy] = useState(false);
  async function write(): Promise<void> {
    setBusy(true);
    const result = await askAi({
      mode: "product",
      title: title.trim(),
      type,
      notes: notes.trim().slice(0, 1500),
    });
    setBusy(false);
    if (result.ok) {
      onText(result.text);
      toast.success("Description rédigée par l’IA. Relisez-la avant d’enregistrer.");
    } else {
      toast.error(result.text);
    }
  }
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      disabled={busy || title.trim().length < 2}
      onClick={() => {
        void write();
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} Rédiger avec l’IA
    </Button>
  );
}
