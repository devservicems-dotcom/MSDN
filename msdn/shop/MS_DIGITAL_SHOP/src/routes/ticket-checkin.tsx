import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { onAuthStateChanged, type User } from "firebase/auth";
import { CheckCircle2, ShieldCheck, TicketCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { auth } from "@/lib/firebase";

export const Route = createFileRoute("/ticket-checkin")({
  head: () => ({ meta: [{ name: "referrer", content: "no-referrer" }, { title: "Contrôle billet · MS CHOP" }] }),
  component: TicketCheckInPage,
});

function TicketCheckInPage() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [status, setStatus] = useState<"idle" | "checking" | "ok" | "error">("idle");
  const [message, setMessage] = useState("Scannez le QR Code du client avec le téléphone connecté au compte vendeur de l’événement.");
  const [busy, setBusy] = useState(false);

  useEffect(() => onAuthStateChanged(auth(), (nextUser) => {
    setUser(nextUser);
    setAuthReady(true);
  }), []);

  async function validate(): Promise<void> {
    if (!user || busy) return;
    const params = new URLSearchParams(window.location.search);
    const ticketId = params.get("ticketId") ?? "";
    const token = params.get("token") ?? "";
    if (!ticketId || !token) {
      setStatus("error");
      setMessage("QR Code incomplet. Demandez au client de présenter son billet officiel.");
      return;
    }
    setBusy(true);
    setStatus("checking");
    try {
      const response = await fetch("/shop/api/public/shop-ticket-checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ ticketId, token }),
        cache: "no-store",
      });
      const body: unknown = await response.json();
      if (!response.ok || !body || typeof body !== "object") {
        const error = body && typeof body === "object" && "message" in body ? String(body.message) : "Billet refusé.";
        throw new Error(error);
      }
      const title = "title" in body ? String(body.title) : "Événement";
      setStatus("ok");
      setMessage(`Billet validé : ${title}. Ce QR Code ne peut plus être utilisé une deuxième fois.`);
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Validation refusée.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!authReady || !user) return;
    const params = new URLSearchParams(window.location.search);
    if (params.has("ticketId") && params.has("token")) void validate();
  }, [authReady, user?.uid]);

  return (
    <main className="mx-auto flex min-h-[75vh] max-w-xl items-center px-4 py-10">
      <section className="w-full space-y-5 rounded-3xl border border-border bg-card p-7 shadow-xl shadow-primary/5">
        <div className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary"><TicketCheck className="size-7" /></div>
        <div><p className="text-xs font-bold uppercase tracking-[.18em] text-primary">MS CHOP · Billetterie</p><h1 className="mt-2 text-2xl font-black">Contrôle d’entrée</h1><p className="mt-2 text-sm text-muted-foreground">Validation sécurisée par le vendeur. Chaque billet est accepté une seule fois.</p></div>
        <div className={`rounded-2xl border p-4 text-sm ${status === "ok" ? "border-emerald-500/30 bg-emerald-500/10" : status === "error" ? "border-destructive/30 bg-destructive/5" : "border-border bg-secondary/60"}`}>
          <div className="mb-2 flex items-center gap-2 font-bold">{status === "ok" ? <CheckCircle2 className="text-emerald-600" /> : status === "error" ? <XCircle className="text-destructive" /> : <ShieldCheck className="text-primary" />}{status === "ok" ? "Entrée autorisée" : status === "error" ? "Billet non validé" : status === "checking" ? "Vérification sécurisée…" : "En attente du scan"}</div>
          {message}
        </div>
        {authReady && !user && <p className="text-sm text-muted-foreground">Connectez-vous à MS CHOP avec le compte vendeur de cet événement, puis rescanner le QR Code.</p>}
        {status !== "ok" && user && <Button className="w-full" disabled={busy} onClick={() => void validate()}>{busy ? "Vérification…" : "Vérifier le billet"}</Button>}
        <p className="text-xs text-muted-foreground">Un billet déjà validé, annulé ou appartenant à un autre vendeur est automatiquement refusé.</p>
      </section>
    </main>
  );
}
