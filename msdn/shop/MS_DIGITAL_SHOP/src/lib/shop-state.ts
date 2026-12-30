// Shapes of the records kept under msdn/v3/shop, parsed where the server reads them.
// Every object schema is loose: fields this app does not know are carried through
// untouched, so writing a record back never drops data another MSDN app stored.
import { z } from "zod";

import type { EscrowOrder } from "./escrow-logic";
import type { PaymentRecord } from "./payment-logic";
import type { Promotion } from "./promotion-logic";
import type { CartItem, MsdnMember, Product, ShopEntitlements, VerifiedBadge } from "./shop-logic";

export type JsonValue = string | number | boolean | null | Array<JsonValue> | JsonObject;
/** A JSON object as sent to Firebase: a field left undefined is not written. */
export interface JsonObject {
  [key: string]: JsonValue | undefined;
}

/** `JSON.parse` output is JSON by construction; each record is validated where it is used. */
export const jsonValueSchema = z.custom<JsonValue>();
const jsonRecordSchema = z.record(z.string(), jsonValueSchema);

export const productTypeSchema = z.enum(["ebook", "fichier", "formation", "service", "physique"]);
const scalarSchema = z.union([z.string(), z.number()]);
export type Scalar = z.infer<typeof scalarSchema>;

// The first value that is neither empty nor zero, as text.
export function firstText(...values: Array<Scalar | undefined>): string {
  const found = values.find((value) => value !== undefined && value !== "" && value !== 0);
  return found === undefined ? "" : String(found);
}

export const cartItemSchema: z.ZodType<CartItem> = z.looseObject({
  productId: z.string(),
  sellerUid: z.string(),
  storeId: z.string().exactOptional(),
  title: z.string(),
  unitPrice: z.number(),
  quantity: z.number(),
  type: productTypeSchema,
  image: z.string().exactOptional(),
  shippingFee: z.number().exactOptional(),
  ticketingEnabled: z.boolean().exactOptional(),
  eventDate: z.string().max(80).exactOptional(),
  eventLocation: z.string().max(240).exactOptional(),
  serviceBrief: z.string().max(1500).exactOptional(),
});

export const productSchema: z.ZodType<Product> = z.looseObject({
  id: z.string(),
  sellerUid: z.string(),
  storeId: z.string().exactOptional(),
  storeName: z.string(),
  title: z.string(),
  description: z.string(),
  type: productTypeSchema,
  category: z.string(),
  price: z.number(),
  promoPrice: z.number().nullable().exactOptional(),
  affiliateEnabled: z.boolean().exactOptional(),
  affiliateRate: z.number().min(0).max(50).exactOptional(),
  stock: z.number().nullable().exactOptional(),
  soldCount: z.number().exactOptional(),
  shippingFee: z.number().nullable().exactOptional(),
  image: z.string().exactOptional(),
  destinations: z.looseObject({
    shop: z.boolean(),
    marketplace: z.boolean(),
    ebooks: z.boolean(),
  }),
  active: z.boolean(),
  createdAt: z.number(),
  updatedAt: z.number(),
  moderationStatus: z.string().exactOptional(),
  syncErrors: z.string().exactOptional(),
  ticketingEnabled: z.boolean().exactOptional(),
  eventDate: z.string().max(80).exactOptional(),
  eventLocation: z.string().max(240).exactOptional(),
});

/** A listing in the shared MSDN marketplace: older apps wrote it with looser field names. */
export const marketplaceItemSchema = z.looseObject({
  sellerUid: scalarSchema.exactOptional(),
  ownerUid: scalarSchema.exactOptional(),
  storeId: scalarSchema.exactOptional(),
  storeName: scalarSchema.exactOptional(),
  sellerName: scalarSchema.exactOptional(),
  title: scalarSchema.exactOptional(),
  name: scalarSchema.exactOptional(),
  description: scalarSchema.exactOptional(),
  type: scalarSchema.exactOptional(),
  productType: scalarSchema.exactOptional(),
  category: scalarSchema.exactOptional(),
  price: scalarSchema.exactOptional(),
  promoPrice: scalarSchema.exactOptional(),
  affiliateEnabled: z.boolean().exactOptional(),
  affiliateRate: z.number().min(0).max(50).exactOptional(),
  image: scalarSchema.exactOptional(),
  status: scalarSchema.exactOptional(),
  active: z.boolean().exactOptional(),
  createdAt: scalarSchema.exactOptional(),
  updatedAt: scalarSchema.exactOptional(),
});
export type MarketplaceItem = z.infer<typeof marketplaceItemSchema>;

export interface StoreRecord {
  ownerUid?: string;
  status?: string;
  name?: string;
  logo?: string;
  banner?: string;
  presentationVideo?: string;
  paymentMethods?: Array<string>;
}
export const storeSchema: z.ZodType<StoreRecord> = z.looseObject({
  ownerUid: z.string().exactOptional(),
  status: z.string().exactOptional(),
  name: z.string().exactOptional(),
  logo: z.string().exactOptional(),
  banner: z.string().exactOptional(),
  presentationVideo: z.string().exactOptional(),
  paymentMethods: z.array(z.string()).exactOptional(),
});

export const paymentRecordSchema: z.ZodType<PaymentRecord> = z.looseObject({
  id: z.string(),
  uid: z.string(),
  purpose: z.enum(["shop_creation", "verified_badge", "cart"]),
  provider: z.enum(["komipay", "moneyfusion"]),
  komipayMethod: z
    .enum(["bank_card", "nita_transfert", "amana_transfert", "gateway"])
    .exactOptional(),
  amount: z.number(),
  currency: z.literal("XOF"),
  status: z.enum(["pending", "paid", "failed", "initiation_unknown"]),
  // Firebase does not store empty lists, so a payment without items comes back without the field.
  items: z.array(cartItemSchema).default([]),
  phone: z.string().default(""),
  address: z.string().default(""),
  deliveryCountry: z.string().exactOptional(),
  deliveryRegion: z.string().exactOptional(),
  deliveryCity: z.string().exactOptional(),
  deliveryZone: z.string().exactOptional(),
  deliveryMode: z.enum(["courier", "pickup"]).exactOptional(),
  deliveryQuoteId: z.string().exactOptional(),
  courierFee: z.number().exactOptional(),
  email: z.string().default(""),
  payerName: z.string().exactOptional(),
  createdAt: z.number(),
  expiresAt: z.number(),
  redirectUrl: z.string().exactOptional(),
  redirectPortalAuth: z.string().exactOptional(),
  protocol3ds: z.number().exactOptional(),
  cardBrand: z.string().exactOptional(),
  codeAchat: z.string().exactOptional(),
  providerState: z.string().exactOptional(),
  providerMessage: z.string().exactOptional(),
  montantTotal: z.number().exactOptional(),
  montantTransaction: z.number().exactOptional(),
  commissionTotale: z.number().exactOptional(),
  providerToken: z.string().exactOptional(),
  providerReference: z.string().exactOptional(),
  verifiedAt: z.number().exactOptional(),
  providerTransaction: z.string().exactOptional(),
  emailSentAt: z.number().exactOptional(),
  emailStatus: z.enum(["sent", "failed"]).exactOptional(),
  emailError: z.string().exactOptional(),
  lastCheckedAt: z.number().exactOptional(),
  discount: z.number().exactOptional(),
  promotionId: z.string().exactOptional(),
  promotionSellerUid: z.string().exactOptional(),
  affiliateUid: z.string().exactOptional(),
  affiliateCode: z.string().exactOptional(),
  affiliateAllocations: z.record(z.string(), z.object({ amount: z.number().int().nonnegative(), subtotal: z.number().int().nonnegative(), rate: z.number().min(1).max(50), productTitles: z.array(z.string()).default([]) })).exactOptional(),
});

export interface ShopOrder {
  id: string;
  paymentId: string;
  buyerUid: string;
  buyerEmail: string;
  sellerUid: string;
  items: Array<CartItem>;
  total: number;
  phone: string;
  address: string;
  deliveryCountry?: string;
  deliveryRegion?: string;
  deliveryCity?: string;
  deliveryZone?: string;
  deliveryMode?: "courier" | "pickup";
  deliveryQuoteId?: string;
  courierFee?: number;
  affiliateCommission?: number;
  sellerNetTotal?: number;
  paymentProvider: string;
  status: string;
  createdAt: number;
  fulfillmentStatus?: string;
  discount?: number;
  shippingTotal?: number;
  paidAt?: number;
  shipping?: {
    carrier: string;
    trackingNumber: string;
    trackingUrl?: string;
    note?: string;
    shippedAt: number;
  };
  buyerConfirmedAt?: number;
}
export const shopOrderSchema: z.ZodType<ShopOrder> = z.looseObject({
  id: z.string(),
  paymentId: z.string(),
  buyerUid: z.string(),
  buyerEmail: z.string().default(""),
  sellerUid: z.string(),
  items: z.array(cartItemSchema).default([]),
  total: z.number(),
  phone: z.string().default(""),
  address: z.string().default(""),
  deliveryCountry: z.string().exactOptional(),
  deliveryRegion: z.string().exactOptional(),
  deliveryCity: z.string().exactOptional(),
  deliveryZone: z.string().exactOptional(),
  deliveryMode: z.enum(["courier", "pickup"]).exactOptional(),
  deliveryQuoteId: z.string().exactOptional(),
  courierFee: z.number().exactOptional(),
  affiliateCommission: z.number().exactOptional(),
  sellerNetTotal: z.number().exactOptional(),
  paymentProvider: z.string(),
  status: z.string(),
  createdAt: z.number(),
  fulfillmentStatus: z.string().exactOptional(),
  discount: z.number().exactOptional(),
  shippingTotal: z.number().exactOptional(),
  paidAt: z.number().exactOptional(),
  shipping: z
    .looseObject({
      carrier: z.string(),
      trackingNumber: z.string(),
      trackingUrl: z.string().exactOptional(),
      note: z.string().exactOptional(),
      shippedAt: z.number(),
    })
    .exactOptional(),
  buyerConfirmedAt: z.number().exactOptional(),
});

export const escrowOrderSchema: z.ZodType<EscrowOrder> = z.object({
  status: z.string(),
  total: z.number(),
  createdAt: z.number(),
  paidAt: z.number().exactOptional(),
  items: z.array(z.object({ type: z.string().exactOptional() })).exactOptional(),
  shipping: z.object({ shippedAt: z.number() }).exactOptional(),
  buyerConfirmedAt: z.number().exactOptional(),
  claim: z.object({ status: z.string().exactOptional() }).exactOptional(),
  sellerNetTotal: z.number().exactOptional(),
});

export interface LibraryItem {
  productId: string;
  title: string;
  active: boolean;
  paymentId: string;
  grantedAt: number;
  sellerUid: string;
  type: string;
}
export const libraryItemSchema: z.ZodType<LibraryItem> = z.looseObject({
  productId: z.string(),
  title: z.string(),
  active: z.boolean(),
  paymentId: z.string(),
  grantedAt: z.number(),
  sellerUid: z.string(),
  type: z.string(),
});

export const shopTicketSchema = z.looseObject({
  id: z.string(),
  paymentId: z.string(),
  productId: z.string(),
  ticketNo: z.number().int().positive().exactOptional(),
  buyerUid: z.string(),
  sellerUid: z.string(),
  title: z.string(),
  eventDate: z.string().exactOptional(),
  eventLocation: z.string().exactOptional(),
  tokenHash: z.string(),
  status: z.enum(["valid", "used", "cancelled"]),
  issuedAt: z.number(),
  usedAt: z.number().exactOptional(),
  usedByUid: z.string().exactOptional(),
});
export type ShopTicket = z.infer<typeof shopTicketSchema>;

export const badgeSchema: z.ZodType<VerifiedBadge> = z.looseObject({
  status: z.string(),
  expiresAt: z.number(),
  startsAt: z.number(),
});

export const entitlementsSchema: z.ZodType<ShopEntitlements> = z.looseObject({
  shopCreation: z
    .looseObject({ status: z.string(), amount: z.number(), paymentId: z.string() })
    .exactOptional(),
});

export const promotionSchema: z.ZodType<Promotion> = z.looseObject({
  id: z.string(),
  sellerUid: z.string(),
  code: z.string(),
  percent: z.number(),
  startsAt: z.number(),
  endsAt: z.number(),
  maxUses: z.number(),
  active: z.boolean(),
  // Firebase does not store an empty list: no list means the code covers every product.
  productIds: z.array(z.string()).default([]),
});

export interface CheckoutLock {
  paymentId: string;
  expiresAt: number;
}
const checkoutLockSchema: z.ZodType<CheckoutLock> = z.looseObject({
  paymentId: z.string(),
  expiresAt: z.number(),
});

export interface StockReservation {
  quantity: number;
  expiresAt: number;
}
const reservationSchema: z.ZodType<StockReservation> = z.looseObject({
  quantity: z.number(),
  expiresAt: z.number(),
});

export interface ShopNotification {
  title: string;
  message: string;
  read: boolean;
  createdAt: number;
}
const notificationSchema: z.ZodType<ShopNotification> = z.looseObject({
  title: z.string(),
  message: z.string(),
  read: z.boolean(),
  createdAt: z.number(),
});

// An MSDN member record is owned by the main MSDN app: a field of another type reads as absent.
const absent = z.unknown().transform((): undefined => {});
// For records only read: a missing or mistyped field reads as empty rather than hiding the record.
export const looseText = z.union([z.string(), z.unknown().transform(() => "")]);
export const looseNumber = z.union([z.number(), z.unknown().transform(() => 0)]);
export const looseFlag = z.union([z.boolean(), z.unknown().transform(() => false)]);
export const tolerantNumber = z.number().or(absent).optional();
export const tolerantScalar = z.union([z.string(), z.number(), absent]).optional();
export const tolerantText = z.string().or(absent).optional();
export const tolerantFlag = z.boolean().or(absent).optional();
export const memberSchema: z.ZodType<MsdnMember> = z.object({
  planStatus: tolerantText,
  planId: tolerantText,
  planName: tolerantText,
  name: tolerantText,
  banned: tolerantFlag,
});

export interface AffiliateCommission {
  id: string;
  affiliateUid: string;
  affiliateCode: string;
  buyerUid: string;
  sellerUid: string;
  orderId: string;
  paymentId: string;
  amount: number;
  subtotal: number;
  rate: number;
  productTitles: Array<string>;
  createdAt: number;
}
export const affiliateCommissionSchema: z.ZodType<AffiliateCommission> = z.looseObject({
  id: z.string(),
  affiliateUid: z.string(),
  affiliateCode: z.string(),
  buyerUid: z.string(),
  sellerUid: z.string(),
  orderId: z.string(),
  paymentId: z.string(),
  amount: z.number().int().nonnegative(),
  subtotal: z.number().int().nonnegative(),
  rate: z.number().min(1).max(50),
  productTitles: z.array(z.string()).default([]),
  createdAt: z.number(),
});

export interface ShopPaymentState {
  products?: Record<string, Product>;
  publicMarketplace?: Record<string, MarketplaceItem>;
  stores?: Record<string, StoreRecord>;
  payments?: Record<string, Record<string, PaymentRecord>>;
  badges?: Record<string, VerifiedBadge>;
  entitlements?: Record<string, ShopEntitlements>;
  buyerOrders?: Record<string, Record<string, ShopOrder>>;
  sellerOrders?: Record<string, Record<string, ShopOrder>>;
  library?: Record<string, Record<string, LibraryItem>>;
  checkoutLocks?: Record<string, CheckoutLock>;
  promotions?: Record<string, Record<string, Promotion>>;
  promotionUses?: Record<string, Record<string, number>>;
  promotionReservations?: Record<string, Record<string, Record<string, number>>>;
  inventory?: Record<string, Record<string, StockReservation>>;
  notifications?: Record<string, Record<string, ShopNotification>>;
  affiliateCommissions?: Record<string, Record<string, AffiliateCommission>>;
  tickets?: Record<string, ShopTicket>;
}

interface Level<T> {
  valid: Record<string, T>;
  rejected: Record<string, JsonValue>;
}

// Splits a Firebase map into the entries the schema accepts and the ones it does not.
function level<T>(raw: JsonValue | undefined, schema: z.ZodType<T>): Level<T> {
  const valid: Record<string, T> = {};
  const rejected: Record<string, JsonValue> = {};
  if (raw === undefined || raw === null) {
    return { valid, rejected };
  }
  const entries = jsonRecordSchema.safeParse(raw);
  if (!entries.success || Array.isArray(raw)) {
    throw new Error("Unexpected shop data: a collection is not a map.");
  }
  for (const [key, value] of Object.entries(entries.data)) {
    const parsed = schema.safeParse(value);
    if (parsed.success) {
      valid[key] = parsed.data;
    } else {
      rejected[key] = value;
    }
  }
  return { valid, rejected };
}

// The entries of a Firebase map that match the schema; the others are ignored.
// The record itself, when it matches the schema.
export function validEntry<T>(raw: JsonValue | undefined, schema: z.ZodType<T>): T | undefined {
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export function validEntries<T>(
  raw: JsonValue | null | undefined,
  schema: z.ZodType<T>,
): Record<string, T> {
  return level(raw ?? undefined, schema).valid;
}

interface Nested<T> {
  valid: Record<string, Record<string, T>>;
  rejected: Record<string, Record<string, JsonValue>>;
}

function nested<T>(raw: JsonValue | undefined, schema: z.ZodType<T>): Nested<T> {
  const valid: Record<string, Record<string, T>> = {};
  const rejected: Record<string, Record<string, JsonValue>> = {};
  for (const [key, value] of Object.entries(level(raw, jsonValueSchema).valid)) {
    const inner = level(value, schema);
    valid[key] = inner.valid;
    if (Object.keys(inner.rejected).length > 0) {
      rejected[key] = inner.rejected;
    }
  }
  return { valid, rejected };
}

function mergeNested<T>(
  valid: Record<string, Record<string, T>> = {},
  rejected: Record<string, Record<string, JsonValue>> = {},
) {
  const keys = new Set([...Object.keys(valid), ...Object.keys(rejected)]);
  return Object.fromEntries([...keys].map((key) => [key, { ...rejected[key], ...valid[key] }]));
}

export interface DecodedState<T> {
  state: T;
  /** The value to write back: the changed state plus everything that was set aside. */
  encode: () => object;
}

// Reads the shop root for a payment transaction. A record that does not match its
// schema is set aside, invisible to the payment rules, and written back unchanged:
// one malformed record never blocks checkout and is never lost.
export function decodeShopState(raw: JsonValue): DecodedState<ShopPaymentState> {
  const root = level(raw, jsonValueSchema).valid;
  const products = level(root["products"], productSchema);
  const publicMarketplace = level(root["publicMarketplace"], marketplaceItemSchema);
  const stores = level(root["stores"], storeSchema);
  const badges = level(root["badges"], badgeSchema);
  const entitlements = level(root["entitlements"], entitlementsSchema);
  const checkoutLocks = level(root["checkoutLocks"], checkoutLockSchema);
  const payments = nested(root["payments"], paymentRecordSchema);
  const buyerOrders = nested(root["buyerOrders"], shopOrderSchema);
  const sellerOrders = nested(root["sellerOrders"], shopOrderSchema);
  const library = nested(root["library"], libraryItemSchema);
  const promotions = nested(root["promotions"], promotionSchema);
  const promotionUses = nested(root["promotionUses"], z.number());
  const promotionReservations = nested(
    root["promotionReservations"],
    z.record(z.string(), z.number()),
  );
  const inventory = nested(root["inventory"], reservationSchema);
  const notifications = nested(root["notifications"], notificationSchema);
  const affiliateCommissions = nested(root["affiliateCommissions"], affiliateCommissionSchema);
  const tickets = level(root["tickets"], shopTicketSchema);
  const state: ShopPaymentState = {
    products: products.valid,
    publicMarketplace: publicMarketplace.valid,
    stores: stores.valid,
    payments: payments.valid,
    badges: badges.valid,
    entitlements: entitlements.valid,
    buyerOrders: buyerOrders.valid,
    sellerOrders: sellerOrders.valid,
    library: library.valid,
    checkoutLocks: checkoutLocks.valid,
    promotions: promotions.valid,
    promotionUses: promotionUses.valid,
    promotionReservations: promotionReservations.valid,
    inventory: inventory.valid,
    notifications: notifications.valid,
    affiliateCommissions: affiliateCommissions.valid,
    tickets: tickets.valid,
  };
  return {
    state,
    encode: () => ({
      ...root,
      products: { ...products.rejected, ...state.products },
      publicMarketplace: { ...publicMarketplace.rejected, ...state.publicMarketplace },
      stores: { ...stores.rejected, ...state.stores },
      badges: { ...badges.rejected, ...state.badges },
      entitlements: { ...entitlements.rejected, ...state.entitlements },
      checkoutLocks: { ...checkoutLocks.rejected, ...state.checkoutLocks },
      payments: mergeNested(state.payments, payments.rejected),
      buyerOrders: mergeNested(state.buyerOrders, buyerOrders.rejected),
      sellerOrders: mergeNested(state.sellerOrders, sellerOrders.rejected),
      library: mergeNested(state.library, library.rejected),
      promotions: mergeNested(state.promotions, promotions.rejected),
      promotionUses: mergeNested(state.promotionUses, promotionUses.rejected),
      promotionReservations: mergeNested(
        state.promotionReservations,
        promotionReservations.rejected,
      ),
      inventory: mergeNested(state.inventory, inventory.rejected),
      notifications: mergeNested(state.notifications, notifications.rejected),
      affiliateCommissions: mergeNested(state.affiliateCommissions, affiliateCommissions.rejected),
      tickets: { ...tickets.rejected, ...state.tickets },
    }),
  };
}
