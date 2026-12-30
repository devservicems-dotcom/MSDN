import type { ReactElement } from "react";
import { useState } from "react";
import { signOut, type User } from "firebase/auth";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { auth } from "@/lib/firebase";
import { sendAccountVerification } from "@/lib/auth-mail-client";

/** Vérification par lien, identique aux autres applications MSDN. */
export function CourierEmailCheck({ user }: { user: User }): ReactElement {
  const [busy, setBusy] = useState(false);

  async function run(task: () => Promise<void>): Promise<void> {
    setBusy(true);
    try {
      await task();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Opération impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function reloadIfVerified(): Promise<boolean> {
    await user.reload();
    if (!user.emailVerified) return false;
    await user.getIdToken(true);
    window.location.reload();
    return true;
  }

  return (
    <main className="mx-auto w-full max-w-md space-y-4 px-4 py-10 text-center">
      <h1 className="text-2xl font-extrabold">Vérifie ton adresse e-mail</h1>
      <p className="break-words text-sm text-muted-foreground">
        Nous envoyons un lien à {user.email}. Ouvre-le, puis reviens ici.
      </p>
      <Button
        className="w-full"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            if (await reloadIfVerified()) return;
            await sendAccountVerification(user);
            toast.success("Lien envoyé. Regarde aussi dans les spams.");
          })
        }
      >
        Recevoir le lien
      </Button>
      <Button
        className="w-full"
        variant="outline"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            if (!(await reloadIfVerified())) toast.info("Adresse pas encore vérifiée. Ouvre d’abord le lien.");
          })
        }
      >
        J’ai ouvert le lien
      </Button>
      <Button className="w-full" variant="ghost" disabled={busy} onClick={() => void run(() => signOut(auth()))}>
        Changer de compte
      </Button>
    </main>
  );
}
