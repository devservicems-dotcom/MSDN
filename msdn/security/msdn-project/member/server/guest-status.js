import { komipayStatusRequestBodies, statusLookupMiss } from "./_komipay-response.js";
import { readProviderJson } from "./_komipay-response.js";
// Vérifie une commande publique uniquement auprès du prestataire enregistré sur cette commande.
import {
  adminApp, getDatabase, json, komipayToken, settleGuestOrder,
  paymentStatusDecision, supportsTransactionStatus,
  moneyfusionStatusUrl, moneyfusionGet, moneyfusionVerifiedData,
  moneyfusionMatchesOrder, moneyfusionStatusDecision, moneyfusionSummary,
  guestRateLimit,
} from "./_guest-market.js";

export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const reference = String(body?.reference || "").trim();
    if (!/^MSDN-guest-[A-Za-z0-9_-]{8,120}$/.test(reference)) return json({ message: "Référence de paiement invalide." }, 400);
    const db = getDatabase(adminApp());
    const rate = await guestRateLimit(db, req, "publicGuestStatus", 180);
    if (!rate.allowed) return json({ ok: true, reference, status: "pending", message: "Trop de vérifications rapprochées. Réessaie dans une minute." }, 429);
    const orderRef = db.ref(`msdn/v3/guestOrders/${reference}`);
    const order = (await orderRef.get()).val();
    if (!order) return json({ message: "Commande introuvable." }, 404);
    const provider = String(order.provider || (order.methodCode === "moneyfusion" ? "moneyfusion" : "komipay")).toLowerCase();
    const providerName = provider === "moneyfusion" ? "MoneyFusion" : "KomiPay";
    const reveal = (o) => ({ ok: true, reference, provider, status: "paid", title: o.title, amount: o.amount, sellerName: o.sellerName, sellerWhatsapp: o.sellerWhatsapp || "", downloadUrl: o.fileUrl ? "/fn/guest-download?reference=" + encodeURIComponent(reference) : "", message: `Paiement confirmé par ${providerName}. ${o.fileUrl ? "Ton fichier est disponible." : "Le vendeur a été crédité ; utilise ses coordonnées pour organiser la livraison."}` });
    if (order.status === "paid") return json(reveal(order));
    if ((order.status === "failed" || order.status === "expired") && order.providerTerminal === true) return json({ ok: false, reference, provider, status: order.status, message: order.providerMessage || (order.status === "expired" ? "Paiement expiré après 30 minutes sans confirmation. Tu peux créer une nouvelle commande." : `Paiement refusé explicitement par ${providerName}.`) });

    if (provider === "moneyfusion") {
      const statusUrl = moneyfusionStatusUrl(order.moneyfusionToken);
      if (!statusUrl) return json({ ok: true, reference, provider, status: "pending", manualReviewRequired: true, message: order.initiationUnknown ? "La réponse de MoneyFusion n’a pas été reçue. La commande reste à vérifier ; ne repaie pas." : "Le jeton MoneyFusion est absent ou invalide. Contacte le support avec cette référence sans repayer." });
      let sr, raw = {};
      try {
        sr = await moneyfusionGet(statusUrl);
        raw = await readProviderJson(sr);
        if (!sr.ok) {
          const alternate = statusUrl.replace("https://pay.moneyfusion.net/", "https://www.pay.moneyfusion.net/");
          if (alternate !== statusUrl) { sr = await moneyfusionGet(alternate, { timeoutMs: 10000 }); raw = await readProviderJson(sr); }
        }
      } catch {
        await orderRef.update({ lastCheckedAt: Date.now(), providerCheckTimeout: true });
        return json({ ok: true, reference, provider, status: "pending", message: "MoneyFusion est momentanément injoignable. Ne repaie pas ; réessaie la vérification plus tard." });
      }
      const verified = moneyfusionVerifiedData(raw, { httpOk: Boolean(sr?.ok) });
      if (!verified.ok) {
        await orderRef.update({ lastCheckedAt: Date.now(), moneyfusionCheckUnavailable: true, moneyfusionCheckReason: verified.reason });
        return json({ ok: true, reference, provider, status: "pending", manualReviewRequired: true, message: "MoneyFusion n’a pas fourni de confirmation exploitable. Aucun paiement n’est validé et aucun crédit n’a été effectué." });
      }
      const data = verified.data;
      const match = moneyfusionMatchesOrder(data, order, reference);
      if (!match.ok) {
        const summary = moneyfusionSummary(data, "guest-status");
        await orderRef.update({ status: "pending", lastCheckedAt: Date.now(), moneyfusionValidation: match.reason, moneyfusionManualReviewRequired: true, moneyfusionSummary: summary, updatedAt: Date.now() });
        const mismatch = match.reason === "amount_mismatch";
        return json({ ok: true, reference, provider, status: "pending", manualReviewRequired: true, diagnostic: match.reason, expectedAmount: match.expected, receivedAmount: Number.isFinite(match.actual) ? match.actual : null, message: mismatch ? `MoneyFusion a renvoyé un montant différent de la commande (attendu ${match.expected} FCFA, reçu ${Number.isFinite(match.actual) ? match.actual : "inconnu"} FCFA). Aucun crédit n’a été effectué. Ne repaie pas ; transmets cette référence au support.` : "La réponse MoneyFusion ne correspond pas à cette commande. Aucun crédit n’a été effectué ; contacte le support sans repayer." });
      }
      const decision = moneyfusionStatusDecision(data.statut);
      if (decision === "success") {
        const now = Date.now();
        await orderRef.update({ moneyfusionSummary: moneyfusionSummary(data, "guest-status"), lastCheckedAt: now });
        await settleGuestOrder(db, reference, order, now);
        const fresh = (await orderRef.get()).val() || order;
        return json(reveal(fresh));
      }
      if (decision === "failed") {
        await orderRef.update({ status: "failed", providerTerminal: true, updatedAt: Date.now(), providerMessage: "MoneyFusion a confirmé un paiement échoué ou annulé." });
        return json({ ok: false, reference, provider, status: "failed", message: "MoneyFusion a confirmé un paiement échoué ou annulé. Aucun crédit n’a été effectué." });
      }
      await orderRef.update({ lastCheckedAt: Date.now(), moneyfusionSummary: moneyfusionSummary(data, "guest-status") });
      return json({ ok: true, reference, provider, status: "pending", message: "MoneyFusion n’a pas encore confirmé le paiement. Termine le règlement puis vérifie à nouveau." });
    }

    if (provider !== "komipay") return json({ ok: true, reference, status: "pending", manualReviewRequired: true, message: "Prestataire inconnu pour cette commande. Contacte le support MSDN avant toute nouvelle tentative." });
    if (!supportsTransactionStatus(order.methodCode)) {
      return json({ ok: true, reference, provider, status: "pending", manualReviewRequired: true, message: "KomiPay n’a pas fourni de référence technique vérifiable. La commande reste en attente ; ne repaie pas et transmets la référence MSDN au support." });
    }
    const kp = await komipayToken();
    if (kp.error) return kp.error;
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 9000);
    let sr, sd = {};
    try {
      // reference_transaction en priorité ; sinon la référence de commande MSDN, sous les deux formes acceptées par KomiPay.
      for (const statusBody of komipayStatusRequestBodies(kp.apiKey, { referenceTransaction: order.referenceTransaction, referenceExterne: order.providerReferenceExterne || reference })) {
        sr = await fetch(`${kp.base}/check-transaction-status`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${kp.token}` }, body: JSON.stringify(statusBody), signal: controller.signal });
        sd = await readProviderJson(sr);
        if (!statusLookupMiss(sd)) break;
      }
    } catch (err) {
      if (err?.name === "AbortError") return json({ ok: true, reference, provider, status: "pending", message: "KomiPay n’a pas encore confirmé le paiement. Termine l’authentification 3-D Secure puis vérifie à nouveau." });
      throw err;
    } finally { clearTimeout(timer); }
    const decision = paymentStatusDecision(sd, { httpOk: sr.ok });
    if (decision === "success" && order.methodCode === "bank_card") {
      const values = [sd?.dataTransaction?.montant_total, sd?.data?.dataTransaction?.montant_total, sd?.data?.montant_total, sd?.montant_total];
      const reported = values.map(Number).find(Number.isSafeInteger);
      const expected = Number(order.amount);
      if (reported === undefined || !Number.isSafeInteger(expected) || reported !== expected) {
        await orderRef.update({ status: "pending", lastCheckedAt: Date.now(), cardAmountMismatch: reported !== undefined, cardAmountUnverified: reported === undefined, cardReportedAmount: reported === undefined ? null : reported, cardExpectedAmount: expected, manualReviewRequired: true });
        const received = reported === undefined ? "non communiqué par KomiPay" : `${reported} FCFA`;
        return json({ ok: true, reference, provider, status: "pending", manualReviewRequired: true, expectedAmount: expected, receivedAmount: reported === undefined ? null : reported, message: `Le montant de cette transaction n’a pas pu être vérifié exactement auprès de KomiPay (attendu ${expected} FCFA, reçu : ${received}). Aucun crédit n’a été effectué. Ne repaie pas ; contacte le support.` });
      }
    }
    if (decision === "success") {
      const now = Date.now();
      await settleGuestOrder(db, reference, order, now);
      const fresh = (await orderRef.get()).val() || order;
      return json(reveal(fresh));
    }
    if (decision === "failed") {
      await orderRef.update({ status: "failed", providerTerminal: true, updatedAt: Date.now(), providerMessage: "KomiPay a refusé ou annulé le paiement." });
      return json({ ok: false, reference, provider, status: "failed", message: "KomiPay a refusé ou annulé le paiement. Aucun crédit n’a été effectué." });
    }
    await orderRef.update({ lastCheckedAt: Date.now() });
    return json({ ok: true, reference, provider, status: "pending", message: "KomiPay n’a pas encore confirmé le paiement. Réessaie la vérification dans un instant." });
  } catch (e) {
    console.error("guest-status", String(e?.message || e).slice(0, 180));
    return json({ message: "Vérification impossible pour le moment. Réessaie dans un instant." }, 500);
  }
}
