import { z } from "zod";

import {
  firebaseAdmin,
  firebaseAdminConfigured,
  requireFirebaseUser,
  ShopError,
  webhookSignature,
} from "./firebase-admin.server";
import type { FirebaseCaller } from "./firebase-admin.server";
import { cartProviderSupport, storeAccepts } from "./payment-availability";
import type { PaymentAvailability, StoreMethods } from "./payment-availability";
import {
  amountForPurpose,
  evidenceIdentifies,
  evidenceIsFailed,
  evidenceMatches,
  PAYMENT_EXPIRY_MS,
  serverCart,
} from "./payment-logic";
import type { PaymentRecord } from "./payment-logic";
import {
  availableProviders,
  initiateProvider,
  komipayCardEnabled,
  verifyProvider,
} from "./payment-providers.server";
import type { InitiationResult } from "./payment-providers.server";
import {
  expirePayment,
  failPayment,
  insertOrders,
  settleVerifiedPayment,
  confirmationMessage,
} from "./payment-settlement";
import { promotionDiscount } from "./promotion-logic";
import type { Promotion } from "./promotion-logic";
import { isVip, normalizeProductType, splitBySeller, textOr } from "./shop-logic";
import type { CartItem, MsdnMember, Product } from "./shop-logic";
import type { PaymentResponse } from "./shop-payment-client";
import {
  decodeShopState,
  firstText,
  jsonValueSchema,
  marketplaceItemSchema,
  memberSchema,
  paymentRecordSchema,
  productTypeSchema,
  storeSchema,
  validEntries,
  validEntry,
} from "./shop-state";
import type { JsonObject, JsonValue, MarketplaceItem, ShopPaymentState, StoreRecord } from "./shop-state";
import { isNigerPhone, methodAllowed } from "./payment-means";
import { isGuestEbookCart } from "./guest-checkout";

const ROOT = "msdn/v3/shop";
const DELIVERY_ROOT = "msdn/v3/delivery";
const PUBLIC_ORIGIN = "https://ms-digital-shop.msdigitalnetwork.workers.dev";
const key = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
const checkoutSchema = z.object({
  purpose: z.enum(["shop_creation", "verified_badge", "cart"]),
  provider: z.enum(["komipay", "moneyfusion"]),
  komipayMethod: z.enum(["bank_card", "nita_transfert", "amana_transfert", "gateway"]).optional(),
  payerName: z.string().trim().max(120).optional(),
  guestEmail: z.string().trim().email().max(254).optional(),
  phone: z
    .string()
    .trim()
    .max(30)
    .regex(/^\+?[0-9 ()-]*$/u)
    .optional()
    .default(""),
  address: z.string().trim().max(500).optional(),
  deliveryCountry: z.string().trim().min(2).max(80).optional(),
  deliveryRegion: z.string().trim().max(100).optional(),
  deliveryCity: z.string().trim().min(2).max(80).optional(),
  deliveryZone: z.string().trim().min(2).max(120).optional(),
  deliveryMode: z.enum(["courier", "pickup"]).optional().default("courier"),
  deliveryQuoteId: key.optional(),
  affiliateCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,20}$/u).optional(),
  affiliateCapturedAt: z.number().int().positive().optional(),
  coupon: z.string().trim().max(30).optional(),
  items: z
    .array(z.object({ productId: key, quantity: z.number().int().min(1).max(99), serviceBrief: z.string().trim().max(1500).optional() }))
    .min(1)
    .max(30)
    .optional(),
  card: z
    .object({
      number: z.string().min(13).max(25),
      expiry: z.string().min(4).max(10),
      cvv: z.string().min(3).max(4),
    })
    .optional(),
  browserInfo: z
    .object({
      javaEnabled: z.boolean(),
      screenHeight: z.number(),
      screenWidth: z.number(),
      TZ: z.number(),
    })
    .optional(),
});
type CheckoutInput = z.infer<typeof checkoutSchema>;
const verifySchema = z.object({ paymentId: key });
const deliveryQuoteSchema = z.object({
  id: key,
  buyerUid: z.string().min(1),
  country: z.string().min(2).max(80),
  region: z.string().max(100).optional(),
  city: z.string().min(2).max(80),
  zone: z.string().min(2).max(120),
  fee: z.number().int().min(100).max(500000),
  currency: z.literal("XOF"),
  status: z.enum(["active", "attached"]),
  expiresAt: z.number(),
}).passthrough();
type DeliveryQuote = z.infer<typeof deliveryQuoteSchema>;

function filled(value: string | undefined): value is string {
  return value !== undefined && value !== "";
}

export async function paymentAvailability(
  storeIds: Array<string> = [],
): Promise<PaymentAvailability> {
  const configured = firebaseAdminConfigured();
  const all = configured ? availableProviders() : [];
  // Card payment was removed from MS CHOP (December 2026).
  const cardEnabled = false;
  if (!configured || storeIds.length === 0) {
    return { providers: all, all, stores: [], komipayCardEnabled: cardEnabled };
  }
  const admin = await firebaseAdmin();
  const ids = [...new Set(storeIds)];
  const stores: Array<StoreMethods> = await Promise.all(
    ids.map(async (storeId) => {
      const raw = await admin.read(`${ROOT}/stores/${storeId}`, jsonValueSchema);
      const store = validEntry(raw ?? undefined, storeSchema);
      return {
        storeId,
        name: textOr(store?.name, "Boutique MSDN"),
        methods: store?.paymentMethods ?? null,
      };
    }),
  );
  const providers = cartProviderSupport(all, stores).flatMap((x) =>
    x.available ? [x.provider] : [],
  );
  return { providers, all, stores, komipayCardEnabled: cardEnabled };
}

async function sendPurchaseEmail(uid: string, id: string, origin: string): Promise<void> {
  const admin = await firebaseAdmin();
  const path = `${ROOT}/payments/${uid}/${id}`;
  const payment = await admin.read(path, paymentRecordSchema);
  if (
    payment === null ||
    payment.status !== "paid" ||
    payment.emailSentAt !== undefined ||
    payment.email === ""
  ) {
    return;
  }
  const { loadPurchasedFiles, sendShopPurchaseMail } = await import("./shop-mail.server");
  const buyer = await admin.read(`msdn/v3/users/${uid}`, memberSchema);
  const files = await loadPurchasedFiles(
    payment.items.flatMap((x) => (x.type === "physique" ? [] : [x.productId])),
    textOr(buyer?.name, "Acheteur MSDN"),
    payment.email,
    payment.id,
  );
  const sent = await sendShopPurchaseMail({ to: payment.email, origin, files, payment });
  await admin.patch(
    path,
    sent.ok
      ? { emailSentAt: Date.now(), emailStatus: "sent" }
      : { emailStatus: "failed", emailError: textOr(sent.error, "Envoi impossible") },
  );
}

async function deliverPurchaseEmail(uid: string, id: string, origin: string): Promise<void> {
  try {
    await sendPurchaseEmail(uid, id, origin);
  } catch {
    // The purchase is settled either way: the receipt is sent again at the next verification.
  }
}

export async function verifyPayment(uid: string, id: string): Promise<PaymentResponse> {
  const admin = await firebaseAdmin();
  const path = `${ROOT}/payments/${uid}/${id}`;
  const payment = await admin.read(path, paymentRecordSchema);
  if (payment === null || payment.uid !== uid || payment.id !== id) {
    throw new ShopError("Paiement introuvable.", 404);
  }
  if (payment.status !== "paid" && payment.expiresAt <= Date.now()) {
    await admin.transaction(ROOT, decodeShopState, (state) =>
      expirePayment(state, uid, id, Date.now()),
    );
    return {
      paymentId: id,
      status: "failed",
      message: "Ce paiement a expiré après 30 minutes. Veuillez recommencer le paiement.",
    };
  }
  if (payment.status === "paid") {
    try {
      const { issuePaidTickets } = await import("./shop-tickets.server");
      await issuePaidTickets(uid, id);
    } catch {
      // The payment remains paid; the next status check retries idempotent ticket issuance.
    }
    await deliverPurchaseEmail(uid, id, PUBLIC_ORIGIN);
    return { paymentId: id, status: "paid", message: "Paiement déjà confirmé. Vos billets éventuels sont disponibles dans Mes achats." };
  }
  if (payment.lastCheckedAt !== undefined && Date.now() - payment.lastCheckedAt < 5000) {
    return {
      paymentId: id,
      status: "pending",
      expiresAt: payment.expiresAt,
      message: "La vérification précédente vient de se terminer. Réessayez dans quelques secondes.",
    };
  }
  await admin.patch(path, { lastCheckedAt: Date.now() });
  const evidence = await verifyProvider(payment);
  if (evidence === null || !evidenceIdentifies(payment, evidence)) {
    return {
      paymentId: id,
      status: "pending",
      expiresAt: payment.expiresAt,
      message:
        "Le fournisseur n’a pas encore fourni une preuve complète de paiement. Ne payez pas une seconde fois : relancez la vérification ou contactez l’assistance.",
    };
  }
  if (evidenceIsFailed(evidence)) {
    const now = Date.now();
    const providerName = payment.provider === "moneyfusion" ? "MoneyFusion" : "KomiPay";
    await admin.transaction(ROOT, decodeShopState, (state) =>
      failPayment(
        state,
        uid,
        id,
        now,
        `${providerName} confirme que le paiement n’a pas été effectué.`,
      ),
    );
    return {
      paymentId: id,
      status: "failed",
      message: `${providerName} confirme l’échec du paiement. Aucun accès ni produit n’a été délivré.`,
    };
  }
  if (!evidenceMatches(payment, evidence)) {
    return {
      paymentId: id,
      status: "pending",
      expiresAt: payment.expiresAt,
      message:
        "Le fournisseur n’a pas encore confirmé un paiement réussi. Ne payez pas une seconde fois : relancez la vérification ou contactez l’assistance.",
    };
  }
  const now = Date.now();
  await admin.transaction(ROOT, decodeShopState, (state) =>
    settleVerifiedPayment(state, uid, id, now, evidence.transaction ?? evidence.token),
  );
  try {
    const { issuePaidTickets } = await import("./shop-tickets.server");
    await issuePaidTickets(uid, id);
  } catch {
    // Ticket issuance is idempotent and retried on the next payment-status request.
  }
  // Payment notifications belong to MS CHOP only; other apps have their own streams.
  try {
    const recipients = new Set<string>([uid, ...payment.items.map((item) => item.sellerUid)]);
    if (payment.affiliateUid) recipients.add(payment.affiliateUid);
    const writes = [...recipients].filter((recipient) => /^[A-Za-z0-9_-]{1,128}$/u.test(recipient)).map(async (recipient) => {
      const isBuyer = recipient === uid;
      const isAffiliate = recipient === payment.affiliateUid && recipient !== uid;
      const title = isBuyer ? "Paiement confirmé" : isAffiliate ? "Commande attribuée à votre lien" : "Nouvelle vente confirmée";
      const message = isBuyer
        ? confirmationMessage(payment.purpose)
        : isAffiliate
          ? "Une commande associée à votre lien a été confirmée. Consultez votre espace affiliation pour suivre la commission et son statut."
          : "Une commande a été payée. Consultez vos commandes pour préparer la suite.";
      const noticeId = `shop-payment-${id}-${isBuyer ? "buyer" : isAffiliate ? "affiliate" : "seller"}`;
      await admin.patch(`${ROOT}/notifications/${recipient}/${noticeId}`, {
        title, message, read: false, createdAt: now, source: "shop", url: "/shop/?vue=notifications",
      });
      if (!isBuyer) {
        await admin.patch(`msdn/v3/notificationEmailQueue/${recipient}/${noticeId}`, {
          app: "MS CHOP", title, message, url: "/shop/?vue=notifications",
          eventId: noticeId, status: "pending", attempts: 0, nextAttemptAt: now, createdAt: now,
        }).catch(() => {});
      }
    });
    await Promise.allSettled(writes);
  } catch {
    // A notification outage must never reverse an already verified payment.
  }
  await deliverPurchaseEmail(uid, id, PUBLIC_ORIGIN);
  return {
    paymentId: id,
    status: "paid",
    message:
      "Paiement confirmé. Un reçu et le lien de téléchargement seront envoyés à l’adresse e-mail indiquée.",
  };
}

function marketplaceLive(item: MarketplaceItem): boolean {
  return item.status !== "draft" && item.status !== "removed" && item.active !== false;
}

function marketplaceProduct(id: string, raw: MarketplaceItem, now: number): Product {
  const category = firstText(raw.category);
  const productType = normalizeProductType(firstText(raw.type, raw.productType), category, firstText(raw.title, raw.name), firstText(raw.description));
  const promoPrice = z.number().safeParse(raw.promoPrice);
  const image = z.string().safeParse(raw.image);
  const storeId = z.string().safeParse(raw.storeId);
  const createdAt = Number(firstText(raw.createdAt));
  const updatedAt = Number(firstText(raw.updatedAt));
  const product: Product = {
    id,
    sellerUid: firstText(raw.sellerUid, raw.ownerUid),
    storeName: textOr(firstText(raw.storeName, raw.sellerName), "Boutique MSDN"),
    title: textOr(firstText(raw.title, raw.name), "Produit"),
    description: firstText(raw.description),
    type: productType,
    category: textOr(firstText(raw.category), "Produit numérique"),
    price: Number(firstText(raw.price)),
    promoPrice: promoPrice.success ? promoPrice.data : null,
    image: image.success ? image.data : "",
    destinations: { shop: true, marketplace: true, ebooks: productType === "ebook" },
    active: true,
    createdAt: createdAt === 0 ? now : createdAt,
    updatedAt: updatedAt === 0 ? now : updatedAt,
  };
  if (storeId.success) {
    product.storeId = storeId.data;
  }
  if (raw.affiliateEnabled === true && typeof raw.affiliateRate === "number") {
    product.affiliateEnabled = true;
    product.affiliateRate = raw.affiliateRate;
  }
  return product;
}

// The shop's own products, completed by the live listings of the shared MSDN marketplace.
function buildCatalog(state: ShopPaymentState, now: number): Record<string, Product> {
  // Reclassifie aussi les anciens enregistrements canoniques avant de calculer livraison et commande.
  const catalog: Record<string, Product> = {};
  for (const [id, product] of Object.entries(state.products ?? {})) {
    catalog[id] = {
      ...product,
      type: normalizeProductType(product.type, product.category, product.title, product.description),
    };
  }
  for (const [id, raw] of Object.entries(state.publicMarketplace ?? {})) {
    if (catalog[id] === undefined && marketplaceLive(raw)) {
      catalog[id] = marketplaceProduct(id, raw, now);
    }
  }
  return catalog;
}

function ownsStore(stores: Record<string, StoreRecord>, uid: string): boolean {
  return Object.values(stores).some((store) => store.ownerUid === uid);
}

// The store selling the item: a shop store, or a seller present only in the MSDN marketplace.
function storeFor(state: ShopPaymentState, item: CartItem): StoreRecord | undefined {
  const storeId = item.storeId ?? item.sellerUid;
  const store = state.stores?.[storeId];
  if (store !== undefined) {
    return store;
  }
  const listed = Object.values(state.publicMarketplace ?? {}).some((x) => {
    const listedStore = firstText(x.storeId);
    return (
      firstText(x.sellerUid, x.ownerUid) === item.sellerUid &&
      (listedStore === "" || listedStore === storeId) &&
      marketplaceLive(x)
    );
  });
  return listed ? { ownerUid: item.sellerUid, status: "published" } : undefined;
}

interface Checkout {
  user: FirebaseCaller;
  member: MsdnMember | null;
  input: CheckoutInput;
  id: string;
  now: number;
  deliveryQuote?: DeliveryQuote;
  affiliateUid?: string;
}

function reserveItems(state: ShopPaymentState, items: Array<CartItem>, checkout: Checkout): void {
  const { input, id, now } = checkout;
  state.inventory ??= {};
  for (const item of items) {
    const store = storeFor(state, item);
    if (store?.status !== "published") {
      throw new ShopError("Cette boutique n’est pas disponible.");
    }
    if (!storeAccepts(store.paymentMethods, input.provider)) {
      throw new ShopError(
        "Ce moyen de paiement n’est pas proposé par toutes les boutiques du panier.",
      );
    }
    if (item.type === "physique") {
      const reservations = (state.inventory[item.productId] ??= {});
      const reserved = Object.values(reservations).reduce(
        (sum, r) => (r.expiresAt > now ? sum + r.quantity : sum),
        0,
      );
      const stock = state.products?.[item.productId]?.stock;
      if (stock !== undefined && stock !== null && stock - reserved < item.quantity) {
        throw new ShopError("Stock temporairement réservé par une autre commande.", 409);
      }
      reservations[id] = { quantity: item.quantity, expiresAt: now + PAYMENT_EXPIRY_MS };
    }
  }
}

interface AppliedPromotion {
  promo: Promotion | undefined;
  discount: number;
}

function applyCoupon(
  state: ShopPaymentState,
  items: Array<CartItem>,
  checkout: Checkout,
): AppliedPromotion {
  const { input, now } = checkout;
  const code = (input.coupon ?? "").toUpperCase();
  if (code === "") {
    return { promo: undefined, discount: 0 };
  }
  const promo =
    input.purpose === "cart"
      ? Object.values(state.promotions ?? {})
          .flatMap((promotions) => Object.values(promotions))
          .find((p) => p.code === code && items.some((i) => i.sellerUid === p.sellerUid))
      : undefined;
  let used = 0;
  if (promo !== undefined) {
    const reserved = Object.values(
      state.promotionReservations?.[promo.sellerUid]?.[promo.id] ?? {},
    ).filter((expires) => expires > now).length;
    used = (state.promotionUses?.[promo.sellerUid]?.[promo.id] ?? 0) + reserved;
  }
  const discount = promotionDiscount(promo, items, now, used);
  if (discount === 0) {
    throw new ShopError("Code promotionnel non valide, expiré ou non applicable au panier.");
  }
  return { promo, discount };
}

// Runs inside the shop transaction: returns the payment still pending for this buyer, or records a new one.
function recordPayment(state: ShopPaymentState, checkout: Checkout): PaymentRecord {
  const { user, member, input, id, now } = checkout;
  const lock = state.checkoutLocks?.[user.uid];
  const previous = lock === undefined ? undefined : state.payments?.[user.uid]?.[lock.paymentId];
  if (previous !== undefined && previous.status !== "paid") {
    if (previous.expiresAt > now) {
      if (previous.purpose !== input.purpose) {
        throw new ShopError(
          "Un paiement est déjà en attente. Vérifiez-le dans Mes achats avant de payer à nouveau.",
          409,
        );
      }
      return previous;
    }
    expirePayment(state, user.uid, previous.id, now);
  }
  const freeVipShop =
    input.purpose === "shop_creation" && isVip(member) && !ownsStore(state.stores ?? {}, user.uid);
  const items =
    input.purpose === "cart" ? serverCart(input.items ?? [], buildCatalog(state, now)) : [];
  if (input.purpose === "cart" && items.length === 0) {
    throw new ShopError("Votre panier est vide.");
  }
  if (user.isAnonymous && (input.purpose !== "cart" || !isGuestEbookCart(items))) {
    throw new ShopError("Le paiement sans compte est réservé aux e-books. Connectez-vous pour les autres achats.", 403);
  }
  if (user.isAnonymous && !input.guestEmail) {
    throw new ShopError("Une adresse e-mail est nécessaire pour recevoir votre e-book.", 400);
  }
  const needsCourier = items.some((i) => i.type === "physique") && input.deliveryMode === "courier";
  if (needsCourier) {
    if (!(input.address ?? "").trim()) throw new ShopError("Une adresse de livraison est requise.");
    if (!(input.deliveryCountry ?? "").trim() || !(input.deliveryCity ?? "").trim() || !(input.deliveryZone ?? "").trim()) {
      throw new ShopError("Indiquez le pays, la ville et le quartier pour que MSDN trouve automatiquement un livreur.");
    }
    const quote = checkout.deliveryQuote;
    if (!quote || !input.deliveryQuoteId || quote.id !== input.deliveryQuoteId || quote.buyerUid !== user.uid || quote.status !== "active" || quote.expiresAt <= now) {
      throw new ShopError("Calcule à nouveau le tarif du livreur avant de payer. Le devis est absent ou expiré.", 409);
    }
    const same = (a: string, b: string) => a.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").trim().toLowerCase().replace(/\s+/gu, " ") === b.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").trim().toLowerCase().replace(/\s+/gu, " ");
    if (!same(quote.country, input.deliveryCountry || "") || !same(quote.region || "", input.deliveryRegion || "") || !same(quote.city, input.deliveryCity || "") || !same(quote.zone, input.deliveryZone || "")) {
      throw new ShopError("Le devis ne correspond plus à votre pays, votre ville ou votre quartier. Recalculez le tarif.", 409);
    }
  } else if (input.deliveryQuoteId) {
    throw new ShopError("Un devis de livreur ne peut être utilisé que pour une commande physique en livraison.");
  }
  reserveItems(state, items, checkout);
  const { promo, discount } = applyCoupon(state, items, checkout);
  const affiliateAllocations: NonNullable<PaymentRecord["affiliateAllocations"]> = {};
  if (checkout.affiliateUid && checkout.affiliateUid !== user.uid && input.purpose === "cart") {
    for (const [sellerUid, sellerItems] of Object.entries(splitBySeller(items))) {
      const sellerGross = sellerItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
      const sellerDiscount = promo?.sellerUid === sellerUid ? discount : 0;
      let amount = 0;
      let subtotal = 0;
      const titles: Array<string> = [];
      for (const item of sellerItems) {
        const product = state.products?.[item.productId] ?? (state.publicMarketplace?.[item.productId] as Product | undefined);
        const rate = product?.affiliateEnabled === true && Number.isFinite(product.affiliateRate) && (product.affiliateRate ?? 0) >= 1 && (product.affiliateRate ?? 0) <= 50 ? Math.floor(product.affiliateRate ?? 0) : 0;
        if (rate === 0) continue;
        const gross = item.unitPrice * item.quantity;
        const allocatedDiscount = sellerGross > 0 ? Math.floor((sellerDiscount * gross) / sellerGross) : 0;
        const net = Math.max(0, gross - allocatedDiscount);
        const commission = Math.floor((net * rate) / 100);
        if (commission <= 0) continue;
        amount += commission;
        subtotal += net;
        titles.push(item.title);
      }
      if (amount > 0) {
        affiliateAllocations[sellerUid] = {
          amount,
          subtotal,
          rate: Math.min(50, Math.max(1, Math.round((amount / subtotal) * 1000) / 10)),
          productTitles: [...new Set(titles)].slice(0, 20),
        };
      }
    }
  }
  const pickupPhysical = input.purpose === "cart" && items.some((item) => item.type === "physique") && input.deliveryMode === "pickup";
  const itemSubtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const baseAmount = input.purpose === "cart" && pickupPhysical ? itemSubtotal : amountForPurpose(input.purpose, items);
  const amount = (freeVipShop ? 0 : baseAmount) - discount;
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 100_000_000) {
    throw new ShopError("Montant de paiement invalide.");
  }
  const result: PaymentRecord = {
    id,
    uid: user.uid,
    purpose: input.purpose,
    provider: input.provider,
    amount,
    currency: "XOF",
    status: "pending",
    items,
    phone: input.phone ?? "",
    address: input.address ?? "",
    ...(input.deliveryCountry ? { deliveryCountry: input.deliveryCountry } : {}),
    ...(input.deliveryRegion ? { deliveryRegion: input.deliveryRegion } : {}),
    ...(input.deliveryCity ? { deliveryCity: input.deliveryCity } : {}),
    ...(input.deliveryZone ? { deliveryZone: input.deliveryZone } : {}),
    ...(items.some((item) => item.type === "physique") ? { deliveryMode: input.deliveryMode ?? "courier" } : {}),
    ...(needsCourier && checkout.deliveryQuote ? { deliveryQuoteId: checkout.deliveryQuote.id, courierFee: checkout.deliveryQuote.fee } : {}),
    email: user.isAnonymous ? (input.guestEmail ?? "").trim().toLowerCase() : user.email,
    ...(checkout.affiliateUid && Object.keys(affiliateAllocations).length > 0 ? { affiliateUid: checkout.affiliateUid, ...(input.affiliateCode ? { affiliateCode: input.affiliateCode } : {}), affiliateAllocations } : {}),
    createdAt: now,
    expiresAt: now + PAYMENT_EXPIRY_MS,
  };
  // Card payment is removed, and MyNITA / AmanaTa only work with a Niger number: enforced here,
  // whatever the screen sent.
  if (!methodAllowed(input.komipayMethod) || input.card !== undefined) {
    throw new ShopError("Le paiement par carte bancaire n’est plus proposé. Choisissez Mobile Money, MyNITA ou AmanaTa.");
  }
  if (
    (input.komipayMethod === "nita_transfert" || input.komipayMethod === "amana_transfert") &&
    !isNigerPhone(input.phone)
  ) {
    throw new ShopError("MyNITA et AmanaTa fonctionnent uniquement avec un numéro du Niger (+227).");
  }
  if (input.komipayMethod !== undefined) {
    result.komipayMethod = input.komipayMethod;
  }
  if (filled(input.payerName)) {
    result.payerName = input.payerName;
  }
  if (promo !== undefined && discount > 0) {
    result.discount = discount;
    result.promotionId = promo.id;
    result.promotionSellerUid = promo.sellerUid;
    state.promotionReservations ??= {};
    const sellerReservations = (state.promotionReservations[promo.sellerUid] ??= {});
    const reservations = (sellerReservations[promo.id] ??= {});
    reservations[id] = result.expiresAt;
  }
  state.payments ??= {};
  const payments = (state.payments[user.uid] ??= {});
  payments[id] = result;
  state.checkoutLocks ??= {};
  state.checkoutLocks[user.uid] = { paymentId: id, expiresAt: result.expiresAt };
  insertOrders(state, result);
  if (amount === 0) {
    settleVerifiedPayment(state, user.uid, id, now, "free_server_price");
  }
  return result;
}

type ProviderDetails = Pick<
  InitiationResult,
  | "redirectUrl"
  | "redirectPortalAuth"
  | "providerReference"
  | "codeAchat"
  | "cardBrand"
  | "protocol3ds"
  | "montantTotal"
  | "commissionTotale"
  | "providerMessage"
>;

// The pending answer sent to the buyer, with the provider details needed to finish paying.
function pendingResponse(payment: PaymentRecord, details: ProviderDetails): PaymentResponse {
  const response: PaymentResponse = {
    paymentId: payment.id,
    status: "pending",
    expiresAt: payment.expiresAt,
  };
  if (filled(details.redirectUrl)) {
    response.redirectUrl = details.redirectUrl;
  }
  if (filled(details.redirectPortalAuth)) {
    response.redirectPortalAuth = details.redirectPortalAuth;
  }
  if (filled(details.providerReference)) {
    response.providerReference = details.providerReference;
  }
  if (filled(details.codeAchat)) {
    response.codeAchat = details.codeAchat;
  }
  if (filled(details.cardBrand)) {
    response.cardBrand = details.cardBrand;
  }
  if (details.protocol3ds !== undefined && details.protocol3ds !== 0) {
    response.protocol3ds = details.protocol3ds;
  }
  if (details.montantTotal !== undefined && details.montantTotal !== 0) {
    response.montantTotal = details.montantTotal;
  }
  if (details.commissionTotale !== undefined && details.commissionTotale !== 0) {
    response.commissionTotale = details.commissionTotale;
  }
  if (filled(details.providerMessage)) {
    response.message = details.providerMessage;
  }
  return response;
}

async function startProvider(
  payment: PaymentRecord,
  checkout: Checkout,
  origin: string,
): Promise<PaymentResponse> {
  const { user, input, id } = checkout;
  const admin = await firebaseAdmin();
  const path = `${ROOT}/payments/${user.uid}/${id}`;
  try {
    const provider = await initiateProvider(
      payment,
      origin,
      await webhookSignature(user.uid, id),
      input.card,
      input.browserInfo,
    );
    const { immediateSuccess, ...toStore } = provider;
    await admin.patch(path, toStore);
    // An initiation answer is never a payment proof, even when it says "success":
    // the status is confirmed by a separate check with the provider.
    if (immediateSuccess === true && filled(provider.providerReference)) {
      const checked = await verifyPayment(user.uid, id);
      if (checked.status === "paid") {
        return { ...checked, providerReference: provider.providerReference };
      }
    }
    return { ...pendingResponse(payment, provider), referenceExterne: id };
  } catch (error) {
    await admin.patch(path, { status: "initiation_unknown" });
    if (error instanceof ShopError) {
      throw error;
    }
    throw new ShopError(
      "Le fournisseur n’a pas répondu. La demande est conservée ; ne payez pas une seconde fois et consultez Mes achats.",
      502,
    );
  }
}

export async function handlePayment(request: Request): Promise<PaymentResponse> {
  const user = await requireFirebaseUser(request, { allowAnonymous: true });
  const raw = await request.text();
  if (raw.length > 20_000) {
    throw new ShopError("Demande trop volumineuse.", 413);
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new ShopError("Demande invalide.");
  }
  const verify = verifySchema.safeParse(body);
  if (verify.success) {
    return verifyPayment(user.uid, verify.data.paymentId);
  }
  const parsed = checkoutSchema.safeParse(body);
  if (!parsed.success) {
    throw new ShopError("Informations de paiement invalides.");
  }
  const input = parsed.data;
  if (user.isAnonymous) {
    if (input.purpose !== "cart" || !input.guestEmail) {
      throw new ShopError("Le paiement invité est réservé aux e-books et nécessite une adresse e-mail.", 403);
    }
  } else if (!user.emailVerified) {
    throw new ShopError("Vérifiez votre adresse e-mail avant de payer depuis Mon compte.", 403);
  }
  const admin = await firebaseAdmin();
  const member = await admin.read(`msdn/v3/users/${user.uid}`, memberSchema);
  if (member?.banned === true) {
    throw new ShopError("Compte bloqué. Contactez l’assistance.", 403);
  }
  // Older Member listings lived only at msdn/v3/publicMarketplace. Hydrate the Shop-side
  // transactional catalogue from that trusted server-published source before checkout.
  if (input.purpose === "cart" && input.items?.length) {
    const ids = [...new Set(input.items.map((item) => item.productId))];
    const sources = await Promise.all(ids.map(async (id) => Promise.all([
      admin.read(`${ROOT}/products/${id}`, z.unknown()),
      admin.read(`msdn/v3/publicMarketplace/${id}`, marketplaceItemSchema),
    ])));
    const sync: JsonObject = {};
    sources.forEach(([shopProduct, listing], index) => {
      // A canonical Shop product always wins. Only older Members listings need a mirror.
      if (shopProduct !== null || listing === null) return;
      const sellerUid = firstText(listing.sellerUid, listing.ownerUid);
      const title = firstText(listing.title, listing.name).trim();
      const price = Number(firstText(listing.price));
      if (!sellerUid || !title || !Number.isSafeInteger(price) || price < 0 || listing.active === false || ["removed", "paused", "draft", "blocked"].includes(firstText(listing.status).toLowerCase())) {
        return;
      }
      const safeRecord = JSON.parse(JSON.stringify(listing)) as JsonValue;
      if (safeRecord !== null && typeof safeRecord === "object" && !Array.isArray(safeRecord)) {
        sync[ids[index]!] = safeRecord as JsonObject;
      }
    });
    if (Object.keys(sync).length > 0) await admin.patch(`${ROOT}/publicMarketplace`, sync);
  }
  let firstVipShop = false;
  if (input.purpose === "shop_creation" && isVip(member)) {
    const stores = await admin.read(`${ROOT}/stores`, jsonValueSchema);
    firstVipShop = !ownsStore(validEntries(stores, storeSchema), user.uid);
  }
  let freeGuestEbookCart = false;
  if (user.isAnonymous && input.purpose === "cart" && input.items !== undefined && !input.coupon) {
    const rawShop = await admin.read(ROOT, jsonValueSchema);
    const currentState = decodeShopState(rawShop ?? {}).state;
    try {
      const authoritativeItems = serverCart(input.items, buildCatalog(currentState, Date.now()));
      freeGuestEbookCart = isGuestEbookCart(authoritativeItems) && authoritativeItems.every((item) => item.unitPrice === 0);
    } catch {
      freeGuestEbookCart = false;
    }
  }
  if (!freeGuestEbookCart && !/^\+?[0-9 ()-]{8,30}$/u.test(input.phone)) {
    throw new ShopError("Saisissez un numéro de téléphone valide pour le paiement.", 400);
  }
  if (!firstVipShop && !freeGuestEbookCart && !(await paymentAvailability()).providers.includes(input.provider)) {
    throw new ShopError(
      "Ce moyen de paiement n’est pas activé. Aucun prélèvement n’a été lancé.",
      503,
    );
  }
  let deliveryQuote: DeliveryQuote | undefined;
  if (input.deliveryQuoteId) {
    const rawQuote = await admin.read(`${DELIVERY_ROOT}/quotes/${input.deliveryQuoteId}`, jsonValueSchema);
    const parsedQuote = deliveryQuoteSchema.safeParse(rawQuote);
    if (!parsedQuote.success || parsedQuote.data.id !== input.deliveryQuoteId || parsedQuote.data.buyerUid !== user.uid || parsedQuote.data.status !== "active" || parsedQuote.data.expiresAt <= Date.now()) {
      throw new ShopError("Le tarif du livreur a expiré ou n’est plus disponible. Recalcule le tarif avant de payer.", 409);
    }
    deliveryQuote = parsedQuote.data;
  }
  let affiliateUid: string | undefined;
  if (input.affiliateCode && input.purpose === "cart") {
    const capturedAt = input.affiliateCapturedAt ?? 0;
    const attributionAge = Date.now() - capturedAt;
    if (!Number.isSafeInteger(capturedAt) || capturedAt <= 0 || attributionAge < 0 || attributionAge > 30 * 86_400_000) {
      // An expired or legacy attribution never blocks checkout; it simply earns no commission.
      input.affiliateCode = undefined;
    }
  }
  if (input.affiliateCode && input.purpose === "cart") {
    // Referral tracking is optional: an invalid, expired, banned or self-referral never blocks a real purchase.
    try {
      const referral = await admin.read(`msdn/v3/shop/affiliateCodes/${input.affiliateCode}`, z.object({ uid: z.string().min(1) }));
      if (referral !== null && referral.uid !== user.uid) {
        const affiliateMember = await admin.read(`msdn/v3/users/${referral.uid}`, memberSchema);
        if (affiliateMember?.banned !== true) affiliateUid = referral.uid;
      }
    } catch {
      affiliateUid = undefined;
    }
  }
  const checkout: Checkout = { user, member, input, id: crypto.randomUUID(), now: Date.now(), ...(deliveryQuote ? { deliveryQuote } : {}), ...(affiliateUid ? { affiliateUid } : {}) };
  const { origin } = new URL(request.url);
  const payment = await admin.transaction(ROOT, decodeShopState, (state) =>
    recordPayment(state, checkout),
  );
  if (payment.id === checkout.id && payment.deliveryQuoteId) {
    await admin.patch(`${DELIVERY_ROOT}/quotes/${payment.deliveryQuoteId}`, { status: "attached", paymentId: payment.id, attachedAt: checkout.now }).catch(() => undefined);
  }
  if (payment.status === "paid") {
    await deliverPurchaseEmail(user.uid, payment.id, origin);
    return {
      paymentId: payment.id,
      status: "paid",
      message: "Votre commande gratuite est confirmée.",
    };
  }
  if (
    filled(payment.redirectPortalAuth) ||
    filled(payment.redirectUrl) ||
    filled(payment.codeAchat)
  ) {
    return pendingResponse(payment, payment);
  }
  if (payment.id !== checkout.id) {
    throw new ShopError(
      "Votre demande est déjà en attente. Ne payez pas une seconde fois : vérifiez-la dans Mes achats.",
      409,
    );
  }
  return startProvider(payment, checkout, origin);
}
