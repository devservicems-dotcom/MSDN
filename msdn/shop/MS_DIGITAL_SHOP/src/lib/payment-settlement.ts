import { renewBadge } from "./payment-logic";
import type { PaymentRecord } from "./payment-logic";
import { cartShipping, splitBySeller } from "./shop-logic";
import type { ShopOrder, ShopPaymentState } from "./shop-state";

export type { LibraryItem, ShopOrder, ShopPaymentState } from "./shop-state";

// The map without one key: Firebase drops a key that is no longer written.
function omitKey<T>(entries: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(entries).filter(([name]) => name !== key));
}

function belongsToPayment(orderId: string, paymentId: string): boolean {
  return orderId === paymentId || orderId.startsWith(`${paymentId}-`);
}

function releaseCheckoutLock(state: ShopPaymentState, uid: string, id: string): void {
  if (state.checkoutLocks?.[uid]?.paymentId === id) {
    state.checkoutLocks = omitKey(state.checkoutLocks, uid);
  }
}

function releasePromotionReservation(state: ShopPaymentState, payment: PaymentRecord): void {
  const { promotionId, promotionSellerUid } = payment;
  if (promotionId === undefined || promotionSellerUid === undefined) {
    return;
  }
  const seller = state.promotionReservations?.[promotionSellerUid];
  const reservations = seller?.[promotionId];
  if (seller !== undefined && reservations !== undefined) {
    seller[promotionId] = omitKey(reservations, payment.id);
  }
}

export function insertOrders(state: ShopPaymentState, payment: PaymentRecord): void {
  if (payment.purpose !== "cart") {
    return;
  }
  state.buyerOrders ??= {};
  state.sellerOrders ??= {};
  const buyerOrders = (state.buyerOrders[payment.uid] ??= {});
  for (const [sellerUid, items] of Object.entries(splitBySeller(payment.items))) {
    const id = `${payment.id}-${sellerUid}`;
    const promoted = payment.promotionSellerUid === sellerUid;
    const discount = promoted ? (payment.discount ?? 0) : 0;
    const shippingTotal = payment.deliveryMode === "pickup" ? 0 : cartShipping(items);
    const order: ShopOrder = {
      id,
      paymentId: payment.id,
      buyerUid: payment.uid,
      buyerEmail: payment.email,
      sellerUid,
      items,
      total: items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0) + shippingTotal - discount,
      phone: payment.phone,
      address: payment.address,
      ...(payment.deliveryCountry ? { deliveryCountry: payment.deliveryCountry } : {}),
      ...(payment.deliveryRegion ? { deliveryRegion: payment.deliveryRegion } : {}),
      ...(payment.deliveryCity ? { deliveryCity: payment.deliveryCity } : {}),
      ...(payment.deliveryZone ? { deliveryZone: payment.deliveryZone } : {}),
      ...(payment.deliveryMode ? { deliveryMode: payment.deliveryMode } : {}),
      ...(payment.deliveryQuoteId ? { deliveryQuoteId: payment.deliveryQuoteId } : {}),
      ...(Number.isSafeInteger(payment.courierFee) ? { courierFee: payment.courierFee } : {}),
      ...(payment.affiliateAllocations?.[sellerUid] ? { affiliateCommission: payment.affiliateAllocations[sellerUid]?.amount, sellerNetTotal: Math.max(0, items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0) + shippingTotal - discount - (payment.affiliateAllocations[sellerUid]?.amount ?? 0)) } : {}),
      paymentProvider: payment.provider,
      status: "pending_payment",
      createdAt: payment.createdAt,
    };
    if (discount !== 0) {
      order.discount = discount;
    }
    if (shippingTotal > 0) {
      order.shippingTotal = shippingTotal;
    }
    buyerOrders[id] = order;
    const sellerOrders = (state.sellerOrders[sellerUid] ??= {});
    sellerOrders[id] = { ...order };
  }
}

export function expirePayment(
  state: ShopPaymentState,
  uid: string,
  id: string,
  now: number,
): boolean {
  const payment = state.payments?.[uid]?.[id];
  if (payment === undefined || payment.status === "paid" || payment.expiresAt > now) {
    return false;
  }
  payment.status = "failed";
  payment.providerMessage = "Paiement expiré après 30 minutes sans confirmation.";
  releaseCheckoutLock(state, uid, id);
  const inventory = state.inventory ?? {};
  for (const [productId, reservations] of Object.entries(inventory)) {
    inventory[productId] = omitKey(reservations, id);
  }
  releasePromotionReservation(state, payment);
  const linkedOrders = [
    ...Object.entries(state.buyerOrders?.[uid] ?? {}),
    ...Object.values(state.sellerOrders ?? {}).flatMap((orders) => Object.entries(orders)),
  ];
  for (const [orderId, order] of linkedOrders) {
    if (belongsToPayment(orderId, id) && order.status === "pending_payment") {
      order.status = "expired";
    }
  }
  return true;
}

export function failPayment(
  state: ShopPaymentState,
  uid: string,
  id: string,
  now: number,
  message: string,
): boolean {
  const payment = state.payments?.[uid]?.[id];
  if (payment === undefined || payment.status === "paid" || payment.status === "failed") {
    return false;
  }
  payment.status = "failed";
  payment.providerMessage = message.slice(0, 240);
  payment.lastCheckedAt = now;
  releaseCheckoutLock(state, uid, id);
  const inventory = state.inventory ?? {};
  for (const [productId, reservations] of Object.entries(inventory)) {
    inventory[productId] = omitKey(reservations, id);
  }
  releasePromotionReservation(state, payment);
  const linkedOrders = [
    ...Object.entries(state.buyerOrders?.[uid] ?? {}),
    ...Object.values(state.sellerOrders ?? {}).flatMap((orders) => Object.entries(orders)),
  ];
  for (const [orderId, order] of linkedOrders) {
    if (belongsToPayment(orderId, id) && order.status === "pending_payment") {
      order.status = "expired";
    }
  }
  return true;
}

export function confirmationMessage(purpose: PaymentRecord["purpose"]): string {
  if (purpose === "verified_badge") {
    return "Votre badge vérifié est actif.";
  }
  if (purpose === "shop_creation") {
    return "Votre droit de création de boutique est actif.";
  }
  return "Votre achat est confirmé. Retrouvez-le dans Mes achats.";
}

// Grants the purchased products and takes them out of stock; true when a product is out of stock.
function grantCart(
  state: ShopPaymentState,
  payment: PaymentRecord,
  uid: string,
  now: number,
): boolean {
  state.library ??= {};
  const library = (state.library[uid] ??= {});
  let backorder = false;
  for (const item of payment.items) {
    library[item.productId] = {
      productId: item.productId,
      title: item.title,
      sellerUid: item.sellerUid,
      active: true,
      paymentId: payment.id,
      grantedAt: now,
      type: item.type,
    };
    const product = state.products?.[item.productId];
    // Confidentialité : la fiche produit est lisible par tout le monde. Aucun compteur de ventes
    // n'y est écrit, et un ancien compteur est retiré au passage. Le vendeur retrouve ses ventes
    // dans ses commandes privées (sellerOrders), lisibles par lui seul.
    if (product !== undefined && product.soldCount !== undefined) {
      delete product.soldCount;
    }
    const stock = product?.stock;
    if (
      item.type === "physique" &&
      product !== undefined &&
      stock !== undefined &&
      stock !== null
    ) {
      if (stock >= item.quantity) {
        product.stock = stock - item.quantity;
      } else {
        backorder = true;
      }
    }
    const reservations = state.inventory?.[item.productId];
    if (state.inventory !== undefined && reservations !== undefined) {
      state.inventory[item.productId] = omitKey(reservations, payment.id);
    }
  }
  return backorder;
}

export function settleVerifiedPayment(
  state: ShopPaymentState,
  uid: string,
  id: string,
  now: number,
  providerTransaction: string,
): boolean {
  const payment = state.payments?.[uid]?.[id];
  if (payment === undefined || payment.status === "paid") {
    return false;
  }
  payment.status = "paid";
  payment.verifiedAt = now;
  payment.providerTransaction = providerTransaction;
  if (payment.promotionId !== undefined && payment.promotionSellerUid !== undefined) {
    state.promotionUses ??= {};
    const uses = (state.promotionUses[payment.promotionSellerUid] ??= {});
    uses[payment.promotionId] = (uses[payment.promotionId] ?? 0) + 1;
    releasePromotionReservation(state, payment);
  }
  state.entitlements ??= {};
  state.badges ??= {};
  state.notifications ??= {};
  const { notifications } = state;
  if (payment.purpose === "shop_creation") {
    const rights = (state.entitlements[uid] ??= {});
    rights.shopCreation = {
      status: payment.amount === 0 ? "vip_included" : "paid",
      amount: payment.amount,
      paymentId: id,
    };
  }
  if (payment.purpose === "verified_badge") {
    state.badges[uid] = renewBadge(state.badges[uid], now);
  }
  if (payment.purpose === "cart") {
    const backorder = grantCart(state, payment, uid, now);
    for (const sellerUid of Object.keys(splitBySeller(payment.items))) {
      const orderId = `${id}-${sellerUid}`;
      const orders = [
        state.buyerOrders?.[uid]?.[orderId],
        state.sellerOrders?.[sellerUid]?.[orderId],
      ];
      for (const order of orders) {
        if (order !== undefined) {
          order.status = "paid";
          order.paidAt = now;
          order.fulfillmentStatus = backorder ? "backorder_review" : "awaiting_fulfillment";
        }
      }
      const allocation = payment.affiliateAllocations?.[sellerUid];
      if (allocation && payment.affiliateUid && payment.affiliateCode) {
        state.affiliateCommissions ??= {};
        const affiliateRows = (state.affiliateCommissions[payment.affiliateUid] ??= {});
        if (affiliateRows[orderId] === undefined) {
          affiliateRows[orderId] = {
            id: orderId, affiliateUid: payment.affiliateUid, affiliateCode: payment.affiliateCode,
            buyerUid: uid, sellerUid, orderId, paymentId: id, amount: allocation.amount,
            subtotal: allocation.subtotal, rate: allocation.rate, productTitles: allocation.productTitles, createdAt: now,
          };
        }
      }
      const sellerNotifications = (notifications[sellerUid] ??= {});
      sellerNotifications[id] = {
        title: "Nouvelle vente confirmée",
        message: "Une commande a été payée. Consultez vos commandes pour la livraison.",
        read: false,
        createdAt: now,
      };
    }
  }
  const buyerNotifications = (notifications[uid] ??= {});
  buyerNotifications[id] = {
    title: "Paiement confirmé",
    message: confirmationMessage(payment.purpose),
    read: false,
    createdAt: now,
  };
  releaseCheckoutLock(state, uid, id);
  return true;
}
