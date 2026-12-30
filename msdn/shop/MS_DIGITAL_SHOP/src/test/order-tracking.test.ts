import { describe, expect, it } from "vitest";
import {
  areDigitalFilesDownloaded,
  bestProducts,
  canOpenClaim,
  canUseClaimReason,
  canSetSellerStep,
  trackingTimeline,
} from "@/lib/order-tracking";
import { isReleased } from "@/lib/escrow-logic";

const DAY = 86_400_000;
const physical = { status: "paid", createdAt: 0, paidAt: 0, items: [{ type: "physique" }] };

describe("suivi de livraison", () => {
  it("une commande numérique n'a que paiement puis réception", () => {
    const steps = trackingTimeline({ status: "paid", createdAt: 5, items: [{ type: "ebook" }] });
    expect(steps.map((s) => s.step)).toEqual(["paid", "delivered"]);
    expect(steps.map((s) => s.done)).toEqual([true, false]);
  });
  it("une réclamation ouverte est clairement visible dans le suivi", () => {
    const steps = trackingTimeline({
      status: "delivered",
      createdAt: 1,
      buyerConfirmedAt: 2,
      items: [{ productId: "ebook-1", type: "ebook" }],
      claim: { status: "open", reason: "Commande non reçue" },
    });
    expect(steps[1]?.label).toBe("Réception contestée");
    expect(steps[1]?.done).toBe(true);
  });
  it("un problème d’accès reste une réclamation sans annoncer une non-réception", () => {
    const steps = trackingTimeline({
      status: "delivered",
      createdAt: 1,
      buyerConfirmedAt: 2,
      items: [{ productId: "ebook-1", type: "ebook" }],
      claim: { status: "open", reason: "Fichier ou accès indisponible" },
    });
    expect(steps[1]?.label).toBe("Réclamation en cours");
  });
  it("un colis expédié valide la préparation et attend la suite", () => {
    const steps = trackingTimeline({ ...physical, shipping: { shippedAt: 10 } });
    expect(steps.map((s) => [s.step, s.done])).toEqual([
      ["paid", true],
      ["preparing", true],
      ["shipped", true],
      ["in_transit", false],
      ["out_for_delivery", false],
      ["delivered", false],
    ]);
  });
  it("le vendeur prépare avant l'expédition, le transport vient après", () => {
    expect(canSetSellerStep(physical, "preparing")).toBe(true);
    expect(canSetSellerStep(physical, "in_transit")).toBe(false);
    const shipped = { ...physical, shipping: { shippedAt: 10 } };
    expect(canSetSellerStep(shipped, "preparing")).toBe(false);
    expect(canSetSellerStep(shipped, "in_transit")).toBe(true);
    expect(
      canSetSellerStep({ ...shipped, tracking: { in_transit: { at: 11 } } }, "in_transit"),
    ).toBe(false);
  });
});

describe("réclamations", () => {
  it("une seule réclamation, sur commande payée, dans les 14 jours", () => {
    expect(canOpenClaim(physical, 14 * DAY)).toBe(true);
    expect(canOpenClaim(physical, 14 * DAY + 1)).toBe(false);
    expect(canOpenClaim({ ...physical, status: "pending_payment" }, DAY)).toBe(false);
    expect(canOpenClaim({ ...physical, claim: { status: "resolved" } }, DAY)).toBe(false);
  });
  it("interdit le motif non reçu après réception confirmée, mais permet de signaler un fichier inaccessible", () => {
    const delivered = { ...physical, status: "delivered", buyerConfirmedAt: DAY };
    expect(canUseClaimReason(delivered, "Commande non reçue")).toBe(false);
    expect(canUseClaimReason(delivered, "Fichier ou accès indisponible")).toBe(true);
    expect(canUseClaimReason(physical, "Commande non reçue")).toBe(true);
  });
  it("une réclamation ouverte bloque le paiement du vendeur", () => {
    const order = { ...physical, total: 1000, buyerConfirmedAt: DAY };
    expect(isReleased(order, 30 * DAY)).toBe(true);
    expect(isReleased({ ...order, claim: { status: "open" } }, 30 * DAY)).toBe(false);
    expect(isReleased({ ...order, claim: { status: "rejected" } }, 30 * DAY)).toBe(true);
  });
});

describe("meilleurs produits de la page de présentation", () => {
  const base = { price: 1000, active: true, destinations: { shop: true } };
  const products = [
    { ...base, id: "recent", sellerUid: "a", createdAt: 50 },
    { ...base, id: "photo", sellerUid: "a", createdAt: 10, image: "x.jpg" },
    { ...base, id: "verified", sellerUid: "v", createdAt: 5, image: "y.jpg" },
    { ...base, id: "promo", sellerUid: "a", createdAt: 20, promoPrice: 500 },
    { ...base, id: "old", sellerUid: "a", createdAt: 1 },
    { ...base, id: "blocked", sellerUid: "v", createdAt: 99, moderationStatus: "blocked" },
    { ...base, id: "inactive", sellerUid: "v", createdAt: 99, active: false },
  ];
  it("n'affiche que 4 produits, les mieux classés d'abord", () => {
    expect(bestProducts(products, new Set(["v"])).map((p) => p.id)).toEqual([
      "verified",
      "photo",
      "promo",
      "recent",
    ]);
  });
});


describe("récupération des fichiers numériques dans les commandes", () => {
  it("n’autorise pas la réception d’un panier mixte tant que tous les fichiers ne sont pas téléchargés", () => {
    const mixed = {
      status: "paid",
      createdAt: 1,
      items: [
        { productId: "ebook-1", type: "ebook" },
        { productId: "file-2", type: "fichier" },
        { productId: "shirt-3", type: "physique" },
      ],
    };
    expect(areDigitalFilesDownloaded(mixed)).toBe(false);
    expect(areDigitalFilesDownloaded({ ...mixed, downloads: { "ebook-1": 10 } })).toBe(false);
    expect(areDigitalFilesDownloaded({ ...mixed, downloads: { "ebook-1": 10, "file-2": 11 } })).toBe(true);
  });
  it("ne bloque pas une commande qui ne contient que des articles physiques", () => {
    expect(areDigitalFilesDownloaded({ status: "paid", createdAt: 1, items: [{ productId: "shirt-3", type: "physique" }] })).toBe(true);
  });
});
