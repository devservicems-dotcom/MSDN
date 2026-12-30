import type { ReactElement, SubmitEvent } from "react";
import { FirebaseError } from "firebase/app";
import { useEffect, useState } from "react";
import {
  createUserWithEmailAndPassword,
  reload,
  signInWithEmailAndPassword,
  updateProfile,
} from "firebase/auth";
import { ExternalLink, Eye, EyeOff, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { auth, MSDN_URL } from "@/lib/firebase";
import { sendAccountPasswordReset, sendAccountVerification } from "@/lib/auth-mail-client";
import { LOGO_URL } from "./brand";

type Mode = "msdn" | "signup" | "reset" | "verify";

function authError(code: string): string {
  if (
    code.includes("invalid-credential") ||
    code.includes("wrong-password") ||
    code.includes("user-not-found")
  ) {
    return "E-mail ou mot de passe incorrect.";
  }
  if (code.includes("email-already-in-use")) {
    return "Cet e-mail a déjà un compte : connectez-vous.";
  }
  if (code.includes("weak-password")) {
    return "Mot de passe trop court (6 caractères minimum).";
  }
  if (code.includes("invalid-email")) {
    return "Adresse e-mail invalide.";
  }
  if (code.includes("too-many-requests")) {
    return "Trop de tentatives. Réessayez dans quelques minutes.";
  }
  if (code.includes("operation-not-allowed")) {
    return "Ce mode de connexion n’est pas disponible pour le moment.";
  }
  if (code.includes("unauthorized-domain")) {
    return "Connexion impossible depuis cette adresse. Réessayez plus tard ou contactez le support.";
  }
  if (code.includes("account-exists-with-different-credential")) {
    return "Cet e-mail utilise déjà une autre connexion. Utilisez votre méthode habituelle.";
  }
  return "Connexion impossible pour le moment. Réessayez.";
}

export function AuthScreen({ onDone }: { onDone: () => void }): ReactElement {
  const [mode, setMode] = useState<Mode>("msdn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [pendingUser, setPendingUser] = useState<import("firebase/auth").User | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  async function submit(e: SubmitEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (mode === "signup" && !accepted) {
      return;
    }
    setBusy(true);
    try {
      if (mode === "msdn") {
        const cred = await signInWithEmailAndPassword(auth(), email.trim(), password);
        await reload(cred.user);
        if (!cred.user.emailVerified) {
          setPendingUser(cred.user);
          setMode("verify");
          toast.info("Vérifiez votre adresse e-mail avant d’ouvrir MS CHOP.");
          return;
        }
        toast.success("Connecté avec votre compte MS Digital Network");
        onDone();
      } else if (mode === "signup") {
        const cred = await createUserWithEmailAndPassword(auth(), email.trim(), password);
        if (name.trim()) {
          await updateProfile(cred.user, { displayName: name.trim() });
        }
        try {
          await sendAccountVerification(cred.user);
          toast.success("Compte créé. Un e-mail de vérification vous a été envoyé.");
        } catch {
          toast.warning(
            "Compte créé, mais l’e-mail de vérification n’a pas pu être envoyé. Demandez-le depuis Mon compte.",
          );
        }
        setPendingUser(cred.user);
        setMode("verify");
      } else {
        await sendAccountPasswordReset(email.trim());
        toast.success(
          "Si un compte correspond à cette adresse, un lien de réinitialisation vient d’être envoyé.",
        );
        setMode("msdn");
      }
    } catch (error) {
      toast.error(authError(error instanceof FirebaseError ? error.code : ""));
    } finally {
      setBusy(false);
    }
  }

  async function confirmVerification(): Promise<void> {
    if (!pendingUser) return;
    setBusy(true);
    try {
      await reload(pendingUser);
      if (!pendingUser.emailVerified) {
        toast.error("Firebase indique que cette adresse n’est pas encore vérifiée.");
        return;
      }
      await pendingUser.getIdToken(true);
      toast.success("Adresse e-mail vérifiée. Bienvenue sur MS CHOP.");
      onDone();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossible d’actualiser la vérification.");
    } finally {
      setBusy(false);
    }
  }

  async function resendVerification(): Promise<void> {
    if (!pendingUser || cooldown > 0) return;
    setBusy(true);
    try {
      await reload(pendingUser);
      if (pendingUser.emailVerified) {
        toast.info("Cette adresse est déjà vérifiée. Appuyez sur « J’ai vérifié mon adresse ».");
        return;
      }
      await sendAccountVerification(pendingUser);
      setCooldown(60);
      toast.success("E-mail envoyé. Attendez 60 secondes avant un nouvel envoi.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Envoi impossible pour le moment.");
    } finally {
      setBusy(false);
    }
  }

  if (mode === "signup") {
    return (
      <div className="mx-auto w-full max-w-md py-8">
        <div className="rounded-3xl border border-border bg-card/80 p-6 shadow-glow backdrop-blur sm:p-8">
          <div className="flex flex-col items-center text-center">
            <img src={LOGO_URL} alt="MS Digital Network" className="h-16 w-16 rounded-full" />
            <h1 className="mt-4 text-2xl font-bold">Créer un compte MS DIGITAL NETWORK</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              L’inscription se fait dans l’espace officiel MSDN pour créer en une seule fois votre compte, votre profil membre et vos accès aux applications compatibles.
            </p>
          </div>
          <div className="mt-6 grid gap-3">
            <Button onClick={() => window.location.assign(`${MSDN_URL}utilisateur/`)} className="h-11 w-full bg-brand text-primary-foreground">
              Créer mon compte MSDN <ExternalLink />
            </Button>
            <Button variant="outline" onClick={() => setMode("msdn")} className="h-11 w-full">
              J’ai déjà un compte MSDN
            </Button>
          </div>
          <p className="mt-4 text-center text-xs text-muted-foreground">
            Après l’inscription et la vérification de votre e-mail, revenez sur MS CHOP et connectez-vous avec les mêmes identifiants.
          </p>
        </div>
      </div>
    );
  }

  if (mode === "verify") {
    return (
      <div className="mx-auto w-full max-w-md py-8">
        <div className="rounded-3xl border border-border bg-card/80 p-6 shadow-glow backdrop-blur sm:p-8">
          <div className="flex flex-col items-center text-center">
            <img src={LOGO_URL} alt="MS Digital Network" className="h-16 w-16 rounded-full" />
            <h1 className="mt-4 text-2xl font-bold">Vérifiez votre adresse e-mail</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {pendingUser?.email ?? email}. Ouvrez le lien reçu dans votre boîte e-mail, puis revenez ici. Votre compte s’ouvre dès que l’adresse est confirmée.
            </p>
          </div>
          <div className="mt-6 grid gap-3">
            <Button disabled={busy} onClick={() => void confirmVerification()} className="h-11 w-full bg-brand text-primary-foreground">
              J’ai vérifié mon adresse
            </Button>
            <Button disabled={busy || cooldown > 0} variant="outline" onClick={() => void resendVerification()} className="h-11 w-full">
              {cooldown > 0 ? `Renvoyer l’e-mail (${cooldown} s)` : "Renvoyer l’e-mail"}
            </Button>
          </div>
          <button type="button" className="mt-4 w-full text-sm text-primary-glow hover:underline" onClick={() => setMode("msdn")}>
            Retour à la connexion
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md py-8">
      <div className="rounded-3xl border border-border bg-card/80 p-6 shadow-glow backdrop-blur sm:p-8">
        <div className="flex flex-col items-center text-center">
          <img src={LOGO_URL} alt="MS Digital Network" className="h-16 w-16 rounded-full" />
          <h1 className="mt-4 text-2xl font-bold">
            {mode === "reset" ? "Mot de passe oublié" : "Se connecter à MS DIGITAL NETWORK"}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {mode === "msdn"
              ? "Utilisez le même e-mail et le même mot de passe que sur MS Digital Network. Aucun nouveau compte n’est nécessaire."
              : "Recevez un lien pour choisir un nouveau mot de passe."}
          </p>
        </div>

        <form
          onSubmit={(event) => {
            void submit(event);
          }}
          className="mt-6 space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="email">E-mail</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
              }}
              required
            />
          </div>
          {mode !== "reset" && (
            <div className="space-y-1.5">
              <Label htmlFor="password">Mot de passe</Label>
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                }}
                required
                minLength={6}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setShowPassword(!showPassword);
                }}
                aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
              >
                {showPassword ? <EyeOff /> : <Eye />}
                {showPassword ? "Masquer" : "Afficher"}
              </Button>
            </div>
          )}
          <Button
            type="submit"
            disabled={busy}
            className="h-11 w-full bg-brand text-primary-foreground"
          >
            {busy && <Loader2 className="animate-spin" />}
            {mode === "msdn" ? "Se connecter" : "Envoyer le lien"}
          </Button>
        </form>

        <div className="mt-4 flex flex-wrap justify-between gap-2 text-sm">
          {mode === "msdn" ? (
            <button
              type="button"
              className="text-primary-glow hover:underline"
              onClick={() => {
                setMode("reset");
              }}
            >
              Mot de passe oublié ?
            </button>
          ) : (
            <button
              type="button"
              className="text-primary-glow hover:underline"
              onClick={() => {
                setMode("msdn");
              }}
            >
              J’ai déjà un compte MSDN
            </button>
          )}
          <button
            type="button"
            className="text-primary-glow hover:underline"
            onClick={() => {
              setMode("signup");
            }}
          >
            Créer un compte MS DIGITAL NETWORK
          </button>
        </div>

        <div className="mt-6 border-t border-border pt-5">
          <div className="mb-4 flex flex-wrap gap-3 text-xs text-primary-glow">
            <a href={`${MSDN_URL}help.html`} target="_blank" rel="noopener noreferrer">
              Aide à la connexion
            </a>
            <a href={`${MSDN_URL}terms.html`} target="_blank" rel="noopener noreferrer">
              Conditions
            </a>
            <a href={`${MSDN_URL}privacy.html`} target="_blank" rel="noopener noreferrer">
              Confidentialité
            </a>
          </div>
          <Button asChild variant="secondary" className="h-11 w-full">
            <a href={MSDN_URL} target="_blank" rel="noopener noreferrer">
              <img src={LOGO_URL} alt="" className="h-5 w-5 rounded-full" /> Ouvrir MS Digital
              Network <ExternalLink />
            </a>
          </Button>
          <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            Shop récupère uniquement votre identifiant, e-mail, nom et statut d'abonnement MSDN pour
            activer vos droits.
          </p>
        </div>
      </div>
    </div>
  );
}
