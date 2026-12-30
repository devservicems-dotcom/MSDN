import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { onValue, push, ref, remove, set } from "firebase/database";
import { z } from "zod";
import { Clock, MapPin, Tag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db, SHOP_ROOT } from "@/lib/firebase";
import { snapshotEntries, snapshotValue } from "@/lib/firebase-read";
import {
  addressProblem,
  cleanCoupon,
  COUPON_STORAGE_KEY,
  MAX_ADDRESSES,
  savedAddressSchema,
} from "@/lib/account-extras";
import type { SavedAddress } from "@/lib/account-extras";
import { effectivePrice, fcfa } from "@/lib/shop-logic";
import { useShop } from "./ShopContext";
import { GlobalLocationFields } from "./GlobalLocationFields";
import { isListed, useProducts, usePublishedStores } from "./useProducts";

export function useSavedAddresses(): Array<[string, SavedAddress]> {
  const { user } = useShop();
  const [rows, setRows] = useState<Array<[string, SavedAddress]>>([]);
  const uid = user?.uid;
  useEffect(() => {
    if (uid === undefined) {
      setRows([]);
      return;
    }
    return onValue(
      ref(db(), `${SHOP_ROOT}/profiles/${uid}/addresses`),
      (s) => {
        setRows(snapshotEntries(s, savedAddressSchema));
      },
      () => {
        setRows([]);
      },
    );
  }, [uid]);
  return rows;
}

export function AddressBook(): ReactElement | null {
  const { user } = useShop();
  const rows = useSavedAddresses();
  const [label, setLabel] = useState("");
  const [country, setCountry] = useState("Niger");
  const [region, setRegion] = useState("");
  const [city, setCity] = useState("");
  const [zone, setZone] = useState("");
  const [details, setDetails] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  if (!user) {
    return null;
  }
  const save = async (): Promise<void> => {
    const problem = addressProblem({ label, country, city, details }, rows.length);
    if (problem !== "") {
      toast.error(problem);
      return;
    }
    setBusy(true);
    try {
      await set(push(ref(db(), `${SHOP_ROOT}/profiles/${user.uid}/addresses`)), {
        label: label.trim().slice(0, 40),
        country: country.trim(),
        region: region.trim().slice(0, 100),
        city: city.trim().slice(0, 80),
        zone: zone.trim().slice(0, 120),
        details: details.trim().slice(0, 500),
        phone: phone.trim().slice(0, 24),
        createdAt: Date.now(),
      });
      setLabel("");
      setRegion("");
      setCity("");
      setZone("");
      setDetails("");
      setPhone("");
      toast.success("Adresse enregistrée");
    } catch {
      toast.error("L’adresse n’a pas pu être enregistrée.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <MapPin className="h-5 w-5 text-primary" /> Mes adresses
      </h2>
      <p className="text-sm text-muted-foreground">
        Elles sont proposées dans le panier au moment de la livraison.
      </p>
      {rows.length > 0 ? (
        <ul className="space-y-2">
          {rows.map(([id, a]) => (
            <li key={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-2xl border border-border bg-card p-3">
              <div className="min-w-0 text-sm">
                <p className="font-semibold">{a.label}</p>
                <p className="break-words text-muted-foreground">
                  {[a.details, a.zone, a.city, a.country].filter((x) => x !== "").join(", ")}
                </p>
                {a.phone !== "" && <p className="text-muted-foreground">{a.phone}</p>}
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Supprimer l’adresse ${a.label}`}
                onClick={() => {
                  void remove(ref(db(), `${SHOP_ROOT}/profiles/${user.uid}/addresses/${id}`)).catch(() => {
                    toast.error("Suppression impossible pour le moment.");
                  });
                }}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          Aucune adresse enregistrée.
        </p>
      )}
      {rows.length < MAX_ADDRESSES && (
        <div className="space-y-3 rounded-2xl border border-border p-3">
          <p className="text-sm font-semibold">Ajouter une adresse</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="addr-label">Nom de l’adresse</Label>
              <Input id="addr-label" value={label} maxLength={40} placeholder="Maison, Bureau…" onChange={(e) => { setLabel(e.target.value); }} />
            </div>
            <div className="sm:col-span-2">
              <GlobalLocationFields idPrefix="saved-address" value={{ country, region, city, zone }} onChange={(patch) => {
                if (patch.country !== undefined) setCountry(patch.country);
                if (patch.region !== undefined) setRegion(patch.region);
                if (patch.city !== undefined) setCity(patch.city);
                if (patch.zone !== undefined) setZone(patch.zone);
              }} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="addr-details">Rue et repère</Label>
            <Input id="addr-details" value={details} maxLength={500} placeholder="Rue, repère proche, indications utiles" onChange={(e) => { setDetails(e.target.value); }} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="addr-phone">Téléphone à appeler (facultatif)</Label>
            <Input id="addr-phone" type="tel" value={phone} maxLength={24} onChange={(e) => { setPhone(e.target.value); }} />
          </div>
          <Button disabled={busy} onClick={() => { void save(); }}>Enregistrer l’adresse</Button>
        </div>
      )}
    </section>
  );
}

const couponMap = z.record(z.string(), z.number().catch(0));

export function CouponBook({ onCart }: { onCart?: (() => void) | undefined }): ReactElement | null {
  const { user } = useShop();
  const [codes, setCodes] = useState<Array<[string, number]>>([]);
  const [code, setCode] = useState("");
  const uid = user?.uid;
  useEffect(() => {
    if (uid === undefined) {
      return;
    }
    return onValue(
      ref(db(), `${SHOP_ROOT}/profiles/${uid}/coupons`),
      (s) => {
        setCodes(Object.entries(snapshotValue(s, couponMap) ?? {}).sort((a, b) => b[1] - a[1]));
      },
      () => {
        setCodes([]);
      },
    );
  }, [uid]);
  if (!user) {
    return null;
  }
  const add = async (): Promise<void> => {
    const clean = cleanCoupon(code);
    if (clean === "") {
      toast.error("Ce code n’est pas valable. Vérifiez les lettres et les chiffres.");
      return;
    }
    try {
      await set(ref(db(), `${SHOP_ROOT}/profiles/${user.uid}/coupons/${clean}`), Date.now());
      setCode("");
      toast.success("Coupon enregistré");
    } catch {
      toast.error("Le coupon n’a pas pu être enregistré.");
    }
  };
  return (
    <section className="space-y-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Tag className="h-5 w-5 text-primary" /> Mes coupons
      </h2>
      <p className="text-sm text-muted-foreground">
        Gardez ici les codes de réduction reçus d’une boutique. La réduction est calculée dans le panier, selon les conditions du vendeur.
      </p>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <Input
          aria-label="Code de réduction"
          placeholder="Code de réduction"
          value={code}
          maxLength={24}
          onChange={(e) => { setCode(e.target.value.toUpperCase()); }}
        />
        <Button disabled={code.trim() === ""} onClick={() => { void add(); }}>Ajouter</Button>
      </div>
      {codes.length > 0 ? (
        <ul className="space-y-2">
          {codes.map(([c]) => (
            <li key={c} className="coupon-ticket grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
              <span className="truncate font-display text-base font-extrabold tracking-wide">{c}</span>
              <Button
                size="sm"
                onClick={() => {
                  window.localStorage.setItem(COUPON_STORAGE_KEY, c);
                  toast.success("Coupon prêt dans le panier");
                  onCart?.();
                }}
              >
                Utiliser
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Supprimer le coupon ${c}`}
                onClick={() => {
                  void remove(ref(db(), `${SHOP_ROOT}/profiles/${user.uid}/coupons/${c}`)).catch(() => {
                    toast.error("Suppression impossible pour le moment.");
                  });
                }}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          Aucun coupon enregistré.
        </p>
      )}
    </section>
  );
}

const viewedMap = z.record(z.string(), z.number().catch(0));

export function ViewedHistory({ onOpen }: { onOpen?: ((id: string) => void) | undefined }): ReactElement | null {
  const { user } = useShop();
  const { products } = useProducts();
  const { ids } = usePublishedStores();
  const [viewed, setViewed] = useState<Array<[string, number]>>([]);
  const uid = user?.uid;
  useEffect(() => {
    if (uid === undefined) {
      return;
    }
    return onValue(
      ref(db(), `${SHOP_ROOT}/profiles/${uid}/viewed`),
      (s) => {
        setViewed(Object.entries(snapshotValue(s, viewedMap) ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 30));
      },
      () => {
        setViewed([]);
      },
    );
  }, [uid]);
  if (!user) {
    return null;
  }
  const rows = viewed.flatMap(([id, at]) => {
    const p = products.find((x) => x.id === id);
    return p !== undefined && isListed(p, ids) ? [{ p, at }] : [];
  });
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Clock className="h-5 w-5 text-primary" /> Produits consultés
        </h2>
        {viewed.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              void remove(ref(db(), `${SHOP_ROOT}/profiles/${user.uid}/viewed`)).catch(() => {
                toast.error("L’historique n’a pas pu être effacé.");
              });
            }}
          >
            Effacer
          </Button>
        )}
      </div>
      {rows.length > 0 ? (
        <ul className="space-y-2">
          {rows.map(({ p, at }) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => { onOpen?.(p.id); }}
                className="grid w-full grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-border bg-card p-2 text-left"
              >
                {p.image !== undefined && p.image !== "" ? (
                  <img src={p.image} alt="" loading="lazy" className="h-14 w-14 rounded-xl object-cover" />
                ) : (
                  <span className="h-14 w-14 rounded-xl bg-secondary" aria-hidden />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{p.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {p.storeName} · vu le {new Date(at).toLocaleDateString("fr-FR")}
                  </span>
                </span>
                <span className="whitespace-nowrap text-sm font-bold">{fcfa(effectivePrice(p))}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          Les produits que vous ouvrez apparaîtront ici.
        </p>
      )}
    </section>
  );
}
