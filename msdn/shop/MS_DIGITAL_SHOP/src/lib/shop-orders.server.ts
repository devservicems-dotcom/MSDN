// Actions de commande vérifiées côté serveur : expédition (vendeur), réception (acheteur),
// suivi, réclamations, badge et alerte de changement d'e-mail. Chaque action contrôle
// l'identité Firebase de l'appelant.
import { z } from "zod";
import { pushNoticeToUid } from "./shop-push.server";

import {
  deleteFirebaseUser,
  firebaseAdmin,
  requireFirebaseUser,
  ShopError,
} from "./firebase-admin.server";
import type { FirebaseAdmin, FirebaseCaller } from "./firebase-admin.server";
import {
  CLAIM_REASONS,
  SELLER_STEPS,
  SELLER_STEP_LABEL,
  canOpenClaim,
  canUseClaimReason,
  areDigitalFilesDownloaded,
  canSetSellerStep,
} from "./order-tracking";
import type { OrderClaim } from "./order-tracking";
import { ADMIN_UID, badgeExpiresAt, hasVerifiedBadge, textOr } from "./shop-logic";
import { isPaidDigitalProductEntitlement } from "./shop-download-security";
import { emailChangeMail, sendShopMail, shippedMail } from "./shop-mail.server";
import type { ShippedMail } from "./shop-mail.server";
import { badgeSchema, jsonValueSchema, validEntry } from "./shop-state";
import type { JsonObject, JsonValue } from "./shop-state";

const SHOP = "msdn/v3/shop";
const key = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/u);
const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("ship"),
    orderId: key,
    carrier: z.string().trim().min(2).max(60),
    trackingNumber: z.string().trim().min(3).max(80),
    trackingUrl: z
      .url()
      .trim()
      .max(400)
      .refine((u) => u.startsWith("https://"), "https requis")
      .optional(),
    note: z.string().trim().max(300).optional(),
  }),
  z.object({ action: z.literal("confirm"), orderId: key }),
  z.object({ action: z.literal("download_confirm"), orderId: key, productId: key }),
  z.object({
    action: z.literal("progress"),
    orderId: key,
    step: z.enum(SELLER_STEPS),
    note: z.string().trim().max(200).optional(),
  }),
  z.object({
    action: z.literal("claim"),
    orderId: key,
    reason: z.enum(CLAIM_REASONS),
    details: z.string().trim().min(10).max(1000),
  }),
  z.object({
    action: z.literal("claim_reply"),
    orderId: key,
    reply: z.string().trim().min(2).max(1000),
  }),
  z.object({
    action: z.literal("claim_resolve"),
    buyerUid: key,
    orderId: key,
    decision: z.enum(["resolved", "rejected"]),
    note: z.string().trim().max(1000).optional(),
  }),
  z.object({ action: z.literal("badge"), uid: key }),
  z.object({ action: z.literal("email_change"), newEmail: z.email().trim().max(254) }),
  z.object({ action: z.literal("delete_user"), uid: key }),
]);
type Action = z.infer<typeof schema>;
type ActionOf<Name extends Action["action"]> = Extract<Action, { action: Name }>;

const trackingEventSchema = z.object({ at: z.number(), note: z.string().exactOptional() });
const orderSchema = z.object({
  id: z.string(),
  buyerUid: z.string(),
  buyerEmail: z.string().default(""),
  sellerUid: z.string(),
  status: z.string(),
  paymentId: key.exactOptional(),
  downloads: z.record(z.string(), z.number()).exactOptional(),
  total: z.number(),
  shippingTotal: z.number().exactOptional(),
  items: z.array(z.object({
    productId: z.string().exactOptional(),
    title: z.string(),
    type: z.string().exactOptional(),
  })).exactOptional(),
  shipping: z.object({ shippedAt: z.number() }).exactOptional(),
  deliveryMode: z.enum(["courier", "pickup"]).exactOptional(),
  buyerConfirmedAt: z.number().exactOptional(),
  createdAt: z.number(),
  paidAt: z.number().exactOptional(),
  tracking: z
    .object({
      preparing: trackingEventSchema.exactOptional(),
      in_transit: trackingEventSchema.exactOptional(),
      out_for_delivery: trackingEventSchema.exactOptional(),
    })
    .exactOptional(),
  claim: z.object({ status: z.enum(["open", "resolved", "rejected"]), reason: z.string().exactOptional() }).exactOptional(),
});
type Order = z.infer<typeof orderSchema>;

export interface OrderActionResult {
  ok: true;
  message: string;
}

interface Context {
  admin: FirebaseAdmin;
  user: FirebaseCaller;
  origin: string;
  now: number;
}

function filled(value: string | undefined): value is string {
  return value !== undefined && value !== "";
}

async function notify(
  ctx: Context,
  uid: string,
  id: string,
  title: string,
  message: string,
  options: { email?: boolean } = {},
): Promise<void> {
  const notice = { title, message, read: false, createdAt: ctx.now, url: "/shop/?vue=notifications", source: "shop" };
  await ctx.admin.patch(`${SHOP}/notifications/${uid}/${id}`, notice);
  await pushNoticeToUid(ctx.admin, uid, title, message);
  if (options.email === false || !/^[A-Za-z0-9_-]{5,128}$/u.test(uid) || !/^[A-Za-z0-9_-]{1,200}$/u.test(id)) return;
  await ctx.admin.patch(`msdn/v3/notificationEmailQueue/${uid}/${id}`, {
    app: "MS CHOP", title: String(title).slice(0, 120), message: String(message).slice(0, 400),
    url: "/shop/?vue=notifications", eventId: id, status: "pending", attempts: 0,
    nextAttemptAt: ctx.now, createdAt: ctx.now,
  }).catch(() => {});
}

// The seller's copy of an order, refused unless the caller is that seller.
async function sellerOrder(ctx: Context, orderId: string): Promise<Order> {
  const order = await ctx.admin.read(
    `${SHOP}/sellerOrders/${ctx.user.uid}/${orderId}`,
    orderSchema,
  );
  if (order === null || order.sellerUid !== ctx.user.uid) {
    throw new ShopError("Commande introuvable.", 404);
  }
  return order;
}

// The buyer's copy of an order, refused unless the caller is that buyer.
async function buyerOrder(ctx: Context, orderId: string): Promise<Order> {
  const order = await ctx.admin.read(`${SHOP}/buyerOrders/${ctx.user.uid}/${orderId}`, orderSchema);
  if (order === null || order.buyerUid !== ctx.user.uid) {
    throw new ShopError("Commande introuvable.", 404);
  }
  return order;
}

async function changeEmail(
  ctx: Context,
  body: ActionOf<"email_change">,
): Promise<OrderActionResult> {
  const { admin, user, origin, now } = ctx;
  if (body.newEmail.toLowerCase() === user.email.toLowerCase()) {
    throw new ShopError("C’est déjà votre adresse actuelle.");
  }
  const last = (await admin.read(`${SHOP}/mailThrottle/${user.uid}/email_change`, z.number())) ?? 0;
  if (last > 0 && now - last < 60_000) {
    throw new ShopError("Patientez une minute avant une nouvelle demande.", 429);
  }
  await admin.patch(`${SHOP}/mailThrottle/${user.uid}`, { email_change: now });
  if (user.email !== "") {
    await sendShopMail(
      user.email,
      emailChangeMail({ newEmail: body.newEmail, origin, toOld: true }),
    );
  }
  await sendShopMail(
    body.newEmail,
    emailChangeMail({ newEmail: body.newEmail, origin, toOld: false }),
  );
  await notify(
    ctx,
    user.uid,
    crypto.randomUUID(),
    "Changement d’e-mail demandé",
    `Confirmez le lien envoyé à ${body.newEmail}.`,
    { email: false },
  );
  return {
    ok: true,
    message: "Demande enregistrée. Confirmez le lien reçu sur votre nouvelle adresse.",
  };
}

function record(value: JsonValue | null | undefined): JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
}

/** Removes both UID-keyed data and records that reference the UID under another key. */
async function deleteUserData(ctx: Context, uid: string): Promise<void> {
  const { admin } = ctx;
  const patch: JsonObject = {};
  const remove = (path: string): void => {
    patch[path] = null;
  };
  [
    `msdn/v3/users/${uid}`,
    `${SHOP}/profiles/${uid}`,
    `${SHOP}/avatars/${uid}`,
    `${SHOP}/stores/${uid}`,
    `${SHOP}/buyerOrders/${uid}`,
    `${SHOP}/sellerOrders/${uid}`,
    `${SHOP}/entitlements/${uid}`,
    `${SHOP}/payments/${uid}`,
    `${SHOP}/favorites/${uid}`,
    `${SHOP}/support/${uid}`,
    `${SHOP}/notifications/${uid}`,
    `${SHOP}/promotions/${uid}`,
    `${SHOP}/promotionUses/${uid}`,
    `${SHOP}/promotionReservations/${uid}`,
    `${SHOP}/refundRequests/${uid}`,
    `${SHOP}/withdrawalRequests/${uid}`,
    `${SHOP}/staff/${uid}`,
    `${SHOP}/badges/${uid}`,
  ].forEach(remove);

  const [products, productFiles, stores, reviews, reports, audit] = await Promise.all([
    admin.read(`${SHOP}/products`, jsonValueSchema),
    admin.read(`${SHOP}/productFiles`, jsonValueSchema),
    admin.read(`${SHOP}/stores`, jsonValueSchema),
    admin.read(`${SHOP}/reviews`, jsonValueSchema),
    admin.read(`${SHOP}/reports`, jsonValueSchema),
    admin.read(`${SHOP}/audit`, jsonValueSchema),
  ]);
  for (const [id, value] of Object.entries(record(products))) {
    const row = record(value);
    if (row.sellerUid === uid || row.ownerUid === uid || row.storeId === uid)
      remove(`${SHOP}/products/${id}`);
  }
  for (const [id, value] of Object.entries(record(productFiles))) {
    if (record(value).sellerUid === uid) remove(`${SHOP}/productFiles/${id}`);
  }
  for (const [id, value] of Object.entries(record(stores))) {
    if (id === uid || record(value).ownerUid === uid) remove(`${SHOP}/stores/${id}`);
  }
  for (const [productId, value] of Object.entries(record(reviews))) {
    if (record(value)[uid] !== undefined) remove(`${SHOP}/reviews/${productId}/${uid}`);
  }
  for (const [id, value] of Object.entries(record(reports))) {
    const row = record(value);
    if (row.reporterUid === uid || row.targetUid === uid) remove(`${SHOP}/reports/${id}`);
  }
  for (const [id, value] of Object.entries(record(audit))) {
    const row = record(value);
    if (row.actorUid === uid || row.targetUid === uid || row.storeUid === uid)
      remove(`${SHOP}/audit/${id}`);
  }
  await admin.patch("", patch);
}

async function deleteUser(ctx: Context, body: ActionOf<"delete_user">): Promise<OrderActionResult> {
  if (ctx.user.uid !== ADMIN_UID) {
    throw new ShopError("Seul l’administrateur peut supprimer un compte.", 403);
  }
  if (body.uid === ADMIN_UID) {
    throw new ShopError("Le compte administrateur ne peut pas être supprimé.", 400);
  }
  await deleteUserData(ctx, body.uid);
  await deleteFirebaseUser(body.uid);
  return { ok: true, message: "Compte Authentication et données associées supprimés." };
}

// Le badge bleu est écrit par le serveur : les règles Firebase interdisent
// toute écriture directe sur `badges`, même pour l'administrateur.
async function toggleBadge(ctx: Context, body: ActionOf<"badge">): Promise<OrderActionResult> {
  const { admin, user, now } = ctx;
  if (user.uid !== ADMIN_UID) {
    throw new ShopError("Seul l’administrateur peut changer le badge.", 403);
  }
  const stored = await admin.read(`${SHOP}/badges/${body.uid}`, jsonValueSchema);
  const active = hasVerifiedBadge(validEntry(stored ?? undefined, badgeSchema), now);
  await admin.patch(`${SHOP}/badges`, {
    [body.uid]: active ? null : { status: "active", startsAt: now, expiresAt: badgeExpiresAt(now) },
  });
  await admin.patch(`${SHOP}/audit/${crypto.randomUUID()}`, {
    actorUid: user.uid,
    action: active ? "badge_removed" : "badge_activated_by_admin",
    targetUid: body.uid,
    createdAt: now,
  });
  if (!active) {
    await notify(
      ctx,
      body.uid,
      `badge-${now}`,
      "Badge bleu activé",
      "Votre compte est vérifié pendant un an.",
    );
  }
  return { ok: true, message: active ? "Badge bleu retiré" : "Badge bleu activé pour un an" };
}

async function setProgress(ctx: Context, body: ActionOf<"progress">): Promise<OrderActionResult> {
  const { admin, user, now } = ctx;
  const order = await sellerOrder(ctx, body.orderId);
  if (!canSetSellerStep(order, body.step)) {
    throw new ShopError(
      body.step === "preparing"
        ? "La préparation se signale avant l’expédition d’une commande payée."
        : "Expédiez d’abord le colis avant de mettre à jour le transport.",
      409,
    );
  }
  const event = filled(body.note) ? { at: now, note: body.note } : { at: now };
  await admin.patch(`${SHOP}/sellerOrders/${user.uid}/${order.id}/tracking`, {
    [body.step]: event,
  });
  await admin.patch(`${SHOP}/buyerOrders/${order.buyerUid}/${order.id}/tracking`, {
    [body.step]: event,
  });
  await notify(
    ctx,
    order.buyerUid,
    `trk-${body.step}-${order.id}`,
    SELLER_STEP_LABEL[body.step],
    textOr(body.note, "Le suivi de votre commande a été mis à jour."),
  );
  return { ok: true, message: "Suivi mis à jour. Le client est prévenu." };
}

async function openClaim(ctx: Context, body: ActionOf<"claim">): Promise<OrderActionResult> {
  const { admin, user, now } = ctx;
  const order = await buyerOrder(ctx, body.orderId);
  if (order.claim !== undefined) {
    throw new ShopError("Une réclamation existe déjà pour cette commande.", 409);
  }
  if (!canOpenClaim(order, now)) {
    throw new ShopError(
      "Réclamation possible uniquement sur une commande payée, dans les 14 jours.",
      409,
    );
  }
  if (!canUseClaimReason(order, body.reason)) {
    throw new ShopError(
      "La réception a déjà été confirmée. Pour un fichier inaccessible, choisissez « Fichier ou accès indisponible ».",
      409,
    );
  }
  const claim = {
    reason: body.reason,
    details: body.details,
    status: "open",
    createdAt: now,
  } satisfies OrderClaim;
  await admin.patch(`${SHOP}/buyerOrders/${user.uid}/${order.id}`, { claim });
  await admin.patch(`${SHOP}/sellerOrders/${order.sellerUid}/${order.id}`, { claim });
  await Promise.all(
    [...new Set([order.sellerUid, ADMIN_UID])].map((uid) =>
      notify(
        ctx,
        uid,
        `claim-${order.id}`,
        "Nouvelle réclamation",
        `Commande #${order.id.slice(-8)} · ${body.reason}`,
      ),
    ),
  );
  return {
    ok: true,
    message: "Réclamation enregistrée. Le paiement du vendeur est suspendu pendant l’examen.",
  };
}

async function replyToClaim(
  ctx: Context,
  body: ActionOf<"claim_reply">,
): Promise<OrderActionResult> {
  const { admin, user, now } = ctx;
  const order = await sellerOrder(ctx, body.orderId);
  if (order.claim?.status !== "open") {
    throw new ShopError("Aucune réclamation ouverte sur cette commande.", 409);
  }
  const patch = { sellerReply: body.reply, sellerRepliedAt: now };
  await admin.patch(`${SHOP}/sellerOrders/${user.uid}/${order.id}/claim`, patch);
  await admin.patch(`${SHOP}/buyerOrders/${order.buyerUid}/${order.id}/claim`, patch);
  await notify(
    ctx,
    order.buyerUid,
    `claimr-${order.id}`,
    "Réponse du vendeur à votre réclamation",
    body.reply.slice(0, 140),
  );
  return { ok: true, message: "Réponse envoyée au client." };
}

async function resolveClaim(
  ctx: Context,
  body: ActionOf<"claim_resolve">,
): Promise<OrderActionResult> {
  const { admin, user, now } = ctx;
  if (user.uid !== ADMIN_UID) {
    throw new ShopError("Seul l’administrateur peut clôturer une réclamation.", 403);
  }
  const order = await admin.read(
    `${SHOP}/buyerOrders/${body.buyerUid}/${body.orderId}`,
    orderSchema,
  );
  if (order?.claim?.status !== "open") {
    throw new ShopError("Aucune réclamation ouverte sur cette commande.", 409);
  }
  const patch = filled(body.note)
    ? { status: body.decision, resolvedAt: now, adminNote: body.note }
    : { status: body.decision, resolvedAt: now };
  await admin.patch(`${SHOP}/buyerOrders/${order.buyerUid}/${order.id}/claim`, patch);
  await admin.patch(`${SHOP}/sellerOrders/${order.sellerUid}/${order.id}/claim`, patch);
  const title = body.decision === "resolved" ? "Réclamation résolue" : "Réclamation refusée";
  await Promise.all(
    [...new Set([order.buyerUid, order.sellerUid])].map((uid) =>
      notify(
        ctx,
        uid,
        `claimd-${order.id}`,
        title,
        textOr(body.note, `Commande #${order.id.slice(-8)}`),
      ),
    ),
  );
  return { ok: true, message: `${title}.` };
}

async function ship(ctx: Context, body: ActionOf<"ship">): Promise<OrderActionResult> {
  const { admin, user, origin, now } = ctx;
  const order = await sellerOrder(ctx, body.orderId);
  if (order.status !== "paid") {
    throw new ShopError("Seule une commande payée peut être expédiée.", 409);
  }
  const patch = {
    shipping: {
      carrier: body.carrier,
      trackingNumber: body.trackingNumber,
      shippedAt: now,
      trackingUrl: body.trackingUrl,
      note: filled(body.note) ? body.note : undefined,
    },
    fulfillmentStatus: "shipped",
  };
  await admin.patch(`${SHOP}/sellerOrders/${user.uid}/${order.id}`, patch);
  await admin.patch(`${SHOP}/buyerOrders/${order.buyerUid}/${order.id}`, patch);
  await notify(
    ctx,
    order.buyerUid,
    `ship-${order.id}`,
    "Commande expédiée",
    `${body.carrier} · suivi ${body.trackingNumber}`,
    { email: false },
  );
  const items = order.items ?? [];
  const shipped: ShippedMail = {
    title: items.length === 1 ? (items[0]?.title ?? "Votre commande") : `${items.length} articles`,
    carrier: body.carrier,
    trackingNumber: body.trackingNumber,
    shipping: order.shippingTotal ?? 0,
    origin,
  };
  if (body.trackingUrl !== undefined) {
    shipped.trackingUrl = body.trackingUrl;
  }
  const mailed =
    order.buyerEmail !== "" && (await sendShopMail(order.buyerEmail, shippedMail(shipped))).ok;
  return {
    ok: true,
    message: mailed
      ? "Expédition enregistrée. Le client a reçu le suivi par e-mail."
      : "Expédition enregistrée. Le client voit le suivi dans Mes achats.",
  };
}

async function confirmDigitalDownload(
  ctx: Context,
  body: ActionOf<"download_confirm">,
): Promise<OrderActionResult> {
  const { admin, user, now } = ctx;
  const order = await buyerOrder(ctx, body.orderId);
  const items = order.items ?? [];
  const digitalTypes = new Set(["ebook", "fichier", "formation"]);
  const digitalItems = items.filter((item) => digitalTypes.has(item.type ?? ""));
  if (digitalItems.length === 0) {
    throw new ShopError("Cette commande ne contient aucun fichier numérique.", 409);
  }
  if (!digitalItems.some((item) => item.productId === body.productId)) {
    throw new ShopError("Ce fichier numérique ne fait pas partie de cette commande.", 403);
  }
  if (order.status !== "paid" && order.status !== "delivered") {
    throw new ShopError("Cette commande n’est pas payée.", 409);
  }
  const library = await admin.read(
    `${SHOP}/library/${user.uid}/${body.productId}`,
    z.object({ active: z.boolean(), paymentId: key }).loose(),
  );
  if (library?.active !== true || order.paymentId === undefined || library.paymentId !== order.paymentId) {
    throw new ShopError("Le droit d’accès ne correspond pas au paiement de cette commande.", 403);
  }
  const payment = await admin.read(
    `${SHOP}/payments/${user.uid}/${library.paymentId}`,
    z.object({
      status: z.string(),
      items: z.array(z.object({ productId: z.string(), type: z.string() }).passthrough()).optional(),
    }).loose(),
  );
  if (!isPaidDigitalProductEntitlement(payment, body.productId)) {
    throw new ShopError("Le paiement confirmé ne couvre pas ce fichier numérique.", 403);
  }

  const downloads = { ...(order.downloads ?? {}), [body.productId]: now };
  const updatedOrder = { ...order, downloads };
  const allDigitalFilesDownloaded = areDigitalFilesDownloaded(updatedOrder);
  const hasPhysicalItems = items.some((item) => item.type === "physique");
  const receiptPatch: JsonObject = { downloads };
  if (allDigitalFilesDownloaded && !hasPhysicalItems && order.claim?.status !== "open") {
    receiptPatch.status = "delivered";
    receiptPatch.buyerConfirmedAt = now;
    receiptPatch.fulfillmentStatus = "downloaded";
  }
  await admin.patch(`${SHOP}/buyerOrders/${user.uid}/${order.id}`, receiptPatch);
  await admin.patch(`${SHOP}/sellerOrders/${order.sellerUid}/${order.id}`, receiptPatch);
  if (allDigitalFilesDownloaded && !hasPhysicalItems && order.claim?.status !== "open") {
    await notify(
      ctx,
      order.sellerUid,
      `digital-delivered-${order.id}`,
      "Produit numérique téléchargé",
      "L’acheteur a récupéré tous les fichiers numériques de cette commande.",
    );
  }
  return {
    ok: true,
    message: order.claim?.status === "open"
      ? "Téléchargement confirmé. La réclamation reste ouverte jusqu’à la décision du support."
      : allDigitalFilesDownloaded && hasPhysicalItems
        ? "Tous les fichiers numériques sont récupérés. Confirmez aussi le colis physique après réception."
        : allDigitalFilesDownloaded
          ? "Téléchargement confirmé. La livraison numérique est enregistrée."
          : "Téléchargement confirmé. Les autres fichiers numériques de la commande restent à récupérer.",
  };
}

async function confirmReceipt(ctx: Context, body: ActionOf<"confirm">): Promise<OrderActionResult> {
  const { admin, user, now } = ctx;
  const order = await buyerOrder(ctx, body.orderId);
  if (order.status !== "paid" && order.status !== "delivered") {
    throw new ShopError("Cette commande n’est pas payée.", 409);
  }
  if (!(order.items ?? []).some((item) => item.type === "physique")) {
    throw new ShopError("Une commande numérique est confirmée après récupération des fichiers, pas par une confirmation manuelle.", 409);
  }
  if (!areDigitalFilesDownloaded(order)) {
    throw new ShopError("Téléchargez d’abord tous les fichiers numériques de cette commande avant de confirmer sa réception.", 409);
  }
  if (order.deliveryMode !== "pickup" && order.shipping === undefined) {
    throw new ShopError("Le colis doit être expédié avant de confirmer sa réception.", 409);
  }
  if (order.claim?.status === "open") {
    throw new ShopError("Une réclamation est en cours. La réception ne peut pas être confirmée avant sa résolution.", 409);
  }
  if (order.buyerConfirmedAt !== undefined && order.buyerConfirmedAt !== 0) {
    return { ok: true, message: "Réception déjà confirmée." };
  }
  const patch = { status: "delivered", buyerConfirmedAt: now, fulfillmentStatus: "received" };
  await admin.patch(`${SHOP}/buyerOrders/${user.uid}/${order.id}`, patch);
  await admin.patch(`${SHOP}/sellerOrders/${order.sellerUid}/${order.id}`, patch);
  await notify(
    ctx,
    order.sellerUid,
    `recv-${order.id}`,
    "Réception confirmée",
    "Le client a confirmé la réception. Les fonds sont libérés dans votre solde.",
  );
  return { ok: true, message: "Merci ! Réception confirmée, le vendeur est payé." };
}

function run(ctx: Context, body: Action): Promise<OrderActionResult> {
  if (body.action === "delete_user") {
    return deleteUser(ctx, body);
  }
  if (body.action === "email_change") {
    return changeEmail(ctx, body);
  }
  if (body.action === "badge") {
    return toggleBadge(ctx, body);
  }
  if (body.action === "progress") {
    return setProgress(ctx, body);
  }
  if (body.action === "claim") {
    return openClaim(ctx, body);
  }
  if (body.action === "download_confirm") {
    return confirmDigitalDownload(ctx, body);
  }
  if (body.action === "claim_reply") {
    return replyToClaim(ctx, body);
  }
  if (body.action === "claim_resolve") {
    return resolveClaim(ctx, body);
  }
  if (body.action === "ship") {
    return ship(ctx, body);
  }
  return confirmReceipt(ctx, body);
}

export async function handleOrderAction(request: Request): Promise<OrderActionResult> {
  const user = await requireFirebaseUser(request);
  const raw = await request.text();
  if (raw.length > 2000) {
    throw new ShopError("Demande trop volumineuse.");
  }
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    throw new ShopError("Demande invalide.");
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ShopError(
      "Informations invalides. Vérifiez les champs saisis (description d’au moins 10 caractères, lien en https).",
    );
  }
  const admin = await firebaseAdmin();
  return run({ admin, user, origin: new URL(request.url).origin, now: Date.now() }, parsed.data);
}
