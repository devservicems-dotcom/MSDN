import { moneyfusionTokenIndexPath } from './_moneyfusion.js';
import { parseProviderBody, readProviderJson, cardRedirectFrom } from "./_komipay-response.js";
// Checkout public MSDN : carte Visa/Mastercard par KomiPay ou MoneyFusion.
// Les secrets de prestataire restent côté serveur ; aucun numéro de carte/CVV n'est enregistré.
import {
  adminApp, getDatabase, json, env, GUEST_METHODS, methodEnabled, normalizeGuestPhone,
  safeCardNumber, normalizeGuestExpiry, guestBrowserInfo, findPublishedProduct, productView,
  komipayToken, initiationDecision, transactionReference, deepFindReference, redirectFrom,
  safeKomiPayRedirect, safeCardAuthRedirect, deepFindRedirect, providerFailureMessage, encryptedCvvFrom, moneyfusionApiUrl,
  moneyfusionPayload, moneyfusionWebhookUrl, moneyfusionStatusUrl, moneyfusionRedirectAllowed,
  moneyfusionExactUrl, moneyfusionPost, guestRateLimit,
} from "./_guest-market.js";

function clean(v, max = 120) { return String(v || "").replace(/[\u0000-\u001f<>]/g, "").trim().replace(/\s+/g, " ").slice(0, max); }
function validEmail(v) { const s = String(v || "").trim().toLowerCase(); return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : ""; }
function newReference() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  const secret = Array.from(bytes).map(b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `MSDN-guest-${Date.now()}-${secret}`;
}
function cardBrand(data) {
  const raw = String(data?.dataTransaction?.carte || data?.data?.dataTransaction?.carte || data?.data?.carte || data?.carte || "").toUpperCase();
  if (raw.includes("VISA")) return "Visa";
  if (raw.includes("MASTER")) return "Mastercard";
  return "Visa / Mastercard";
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  let cardNumber = "", cardExpiry = "", cvv = "", encryptedCvv = "", payload = null;
  try {
    const body = await req.json().catch(() => ({}));
    const productId = clean(body?.productId, 160);
    if (!/^[A-Za-z0-9_-]{6,160}$/.test(productId)) return json({ message: "Produit invalide." }, 400);
    const firstName = clean(body?.firstName, 60), lastName = clean(body?.lastName, 60);
    const payerName = clean(body?.payerName || `${firstName} ${lastName}`, 120);
    const payerEmail = validEmail(body?.email);
    const payerPhone = normalizeGuestPhone(body?.payerPhone);
    const methodCode = String(body?.paymentMethod || body?.mobileMoney || "").trim().toLowerCase();
    const method = GUEST_METHODS[methodCode];
    if (payerName.length < 2) return json({ message: "Renseigne ton prénom et ton nom." }, 400);
    if (!payerEmail) return json({ message: "Renseigne une adresse e-mail valide pour le reçu et le suivi." }, 400);
    if (!payerPhone) return json({ message: "Numéro invalide. Utilise le format +227XXXXXXXX." }, 400);
    if (methodCode === "bank_card") return json({ code: "CARD_NOT_ACCEPTED", message: "Le paiement par carte bancaire n’est plus proposé. Choisis Mobile Money." }, 400);
    if (!method || methodCode !== "moneyfusion") return json({ message: "Choisis Mobile Money pour payer." }, 400);
    if (!methodEnabled(methodCode)) {
      const provider = method.provider === "moneyfusion" ? "MoneyFusion" : "KomiPay";
      return json({ code: "METHOD_DISABLED", provider, message: `${provider} n’est pas activé ou configuré côté serveur. Aucun paiement n’a été lancé.` }, 503);
    }

    const db = getDatabase(adminApp());
    const rate = await guestRateLimit(db, req, "publicGuestCheckout", 8);
    if (!rate.allowed) return json({ message: "Trop de tentatives d’achat. Réessaie plus tard." }, 429);
    const raw = await findPublishedProduct(db, productId);
    if (!raw) return json({ message: "Produit introuvable ou retiré." }, 404);
    const p = productView(raw, productId);
    if (!p.isEbook) return json({ code: "GUEST_EBOOK_ONLY", message: "Le paiement invité est réservé aux e-books numériques. Pour ce produit, contacte le vendeur ou connecte-toi à ton espace MSDN." }, 403);
    if (!p.fileUrl && p.isEbook && p.paymentProvider !== "chariow") {
      const privateFile = (await db.ref(`msdn/v3/privateEbooks/${productId}`).get()).val();
      const privateUrl = String(privateFile?.fileUrl || "").trim();
      try { const parsed = new URL(privateUrl); if (parsed.protocol === "https:" && parsed.hostname === "res.cloudinary.com") p.fileUrl = parsed.href; } catch {}
    }
    if (p.paymentProvider === "chariow") return json({ code: "CHARIOW_CHECKOUT_REQUIRED", message: "Ce produit appartient à une boutique Chariow : utilise le formulaire Chariow de cette fiche. Le paiement ne passe pas par KomiPay ni MoneyFusion MSDN." }, 409);
    if (!Number.isSafeInteger(p.price) || p.price <= 0) return json({ message: "Le prix de ce produit n’est pas payable. Contacte le vendeur." }, 422);
    if (!/^[A-Za-z0-9:_-]{6,160}$/.test(p.sellerUid)) return json({ message: "Le vendeur n’est pas correctement configuré. Contacte le support MSDN." }, 422);
    const sellerSnap = await db.ref(`msdn/v3/users/${p.sellerUid}`).get();
    if (!sellerSnap.exists()) return json({ message: "Le compte du vendeur est introuvable. Contacte le support MSDN." }, 409);

    if (method.card) {
      cardNumber = safeCardNumber(body?.card?.number);
      cardExpiry = normalizeGuestExpiry(body?.card?.expiry);
      cvv = String(body?.card?.cvv || "").replace(/\D/g, "");
      if (!cardNumber || !cardExpiry || !/^\d{3,4}$/.test(cvv)) return json({ message: "Vérifie le numéro de carte, la date d’expiration et le CVV." }, 400);
    }

    const reference = newReference(), now = Date.now();
    const order = {
      reference, productId, title: p.title, amount: p.price, currency: "XOF",
      sellerUid: p.sellerUid, sellerName: p.sellerName, sellerWhatsapp: p.sellerWhatsapp,
      fileUrl: p.fileUrl || "", payerName, payerEmail, payerPhone,
      method: method.label, methodCode, provider: method.provider, recipient: method.provider === "moneyfusion" ? "MoneyFusion" : "KomiPay",
      status: "pending", createdAt: now, updatedAt: now, guest: true, referenceExterne: reference,
    };
    await db.ref(`msdn/v3/guestOrders/${reference}`).set(order);

    if (method.fusion) {
      const apiUrl = moneyfusionApiUrl();
      if (!apiUrl) return json({ message: "MoneyFusion n’est pas configuré côté serveur. Aucun paiement n’a été lancé.", code: "MONEYFUSION_ENV_MANQUANTE" }, 503);
      const origin = new URL(req.url).origin;
      const returnUrl = new URL(`/produit/?id=${encodeURIComponent(productId)}&reference=${encodeURIComponent(reference)}&provider=moneyfusion&payment_return=1`, origin).href;
      const fusionPayload = moneyfusionPayload({ amount: p.price, article: p.title, userId: "guest", orderId: reference, phone: payerPhone, name: payerName, returnUrl, webhookUrl: moneyfusionWebhookUrl(origin) });
      let response, data = {};
      try { response = await moneyfusionPost(apiUrl, fusionPayload); data = await response.json().catch(() => ({})); }
      catch {
        await db.ref(`msdn/v3/guestOrders/${reference}`).update({ initiationUnknown: true, providerMessage: "Réponse MoneyFusion non récupérée.", updatedAt: Date.now() });
        return json({ ok: true, reference, provider: "moneyfusion", status: "pending", manualReviewRequired: true, amount: p.price, message: "La réponse de MoneyFusion est incertaine. La commande est conservée pour vérification. Ne paie pas une deuxième fois." }, 202);
      }
      const token = String(data?.token || data?.data?.tokenPay || "").trim();
      const redirectUrl = moneyfusionExactUrl(String(data?.url || data?.data?.url || data?.data?.payment_url || "").trim());
      if (!response.ok || data?.statut !== true || !moneyfusionStatusUrl(token) || !moneyfusionRedirectAllowed(redirectUrl)) {
        const message = clean(data?.message || data?.data?.message || "MoneyFusion n’a pas retourné un lien officiel valide.", 220);
        await db.ref(`msdn/v3/guestOrders/${reference}`).update({ status: "failed", providerTerminal: true, providerMessage: message, updatedAt: Date.now() });
        return json({ ok: false, reference, provider: "moneyfusion", status: "failed", message: `${message} Aucun paiement MSDN n’a été confirmé.` }, 502);
      }
      await db.ref(`msdn/v3/guestOrders/${reference}`).update({ moneyfusionToken: token, redirectUrl, providerInitiatedAt: Date.now(), updatedAt: Date.now() });
      await db.ref(moneyfusionTokenIndexPath(token)).set({ guest: true, reference, createdAt: Date.now() }).catch(() => {});
      return json({ ok: true, reference, provider: "moneyfusion", status: "pending", redirectUrl, amount: p.price, message: `Commande créée chez MoneyFusion pour ${p.price.toLocaleString("fr-FR")} FCFA. Termine le paiement sur la page sécurisée MoneyFusion ; MSDN vérifiera ensuite cette commande auprès de MoneyFusion.` }, 202);
    }

    const kp = await komipayToken();
    if (kp.error) return kp.error;
    const keypass = env("KOMIPAY_", "KEYPASS");
    const apiBase = kp.base;
    const encResponse = await fetch(`${apiBase}/crypt-cvv`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${kp.token}`, keypass },
      body: JSON.stringify({ api_key: kp.apiKey, cvv_number: cvv }), signal: AbortSignal.timeout(15000),
    });
    const enc = await readProviderJson(encResponse);
    encryptedCvv = encryptedCvvFrom(enc);
    if (!encResponse.ok || enc?.statut !== true || Number(enc?.code) !== 200 || !encryptedCvv) {
      await db.ref(`msdn/v3/guestOrders/${reference}`).update({ status: "failed", providerTerminal: true, providerMessage: "KomiPay n’a pas pu chiffrer le CVV.", updatedAt: Date.now() });
      return json({ message: "KomiPay n’a pas pu sécuriser les données de carte. Aucun paiement n’a été lancé.", code: "KOMIPAY_CVV_ENCRYPTION_FAILED" }, 502);
    }

    payload = {
      mobile_money: "bank_card", api_key: kp.apiKey, nom_prenom_payeur: payerName,
      numero_carte_bancaire: cardNumber, date_expiration: cardExpiry, cvv_number: encryptedCvv,
      montant_a_payer: String(p.price), reference_externe: reference, ...guestBrowserInfo(body?.browserInfo),
    };
    let pr, pd = {}, rawBody = "";
    try {
      pr = await fetch(`${apiBase}/b2c_standard`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${kp.token}`, keypass }, body: JSON.stringify(payload), signal: AbortSignal.timeout(60000) });
      rawBody = await pr.text().catch(() => "");
      pd = parseProviderBody(rawBody).data;
    } catch {
      await db.ref(`msdn/v3/guestOrders/${reference}`).update({ initiationUnknown: true, manualReviewRequired: true, providerMessage: "Réponse KomiPay non récupérée.", updatedAt: Date.now() });
      return json({ ok: true, reference, provider: "komipay", status: "pending", manualReviewRequired: true, amount: p.price, message: "La réponse de KomiPay est incertaine. Ne repaie pas ; la commande reste enregistrée pour vérification." }, 202);
    } finally {
      cardNumber = ""; cardExpiry = ""; cvv = ""; encryptedCvv = ""; payload = null;
    }
    if (!rawBody.trim() || !pd || typeof pd !== "object" || Array.isArray(pd) || !Object.keys(pd).length) {
      await db.ref(`msdn/v3/guestOrders/${reference}`).update({ initiationUnknown: true, manualReviewRequired: true, providerMessage: "Réponse KomiPay vide ou illisible.", updatedAt: Date.now() });
      return json({ ok: true, reference, provider: "komipay", status: "pending", manualReviewRequired: true, amount: p.price, message: "KomiPay a renvoyé une réponse vide ou illisible. Ne repaie pas ; contacte le support avec la référence affichée." }, 202);
    }
    const decision = initiationDecision(pd, { httpOk: pr.ok, httpStatus: pr.status });
    if (decision === "failed") {
      const message = providerFailureMessage(pd).slice(0, 240);
      await db.ref(`msdn/v3/guestOrders/${reference}`).update({ status: "failed", providerTerminal: true, providerMessage: message, updatedAt: Date.now() });
      return json({ ok: false, reference, provider: "komipay", status: "failed", message }, 400);
    }
    const referenceTransaction = transactionReference(pd, { exclude: [reference] }) || "";
    const cardRedirect = cardRedirectFrom(pd);
    const redirectRaw = cardRedirect.raw, redirectUrl = cardRedirect.url || "";
    const providerReferenceExterne = reference;
    await db.ref(`msdn/v3/guestOrders/${reference}`).update({
      referenceTransaction, providerReferenceExterne, redirectUrl, cardBrand: cardBrand(pd),
      providerInitiatedAt: Date.now(), updatedAt: Date.now(), referenceMissing: !referenceTransaction,
      ...(redirectRaw && !redirectUrl ? { redirectRejected: true } : {}),
    });
    return json({ ok: true, reference, provider: "komipay", status: "pending", referenceTransaction: referenceTransaction || null, redirectUrl: redirectUrl || null, amount: p.price, message: referenceTransaction ? `Demande carte créée chez KomiPay pour ${p.price.toLocaleString("fr-FR")} FCFA. Termine l’authentification 3-D Secure si elle est affichée. MSDN vérifiera ensuite la confirmation auprès de KomiPay.` : (redirectUrl ? "Termine l’authentification 3-D Secure affichée. MSDN vérifiera ensuite le paiement avec la référence de ta commande." : "KomiPay a accepté la demande. MSDN vérifie le paiement avec la référence de ta commande ; ne repaie pas."), manualReviewRequired: false }, 202);
  } catch (e) {
    console.error("guest-checkout", String(e?.message || e).replace(/(?:\d[ -]?){13,19}/g, "[numéro masqué]").slice(0, 180));
    return json({ message: "Paiement indisponible pour le moment. Réessaie dans un instant ou contacte le support MSDN." }, 500);
  } finally {
    cardNumber = ""; cardExpiry = ""; cvv = ""; encryptedCvv = ""; payload = null;
  }
}
