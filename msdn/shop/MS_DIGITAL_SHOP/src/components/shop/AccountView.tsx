import type { ReactElement } from "react";
import { z } from "zod";
import { FirebaseError } from "firebase/app";
import { snapshotValue } from "@/lib/firebase-read";
import { useEffect, useState } from "react";
import { reload, updateProfile, verifyBeforeUpdateEmail } from "firebase/auth";
import { orderAction } from "@/lib/shop-orders-client";
import { sendAccountPasswordReset, sendAccountVerification } from "@/lib/auth-mail-client";
import { get, ref, set, update } from "firebase/database";
import { BadgeCheck, Bell, Camera, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { db, SHOP_ROOT } from "@/lib/firebase";
import { uploadShopMedia } from "@/lib/cloudinary-client";
import { EcosystemSection } from "./Ecosystem";
import { notifyEvent } from "@/lib/shop-notify-client";
import { hasVerifiedBadge, VERIFIED_BADGE_PRICE } from "@/lib/shop-logic";
import { PaymentPanel } from "./PaymentPanel";
import { useShop } from "./ShopContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AddressBook, CouponBook, ViewedHistory } from "./AccountExtras";

const profilePreferencesSchema = z.object({
  preferences: z.object({ marketing: z.boolean().optional() }).optional(),
});

export function AccountView({
  onOpen,
  onCart,
}: {
  onOpen?: (id: string) => void;
  onCart?: () => void;
} = {}): ReactElement | null {
  const { user, vip, badges } = useShop();
  const [name, setName] = useState(user?.displayName ?? "");
  const [marketing, setMarketing] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [mailBusy, setMailBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [avatar, setAvatar] = useState("");
  useEffect(() => {
    if (!user) {
      return;
    }
    const { uid } = user;
    async function load(): Promise<void> {
      try {
        const profile = await get(ref(db(), `${SHOP_ROOT}/profiles/${uid}`));
        setMarketing(
          snapshotValue(profile, profilePreferencesSchema)?.preferences?.marketing === true,
        );
      } catch {
        // The preference stays off when the profile cannot be read.
      }
      try {
        const photo = await get(ref(db(), `${SHOP_ROOT}/avatars/${uid}`));
        setAvatar(snapshotValue(photo, z.string()) ?? "");
      } catch {
        // No photo is shown when it cannot be read.
      }
    }
    void load();
  }, [user]);
  if (!user) {
    return null;
  }
  const badge = badges[user.uid];
  async function save() {
    if (!user) {
      return;
    }
    setBusy(true);
    try {
      await updateProfile(user, { displayName: name.trim() });
      await update(ref(db(), `${SHOP_ROOT}/profiles/${user.uid}`), {
        uid: user.uid,
        name: name.trim(),
        preferences: { marketing },
        updatedAt: Date.now(),
      });
      toast.success("Profil enregistré");
    } catch {
      toast.error("Votre profil n’a pas pu être enregistré.");
    } finally {
      setBusy(false);
    }
  }
  async function uploadAvatar(file: File) {
    if (!user) {
      return;
    }
    setBusy(true);
    try {
      const url = await uploadShopMedia(file, "profile_avatar");
      await set(ref(db(), `${SHOP_ROOT}/avatars/${user.uid}`), url);
      await updateProfile(user, { photoURL: url }).catch(() => {});
      setAvatar(url);
      toast.success("Photo de profil enregistrée");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Photo non enregistrée");
    } finally {
      setBusy(false);
    }
  }
  async function verification() {
    if (!user) {
      return;
    }
    try {
      const outcome = await sendAccountVerification(user);
      toast.success(
        outcome === "already_verified"
          ? "Votre adresse est déjà vérifiée. Reconnectez-vous pour actualiser."
          : "E-mail de vérification envoyé",
      );
    } catch (error) {
      toast.error(
        error instanceof Error && error.message !== ""
          ? error.message
          : "Envoi impossible pour le moment.",
      );
    }
  }
  async function confirmVerification(): Promise<void> {
    if (!user) return;
    setMailBusy(true);
    try {
      await reload(user);
      if (!user.emailVerified) {
        toast.error("Cette adresse n’est pas encore vérifiée. Ouvrez le lien reçu par e-mail.");
        return;
      }
      await user.getIdToken(true);
      toast.success("Adresse e-mail vérifiée.");
      window.location.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossible d’actualiser la vérification.");
    } finally {
      setMailBusy(false);
    }
  }
  async function changeEmail() {
    if (!user) {
      return;
    }
    const next = newEmail.trim();
    if (!/^\S+@\S+\.\S{2,}$/u.test(next)) {
      toast.error("Adresse e-mail invalide");
      return;
    }
    setMailBusy(true);
    try {
      await verifyBeforeUpdateEmail(user, next);
      const r = await orderAction({ action: "email_change", newEmail: next });
      toast.success(r.ok ? r.message : "Lien de confirmation envoyé à la nouvelle adresse.");
      setNewEmail("");
    } catch (error) {
      const code = error instanceof FirebaseError ? error.code : "";
      toast.error(
        code === "auth/requires-recent-login"
          ? "Par sécurité, déconnectez-vous puis reconnectez-vous avant de changer d’e-mail."
          : code === "auth/email-already-in-use"
            ? "Cette adresse est déjà utilisée."
            : "Changement impossible pour le moment.",
      );
    } finally {
      setMailBusy(false);
    }
  }
  async function reset() {
    if (user?.email === null || user?.email === undefined || user?.email === "") {
      return;
    }
    try {
      await sendAccountPasswordReset(user.email);
      void notifyEvent("security_reset");
      toast.success("Lien de sécurité envoyé par e-mail");
    } catch (error) {
      toast.error(
        error instanceof Error && error.message !== ""
          ? error.message
          : "Envoi impossible pour le moment.",
      );
    }
  }
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">MS Digital Network</p>
        <h1 className="text-2xl font-bold">Mon compte</h1>
      </div>
      <Tabs defaultValue="profil">
        <TabsList className="w-full justify-start overflow-x-auto">
          <TabsTrigger value="profil">Profil</TabsTrigger>
          <TabsTrigger value="adresses">Adresses</TabsTrigger>
          <TabsTrigger value="coupons">Coupons</TabsTrigger>
          <TabsTrigger value="historique">Historique</TabsTrigger>
        </TabsList>
        <TabsContent value="adresses" className="pt-4"><AddressBook /></TabsContent>
        <TabsContent value="coupons" className="pt-4"><CouponBook onCart={onCart} /></TabsContent>
        <TabsContent value="historique" className="pt-4"><ViewedHistory onOpen={onOpen} /></TabsContent>
        <TabsContent value="profil" className="pt-4">
      <div className="grid gap-8 lg:grid-cols-2">
        <section className="space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <UserRound className="h-5 w-5 text-primary" />
            Informations personnelles
          </h2>
          <div className="flex items-center gap-4">
            {avatar ? (
              <img
                src={avatar}
                alt="Photo de profil"
                className="h-20 w-20 rounded-full border border-border object-cover"
              />
            ) : (
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-secondary">
                <UserRound className="h-8 w-8 text-primary" />
              </div>
            )}
            <div className="min-w-0 space-y-1.5">
              <p className="text-sm font-medium">Photo de profil</p>
              <Button asChild variant="outline" size="sm" disabled={busy}>
                <label htmlFor="avatar-file" className="cursor-pointer">
                  <Camera />
                  Changer la photo
                </label>
              </Button>
              <p className="text-xs text-muted-foreground">Image de 8 Mo maximum</p>
              <input
                id="avatar-file"
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    void uploadAvatar(f);
                  }
                  e.target.value = "";
                }}
              />
            </div>
          </div>
          <Label htmlFor="profile-name">Nom public</Label>
          <Input
            id="profile-name"
            maxLength={60}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
          <p className="break-all text-sm text-muted-foreground">{user.email}</p>
          <p className="text-sm">{vip ? "Membre VIP MSDN actif" : "Compte MS Digital Network"}</p>
          <h2 className="flex items-center gap-2 border-t border-border pt-4 text-lg font-semibold">
            <Bell className="h-5 w-5 text-primary" />
            Préférences
          </h2>
          <label className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={marketing}
              onCheckedChange={(v) => {
                setMarketing(v === true);
              }}
            />
            <span>Recevoir les offres et actualités de la boutique</span>
          </label>
          <Button
            onClick={() => {
              void save();
            }}
            disabled={busy || !name.trim()}
          >
            Enregistrer
          </Button>
          <h2 className="flex items-center gap-2 border-t border-border pt-4 text-lg font-semibold">
            <ShieldCheck className="h-5 w-5 text-primary" />
            Sécurité
          </h2>
          <p className="text-sm text-muted-foreground">
            {user.emailVerified ? "Adresse e-mail vérifiée" : "Adresse e-mail à vérifier"}
          </p>
          {!user.emailVerified && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={mailBusy} onClick={() => { void verification(); }}>
                Renvoyer l’e-mail
              </Button>
              <Button variant="outline" disabled={mailBusy} onClick={() => { void confirmVerification(); }}>
                J’ai vérifié mon adresse
              </Button>
            </div>
          )}
          <Button
            variant="outline"
            className="ml-2"
            onClick={() => {
              void reset();
            }}
          >
            Changer mon mot de passe
          </Button>
          <div className="space-y-1.5 rounded-xl border border-border p-3">
            <Label htmlFor="new-email">Changer mon adresse e-mail</Label>
            <div className="flex gap-2">
              <Input
                id="new-email"
                type="email"
                autoComplete="email"
                placeholder="nouvelle@adresse.com"
                value={newEmail}
                onChange={(e) => {
                  setNewEmail(e.target.value);
                }}
              />
              <Button
                disabled={mailBusy || !newEmail.trim()}
                onClick={() => {
                  void changeEmail();
                }}
              >
                Envoyer
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Un lien de confirmation est envoyé à la nouvelle adresse, et une alerte de sécurité à
              l’adresse actuelle.
            </p>
          </div>
        </section>
        <section className="space-y-3">
          <BadgeCheck className="h-10 w-10 text-primary" />
          <h2 className="text-xl font-bold">Badge bleu</h2>
          {hasVerifiedBadge(badge) ? (
            <p className="text-sm text-success">
              Actif jusqu’au {new Date(badge?.expiresAt ?? 0).toLocaleDateString("fr-FR")}
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Le badge bleu coûte 10 000 FCFA pour un an. Il s’active après confirmation du
                paiement.
              </p>
              <PaymentPanel
                purpose="verified_badge"
                amount={VERIFIED_BADGE_PRICE}
                title="Acheter ou renouveler pour un an"
                onPaid={() => window.location.reload()}
              />
            </>
          )}
        </section>
      </div>
        </TabsContent>
      </Tabs>
      <EcosystemSection compact />
    </div>
  );
}
