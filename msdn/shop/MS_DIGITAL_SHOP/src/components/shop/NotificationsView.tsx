import type { ReactElement } from "react";
import { sortedBy } from "@/lib/shop-logic";
import type { ShopNotice } from "@/lib/shop-records";
import { notificationSchema } from "@/lib/shop-records";
import { noCleanup, snapshotEntries } from "@/lib/firebase-read";
import { useEffect, useState } from "react";
import { onValue, ref, update } from "firebase/database";
import { Bell, BellRing, Check, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { db, SHOP_ROOT } from "@/lib/firebase";
import { syncPushSubscription } from "@/lib/shop-push-client";
import { useShop } from "./ShopContext";
import { Empty } from "./Catalog";

function internalShopLink(value?: string): string {
  try {
    const parsed = new URL(value || "/shop/?vue=notifications", window.location.origin);
    if (parsed.origin === window.location.origin && parsed.pathname.startsWith("/shop/")) {
      return parsed.pathname + parsed.search + parsed.hash;
    }
  } catch { /* retour à la liste des notifications */ }
  return "/shop/?vue=notifications";
}

export function NotificationsView(): ReactElement {
  const { user } = useShop();
  const [items, setItems] = useState<Array<ShopNotice & { id: string }>>([]);
  const [announcements, setAnnouncements] = useState<Array<{ id: string; title: string; message: string; createdAt: number; url?: string }>>([]);
  useEffect(() => {
    if (!user) {
      return noCleanup;
    }
    const stopNotices = onValue(
      ref(db(), `${SHOP_ROOT}/notifications/${user.uid}`),
      (s) => {
        setItems(
          sortedBy(
            snapshotEntries(s, notificationSchema).map(([id, n]) => Object.assign(n, { id })),
            (a, b) => b.createdAt - a.createdAt,
          ),
        );
      },
      () => {
        setItems([]);
      },
    );
    const stopAnnouncements = onValue(ref(db(), `${SHOP_ROOT}/publicAnnouncements`), (snapshot) => {
      const value = snapshot.val() as Record<string, { title?: string; message?: string; createdAt?: number; url?: string; active?: boolean }> | null;
      setAnnouncements(Object.entries(value ?? {}).map(([id, row]) => ({
        id, title: String(row.title ?? "Annonce MSDN"), message: String(row.message ?? ""),
        createdAt: Number(row.createdAt ?? 0), ...(typeof row.url === "string" ? { url: row.url } : {}),
        active: row.active !== false,
      })).filter((row) => row.message !== "" && row.active).sort((a, b) => b.createdAt - a.createdAt));
    }, () => setAnnouncements([]));
    return () => { stopNotices(); stopAnnouncements(); };
  }, [user]);
  async function read(id: string) {
    if (!user) {
      return;
    }
    try {
      await update(ref(db(), `${SHOP_ROOT}/notifications/${user.uid}/${id}`), { read: true });
    } catch {
      toast.error("Notification non mise à jour");
    }
  }
  const unread = items.filter((n) => !n.read);
  const totalUnread = unread.length;
  async function readAll() {
    if (!user || unread.length === 0) {
      return;
    }
    try {
      await update(
        ref(db(), `${SHOP_ROOT}/notifications/${user.uid}`),
        Object.fromEntries(unread.map((n) => [`${n.id}/read`, true])),
      );
    } catch {
      toast.error("Notifications non mises à jour");
    }
  }
  const [alerts, setAlerts] = useState<string>("unsupported");
  useEffect(() => {
    setAlerts(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  }, []);
  async function enableAlerts() {
    try {
      const answer = await Notification.requestPermission();
      setAlerts(answer);
      if (answer === "granted") {
        const sync = await syncPushSubscription();
        toast.success(
          sync === "enabled"
            ? "Alertes activées : vous serez prévenu même quand la boutique est fermée."
            : "Alertes activées sur cet appareil quand la boutique est ouverte.",
        );
      } else {
        toast.error("Alertes refusées. Autorisez-les dans les réglages du navigateur.");
      }
    } catch {
      toast.error("Ce navigateur ne permet pas les alertes.");
    }
  }
  return (
    <div className="space-y-4">
      {announcements.length > 0 && (
        <section className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
          <h2 className="text-lg font-semibold">Annonces officielles de la boutique</h2>
          {announcements.map((notice) => (
            <article key={notice.id} className="rounded-lg border border-border bg-card p-3">
              <h3 className="font-semibold">{notice.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{notice.message}</p>
              <p className="mt-2 text-xs text-muted-foreground">{notice.createdAt ? new Date(notice.createdAt).toLocaleString("fr-FR") : "Annonce MSDN"}</p>
              {notice.url && <a className="mt-2 inline-block text-sm underline" href={internalShopLink(notice.url)}>Voir l’information</a>}
            </article>
          ))}
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Bell />
          Notifications
        </h1>
        {totalUnread > 0 && (
          <span className="text-sm text-muted-foreground">{totalUnread} non lue(s)</span>
        )}
        {unread.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void readAll();
            }}
          >
            <CheckCheck />
            Marquer les notifications MS CHOP comme lues
          </Button>
        )}
      </div>
      {(alerts === "default" || alerts === "granted") && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
          <p className="text-sm text-muted-foreground">
            Recevez une alerte sur cet appareil quand une commande ou un paiement change.
          </p>
          <Button
            size="sm"
            onClick={() => {
              void enableAlerts();
            }}
          >
            <BellRing />
            {alerts === "granted" ? "Activer / vérifier les alertes" : "Activer les alertes"}
          </Button>
        </div>
      )}
      <section className="space-y-3">
        {items.length > 0 && <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Notifications MS CHOP</h2>}
      {items.length > 0 ? (
        items.map((n) => (
          <article
            key={n.id}
            className={`flex items-center justify-between gap-3 rounded-2xl border bg-card p-4 ${n.read ? "border-border" : "border-primary/50"}`}
          >
            <div className="flex min-w-0 items-start gap-3">
              <span
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${n.read ? "bg-secondary text-muted-foreground" : "bg-primary text-primary-foreground"}`}
              >
                <Bell className="h-4 w-4" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="break-words font-semibold leading-snug">{n.title}</p>
                <p className="break-words text-sm text-muted-foreground">{n.message}</p>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  {new Date(n.createdAt).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}
                </p>
                <a className="mt-2 inline-block text-xs font-semibold text-primary underline-offset-4 hover:underline" href={internalShopLink((n as ShopNotice & { url?: string }).url)}>
                  Ouvrir cette information
                </a>
              </div>
            </div>
            {!n.read && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Marquer comme lue"
                onClick={() => {
                  void read(n.id);
                }}
              >
                <Check />
              </Button>
            )}
          </article>
        ))
      ) : (
        <Empty
          title="Aucune notification MS CHOP"
          text="Les confirmations de commandes, paiements et mises à jour de la boutique apparaîtront ici."
        />
      )}
      </section>
    </div>
  );
}
