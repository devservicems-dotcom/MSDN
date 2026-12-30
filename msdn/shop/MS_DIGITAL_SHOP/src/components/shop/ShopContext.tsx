import type { ReactElement, ReactNode } from "react";
import { z } from "zod";
import { badgeSchema, cartItemSchema, entitlementsSchema, memberSchema } from "@/lib/shop-state";
import { noCleanup, snapshotEntries, snapshotValue } from "@/lib/firebase-read";
import { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged, signInWithCustomToken } from "firebase/auth";
import type { User } from "firebase/auth";
import { get, onValue, ref, set, update } from "firebase/database";
import { toast } from "sonner";
import { auth, db, DB_ROOT, SHOP_ROOT } from "@/lib/firebase";
import { notifyEvent } from "@/lib/shop-notify-client";
import { shopPath } from "@/lib/shop-api-client";
import { addToCart, isVip, canManageShop } from "@/lib/shop-logic";
import type { CartItem, MsdnMember, ShopEntitlements, VerifiedBadge } from "@/lib/shop-logic";

interface ShopCtx {
  user: User | null;
  ready: boolean;
  member: MsdnMember | null;
  vip: boolean;
  seller: boolean;
  entitlements: ShopEntitlements | null;
  badges: Record<string, VerifiedBadge>;
  favorites: Array<string>;
  avatar: string;
  toggleFavorite: (id: string) => Promise<void>;
  cart: Array<CartItem>;
  add: (item: Omit<CartItem, "quantity">, qty?: number) => void;
  setQty: (productId: string, qty: number) => void;
  setServiceBrief: (productId: string, brief: string) => void;
  clearCart: () => void;
  /** Removes only the given products: used after paying one shop of a multi-shop cart. */
  removeItems: (productIds: Array<string>) => void;
}

const Ctx = createContext<ShopCtx | null>(null);

// Create the Shop profile once, linked to the same UID as MSDN (no second account).
async function ensureProfile(u: User): Promise<void> {
  const pRef = ref(db(), `${SHOP_ROOT}/profiles/${u.uid}`);
  try {
    const snap = await get(pRef);
    if (!snap.exists()) {
      void notifyEvent("welcome");
      await set(pRef, {
        uid: u.uid,
        email: u.email ?? "",
        name: u.displayName ?? (u.email ?? "").split("@")[0],
        createdAt: Date.now(),
      });
      return;
    }
    // Auth is the source of truth for identity fields; preferences and business data stay untouched.
    await update(pRef, {
      uid: u.uid,
      email: u.email ?? "",
      name: u.displayName ?? (u.email ?? "").split("@")[0],
      updatedAt: Date.now(),
    });
  } catch {
    // The shop works without its own profile record: it is created at the next sign-in.
  }
}

export function ShopProvider({ children }: { children: ReactNode }): ReactElement {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [member, setMember] = useState<MsdnMember | null>(null);
  const [entitlements, setEntitlements] = useState<ShopEntitlements | null>(null);
  const [ownsShop, setOwnsShop] = useState(false);
  const [badges, setBadges] = useState<Record<string, VerifiedBadge>>({});
  const [favorites, setFavorites] = useState<Array<string>>([]);
  const [cart, setCart] = useState<Array<CartItem>>(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem("msds-cart") ?? "[]");
      const parsed = z.array(cartItemSchema).safeParse(stored);
      return parsed.success ? parsed.data : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem("msds-cart", JSON.stringify(cart));
  }, [cart]);

  // Attribution is retained across navigation and checkout on this device (30-day policy).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const incoming = (params.get("ref") ?? "").trim().toUpperCase();
    if (/^[A-Z0-9]{6,20}$/u.test(incoming)) {
      window.localStorage.setItem("msds-affiliate-code", incoming);
      window.localStorage.setItem("msds-affiliate-code-at", String(Date.now()));
      // Count one referral-link opening per affiliate and browser session. This is an indicative
      // analytics counter only; it never changes commissions or payment eligibility.
      const clickKey = `msds-affiliate-click-${incoming}`;
      try {
        if (!window.sessionStorage.getItem(clickKey)) {
          window.sessionStorage.setItem(clickKey, "1");
          void fetch(shopPath("/api/public/shop-affiliate"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "click", code: incoming }),
          }).catch(() => undefined);
        }
      } catch {
        // Storage may be unavailable in private browsing; attribution and checkout still work.
      }
    }
    const savedAt = Number(window.localStorage.getItem("msds-affiliate-code-at") ?? 0);
    if (savedAt > 0 && Date.now() - savedAt > 30 * 86_400_000) {
      window.localStorage.removeItem("msds-affiliate-code");
      window.localStorage.removeItem("msds-affiliate-code-at");
    }
  }, []);

  const [avatar, setAvatar] = useState("");
  useEffect(() => {
    if (!user) {
      setAvatar("");
      return noCleanup;
    }
    return onValue(
      ref(db(), `${SHOP_ROOT}/avatars/${user.uid}`),
      (s) => {
        setAvatar(snapshotValue(s, z.string()) ?? "");
      },
      () => {
        setAvatar("");
      },
    );
  }, [user?.uid]);

  // Direct SSO login when arriving from MS Digital Network with a signed custom token (?sso_token= or #sso_token=).
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/u, ""));
    const ssoToken = (searchParams.get("sso_token") ?? hashParams.get("sso_token") ?? "").trim();
    if (!ssoToken) {
      return;
    }
    searchParams.delete("sso_token");
    hashParams.delete("sso_token");
    const cleanQuery = searchParams.toString();
    const cleanHash = hashParams.toString();
    const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ""}${cleanHash ? `#${cleanHash}` : ""}`;
    window.history.replaceState({}, "", cleanUrl);
    signInWithCustomToken(auth(), ssoToken)
      .then(() => toast.success("Connecté directement depuis MS Digital Network"))
      .catch(() =>
        toast.error(
          "Le lien de connexion directe a expiré. Connectez-vous avec votre e-mail MSDN.",
        ),
      );
  }, []);

  useEffect(() => {
    // Hors connexion ou réseau très lent : on ouvre le catalogue sans attendre l’authentification.
    window.setTimeout(() => setReady(true), navigator.onLine ? 15_000 : 3_000);
    return onAuthStateChanged(auth(), (u) => {
      setUser(u);
      setMember(null);
      setEntitlements(null);
      setOwnsShop(false);
      setFavorites([]);
      setReady(true);
      if (u !== null && !u.isAnonymous) {
        void ensureProfile(u);
      }
    });
  }, []);

  useEffect(() => {
    if (!user) {
      return noCleanup;
    }
    // VIP comes from the MSDN member record; rules enforce the same check server-side.
    return onValue(
      ref(db(), `${DB_ROOT}/users/${user.uid}`),
      (s) => {
        setMember(snapshotValue(s, memberSchema));
      },
      () => {
        setMember(null);
      },
    );
  }, [user]);

  useEffect(
    () =>
      onValue(
        ref(db(), `${SHOP_ROOT}/badges`),
        (s) => {
          setBadges(Object.fromEntries(snapshotEntries(s, badgeSchema)));
        },
        () => {
          setBadges({});
        },
      ),
    [],
  );

  useEffect(() => {
    if (!user) {
      return noCleanup;
    }
    const stopStores = onValue(
      ref(db(), `${SHOP_ROOT}/stores`),
      (s) => {
        const mine = snapshotEntries(s, z.unknown()).some(([storeId, raw]) => {
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
          const rec = raw as Record<string, unknown>;
          return (typeof rec.ownerUid === "string" ? rec.ownerUid : storeId) === user.uid;
        });
        setOwnsShop(mine);
      },
      () => setOwnsShop(false),
    );
    const stopRights = onValue(
      ref(db(), `${SHOP_ROOT}/entitlements/${user.uid}`),
      (s) => {
        setEntitlements(snapshotValue(s, entitlementsSchema));
      },
      () => {
        setEntitlements(null);
      },
    );
    const stopFavorites = onValue(
      ref(db(), `${SHOP_ROOT}/favorites/${user.uid}`),
      (s) => {
        setFavorites(snapshotEntries(s, z.unknown()).map(([id]) => id));
      },
      () => {
        setFavorites([]);
      },
    );
    return () => {
      stopRights();
      stopStores();
      stopFavorites();
    };
  }, [user]);

  const value: ShopCtx = {
    user,
    ready,
    member,
    vip: isVip(member),
    seller: canManageShop(member, entitlements, ownsShop),
    entitlements,
    badges,
    favorites,
    toggleFavorite: async (id) => {
      if (!user) {
        return;
      }
      await set(
        ref(db(), `${SHOP_ROOT}/favorites/${user.uid}/${id}`),
        favorites.includes(id) ? null : true,
      );
    },
    cart,
    avatar,
    // A visitor can fill the cart before signing in: the account is asked for at payment.
    add: (item, qty) => {
      setCart((c) => addToCart(c, item, qty));
    },
    removeItems: (productIds) => {
      setCart((c) => c.filter((x) => !productIds.includes(x.productId)));
    },
    setServiceBrief: (id, brief) => {
      setCart((c) => c.map((item) => item.productId === id && item.type === "service" ? { ...item, serviceBrief: brief.slice(0, 1500) } : item));
    },
    setQty: (id, qty) => {
      setCart((c) =>
        qty <= 0
          ? c.filter((x) => x.productId !== id)
          : c.map((x) =>
              x.productId === id
                ? {
                    ...x,
                    quantity:
                      x.type === "physique" ? Math.min(99, Math.max(1, Math.floor(qty))) : 1,
                  }
                : x,
            ),
      );
    },
    clearCart: () => {
      setCart([]);
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useShop(): ShopCtx {
  const c = useContext(Ctx);
  if (!c) {
    throw new Error("useShop outside ShopProvider");
  }
  return c;
}
