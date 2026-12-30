import type { ReactElement, SubmitEvent } from "react";
import { z } from "zod";
import type { Review } from "@/lib/shop-records";
import { reviewSchema } from "@/lib/shop-records";
import { noCleanup, snapshotValue, snapshotValues } from "@/lib/firebase-read";
import { useEffect, useState } from "react";
import { onValue, ref, set } from "firebase/database";
import { Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { db, SHOP_ROOT } from "@/lib/firebase";
import { useShop } from "./ShopContext";
const ownedSchema = z.object({ active: z.boolean().optional() });

export function ReviewsView({ productId }: { productId: string }): ReactElement {
  const { user } = useShop();
  const [reviews, setReviews] = useState<Array<Review>>([]);
  const [owned, setOwned] = useState(false);
  const [rating, setRating] = useState(5);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(
    () =>
      onValue(
        ref(db(), `${SHOP_ROOT}/reviews/${productId}`),
        (s) => {
          setReviews(snapshotValues(s, reviewSchema));
        },
        () => {
          setReviews([]);
        },
      ),
    [productId],
  );
  useEffect(() => {
    setOwned(false);
    if (!user) {
      return noCleanup;
    }
    return onValue(
      ref(db(), `${SHOP_ROOT}/library/${user.uid}/${productId}`),
      (s) => {
        setOwned(snapshotValue(s, ownedSchema)?.active === true);
      },
      () => {
        setOwned(false);
      },
    );
  }, [user, productId]);
  async function send(e: SubmitEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!user || !owned) {
      return;
    }
    setBusy(true);
    try {
      await set(ref(db(), `${SHOP_ROOT}/reviews/${productId}/${user.uid}`), {
        uid: user.uid,
        name: user.displayName ?? "Membre MSDN",
        rating,
        text: text.trim(),
        createdAt: Date.now(),
      });
      toast.success("Votre avis a été enregistré");
    } catch {
      toast.error("Votre achat doit être confirmé pour laisser un avis.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4 border-t border-border pt-6">
      <h2 className="text-lg font-bold">Avis après achat</h2>
      {reviews.length > 0 ? (
        reviews.map((r) => (
          <article key={r.uid} className="space-y-2 border-b border-border pb-3">
            <div className="flex justify-between gap-2">
              <p className="font-semibold">{r.name}</p>
              <span className="text-sm text-primary-glow">{r.rating}/5 · Achat vérifié</span>
            </div>
            <p className="text-sm text-muted-foreground">{r.text}</p>
          </article>
        ))
      ) : (
        <p className="text-sm text-muted-foreground">Aucun avis pour le moment.</p>
      )}
      {owned && (
        <form
          onSubmit={(event) => {
            void send(event);
          }}
          className="space-y-3"
        >
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <Button
                key={n}
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`${n} étoiles`}
                onClick={() => {
                  setRating(n);
                }}
              >
                <Star
                  className={n <= rating ? "fill-primary text-primary" : "text-muted-foreground"}
                />
              </Button>
            ))}
          </div>
          <Textarea
            aria-label="Votre avis"
            maxLength={1000}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
            }}
            required
          />
          <Button type="submit" disabled={busy}>
            Publier mon avis
          </Button>
        </form>
      )}
    </section>
  );
}
