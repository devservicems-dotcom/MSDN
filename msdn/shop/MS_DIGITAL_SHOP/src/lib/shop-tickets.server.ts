import { z } from "zod";

import { constantTimeEqual, firebaseAdmin, webhookSignature } from "./firebase-admin.server";
import { decodeShopState, paymentRecordSchema, shopTicketSchema } from "./shop-state";
import type { ShopTicket } from "./shop-state";
import { ADMIN_UID } from "./shop-logic";

const ROOT = "msdn/v3/shop";

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function ticketRecordId(paymentId: string, productId: string, seat: number): string {
  return `ticket_${paymentId}_${productId}_${seat}`;
}

export async function ticketQrToken(ticket: Pick<ShopTicket, "id" | "buyerUid" | "paymentId" | "productId">): Promise<string> {
  return webhookSignature(ticket.buyerUid, `ticket:${ticket.id}:${ticket.paymentId}:${ticket.productId}`);
}

/** Idempotently creates one unique event ticket per paid ticketed formation product. */
export async function issuePaidTickets(uid: string, paymentId: string): Promise<number> {
  const admin = await firebaseAdmin();
  const payment = await admin.read(`${ROOT}/payments/${uid}/${paymentId}`, paymentRecordSchema);
  if (!payment || payment.uid !== uid || payment.id !== paymentId || payment.status !== "paid") return 0;

  const rows: ShopTicket[] = [];
  for (const item of payment.items) {
    if (!item.ticketingEnabled || item.type !== "formation") continue;
    const quantity = Math.floor(Number(item.quantity) || 0);
    // Bound ticket issuance to avoid oversized or corrupted payment records.
    if (quantity < 1 || quantity > 100) throw new Error("Quantité de billets invalide. Contactez l’assistance.");
    for (let seat = 1; seat <= quantity; seat++) {
      const id = ticketRecordId(paymentId, item.productId, seat);
      if (!/^[A-Za-z0-9_-]{1,300}$/u.test(id)) throw new Error("Identifiant de billet invalide.");
      const token = await ticketQrToken({ id, buyerUid: uid, paymentId, productId: item.productId });
      rows.push({
        id,
        paymentId,
        productId: item.productId,
        buyerUid: uid,
        sellerUid: item.sellerUid,
        title: item.title,
        ticketNo: seat,
        ...(item.eventDate ? { eventDate: item.eventDate } : {}),
        ...(item.eventLocation ? { eventLocation: item.eventLocation } : {}),
        tokenHash: await sha256Hex(token),
        status: "valid",
        issuedAt: payment.verifiedAt ?? Date.now(),
      });
    }
  }
  if (rows.length === 0) return 0;
  return admin.transaction(ROOT, decodeShopState, (state) => {
    state.tickets ??= {};
    let created = 0;
    for (const ticket of rows) {
      if (!state.tickets[ticket.id]) {
        state.tickets[ticket.id] = ticket;
        created++;
      }
    }
    return created;
  });
}

export async function listBuyerTickets(uid: string): Promise<Array<ShopTicket & { qrToken: string; checkinPath: string }>> {
  const admin = await firebaseAdmin();
  const schema = z.record(z.string(), shopTicketSchema);
  const raw = await admin.read(`${ROOT}/tickets`, schema);
  const tickets = Object.values(raw ?? {}).filter((ticket) => ticket.buyerUid === uid);
  return Promise.all(tickets.map(async (ticket) => {
    const qrToken = await ticketQrToken(ticket);
    return {
      ...ticket,
      qrToken,
      checkinPath: `/shop/ticket-checkin?ticketId=${encodeURIComponent(ticket.id)}&token=${encodeURIComponent(qrToken)}`,
    };
  }));
}

export async function checkInTicket(uid: string, ticketId: string, token: string): Promise<{ ok: true; title: string; usedAt: number }> {
  const admin = await firebaseAdmin();
  const ticketPath = `${ROOT}/tickets/${ticketId}`;
  const current = await admin.read(ticketPath, shopTicketSchema);
  if (!current) throw new Error("Billet introuvable.");
  if (uid !== current.sellerUid && uid !== ADMIN_UID) throw new Error("Seul le vendeur de l’événement peut valider ce billet.");
  const expected = await ticketQrToken(current);
  const suppliedHash = await sha256Hex(token);
  if (!constantTimeEqual(expected, token) || !constantTimeEqual(current.tokenHash, suppliedHash)) {
    throw new Error("QR Code invalide ou falsifié.");
  }
  const usedAt = Date.now();
  return admin.transaction(ROOT, decodeShopState, (state) => {
    const ticket = state.tickets?.[ticketId];
    if (!ticket) throw new Error("Billet introuvable.");
    if (ticket.sellerUid !== uid && uid !== ADMIN_UID) throw new Error("Accès non autorisé.");
    if (!constantTimeEqual(ticket.tokenHash, suppliedHash)) throw new Error("QR Code invalide.");
    if (ticket.status !== "valid") throw new Error("Ce billet a déjà été utilisé ou annulé.");
    ticket.status = "used";
    ticket.usedAt = usedAt;
    ticket.usedByUid = uid;
    return { ok: true as const, title: ticket.title, usedAt };
  });
}
