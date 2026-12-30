import type { FormEvent, ReactElement, ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Bell,
  BellRing,
  Bike,
  CheckCircle2,
  ClipboardList,
  Clock3,
  History,
  MapPin,
  MessageSquareWarning,
  Moon,
  PackageCheck,
  Phone,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Star,
  Sun,
  Tags,
  Trash2,
  Truck,
  UserRound,
  Wallet,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { onValue, ref } from "firebase/database";
import { db } from "@/lib/firebase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  courierStatusLabel,
  courierStatusTone,
  deliveredFeesTotal,
  disputeError,
  disputeReasonLabel,
  disputeStatus,
  DISPUTE_REASONS,
  MAX_TARIFFS,
  missionStatusLabel,
  missionSteps,
  missionTone,
  noticeTarget,
  prepareTariffs,
  unreadCount,
} from "@/lib/courier-logic";
import type { TariffDraft } from "@/lib/courier-logic";
import { AuthScreen } from "./AuthScreen";
import { CourierEmailCheck } from "./CourierEmailCheck";
import { ShopProvider, useShop } from "./ShopContext";
import { LOGO_URL } from "./brand";
import { GlobalLocationFields } from "./GlobalLocationFields";

type CourierTariff = { country?: string; region?: string; city: string; zone: string; fee: number };
type DeliveryNotice = {
  id: string;
  title: string;
  message: string;
  url: string;
  createdAt: number;
  read: boolean;
  announcement?: boolean;
  active?: boolean;
};

type Mission = {
  id: string;
  orderId: string;
  orderTitle: string;
  status: string;
  createdAt: number;
  deliveredAt?: number | null;
  expectedDeliveryAt?: number | null;
  country?: string;
  city?: string;
  region?: string;
  zone?: string;
  courierFee?: number | null;
  currency?: string;
  myRole?: string;
  late?: boolean;
  disputeStatus?: string | null;
  tracking?: { active?: boolean; consentAt?: number | null };
  privatePickup?: { storeName: string; address: string; phone: string; country?: string; region?: string; city: string; zone?: string } | null;
  privateDelivery?: {
    buyerName: string;
    phone: string;
    address: string;
    country: string;
    region?: string;
    city: string;
    zone: string;
  } | null;
};

type Dispute = {
  id: string;
  missionId: string;
  orderId?: string;
  reason: string;
  details: string;
  status: string;
  createdAt: number;
  updatedAt?: number;
  openedBy?: string;
  replies?: Record<string, { uid: string; message: string; createdAt: number }>;
};

type CourierData = {
  ok: true;
  profile?: { name?: string; phone?: string };
  courier: null | {
    status: string;
    name: string;
    phone: string;
    country: string;
    region?: string;
    city: string;
    zone: string;
    availability: string;
    publicStats?: { ratingAverage?: number; ratingCount?: number; completedDeliveries?: number; successRate?: number };
    reviewNote?: string;
    tariffs?: Array<CourierTariff>;
  };
  missions: Array<Mission>;
  disputes?: Array<Dispute>;
};

type Tab = "missions" | "history" | "tariffs" | "claims" | "profile" | "alerts";

const EMPTY_TARIFF: TariffDraft = { country: "", region: "", city: "", zone: "", fee: "" };

function formatDate(value?: number | null): string {
  return value ? new Date(value).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : "—";
}

function money(value: number): string {
  return `${value.toLocaleString("fr-FR")} FCFA`;
}

async function resizeEvidence(file: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/u.test(file.type)) throw new Error("Choisis une photo JPG, PNG ou WebP.");
  if (file.size > 12 * 1024 * 1024) throw new Error("La photo ne doit pas dépasser 12 Mo.");
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Préparation de la photo impossible.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.84));
    if (blob && blob.size > 2 * 1024 * 1024) blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.7));
    if (!blob || blob.size > 2 * 1024 * 1024 || blob.size < 100) throw new Error("Photo trop volumineuse après compression. Choisis-en une autre.");
    const finalBlob = blob;
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Lecture de la photo impossible."));
      reader.readAsDataURL(finalBlob);
    });
  } finally {
    bitmap?.close();
  }
}

export function CourierPortalApp(): ReactElement {
  return (
    <ShopProvider>
      <CourierPortal />
    </ShopProvider>
  );
}

function useTheme(): { dark: boolean; toggle: () => void } {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    // Même réglage que MS CHOP : le thème choisi dans la boutique s'applique ici.
    const saved = localStorage.getItem("msds-theme") === "dark";
    setDark(saved);
    document.documentElement.classList.toggle("dark", saved);
  }, []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("msds-theme", next ? "dark" : "light");
  };
  return { dark, toggle };
}

function PortalHeader({ children, dark, onTheme }: { children?: ReactNode; dark: boolean; onTheme: () => void }): ReactElement {
  return (
    <header className="msdn-shop-topbar sticky top-0 z-20 border-b">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-3 sm:h-16 sm:px-5">
        <a href="/shop/" className="flex min-w-0 items-center gap-2.5" aria-label="Retour à MS CHOP">
          <img src={LOGO_URL} alt="" width={38} height={38} className="app-logo h-9 w-9 shrink-0" />
          <span className="min-w-0">
            <span className="block truncate font-display text-[15px] font-extrabold leading-tight">MSDN Delivery</span>
            <span className="block truncate text-[10px] font-medium leading-tight tracking-wide text-muted-foreground">
              ESPACE LIVREUR
            </span>
          </span>
        </a>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {children}
          <Button variant="ghost" size="icon" onClick={onTheme} aria-label={dark ? "Mode clair" : "Mode sombre"}>
            {dark ? <Sun /> : <Moon />}
          </Button>
          <Button variant="outline" size="sm" asChild>
            <a href="/shop/">
              <ArrowLeft /> <span className="hidden min-[400px]:inline">Boutique</span>
            </a>
          </Button>
        </div>
      </div>
    </header>
  );
}

function CourierPortal(): ReactElement {
  const { user, ready, avatar } = useShop();
  const theme = useTheme();
  const [data, setData] = useState<CourierData | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<Tab>("missions");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [country, setCountry] = useState("Niger");
  const [region, setRegion] = useState("");
  const [city, setCity] = useState("");
  const [zone, setZone] = useState("");
  const [identityType, setIdentityType] = useState<"cni" | "passport" | "consular">("cni");
  const [transportType, setTransportType] = useState<"motorized" | "non_motorized">("motorized");
  const [identityFrontFile, setIdentityFrontFile] = useState<File | null>(null);
  const [identityBackFile, setIdentityBackFile] = useState<File | null>(null);
  const [selfieIdentityFile, setSelfieIdentityFile] = useState<File | null>(null);
  const [driverPermitFile, setDriverPermitFile] = useState<File | null>(null);
  const profileDirty = useRef(false);
  const [tariffs, setTariffs] = useState<Array<TariffDraft>>([EMPTY_TARIFF]);
  const tariffDirty = useRef(false);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [deliveryNotices, setDeliveryNotices] = useState<Array<DeliveryNotice>>([]);
  const watches = useRef<Record<string, number>>({});

  const api = useCallback(
    async (action: string, values: Record<string, unknown> = {}) => {
      if (!user) throw new Error("Connecte-toi avec ton compte MSDN.");
      const token = await user.getIdToken();
      let response: Response;
      try {
        response = await fetch("/fn/delivery", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
          body: JSON.stringify({ action, ...values }),
          cache: "no-store",
        });
      } catch {
        throw new Error("Connexion impossible. Vérifie ton réseau puis réessaie.");
      }
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok || !result || typeof result !== "object" || ("ok" in result && result.ok === false)) {
        const message =
          result && typeof result === "object" && "message" in result && typeof result.message === "string" && result.message !== ""
            ? result.message
            : "Le service de livraison est momentanément indisponible. Réessaie dans un instant.";
        throw new Error(message);
      }
      return result as Record<string, unknown>;
    },
    [user],
  );

  const enableDeliveryNotifications = useCallback(async () => {
    if (!user) return;
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      toast.error("Les notifications ne sont pas prises en charge par ce navigateur.");
      return;
    }
    setPushBusy(true);
    try {
      const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
      if (permission !== "granted") throw new Error("Autorise les notifications dans les réglages de ton navigateur.");
      const registration = await navigator.serviceWorker.register("/livreur/sw.js", { scope: "/livreur/", updateViaCache: "none" });
      await navigator.serviceWorker.ready;
      const configResponse = await fetch("/fn/delivery/push-config", { cache: "no-store" });
      const config = (await configResponse.json().catch(() => ({}))) as { publicKey?: string };
      if (!configResponse.ok || !config.publicKey) throw new Error("Les notifications livreur ne sont pas encore configurées sur le serveur.");
      const bytes = (value: string) => {
        const pad = "=".repeat((4 - (value.length % 4)) % 4);
        const raw = atob((value + pad).replace(/-/g, "+").replace(/_/g, "/"));
        const out = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
        return out;
      };
      let subscription = await registration.pushManager.getSubscription();
      const key = config.publicKey;
      const previousKey = window.localStorage.getItem("msdn_delivery_push_key");
      if (subscription && previousKey && previousKey !== key) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
      const token = await user.getIdToken(true);
      const saved = await fetch("/fn/delivery/push-subscribe", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ subscription: subscription.toJSON() }),
        cache: "no-store",
      });
      const result = await saved.json().catch(() => ({}));
      if (!saved.ok || result.ok !== true) throw new Error(String(result.message || "Impossible d’activer les notifications livreur."));
      window.localStorage.setItem("msdn_delivery_push_key", key);
      setPushEnabled(true);
      toast.success("Alertes MSDN Delivery activées sur cet appareil.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Activation des notifications impossible.");
    } finally {
      setPushBusy(false);
    }
  }, [user]);

  const openDeliveryNotice = useCallback(
    async (notice: DeliveryNotice) => {
      if (!notice.announcement && !notice.read) {
        try {
          await api("mark_notification_read", { notificationId: notice.id });
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Lecture de la notification impossible.");
        }
      }
      const target = noticeTarget(notice.url, window.location.origin);
      const here = window.location.pathname + window.location.search + window.location.hash;
      if (target !== here && target !== "/livreur/" && target !== "/livreur") window.location.assign(target);
      else setTab("missions");
    },
    [api],
  );

  const refresh = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const response = (await api("overview")) as unknown as CourierData;
      setData(response);
      setLoadError("");
      setProfileName(response.profile?.name || user.displayName || user.email?.split("@")[0] || "");
      setProfilePhone(response.profile?.phone || "");
      if (response.courier) {
        setName(response.courier.name || response.profile?.name || user.displayName || "");
        if (!profileDirty.current) {
          setPhone(response.courier.phone || response.profile?.phone || "");
          setCountry(response.courier.country || "Niger");
          setRegion(response.courier.region || "");
          setCity(response.courier.city || "");
          setZone(response.courier.zone || "");
        }
        if (!tariffDirty.current) {
          setTariffs(
            response.courier.tariffs?.length
              ? response.courier.tariffs.map((t) => ({ country: t.country || "", region: t.region || "", city: t.city, zone: t.zone, fee: String(t.fee) }))
              : [{ ...EMPTY_TARIFF, city: response.courier.city || "" }],
          );
        }
      } else {
        setName(response.profile?.name || user.displayName || user.email?.split("@")[0] || "");
        if (!profileDirty.current) setPhone(response.profile?.phone || "");
        if (!tariffDirty.current) setTariffs([EMPTY_TARIFF]);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Chargement impossible.";
      // Premier chargement en échec : écran d'erreur avec « Réessayer ». Ensuite : simple message.
      setLoadError(message);
    } finally {
      setLoading(false);
    }
  }, [api, user]);

  useEffect(() => {
    if (!user) return;
    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [user?.uid, refresh]);

  useEffect(() => {
    if (!user) return;
    let initial = true;
    const seen = new Set<string>();
    let personal: Array<DeliveryNotice> = [];
    let announcements: Array<DeliveryNotice> = [];
    const publish = () => setDeliveryNotices([...personal, ...announcements].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100));
    const personalOff = onValue(
      ref(db(), `msdn/v3/delivery/notifications/${user.uid}`),
      (snapshot) => {
        const rows = snapshot.val() as Record<string, Partial<DeliveryNotice>> | null;
        const entries = Object.entries(rows ?? {});
        if (initial) {
          entries.forEach(([id]) => seen.add(id));
          initial = false;
        } else {
          for (const [id, item] of entries) {
            if (seen.has(id)) continue;
            seen.add(id);
            toast(String(item.title ?? "Alerte MSDN Delivery"), { description: String(item.message ?? "") });
          }
        }
        personal = entries.map(([id, item]) => ({
          id,
          title: String(item.title || "Mise à jour de livraison"),
          message: String(item.message || ""),
          url: String(item.url || "/livreur/"),
          createdAt: Number(item.createdAt || 0),
          read: item.read === true,
        }));
        publish();
      },
      () => undefined,
    );
    const announcementsOff = onValue(
      ref(db(), "msdn/v3/delivery/publicAnnouncements"),
      (snapshot) => {
        const rows = snapshot.val() as Record<string, Partial<DeliveryNotice>> | null;
        announcements = Object.entries(rows ?? {})
          .filter(([, item]) => item?.active !== false)
          .map(([id, item]) => ({
            id: `announcement_${id}`,
            title: String(item.title || "Information MSDN Delivery"),
            message: String(item.message || ""),
            url: String(item.url || "/livreur/"),
            createdAt: Number(item.createdAt || 0),
            read: true,
            announcement: true,
          }));
        publish();
      },
      () => undefined,
    );
    return () => {
      personalOff();
      announcementsOff();
    };
  }, [user?.uid]);

  useEffect(() => {
    if (!user || !("serviceWorker" in navigator)) return;
    let active = true;
    void navigator.serviceWorker
      .getRegistration("/livreur/")
      .then(async (registration) => {
        const subscription = await registration?.pushManager.getSubscription();
        if (active) setPushEnabled(Boolean(subscription && Notification.permission === "granted"));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user?.uid]);

  useEffect(
    () => () => {
      for (const [missionId, watchId] of Object.entries(watches.current)) {
        navigator.geolocation?.clearWatch(watchId);
        if (user) {
          void user
            .getIdToken()
            .then((token) =>
              fetch("/fn/delivery", {
                method: "POST",
                headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
                body: JSON.stringify({ action: "stop_tracking", missionId }),
                keepalive: true,
              }),
            )
            .catch(() => undefined);
        }
      }
    },
    [user],
  );

  function changeTariff(index: number, patch: Partial<TariffDraft>) {
    tariffDirty.current = true;
    setTariffs((previous) => previous.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
  }

  function addTariff() {
    if (tariffs.length >= MAX_TARIFFS) {
      toast.error(`Tu peux publier au maximum ${MAX_TARIFFS} tarifs.`);
      return;
    }
    tariffDirty.current = true;
    setTariffs((previous) => [...previous, EMPTY_TARIFF]);
  }

  function removeTariff(index: number) {
    tariffDirty.current = true;
    setTariffs((previous) => previous.filter((_, rowIndex) => rowIndex !== index));
  }

  function restoreTariffs() {
    const saved = data?.courier?.tariffs || [];
    setTariffs(
      saved.length
        ? saved.map((t) => ({ country: t.country || "", region: t.region || "", city: t.city, zone: t.zone, fee: String(t.fee) }))
        : [{ ...EMPTY_TARIFF, city: data?.courier?.city || "" }],
    );
    tariffDirty.current = false;
  }

  async function saveTariffs() {
    const prepared = prepareTariffs(tariffs, data?.courier?.country || "Niger");
    if (!prepared.ok) {
      toast.error(prepared.message);
      return;
    }
    setSaving(true);
    try {
      const result = await api("update_tariffs", { tariffs: prepared.rows });
      tariffDirty.current = false;
      toast.success(String(result.message || "Tes tarifs sont enregistrés."));
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Enregistrement des tarifs impossible.");
    } finally {
      setSaving(false);
    }
  }

  async function submitApplication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!identityFrontFile || !identityBackFile || !selfieIdentityFile || (transportType === "motorized" && !driverPermitFile)) {
      toast.error("Ajoute le recto, le verso, le selfie avec ta pièce et le permis si tu utilises un véhicule motorisé.");
      return;
    }
    setSaving(true);
    try {
      const uploadKyc = async (purpose: string, file: File) => {
        const dataUrl = await resizeEvidence(file);
        const uploaded = await api("upload_courier_kyc", { purpose, dataUrl });
        const evidenceId = String(uploaded.evidenceId || "");
        if (!evidenceId) throw new Error("Un justificatif n’a pas pu être enregistré.");
        return evidenceId;
      };
      const kycEvidenceIds: Record<string, string> = {
        identity_front: await uploadKyc("identity_front", identityFrontFile),
        identity_back: await uploadKyc("identity_back", identityBackFile),
        selfie_identity: await uploadKyc("selfie_identity", selfieIdentityFile),
      };
      if (transportType === "motorized" && driverPermitFile) {
        kycEvidenceIds.driver_permit = await uploadKyc("driver_permit", driverPermitFile);
      }
      const result = await api("apply_courier", {
        name: (name || profileName).trim(),
        phone: (phone || profilePhone).trim(),
        country: country.trim(),
        region: region.trim(),
        city: city.trim(),
        zone: zone.trim(),
        identityType,
        transportType,
        kycEvidenceIds,
      });
      profileDirty.current = false;
      toast.success(String(result.message || "Demande envoyée."));
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Demande impossible.");
    } finally {
      setSaving(false);
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await api("update_profile", {
        phone: (phone || profilePhone).trim(),
        country: country.trim(),
        region: region.trim(),
        city: city.trim(),
        zone: zone.trim(),
      });
      profileDirty.current = false;
      toast.success(String(result.message || "Profil mis à jour."));
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Mise à jour du profil impossible.");
    } finally {
      setSaving(false);
    }
  }

  async function action(actionName: string, values: Record<string, unknown>): Promise<boolean> {
    setSaving(true);
    try {
      const result = await api(actionName, values);
      if (typeof result.message === "string") toast.success(result.message);
      if (actionName === "pickup" || actionName === "confirm_delivery") {
        setCodes((previous) => ({ ...previous, [String(values.missionId || "")]: "" }));
      }
      await refresh();
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Action impossible.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function startGps(missionId: string) {
    if (!navigator.geolocation) {
      toast.error("La géolocalisation n’est pas disponible sur ce téléphone.");
      return;
    }
    if (
      !window.confirm(
        "Autorises-tu MSDN à partager ta position avec l’acheteur et le vendeur pendant cette livraison ? Le partage peut être arrêté à tout moment.",
      )
    )
      return;
    try {
      await api("start_tracking", { missionId, consent: true });
      navigator.geolocation.getCurrentPosition(
        (position) => {
          void api("location", { missionId, lat: position.coords.latitude, lon: position.coords.longitude, accuracy: position.coords.accuracy }).catch(() => undefined);
          const watchId = navigator.geolocation.watchPosition(
            (next) => {
              void api("location", { missionId, lat: next.coords.latitude, lon: next.coords.longitude, accuracy: next.coords.accuracy }).catch(() => undefined);
            },
            () => toast.error("Position indisponible. Vérifie le GPS de ton téléphone."),
            { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
          );
          watches.current[missionId] = watchId;
          toast.success("Suivi GPS activé avec ton consentement.");
          void refresh();
        },
        () => {
          void api("stop_tracking", { missionId }).catch(() => undefined);
          toast.error("Autorise la localisation dans les paramètres du téléphone.");
        },
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Activation GPS impossible.");
    }
  }

  async function stopGps(missionId: string) {
    const watch = watches.current[missionId];
    if (watch !== undefined) navigator.geolocation?.clearWatch(watch);
    delete watches.current[missionId];
    await action("stop_tracking", { missionId });
  }

  async function submitProof(missionId: string, file?: File) {
    if (!file) return;
    setSaving(true);
    try {
      const dataUrl = await resizeEvidence(file);
      const result = await api("upload_evidence", { missionId, purpose: "delivery_photo", dataUrl });
      toast.success(String(result.message || "Photo ajoutée comme preuve."));
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Envoi de la preuve impossible.");
    } finally {
      setSaving(false);
    }
  }

  if (!ready) {
    return (
      <main className="delivery-shell grid place-items-center px-6 text-center">
        <div role="status" aria-live="polite">
          <Truck className="mx-auto h-10 w-10 animate-pulse text-primary" />
          <p className="mt-4 text-sm text-muted-foreground">Chargement de l’espace livreur…</p>
        </div>
      </main>
    );
  }

  if (user && !user.isAnonymous && !user.emailVerified) {
    return <CourierEmailCheck user={user} />;
  }

  if (!user || user.isAnonymous) {
    return (
      <main className="delivery-shell">
        <PortalHeader dark={theme.dark} onTheme={theme.toggle} />
        <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-5 sm:py-8">
          <section className="night-panel rounded-3xl px-5 py-7 sm:px-9 sm:py-10">
            <span className="gold-rule" aria-hidden />
            <h1 className="mt-3 text-[26px] font-extrabold leading-[1.1] sm:text-4xl">
              Livre avec <span className="text-gold">MSDN Delivery</span>
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-night-muted sm:text-base">
              Reçois des missions dans ta zone, fixe tes propres tarifs et sois réglé directement par l’acheteur à la remise du colis.
            </p>
            <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs font-medium text-night-muted">
              <li className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-gold" aria-hidden /> Profils vérifiés</li>
              <li className="inline-flex items-center gap-1.5"><Tags className="h-4 w-4 text-gold" aria-hidden /> Tes prix, tes zones</li>
              <li className="inline-flex items-center gap-1.5"><PackageCheck className="h-4 w-4 text-gold" aria-hidden /> Remise confirmée par code</li>
            </ul>
          </section>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-start">
            <section className="delivery-card p-5 sm:p-6" aria-labelledby="delivery-how">
              <h2 id="delivery-how" className="text-lg font-bold">Comment obtenir l’accès</h2>
              <ol className="mt-4 space-y-4">
                {[
                  ["Connecte-toi", "Utilise ton compte MS Digital Network. Aucun second compte n’est nécessaire."],
                  ["Envoie ta demande", "Indique ton téléphone, ton pays, ta ville et les quartiers que tu peux desservir."],
                  ["Vérification", "L’équipe MSDN examine ton profil. Tu reçois une notification dès la décision."],
                  ["Commence à livrer", "Publie tes tarifs, passe en ligne et accepte les missions proposées."],
                ].map(([title, text], index) => (
                  <li key={title} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-3">
                    <span className="grid h-9 w-9 place-items-center rounded-full bg-secondary font-display text-sm font-bold text-primary">{index + 1}</span>
                    <span>
                      <span className="block text-sm font-semibold">{title}</span>
                      <span className="block text-sm leading-6 text-muted-foreground">{text}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </section>
            <section aria-label="Connexion à l’espace livreur">
              <AuthScreen onDone={() => undefined} />
            </section>
          </div>
        </div>
      </main>
    );
  }

  const courier = data?.courier ?? null;
  const courierMissions = (data?.missions || []).filter((mission) => mission.myRole === "courier");
  const offers = courierMissions.filter((mission) => mission.status === "offered");
  const activeMissions = courierMissions.filter((mission) => ["accepted", "picked_up", "in_transit", "transfer_pending"].includes(mission.status));
  const history = courierMissions.filter((mission) => ["delivered", "declined", "transferred", "cancelled"].includes(mission.status));
  const deliveredCount = history.filter((mission) => mission.status === "delivered").length;
  const completedCourierFees = deliveredFeesTotal(history);
  const disputes = (data?.disputes || []).filter((d) => courierMissions.some((m) => m.id === d.missionId));
  const openDisputes = disputes.filter((d) => disputeStatus(d.status).open).length;
  const unread = unreadCount(deliveryNotices);
  const approved = courier?.status === "approved";
  const online = courier?.availability === "online";
  const needsApplication = !courier || courier.status === "rejected";
  const initial = (courier?.name || profileName || user.email || "L").charAt(0).toUpperCase();

  const tabs: Array<{ id: Tab; label: string; icon: typeof Truck; count?: number }> = [
    { id: "missions", label: "Missions", icon: ClipboardList, count: offers.length + activeMissions.length },
    { id: "history", label: "Historique", icon: History },
    { id: "tariffs", label: "Tarifs", icon: Tags },
    { id: "claims", label: "Réclamations", icon: MessageSquareWarning, count: openDisputes },
    { id: "profile", label: "Profil", icon: UserRound },
    { id: "alerts", label: "Alertes", icon: Bell, count: unread },
  ];

  const missionCard = (mission: Mission) => (
    <MissionCard
      key={mission.id}
      mission={mission}
      saving={saving}
      onAction={action}
      onCode={setCodes}
      code={codes[mission.id] || ""}
      onGps={(id) => void startGps(id)}
      onStopGps={(id) => void stopGps(id)}
      onProof={(id, file) => void submitProof(id, file)}
    />
  );

  return (
    <main className="delivery-shell pb-10">
      <PortalHeader dark={theme.dark} onTheme={theme.toggle}>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          onClick={() => setTab("alerts")}
          aria-label={`Alertes MSDN Delivery, ${unread} non lue(s)`}
        >
          <Bell />
          {unread > 0 && (
            <span className="absolute -right-1 -top-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-deal px-1 text-[10px] font-bold text-deal-foreground">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </PortalHeader>

      <div className="mx-auto max-w-5xl space-y-5 px-4 py-5 sm:px-5 sm:py-7">
        {!data && loading && (
          <div className="space-y-4" aria-busy="true" aria-label="Chargement de ton espace livreur">
            <Skeleton className="h-40 rounded-3xl" />
            <Skeleton className="h-12 rounded-full" />
            <Skeleton className="h-48 rounded-3xl" />
          </div>
        )}

        {!data && !loading && loadError !== "" && (
          <section className="delivery-card mx-auto max-w-lg p-6 text-center" role="alert">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-secondary text-destructive">
              <WifiOff className="h-7 w-7" aria-hidden />
            </span>
            <h1 className="mt-4 text-lg font-bold">Espace livreur indisponible</h1>
            <p className="mt-1 text-sm text-muted-foreground">{loadError}</p>
            <Button className="mt-4" onClick={() => void refresh()}>
              <RefreshCw /> Réessayer
            </Button>
          </section>
        )}

        {data && needsApplication && (
          <>
            <section className="night-panel rounded-3xl px-5 py-6 sm:px-8 sm:py-8">
              <span className="gold-rule" aria-hidden />
              <h1 className="mt-3 text-2xl font-extrabold sm:text-3xl">Deviens livreur MSDN</h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-night-muted">
                Ton compte n’a pas encore accès aux missions. Envoie ta demande : ton profil est vérifié par l’équipe MSDN avant toute livraison.
              </p>
            </section>
            {courier?.status === "rejected" && (
              <p className="info-note" data-tone="danger">
                Ta demande précédente n’a pas été retenue.{courier.reviewNote ? ` Motif : ${courier.reviewNote}.` : ""} Tu peux en envoyer une nouvelle avec des informations exactes.
              </p>
            )}
            <section className="delivery-card p-5 sm:p-7">
              <div className="flex items-start gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-secondary text-primary"><Bike className="h-5 w-5" aria-hidden /></span>
                <div>
                  <h2 className="text-lg font-bold">Demande d’accès livreur</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Tous les champs sont obligatoires.</p>
                </div>
              </div>
              <form onSubmit={(event) => void submitApplication(event)} className="mt-5 grid gap-4 sm:grid-cols-2">
                <Field id="courier-name" label="Identité du profil MSDN" hint="Reprise de ton compte MSDN. Aucun second compte livreur n’est créé.">
                  <Input id="courier-name" value={name || profileName} readOnly maxLength={90} required />
                </Field>
                <Field id="courier-phone" label="Téléphone de contact" hint={profilePhone ? "Numéro repris de ton profil MSDN." : "Communiqué au vendeur et à l’acheteur après acceptation d’une mission."}>
                  <Input id="courier-phone" value={phone || profilePhone} onChange={(event) => setPhone(event.target.value)} type="tel" maxLength={24} placeholder="+227 …" required disabled={!!profilePhone} />
                </Field>
                <div className="sm:col-span-2">
                  <GlobalLocationFields idPrefix="courier-apply" value={{ country, region, city, zone }} onChange={(patch) => {
                    if (patch.country !== undefined) setCountry(patch.country);
                    if (patch.region !== undefined) setRegion(patch.region);
                    if (patch.city !== undefined) setCity(patch.city);
                    if (patch.zone !== undefined) setZone(patch.zone);
                  }} />
                </div>
                <div className="sm:col-span-2 rounded-2xl border border-border bg-secondary/40 p-4">
                  <h3 className="font-bold">Vérification d’identité obligatoire</h3>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">Tes justificatifs sont conservés dans un stockage privé MSDN. Ils ne sont jamais affichés sur une page publique et ne sont accessibles qu’aux personnes autorisées à vérifier ton dossier.</p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <Field id="courier-identity-type" label="Type de pièce d’identité">
                      <select id="courier-identity-type" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={identityType} onChange={(event) => setIdentityType(event.target.value as "cni" | "passport" | "consular")}>
                        <option value="cni">Carte nationale d’identité</option>
                        <option value="passport">Passeport</option>
                        <option value="consular">Carte consulaire</option>
                      </select>
                    </Field>
                    <Field id="courier-transport-type" label="Moyen de transport">
                      <select id="courier-transport-type" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={transportType} onChange={(event) => setTransportType(event.target.value as "motorized" | "non_motorized")}>
                        <option value="motorized">Moto ou véhicule motorisé</option>
                        <option value="non_motorized">À pied ou moyen non motorisé</option>
                      </select>
                    </Field>
                    <Field id="courier-id-front" label="Recto de la pièce d’identité">
                      <Input id="courier-id-front" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" required onChange={(event) => setIdentityFrontFile(event.target.files?.[0] ?? null)} />
                    </Field>
                    <Field id="courier-id-back" label="Verso de la pièce d’identité">
                      <Input id="courier-id-back" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" required onChange={(event) => setIdentityBackFile(event.target.files?.[0] ?? null)} />
                    </Field>
                    <Field id="courier-id-selfie" label="Selfie avec la pièce d’identité">
                      <Input id="courier-id-selfie" type="file" accept="image/jpeg,image/png,image/webp" capture="user" required onChange={(event) => setSelfieIdentityFile(event.target.files?.[0] ?? null)} />
                    </Field>
                    {transportType === "motorized" && (
                      <Field id="courier-driver-permit" label="Permis de conduire">
                        <Input id="courier-driver-permit" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" required onChange={(event) => setDriverPermitFile(event.target.files?.[0] ?? null)} />
                      </Field>
                    )}
                  </div>
                </div>
                <Button disabled={saving} className="h-12 bg-brand font-bold text-primary-foreground sm:col-span-2">
                  {saving ? "Envoi…" : "Envoyer ma demande"}
                </Button>
              </form>
            </section>
          </>
        )}

        {data && courier && !needsApplication && (
          <>
            <section className="night-panel rounded-3xl px-5 py-5 sm:px-7 sm:py-6">
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4">
                <span className="grid h-16 w-16 place-items-center overflow-hidden rounded-full border-2 border-gold bg-card font-display text-2xl font-bold text-primary">
                  {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : initial}
                </span>
                <div className="min-w-0">
                  <h1 className="truncate text-xl font-extrabold sm:text-2xl">{courier.name}</h1>
                  <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-night-muted">
                    <MapPin className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="truncate">{[courier.zone, courier.city, courier.region, courier.country].filter(Boolean).join(" · ")}</span>
                  </p>
                  <span className="status-pill mt-2" data-tone={courierStatusTone(courier.status)}>
                    {approved && <BadgeCheck className="h-3.5 w-3.5" aria-hidden />}
                    {courierStatusLabel(courier.status)}
                  </span>
                </div>
              </div>
              {approved && (
                <label className="mt-5 flex items-center justify-between gap-4 rounded-2xl bg-night-foreground/10 px-4 py-3">
                  <span className="min-w-0">
                    <span className="block text-sm font-bold">{online ? "Tu es en ligne" : "Tu es hors ligne"}</span>
                    <span className="block text-xs text-night-muted">
                      {online ? "Tu peux recevoir des propositions de mission." : "Passe en ligne pour recevoir des missions."}
                    </span>
                  </span>
                  <Switch
                    checked={online}
                    disabled={saving}
                    aria-label="Disponibilité pour recevoir des missions"
                    onCheckedChange={(checked) => void action("availability", { availability: checked ? "online" : "offline" })}
                  />
                </label>
              )}
            </section>

            {courier.status === "pending" && (
              <p className="info-note" data-tone="gold">
                Ta demande est en cours de vérification. Tu recevras une notification après la décision. Aucune mission ne t’est proposée avant l’approbation de ton profil.
              </p>
            )}
            {courier.status === "suspended" && (
              <p className="info-note" data-tone="danger">
                Ton accès livreur est suspendu.{courier.reviewNote ? ` Motif : ${courier.reviewNote}.` : ""} Contacte l’assistance MSDN pour demander une révision.
              </p>
            )}

            <section className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-label="Résumé de ton activité">
              <Stat icon={<Star className="fill-amber-400 text-amber-500" />} label="Note moyenne" value={`${Number(courier.publicStats?.ratingAverage || 0).toFixed(1)}/5 · ${Number(courier.publicStats?.ratingCount || 0)} avis`} />
              <Stat icon={<PackageCheck />} label="Missions en cours" value={String(activeMissions.length)} />
              <Stat icon={<Clock3 />} label="À confirmer" value={String(offers.length)} />
              <Stat icon={<CheckCircle2 />} label="Livraisons terminées" value={String(deliveredCount)} />
              <Stat icon={<Wallet />} label="Tarifs convenus" value={money(completedCourierFees)} />
            </section>

            <div className="delivery-tabs -mx-4 px-4 sm:mx-0 sm:px-0" role="tablist" aria-label="Rubriques de l’espace livreur">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-selected={tab === t.id}
                  aria-controls="delivery-panel"
                  onClick={() => setTab(t.id)}
                  className="delivery-tab"
                >
                  <t.icon className="h-4 w-4" aria-hidden />
                  {t.label}
                  {t.count !== undefined && t.count > 0 && (
                    <span className="rounded-full bg-deal px-1.5 text-[11px] font-bold leading-5 text-deal-foreground">{t.count > 99 ? "99+" : t.count}</span>
                  )}
                </button>
              ))}
            </div>

            <div id="delivery-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="space-y-4">
              {tab === "missions" && (
                <>
                  {offers.length > 0 && (
                    <section className="space-y-3">
                      <SectionTitle title="Nouvelles propositions" count={offers.length} />
                      {offers.map(missionCard)}
                    </section>
                  )}
                  {activeMissions.length > 0 && (
                    <section className="space-y-3">
                      <SectionTitle title="Mes livraisons en cours" count={activeMissions.length} />
                      {activeMissions.map(missionCard)}
                    </section>
                  )}
                  {offers.length === 0 && activeMissions.length === 0 && (
                    <EmptyState
                      icon={<Clock3 className="h-7 w-7" />}
                      title="Aucune mission pour le moment"
                      text={
                        !approved
                          ? "Les missions apparaîtront ici dès que ton profil sera vérifié."
                          : online
                            ? "Reste en ligne : une proposition arrive dès qu’une commande correspond à tes tarifs et à ta zone."
                            : "Tu es hors ligne. Active ta disponibilité en haut de la page pour recevoir des missions."
                      }
                    />
                  )}
                </>
              )}

              {tab === "history" && (
                <>
                  <p className="info-note">
                    Le total affiché additionne les tarifs convenus des missions livrées. L’acheteur te règle directement à la réception : MSDN n’encaisse pas ce montant et ne confirme pas les paiements en espèces. Il n’y a donc pas de retrait à demander pour tes livraisons.
                  </p>
                  {history.length === 0 ? (
                    <EmptyState icon={<History className="h-7 w-7" />} title="Aucune mission terminée" text="Tes livraisons terminées, refusées ou transférées apparaîtront ici." />
                  ) : (
                    <ul className="delivery-card divide-y divide-border">
                      {history.slice(0, 40).map((mission) => (
                        <li key={mission.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">{mission.orderTitle || "Commande MS CHOP"}</p>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">
                              {[mission.country, mission.region, mission.city, mission.zone].filter(Boolean).join(" · ") || "Zone non précisée"} · {formatDate(mission.deliveredAt || mission.createdAt)}
                            </p>
                            <span className="status-pill mt-2" data-tone={missionTone(mission.status, false)}>{missionStatusLabel(mission.status)}</span>
                          </div>
                          <p className="whitespace-nowrap font-display text-sm font-bold">
                            {mission.status === "delivered" && mission.courierFee != null ? money(Number(mission.courierFee)) : "—"}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}

              {tab === "tariffs" &&
                (approved ? (
                  <section className="delivery-card p-5 sm:p-6">
                    <h2 className="text-lg font-bold">Mes tarifs de livraison</h2>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">
                      Fixe ton prix pour chaque ville et chaque quartier où tu acceptes de livrer. L’acheteur voit le prix avant de payer ; MSDN lui attribue automatiquement un livreur disponible.
                    </p>
                    <div className="mt-5 space-y-3">
                      {tariffs.map((tariff, index) => (
                        <div key={`tariff-${index}`} className="grid gap-3 rounded-2xl border border-border bg-background p-3 sm:grid-cols-[1fr_1fr_1fr_0.8fr_auto] sm:items-end">
                          <div className="sm:col-span-5">
                            <GlobalLocationFields idPrefix={`tariff-${index}`} compact value={{ country: tariff.country || courier.country, region: tariff.region || "", city: tariff.city, zone: tariff.zone }} onChange={(patch) => changeTariff(index, patch)} />
                          </div>
                          <Field id={`tariff-fee-${index}`} label="Prix (FCFA)" compact>
                            <Input id={`tariff-fee-${index}`} value={tariff.fee} onChange={(event) => changeTariff(index, { fee: event.target.value.replace(/[^0-9]/gu, "").slice(0, 6) })} inputMode="numeric" placeholder="1000" maxLength={6} />
                          </Field>
                          <Button type="button" variant="outline" size="icon" aria-label={`Supprimer le tarif ${index + 1}`} onClick={() => removeTariff(index)} className="h-10 w-10 justify-self-end text-destructive">
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      ))}
                      {tariffs.length === 0 && (
                        <p className="rounded-2xl border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
                          Aucun tarif publié. Sans tarif, aucune commande ne peut t’être proposée.
                        </p>
                      )}
                    </div>
                    <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="outline" disabled={tariffs.length >= MAX_TARIFFS || saving} onClick={addTariff}>
                          <Plus className="h-4 w-4" /> Ajouter une zone
                        </Button>
                        <Button type="button" variant="ghost" disabled={saving} onClick={restoreTariffs}>Annuler les changements</Button>
                      </div>
                      <Button type="button" disabled={saving} onClick={() => void saveTariffs()} className="h-11 bg-brand font-bold text-primary-foreground">
                        <Save className="h-4 w-4" /> {saving ? "Enregistrement…" : "Enregistrer mes tarifs"}
                      </Button>
                    </div>
                    <p className="info-note mt-4" data-tone="gold">
                      Astuce : écris « Tous les quartiers » pour un prix unique dans toute une ville. Laisse le pays vide pour ton pays de profil ({courier.country}), ou indique un autre pays si tu y livres aussi. Le tarif convenu reste fixe pour la livraison et t’est réglé directement par l’acheteur.
                    </p>
                  </section>
                ) : (
                  <EmptyState icon={<Tags className="h-7 w-7" />} title="Tarifs indisponibles" text="Tu pourras publier tes tarifs dès que ton profil sera vérifié." />
                ))}

              {tab === "claims" && (
                <ClaimsPanel
                  disputes={disputes}
                  missions={courierMissions}
                  saving={saving}
                  uid={user.uid}
                  onOpen={(missionId, reason, details) => action("open_dispute", { missionId, reason, details })}
                  onReply={(disputeId, message) => action("reply_dispute", { disputeId, message })}
                />
              )}

              {tab === "profile" && (
                <section className="delivery-card p-5 sm:p-6">
                  <h2 className="text-lg font-bold">Mon profil livreur</h2>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    Ton identité et ta photo viennent de ton compte MSDN. Le statut de vérification est décidé uniquement par l’équipe MSDN.
                  </p>
                  <div className="mt-4 rounded-2xl border border-border bg-secondary/40 p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Réputation de livreur</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1" aria-label={`Note moyenne ${Number(courier.publicStats?.ratingAverage || 0).toFixed(1)} sur 5`}>
                      {Array.from({ length: 5 }, (_, index) => <Star key={index} className={`h-5 w-5 ${index < Math.round(Number(courier.publicStats?.ratingAverage || 0)) ? "fill-amber-400 text-amber-500" : "text-muted-foreground/40"}`} />)}
                      <strong className="ml-2 text-lg tabular-nums">{Number(courier.publicStats?.ratingAverage || 0).toFixed(2)}/5</strong>
                      <span className="text-xs text-muted-foreground">({Number(courier.publicStats?.ratingCount || 0)} avis vérifiés)</span>
                    </div>
                    <a className="mt-2 inline-block text-xs font-semibold text-primary underline" href={`/livreurs/${encodeURIComponent(user.uid)}`} target="_blank" rel="noreferrer">Voir mon profil public et mes avis</a>
                  </div>
                  <form onSubmit={(event) => void saveProfile(event)} className="mt-5 grid gap-4 sm:grid-cols-2">
                    <Field id="profile-name" label="Identité du profil MSDN" hint="Non modifiable ici.">
                      <Input id="profile-name" value={courier.name} readOnly />
                    </Field>
                    <Field id="profile-phone" label="Téléphone de contact" hint={profilePhone ? "Numéro repris de ton profil MSDN." : undefined}>
                      <Input id="profile-phone" type="tel" value={phone} maxLength={24} required disabled={!!profilePhone} onChange={(event) => { profileDirty.current = true; setPhone(event.target.value); }} />
                    </Field>
                    <div className="sm:col-span-2">
                      <GlobalLocationFields idPrefix="courier-profile" value={{ country, region, city, zone }} onChange={(patch) => {
                        profileDirty.current = true;
                        if (patch.country !== undefined) setCountry(patch.country);
                        if (patch.region !== undefined) setRegion(patch.region);
                        if (patch.city !== undefined) setCity(patch.city);
                        if (patch.zone !== undefined) setZone(patch.zone);
                      }} />
                    </div>
                    <Button disabled={saving || courier.status === "suspended"} className="h-11 bg-brand font-bold text-primary-foreground sm:col-span-2 sm:justify-self-start">
                      <Save className="h-4 w-4" /> {saving ? "Enregistrement…" : "Enregistrer mon profil"}
                    </Button>
                  </form>
                  <p className="mt-4 text-xs text-muted-foreground">
                    Pour changer ta photo ou ton nom, ouvre{" "}
                    <a className="font-semibold text-primary underline" href="/shop/?vue=compte">Mon compte</a> dans MS CHOP.
                  </p>
                </section>
              )}

              {tab === "alerts" && (
                <section className="space-y-4">
                  <div className="delivery-card grid gap-3 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                    <div>
                      <h2 className="text-lg font-bold">Alertes sur cet appareil</h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {pushEnabled ? "Les alertes de mission sont actives sur cet appareil." : "Active les alertes pour être prévenu dès qu’une mission t’est proposée."}
                      </p>
                    </div>
                    <Button variant={pushEnabled ? "outline" : "default"} disabled={pushBusy} onClick={() => void enableDeliveryNotifications()}>
                      <BellRing className="h-4 w-4" /> {pushBusy ? "Activation…" : pushEnabled ? "Réactiver" : "Activer les alertes"}
                    </Button>
                  </div>
                  {deliveryNotices.length === 0 ? (
                    <EmptyState icon={<Bell className="h-7 w-7" />} title="Aucune alerte" text="Les mises à jour de tes missions et les annonces MSDN Delivery apparaîtront ici." />
                  ) : (
                    <ul className="space-y-2">
                      {deliveryNotices.map((notice) => (
                        <li key={notice.id}>
                          <button
                            type="button"
                            onClick={() => void openDeliveryNotice(notice)}
                            className={`delivery-card block w-full p-4 text-left transition hover:border-primary/50 ${notice.read ? "" : "border-primary/50"}`}
                          >
                            <span className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                              <strong className="flex min-w-0 items-center gap-2 text-sm">
                                {!notice.read && <span className="h-2 w-2 shrink-0 rounded-full bg-deal" aria-label="Non lue" />}
                                <span className="break-words">{notice.title}</span>
                              </strong>
                              <small className="whitespace-nowrap text-[11px] text-muted-foreground">{notice.createdAt ? formatDate(notice.createdAt) : ""}</small>
                            </span>
                            {notice.message !== "" && <span className="mt-1 block break-words text-sm leading-6 text-muted-foreground">{notice.message}</span>}
                            {notice.announcement && <span className="status-pill mt-2" data-tone="info">Annonce</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
            </div>
          </>
        )}

        {data && (
          <>
            <section className="grid gap-3 md:grid-cols-3" aria-label="Règles de sécurité">
              <SafetyTile icon={<ShieldCheck className="h-5 w-5" />} title="Profils vérifiés" text="Seuls les livreurs approuvés par MSDN reçoivent des missions." />
              <SafetyTile icon={<Phone className="h-5 w-5" />} title="Remise par code" text="Le code de réception confirme la remise. Demande-le uniquement au moment de livrer." />
              <SafetyTile icon={<PackageCheck className="h-5 w-5" />} title="Preuves conservées" text="Une mission ne passe pas en « livrée » sans code valide ou examen d’une preuve." />
            </section>
            <div className="flex flex-col items-center justify-between gap-3 border-t border-border pt-5 text-xs text-muted-foreground sm:flex-row">
              <span>MSDN Delivery · MS Digital Network</span>
              <button type="button" onClick={() => void refresh()} disabled={loading} className="inline-flex items-center gap-1.5 font-semibold text-primary">
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden /> {loading ? "Actualisation…" : "Actualiser"}
              </button>
            </div>
            {loadError !== "" && (
              <p className="info-note" data-tone="danger" role="status">Dernière actualisation impossible : {loadError}</p>
            )}
          </>
        )}
      </div>
    </main>
  );
}

function Field({ id, label, hint, compact = false, children }: { id: string; label: string; hint?: string | undefined; compact?: boolean; children: ReactNode }): ReactElement {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id} className={compact ? "text-xs text-muted-foreground" : ""}>{label}</Label>
      {children}
      {hint !== undefined && <p className="text-xs leading-5 text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Stat({ icon, label, value }: { icon: ReactElement; label: string; value: string }): ReactElement {
  return (
    <div className="delivery-card grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 p-3 sm:p-4">
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-secondary text-primary [&_svg]:h-[18px] [&_svg]:w-[18px]" aria-hidden>{icon}</span>
      <span className="min-w-0">
        <span className="block truncate font-display text-base font-extrabold sm:text-lg">{value}</span>
        <span className="block text-xs leading-4 text-muted-foreground">{label}</span>
      </span>
    </div>
  );
}

function SectionTitle({ title, count }: { title: string; count: number }): ReactElement {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-lg font-bold">{title}</h2>
      <span className="status-pill">{count}</span>
    </div>
  );
}

function EmptyState({ icon, title, text }: { icon: ReactElement; title: string; text: string }): ReactElement {
  return (
    <section className="rounded-3xl border border-dashed border-border bg-card/60 px-6 py-10 text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-secondary text-primary" aria-hidden>{icon}</span>
      <h2 className="mt-3 font-display text-base font-bold">{title}</h2>
      <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-muted-foreground">{text}</p>
    </section>
  );
}

function SafetyTile({ icon, title, text }: { icon: ReactElement; title: string; text: string }): ReactElement {
  return (
    <div className="delivery-card p-4">
      <div className="flex items-center gap-2 text-primary">
        {icon}
        <b className="text-sm text-foreground">{title}</b>
      </div>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">{text}</p>
    </div>
  );
}

function MissionCard({
  mission,
  saving,
  onAction,
  onCode,
  code,
  onGps,
  onStopGps,
  onProof,
}: {
  mission: Mission;
  saving: boolean;
  onAction: (action: string, values: Record<string, unknown>) => Promise<boolean>;
  onCode: (fn: (previous: Record<string, string>) => Record<string, string>) => void;
  code: string;
  onGps: (id: string) => void;
  onStopGps: (id: string) => void;
  onProof: (id: string, file?: File) => void;
}): ReactElement {
  const privateData = mission.privateDelivery;
  const isDone = mission.status === "delivered";
  const setCode = (value: string) => onCode((previous) => ({ ...previous, [mission.id]: value.replace(/\D/gu, "").slice(0, 6) }));
  return (
    <article className="delivery-card p-4 sm:p-6">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Commande {mission.orderId}</p>
          <h3 className="mt-0.5 break-words text-base font-bold">{mission.orderTitle || "Commande MS CHOP"}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">Reçue le {formatDate(mission.createdAt)}</p>
        </div>
        <span className="status-pill" data-tone={missionTone(mission.status, mission.late === true)}>{missionStatusLabel(mission.status)}</span>
      </div>

      <ol className="mt-4 grid gap-2 sm:grid-cols-4" aria-label="Étapes de la livraison">
        {missionSteps(mission.status).map((step, index) => (
          <li key={step.label} className="delivery-step" data-state={step.state}>
            <span aria-hidden>{step.state === "done" ? "✓" : index + 1}</span>
            <span>{step.label}</span>
          </li>
        ))}
      </ol>

      <dl className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-secondary/60 p-3">
          <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Destination</dt>
          <dd className="mt-1 break-words text-sm font-semibold">{[mission.country, mission.region, mission.city, mission.zone].filter(Boolean).join(" · ") || "Zone à confirmer"}</dd>
        </div>
        <div className="rounded-2xl bg-secondary/60 p-3">
          <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Échéance prévue</dt>
          <dd className="mt-1 text-sm font-semibold">{formatDate(mission.expectedDeliveryAt)}</dd>
        </div>
        {mission.courierFee != null && (
          <div className="info-note" data-tone="success">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Ton tarif convenu</dt>
            <dd className="mt-1 font-display text-lg font-extrabold">{money(Number(mission.courierFee))}</dd>
            <dd className="text-[11px] text-muted-foreground">À encaisser directement à la réception</dd>
          </div>
        )}
      </dl>

      {mission.privatePickup && (
        <div className="info-note mt-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-primary">Point de retrait du colis</p>
          <p className="mt-1.5 font-semibold">{mission.privatePickup.storeName}</p>
          <p className="mt-0.5 break-words text-sm">{mission.privatePickup.address || "Adresse à confirmer avec le vendeur"}</p>
          {mission.privatePickup.city && <p className="text-xs text-muted-foreground">{mission.privatePickup.city}</p>}
          {mission.privatePickup.phone && (
            <a className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline" href={`tel:${mission.privatePickup.phone}`}>
              <Phone className="h-4 w-4" aria-hidden /> Appeler la boutique · {mission.privatePickup.phone}
            </a>
          )}
        </div>
      )}
      {privateData && (
        <div className="info-note mt-3" data-tone="success">
          <p className="text-[11px] font-bold uppercase tracking-wide text-success">Coordonnées de l’acheteur</p>
          <p className="mt-1.5 font-semibold">{privateData.buyerName}</p>
          <p className="mt-0.5 break-words text-sm">{privateData.address}</p>
          <p className="text-xs text-muted-foreground">{[privateData.country, privateData.region, privateData.city, privateData.zone].filter(Boolean).join(" · ")}</p>
          {privateData.phone && (
            <a className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline" href={`tel:${privateData.phone}`}>
              <Phone className="h-4 w-4" aria-hidden /> Appeler l’acheteur · {privateData.phone}
            </a>
          )}
        </div>
      )}
      {mission.late && (
        <p className="info-note mt-3 flex gap-2" data-tone="danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
          Cette mission est en retard. Préviens le vendeur et l’acheteur.
        </p>
      )}
      {mission.disputeStatus === "open" && (
        <p className="info-note mt-3" data-tone="gold">Une réclamation est ouverte pour cette mission. Suis-la dans l’onglet « Réclamations ».</p>
      )}

      <div className="mt-4 space-y-3">
        {mission.status === "offered" && (
          <div className="grid grid-cols-2 gap-2">
            <Button disabled={saving} variant="outline" className="h-12" onClick={() => void onAction("respond", { missionId: mission.id, response: "decline", reason: "Indisponible" })}>
              Refuser
            </Button>
            <Button disabled={saving} className="h-12 bg-brand font-bold text-primary-foreground" onClick={() => void onAction("respond", { missionId: mission.id, response: "accept" })}>
              <CheckCircle2 /> Accepter
            </Button>
          </div>
        )}
        {mission.status === "accepted" && (
          <div className="space-y-2">
            <Label htmlFor={`pickup-${mission.id}`}>Code de remise du vendeur (6 chiffres)</Label>
            <div className="grid gap-2 sm:grid-cols-[minmax(0,14rem)_auto]">
              <Input id={`pickup-${mission.id}`} value={code} onChange={(event) => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" className="h-12 text-center font-display text-lg tracking-[0.3em]" />
              <Button disabled={saving || code.length !== 6} className="h-12 bg-brand font-bold text-primary-foreground" onClick={() => void onAction("pickup", { missionId: mission.id, code })}>
                <PackageCheck /> Confirmer la récupération
              </Button>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">Confirme uniquement après avoir reçu le colis en main. Le code du vendeur expire au bout de 30 minutes.</p>
          </div>
        )}
        {["picked_up", "in_transit"].includes(mission.status) && (
          <div className="space-y-2">
            <Label htmlFor={`deliver-${mission.id}`}>Code de réception de l’acheteur (6 chiffres)</Label>
            <div className="grid gap-2 sm:grid-cols-[minmax(0,14rem)_auto]">
              <Input id={`deliver-${mission.id}`} value={code} onChange={(event) => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" className="h-12 text-center font-display text-lg tracking-[0.3em]" />
              <Button disabled={saving || code.length !== 6} className="h-12 bg-brand font-bold text-primary-foreground" onClick={() => void onAction("confirm_delivery", { missionId: mission.id, code })}>
                <CheckCircle2 /> Confirmer la remise
              </Button>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {mission.tracking?.active ? (
                <Button disabled={saving} variant="outline" onClick={() => onStopGps(mission.id)}>
                  <WifiOff /> Arrêter le partage GPS
                </Button>
              ) : (
                <Button disabled={saving} variant="outline" onClick={() => onGps(mission.id)}>
                  <MapPin /> Partager ma position
                </Button>
              )}
              <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent">
                Ajouter une photo de preuve
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) onProof(mission.id, file);
                    event.currentTarget.value = "";
                  }}
                />
              </label>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">Le colis est sous ta responsabilité. Le partage de position est facultatif et s’arrête quand tu le décides.</p>
          </div>
        )}
        {isDone && (
          <p className="inline-flex items-center gap-2 text-sm font-semibold text-success">
            <CheckCircle2 className="h-4 w-4" /> Livraison confirmée
          </p>
        )}
      </div>
    </article>
  );
}

function ClaimsPanel({
  disputes,
  missions,
  saving,
  uid,
  onOpen,
  onReply,
}: {
  disputes: Array<Dispute>;
  missions: Array<Mission>;
  saving: boolean;
  uid: string;
  onOpen: (missionId: string, reason: string, details: string) => Promise<boolean>;
  onReply: (disputeId: string, message: string) => Promise<boolean>;
}): ReactElement {
  const eligible = missions.filter((m) => m.status !== "offered" && m.status !== "declined" && m.disputeStatus !== "open");
  const [missionId, setMissionId] = useState("");
  const [reason, setReason] = useState("other");
  const [details, setDetails] = useState("");
  const [replies, setReplies] = useState<Record<string, string>>({});
  const selectClass = "h-11 w-full rounded-xl border border-input bg-background px-3 text-base";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (missionId === "") {
      toast.error("Choisis la mission concernée.");
      return;
    }
    const error = disputeError(reason, details);
    if (error !== null) {
      toast.error(error);
      return;
    }
    if (await onOpen(missionId, reason, details.trim())) {
      setMissionId("");
      setDetails("");
    }
  }

  return (
    <div className="space-y-4">
      <section className="delivery-card p-5 sm:p-6">
        <h2 className="text-lg font-bold">Signaler un incident</h2>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          Un problème pendant une mission ? Décris-le : le support MSDN examine la réclamation avec le vendeur et l’acheteur.
        </p>
        {eligible.length === 0 ? (
          <p className="info-note mt-4">Aucune mission ne peut faire l’objet d’un nouveau signalement pour le moment.</p>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field id="claim-mission" label="Mission concernée">
              <select id="claim-mission" className={selectClass} value={missionId} onChange={(event) => setMissionId(event.target.value)} required>
                <option value="">Choisir une mission</option>
                {eligible.map((m) => (
                  <option key={m.id} value={m.id}>
                    {(m.orderTitle || "Commande MS CHOP").slice(0, 50)} · {missionStatusLabel(m.status)}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="claim-reason" label="Motif">
              <select id="claim-reason" className={selectClass} value={reason} onChange={(event) => setReason(event.target.value)}>
                {DISPUTE_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            </Field>
            <div className="sm:col-span-2">
              <Field id="claim-details" label="Que s’est-il passé ?" hint={`${details.trim().length} / 1 000 caractères · 10 minimum`}>
                <Textarea id="claim-details" value={details} onChange={(event) => setDetails(event.target.value.slice(0, 1000))} rows={4} placeholder="Décris le problème, le lieu et l’heure." required />
              </Field>
            </div>
            <Button disabled={saving} className="h-11 sm:col-span-2 sm:justify-self-start">
              <MessageSquareWarning className="h-4 w-4" /> {saving ? "Envoi…" : "Envoyer au support"}
            </Button>
          </form>
        )}
      </section>

      {disputes.length === 0 ? (
        <EmptyState icon={<MessageSquareWarning className="h-7 w-7" />} title="Aucune réclamation" text="Les réclamations liées à tes missions apparaîtront ici avec leur état." />
      ) : (
        disputes.map((dispute) => {
          const state = disputeStatus(dispute.status);
          const mission = missions.find((m) => m.id === dispute.missionId);
          const thread = Object.values(dispute.replies ?? {}).sort((a, b) => a.createdAt - b.createdAt);
          const reply = replies[dispute.id] ?? "";
          return (
            <article key={dispute.id} className="delivery-card p-5">
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                <div className="min-w-0">
                  <h3 className="text-base font-bold">{disputeReasonLabel(dispute.reason)}</h3>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {mission?.orderTitle || "Commande MS CHOP"} · ouverte le {formatDate(dispute.createdAt)}
                  </p>
                </div>
                <span className="status-pill" data-tone={state.tone}>{state.label}</span>
              </div>
              <p className="mt-3 whitespace-pre-line break-words text-sm leading-6">{dispute.details}</p>
              {thread.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {thread.map((item) => (
                    <li key={`${item.createdAt}-${item.uid}`} className="rounded-2xl bg-secondary/60 p-3 text-sm">
                      <p className="text-[11px] font-semibold text-muted-foreground">{item.uid === uid ? "Toi" : "Autre participant"} · {formatDate(item.createdAt)}</p>
                      <p className="mt-1 whitespace-pre-line break-words">{item.message}</p>
                    </li>
                  ))}
                </ul>
              )}
              {state.open && (
                <form
                  className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (reply.trim().length < 2) {
                      toast.error("Écris un message avant d’envoyer.");
                      return;
                    }
                    void onReply(dispute.id, reply.trim()).then((ok) => {
                      if (ok) setReplies((previous) => ({ ...previous, [dispute.id]: "" }));
                    });
                  }}
                >
                  <Label htmlFor={`reply-${dispute.id}`} className="sr-only">Ta réponse</Label>
                  <Input id={`reply-${dispute.id}`} value={reply} maxLength={1200} placeholder="Ajouter une précision…" onChange={(event) => setReplies((previous) => ({ ...previous, [dispute.id]: event.target.value }))} />
                  <Button disabled={saving} variant="outline">Répondre</Button>
                </form>
              )}
            </article>
          );
        })
      )}
    </div>
  );
}
