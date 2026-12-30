import type { ReactElement } from "react";
import { z } from "zod";
import { snapshotValue } from "@/lib/firebase-read";
import { useEffect, useState } from "react";
import { onValue, ref } from "firebase/database";
import { Store } from "lucide-react";
import { db, SHOP_ROOT } from "@/lib/firebase";

// Photo de profil publique du vendeur (cercle). Repli sur une icône si aucune photo.
export function SellerAvatar({
  uid,
  className = "h-10 w-10",
}: {
  uid: string;
  className?: string;
}): ReactElement {
  const [src, setSrc] = useState("");
  useEffect(
    () =>
      onValue(
        ref(db(), `${SHOP_ROOT}/avatars/${uid}`),
        (s) => {
          setSrc(snapshotValue(s, z.string()) ?? "");
        },
        () => {
          setSrc("");
        },
      ),
    [uid],
  );
  if (src) {
    return (
      <img
        src={src}
        alt=""
        className={`${className} shrink-0 rounded-full border border-border object-cover`}
      />
    );
  }
  return (
    <span
      className={`${className} inline-flex shrink-0 items-center justify-center rounded-full border border-border bg-secondary`}
    >
      <Store className="h-1/2 w-1/2 text-primary" aria-hidden />
    </span>
  );
}
