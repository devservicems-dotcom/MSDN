// Shapes of the records the screens read from Firebase. These records are only displayed:
// a missing or mistyped field reads as empty, so one odd record never hides the others.
import type { DataSnapshot } from "firebase/database";
import { z } from "zod";

import { snapshotEntries } from "./firebase-read";
import {
  looseFlag,
  looseNumber,
  looseText,
  productTypeSchema,
  tolerantFlag,
  tolerantNumber,
  tolerantScalar,
  tolerantText,
} from "./shop-state";

const absent = z.unknown().transform((): undefined => {});

function listOf<T>(item: z.ZodType<T>): z.ZodType<Array<T>> {
  return z.union([z.array(item), z.unknown().transform((): Array<T> => [])]);
}

export const storeInfoSchema = z.object({
  storeId: tolerantText,
  ownerUid: looseText,
  sellerName: looseText,
  name: looseText,
  slug: looseText,
  metaPixelId: tolerantText,
  tiktokPixelId: tolerantText,
  country: looseText,
  support: looseText,
  whatsapp: tolerantText,
  phone: tolerantText,
  contactEmail: tolerantText,
  location: tolerantText,
  hours: tolerantText,
  deliveryMode: tolerantText,
  paymentRelease: tolerantText,
  description: looseText,
  logo: tolerantText,
  banner: tolerantText,
  presentationVideo: tolerantText,
  paymentMethods: z.array(z.string()).or(absent).optional(),
  categories: listOf(productTypeSchema),
  delivery: looseText,
  policies: looseText,
  status: looseText,
  active: tolerantFlag,
  createdAt: looseNumber,
  updatedAt: looseNumber,
});
export type StoreInfo = z.infer<typeof storeInfoSchema>;

// Every store of the shop, each with its id: older stores carry it only as their key.
export function readStores(snapshot: DataSnapshot): Array<StoreInfo> {
  return snapshotEntries(snapshot, storeInfoSchema).map(([key, store]) =>
    Object.assign(store, { storeId: store.storeId ?? key }),
  );
}

export const notificationSchema = z.object({
  title: looseText,
  message: looseText,
  read: looseFlag,
  createdAt: looseNumber,
  url: looseText.optional(),
});
export type ShopNotice = z.infer<typeof notificationSchema>;

export const reviewSchema = z.object({
  uid: looseText,
  name: looseText,
  rating: looseNumber,
  text: looseText,
  createdAt: looseNumber,
});
export type Review = z.infer<typeof reviewSchema>;

export const ticketSchema = z.object({
  id: looseText,
  subject: looseText,
  message: looseText,
  status: looseText,
  createdAt: looseNumber,
  reply: tolerantText,
});
export type Ticket = z.infer<typeof ticketSchema>;

// A refund or withdrawal request.
export const moneyRequestSchema = z.object({
  id: looseText,
  orderId: tolerantText,
  amount: looseNumber,
  feeRate: tolerantNumber,
  fee: tolerantNumber,
  net: tolerantNumber,
  status: looseText,
  reason: tolerantText,
  reference: tolerantText,
  kind: tolerantText,
  destinationProvider: tolerantText,
  destinationPhone: tolerantText,
  createdAt: looseNumber,
});
export type MoneyRequest = z.infer<typeof moneyRequestSchema>;

export const storeRowSchema = z.object({
  ownerUid: looseText,
  name: tolerantText,
  sellerName: tolerantText,
  status: looseText,
  contactEmail: tolerantText,
  whatsapp: tolerantText,
  phone: tolerantText,
  location: tolerantText,
  hours: tolerantText,
});

export const profileSchema = z.object({
  email: tolerantText,
  name: tolerantText,
  createdAt: tolerantNumber,
});

export const reportSchema = z.object({
  id: looseText,
  type: z.enum(["product", "store"]),
  targetId: looseText,
  targetUid: looseText,
  reporterUid: tolerantText,
  reason: looseText,
  details: tolerantText,
  reporterEmail: tolerantText,
  status: looseText,
  createdAt: looseNumber,
});
export type ReportRow = z.infer<typeof reportSchema>;

export const staffSchema = z.object({ role: looseText });

export const campaignAdSchema = z.object({
  id: tolerantText,
  title: looseText,
  description: looseText,
  targetUrl: looseText,
  category: tolerantText,
  channel: tolerantText,
  mediaUrl: tolerantText,
  mediaType: z.enum(["image", "video", ""]).or(absent).optional(),
  status: tolerantText,
  active: tolerantFlag,
  endDate: tolerantText,
  publishedAt: tolerantNumber,
});

const trackingEventSchema = z.object({ at: looseNumber, note: tolerantText }).or(absent).optional();

export const clientOrderSchema = z.object({
  id: looseText,
  paymentId: tolerantText,
  discount: tolerantNumber,
  buyerUid: looseText,
  buyerEmail: looseText,
  sellerUid: looseText,
  items: listOf(
    z.object({
      productId: looseText,
      title: looseText,
      unitPrice: looseNumber,
      quantity: looseNumber,
      type: tolerantText,
      serviceBrief: tolerantText,
    }),
  ),
  shippingTotal: tolerantNumber,
  paidAt: tolerantNumber,
  shipping: z
    .object({
      carrier: looseText,
      trackingNumber: looseText,
      trackingUrl: tolerantText,
      note: tolerantText,
      shippedAt: looseNumber,
    })
    .or(absent)
    .optional(),
  buyerConfirmedAt: tolerantNumber,
  downloads: z.record(z.string(), z.number()).or(absent).optional(),
  tracking: z
    .object({
      preparing: trackingEventSchema,
      in_transit: trackingEventSchema,
      out_for_delivery: trackingEventSchema,
    })
    .or(absent)
    .optional(),
  claim: z
    .object({
      reason: looseText,
      details: looseText,
      status: z.enum(["open", "resolved", "rejected"]),
      createdAt: looseNumber,
      sellerReply: tolerantText,
      sellerRepliedAt: tolerantNumber,
      adminNote: tolerantText,
      resolvedAt: tolerantNumber,
    })
    .or(absent)
    .optional(),
  total: looseNumber,
  phone: tolerantText,
  address: tolerantText,
  deliveryCountry: tolerantText,
  deliveryRegion: tolerantText,
  deliveryCity: tolerantText,
  deliveryZone: tolerantText,
  deliveryMode: z.enum(["courier", "pickup"]).or(absent).optional(),
  deliveryQuoteId: tolerantText,
  courierFee: tolerantNumber,
  affiliateCommission: tolerantNumber,
  sellerNetTotal: tolerantNumber,
  paymentProvider: looseText,
  status: looseText,
  createdAt: looseNumber,
});
export type ClientOrder = z.infer<typeof clientOrderSchema>;

// A product as older MSDN apps may have written it, read field by field.
export const listedProductSchema = z.looseObject({
  sellerUid: tolerantScalar,
  ownerUid: tolerantScalar,
  storeId: tolerantText,
  storeName: tolerantScalar,
  sellerName: tolerantScalar,
  title: tolerantScalar,
  name: tolerantScalar,
  description: tolerantScalar,
  type: tolerantText,
  category: tolerantText,
  price: tolerantScalar,
  promoPrice: tolerantNumber,
  stock: tolerantNumber,
  soldCount: tolerantNumber,
  shippingFee: tolerantNumber,
  image: tolerantText,
  active: tolerantFlag,
  status: tolerantText,
  destinations: z
    .object({ shop: tolerantFlag, marketplace: tolerantFlag, ebooks: tolerantFlag })
    .or(absent)
    .optional(),
  moderationStatus: tolerantText,
  syncErrors: tolerantText,
  createdAt: tolerantScalar,
  updatedAt: tolerantScalar,
});
export type ListedProduct = z.infer<typeof listedProductSchema>;
