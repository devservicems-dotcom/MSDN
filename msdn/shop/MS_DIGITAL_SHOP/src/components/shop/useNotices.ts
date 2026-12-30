import { useEffect, useRef, useState } from "react";
import { onValue, ref } from "firebase/database";
import { toast } from "sonner";

import { db, SHOP_ROOT } from "@/lib/firebase";
import { noCleanup, snapshotEntries } from "@/lib/firebase-read";
import { freshNotices, unreadCount } from "@/lib/notice-logic";
import { notificationSchema } from "@/lib/shop-records";
import { showSystemNotice, syncPushSubscription } from "@/lib/shop-push-client";

// Alerte dans la barre de notifications quand la boutique est en arrière-plan et que les alertes sont autorisées.
function systemAlert(title: string, body: string): void {
  if (document.visibilityState === "hidden") {
    void showSystemNotice(title, body);
  }
}

// Nombre de notifications non lues, avec une alerte à l'écran dès qu'une nouvelle arrive.
export function useUnreadNotices(uid: string | undefined): number {
  const [unread, setUnread] = useState(0);
  const seen = useRef<Set<string> | null>(null);
  const announcementSeen = useRef<Set<string> | null>(null);
  useEffect(() => {
    seen.current = null;
    announcementSeen.current = null;
    if (uid === undefined) {
      setUnread(0);
      return noCleanup;
    }
    // Alertes déjà autorisées : l'appareil reste relié au compte connecté.
    void syncPushSubscription();
    const stopPrivate = onValue(
      ref(db(), `${SHOP_ROOT}/notifications/${uid}`),
      (s) => {
        const notices = snapshotEntries(s, notificationSchema).map(([id, n]) =>
          Object.assign(n, { id }),
        );
        for (const n of freshNotices(seen.current, notices)) {
          toast(n.title, { description: n.message });
          systemAlert(n.title, n.message);
        }
        seen.current = new Set(notices.map((n) => n.id));
        setUnread(unreadCount(notices));
      },
      () => {
        setUnread(0);
      },
    );
    const stopAnnouncements = onValue(ref(db(), `${SHOP_ROOT}/publicAnnouncements`), (snapshot) => {
      const announcements = snapshot.val() as Record<string, { title?: string; message?: string; createdAt?: number }> | null;
      const rows = Object.entries(announcements ?? {});
      if (announcementSeen.current === null) {
        announcementSeen.current = new Set(rows.map(([id]) => id));
        return;
      }
      for (const [id, item] of rows) {
        if (announcementSeen.current.has(id)) continue;
        announcementSeen.current.add(id);
        const timestamp = Number(item.createdAt ?? 0);
        if (timestamp > 0 && timestamp > Date.now() - 24 * 60 * 60 * 1000) {
          toast(String(item.title ?? "Annonce MSDN"), { description: String(item.message ?? "") });
          systemAlert(String(item.title ?? "Annonce MSDN"), String(item.message ?? ""));
        }
      }
    });
    return () => { stopPrivate(); stopAnnouncements(); };
  }, [uid]);
  return unread;
}
