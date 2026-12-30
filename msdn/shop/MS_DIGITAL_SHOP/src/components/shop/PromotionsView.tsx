import type { ReactElement, SubmitEvent } from "react";
import { promotionSchema } from "@/lib/shop-state";
import { noCleanup, snapshotValues } from "@/lib/firebase-read";
import { useEffect, useState } from "react";
import { onValue, push, ref, set, update } from "firebase/database";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { db, SHOP_ROOT } from "@/lib/firebase";
import type { Promotion } from "@/lib/promotion-logic";
import type { Product } from "@/lib/shop-logic";
import { useShop } from "./ShopContext";

async function toggle(p: Promotion): Promise<void> {
  try {
    await update(ref(db(), `${SHOP_ROOT}/promotions/${p.sellerUid}/${p.id}`), {
      active: !p.active,
    });
  } catch {
    toast.error("Modification refusée");
  }
}

export function PromotionsView({
  products,
  limited,
}: {
  products: Array<Product>;
  limited: boolean;
}): ReactElement {
  const { user } = useShop();
  const [promotions, setPromotions] = useState<Array<Promotion>>([]);
  const [code, setCode] = useState("");
  const [percent, setPercent] = useState("10");
  const [maxUses, setMaxUses] = useState("0");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [ids, setIds] = useState<Array<string>>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!user) {
      return noCleanup;
    }
    return onValue(
      ref(db(), `${SHOP_ROOT}/promotions/${user.uid}`),
      (s) => {
        setPromotions(snapshotValues(s, promotionSchema));
      },
      () => {
        setPromotions([]);
      },
    );
  }, [user]);
  async function create(e: SubmitEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!user || limited) {
      return;
    }
    const startsAt = new Date(start).getTime();
    const endsAt = new Date(end).getTime();
    if (!Number.isFinite(startsAt) || endsAt <= startsAt) {
      toast.error("Dates de promotion invalides");
      return;
    }
    setBusy(true);
    try {
      const r = push(ref(db(), `${SHOP_ROOT}/promotions/${user.uid}`));
      if (!r.key) {
        throw new Error();
      }
      await set(r, {
        id: r.key,
        sellerUid: user.uid,
        code: code.toUpperCase().trim(),
        percent: Number(percent),
        maxUses: Number(maxUses),
        startsAt,
        endsAt,
        productIds: ids,
        active: true,
      });
      toast.success("Code promotionnel créé");
      setCode("");
    } catch {
      toast.error("La promotion n’a pas pu être enregistrée");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-5 pt-4">
      <div className="space-y-2">
        {promotions.map((p) => (
          <article
            key={p.id}
            className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-4"
          >
            <div>
              <p className="font-semibold">
                {p.code} · −{p.percent} %
              </p>
              <p className="text-xs text-muted-foreground">
                {new Date(p.startsAt).toLocaleDateString("fr-FR")} —{" "}
                {new Date(p.endsAt).toLocaleDateString("fr-FR")} · {p.maxUses || "Sans limite"}
              </p>
            </div>
            <Button
              variant="outline"
              disabled={limited}
              onClick={() => {
                void toggle(p);
              }}
            >
              {p.active ? "Désactiver" : "Activer"}
            </Button>
          </article>
        ))}
      </div>
      {!limited && (
        <form
          onSubmit={(event) => {
            void create(event);
          }}
          className="max-w-xl space-y-3 border-t border-border pt-4"
        >
          <h2 className="text-lg font-bold">Nouveau code promotionnel</h2>
          <Label htmlFor="promo-code">Code</Label>
          <Input
            id="promo-code"
            pattern="[A-Za-z0-9_-]{3,30}"
            maxLength={30}
            required
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase());
            }}
          />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="promo-percent">Remise (%)</Label>
              <Input
                id="promo-percent"
                type="number"
                min={1}
                max={100}
                required
                value={percent}
                onChange={(e) => {
                  setPercent(e.target.value);
                }}
              />
            </div>
            <div>
              <Label htmlFor="promo-max">Utilisations (0 = illimité)</Label>
              <Input
                id="promo-max"
                type="number"
                min={0}
                max={100_000}
                required
                value={maxUses}
                onChange={(e) => {
                  setMaxUses(e.target.value);
                }}
              />
            </div>
          </div>
          <Label htmlFor="promo-start">Début</Label>
          <Input
            id="promo-start"
            type="datetime-local"
            required
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
            }}
          />
          <Label htmlFor="promo-end">Fin</Label>
          <Input
            id="promo-end"
            type="datetime-local"
            required
            value={end}
            onChange={(e) => {
              setEnd(e.target.value);
            }}
          />
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold">
              Produits éligibles · aucun choix = tous
            </legend>
            {products.map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={ids.includes(p.id)}
                  onCheckedChange={(v) => {
                    setIds((x) => (v === true ? [...x, p.id] : x.filter((id) => id !== p.id)));
                  }}
                />
                {p.title}
              </label>
            ))}
          </fieldset>
          <Button type="submit" disabled={busy}>
            Créer la promotion
          </Button>
        </form>
      )}
    </div>
  );
}
