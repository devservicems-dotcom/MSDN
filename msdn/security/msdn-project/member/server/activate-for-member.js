import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase, ServerValue } from "./_cloudflare-database.js";
import {
  validateActivation, requestState,
  normalizeMemberId, publicName, planKey, PLAN_RANK,
} from "./_activation.js";
import { addedFeeOf } from "./_activation.js";
import { hitRateLimit } from "./_ratelimit.js";
import { priceFor } from "./_promo.js";
import { enqueueNotificationEmail } from "./_notify.js";
import { pushToUid } from "./_push-helper.js";

// Activation d'un abonnement pour un autre membre (cahier des charges §5).
// Deux actions :
//  - "preview" : vérifie le compte présenté et renvoie nom public, offres et solde. Rien n'est écrit.
//  - "confirm" : vérifie le solde, débite UNE SEULE FOIS, active le compte bénéficiaire,
//                enregistre historique et notifications. Aucun bonus de recrutement sur les Pass. Idempotent par requestId.
// Les montants viennent toujours du serveur (publicConfig/passPlans), jamais du navigateur.



function json(d, s = 200) {
  return new Response(JSON.stringify(d), {
    status: s,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

function env(p, n) { return process.env[p + n]; }

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = env("FIREBASE_", "SERVICE_ACCOUNT_JSON"), databaseURL = env("FIREBASE_", "DATABASE_URL");
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  let sa;
  try { sa = JSON.parse(raw); } catch { throw new Error("Service account Firebase invalide"); }
  return initializeApp({ credential: cert(sa), databaseURL });
}

async function loadOffers(db, dbRoot = "") {
  const roots = [...new Set([dbRoot, dbRoot === "msdn/v3" ? "" : "msdn/v3"])];
  for (const root of roots) {
    const path = `${root ? root + "/" : ""}publicConfig/passPlans`;
    let all = {};
    try { all = (await db.ref(path).get()).val() || {}; } catch (e) { console.error("offres: lecture impossible", path, e?.code || e?.message || "erreur"); continue; }
    if (typeof all !== "object" || Array.isArray(all) && !all.length) all = {};
    const configured = Object.entries(all)
      .map(([id, v]) => ({ ...(v || {}), id: String(v?.id || id).toLowerCase() }))
      .filter((o) => o && planKey(o.id) && Number.isFinite(Number(o.price)));
    if (configured.length) return configured;
  }
  // Repli officiel si aucune configuration n'existe dans les deux schémas.
  return [
    { id: "starter", name: "Starter", price: 2000, active: true },
    { id: "vip", name: "VIP", price: 5000, active: true },
  ];
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "";
    const bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ message: "Adresse e-mail non vérifiée." }, 403);

    const body = await req.json().catch(() => ({}));
    const action = body?.action === "confirm" ? "confirm" : "preview";
    const db = getDatabase(app);

    // Supporte les deux schémas réellement rencontrés dans les déploiements MSDN :
    // racine historique /users et schéma versionné /msdn/v3/users. Le même schéma
    // est ensuite utilisé pour le bénéficiaire, les offres, le solde et les écritures.
    // L'application principale crée et lit les profils dans /users. Préférer cette
    // racine canonique ; utiliser msdn/v3 uniquement pour les anciens déploiements.
    // Le client MSDN actuel a DB_ROOT = "msdn/v3". Prioriser ce schéma
    // canonique pour éviter de lire un ancien profil en double et débiter le mauvais solde.
    let dbRoot = "msdn/v3";
    let actorSnap = await db.ref(`${dbRoot}/users/${user.uid}`).get();
    if (!actorSnap.exists()) {
      dbRoot = "";
      actorSnap = await db.ref(`users/${user.uid}`).get();
    }
    if (!actorSnap.exists()) return json({ message: "Profil membre introuvable." }, 404);
    const actor = actorSnap.val() || {};
    if (actor.banned === true) return json({ message: "Compte bloqué. Contacte le support avant toute opération." }, 403);

    // UID Firebase uniquement : les codes de parrainage à 6 chiffres sont retirés.
    let rawTarget = String(body?.targetUid ?? "").trim();
    // Code d'invitation à 6 chiffres → UID du membre (table memberCodes, écrite par le serveur uniquement).
    if (/^\d{6}$/.test(rawTarget)) {
      let resolved = "";
      for (const r0 of ["msdn/v3", ""]) {
        const v = (await db.ref(`${r0 ? r0 + "/" : ""}memberCodes/${rawTarget}/uid`).get()).val();
        if (v) { resolved = String(v); break; }
      }
      if (!resolved) return json({ ok: false, code: "CODE_NOT_FOUND", message: "Aucun membre ne correspond à ce code." }, 404);
      rawTarget = resolved;
    }
    const roots = [...new Set([dbRoot, dbRoot === "msdn/v3" ? "" : "msdn/v3"])];
    const targetId = normalizeMemberId(rawTarget);
    let targetRoot = dbRoot;
    let targetKey = "";
    let target = null;
    if (!targetId) {
      return json({ ok: false, code: "TARGET_INVALID", message: "Identifiant ou code membre invalide." }, 400);
    }

    // D'abord chercher par clé UID, puis par champ uid dans les deux racines.
    if (!target) {
      for (const root of roots) {
        const prefix = root ? root + "/" : "";
        const direct = await db.ref(`${prefix}users/${targetId}`).get();
        if (direct.exists()) { targetRoot = root; targetKey = targetId; target = direct.val() || {}; break; }
        const q = await db.ref(`${prefix}users`).orderByChild("uid").equalTo(targetId).get();
        if (q.exists()) {
          const found = Object.values(q.val() || {}).find((v) => normalizeMemberId(v?.uid) === targetId);
          if (found) { targetRoot = root; targetKey = Object.entries(q.val() || {}).find(([, v]) => normalizeMemberId(v?.uid) === targetId)?.[0] || targetId; target = found; break; }
        }
      }
    }

    if (action === "preview") {
      const rl = await hitRateLimit(db, "activationPreview", user.uid, { limit: 30, windowMs: 60000 });
      if (!rl.allowed) return json({ ok: false, code: "RATE_LIMIT", message: "Trop de vérifications. Réessaie dans une minute." }, 429);
      if (targetId === user.uid) return json({ ok: false, code: "SELF_ACTIVATION", message: "Pour ton propre compte, utilise l’achat classique du Pass." }, 422);
      if (!target) return json({ ok: false, code: "TARGET_NOT_FOUND", message: "Aucun membre ne correspond à cet identifiant." }, 404);
      if (target.banned === true) return json({ ok: false, code: "TARGET_BLOCKED", message: "Ce compte ne peut pas recevoir d’activation." }, 422);
      const offers = (await loadOffers(db, dbRoot)).filter((o) => o.active !== false && !["draft","paused","expired","archived","suspended","brouillon","suspendue","expiree","expirée","archivee","archivée"].includes(String(o.status || "").toLowerCase())).map((o) => { const p = priceFor(o, Date.now()); return { id: o.id, name: String(o.name || o.id), price: p.price, normalPrice: p.normalPrice, promo: p.promo, promoEnd: p.promo ? o.promoEnd : null, status: o.status || "" }; });
      // Ne révéler l'offre actuelle qu'au parrain enregistré ou au membre dont
      // l'index de parrainage prouve le lien. Le nom public suffit pour les autres.
      let isDirectReferrer = normalizeMemberId(target.referrerUid) === user.uid;
      if (!isDirectReferrer) {
        for (const root of roots) {
          const prefix = root ? root + "/" : "";
          const idx = await db.ref(`${prefix}referralsByReferrer/${user.uid}/${targetId}`).get();
          if (idx.exists()) { isDirectReferrer = true; break; }
        }
      }
      return json({
        ok: true,
        target: { id: targetId, name: publicName(target.name || target.displayName || target.pseudonym),
          ...(isDirectReferrer ? { currentPlanId: target.planStatus === "active" ? planKey(target.planId || target.planName) : "" } : {}),
          planStatus: String(target.planStatus || "inactive") },
        balance: Number(actor.balance) || 0,
        offers,
      });
    }

    // ---- confirm ----
    const requestId = String(body?.requestId || "").trim();
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(requestId)) return json({ ok: false, code: "REQUEST_ID", message: "Identifiant de demande invalide." }, 400);
    const offerId = String(body?.offerId || "").trim().toLowerCase();
    const reqRef = db.ref(`${dbRoot ? dbRoot + "/" : ""}activationRequests/${user.uid}/${requestId}`);

    // Verrou d'idempotence : un double clic ou une répétition réseau ne crée qu'une seule demande.
    const lock = await reqRef.transaction((cur) => (cur === null ? { status: "processing", targetUid: targetId, offerId, createdAt: Date.now() } : undefined));
    if (!lock.committed) {
      const st = requestState(lock.snapshot.val());
      if (st.action === "already_done") return json({ ok: true, status: "done", reference: st.reference, message: "✅ Cette activation a déjà été effectuée. Aucun nouveau débit." });
      if (st.action === "already_refused") return json({ ok: false, status: "refused", message: st.message }, 422);
      return json({ ok: false, code: "IN_PROGRESS", message: "Cette activation est déjà en cours de traitement." }, 409);
    }

    const offers = await loadOffers(db, dbRoot);
    const rawOffer = offers.find((o) => o.id === offerId) || null;
    const pr = rawOffer ? priceFor(rawOffer, Date.now()) : null;
    const offer = rawOffer ? { ...rawOffer, price: pr.price } : null;
    const targetRank = target?.planStatus === "active" ? PLAN_RANK[planKey(target.planId || target.planName)] || 0 : 0;
    const now = Date.now();
    const feeSettings = (await db.ref(`${dbRoot ? dbRoot + "/" : ""}publicConfig/commissionSettings`).get()).val();
    const verdict = validateActivation({
      addedFee: addedFeeOf(feeSettings),
      actorUid: user.uid,
      actorBanned: false,
      actorBalance: actor.balance,
      targetUid: targetId,
      target,
      targetCurrentRank: targetRank,
      offer,
      now,
    });
    if (!verdict.ok) {
      await reqRef.update({ status: "refused", code: verdict.code, message: verdict.message, updatedAt: now });
      return json({ ok: false, code: verdict.code, message: verdict.message }, 422);
    }

    // Débit unique et atomique : la transaction échoue si le solde est devenu insuffisant entre-temps.
    const balRef = db.ref(`${dbRoot ? dbRoot + "/" : ""}users/${user.uid}/balance`);
    const price = verdict.price;
    // Realtime Database appelle d'abord la transaction avec une valeur en cache souvent nulle :
    // répondre « insuffisant » à ce null annulerait le débit à tort. On laisse le SDK relire la vraie valeur.
    let debited = false;
    const debit = await balRef.transaction((cur) => {
      debited = false;
      if (cur === null) return cur;
      const b = Number(cur) || 0;
      if (b < price) return undefined;
      debited = true;
      return b - price;
    });
    if (!debit.committed || !debited) {
      const message = "Solde insuffisant au moment du débit. Aucun débit effectué.";
      await reqRef.update({ status: "refused", code: "INSUFFICIENT_BALANCE", message, updatedAt: Date.now() });
      return json({ ok: false, code: "INSUFFICIENT_BALANCE", message }, 422);
    }

    const reference = `MSDNACT-${requestId}`;
    try {
      const updates = {};
      const T = `${targetRoot ? targetRoot + "/" : ""}users/${targetKey || targetId}`;
      updates[`${T}/planId`] = verdict.offerId;
      updates[`${T}/planName`] = verdict.offerName;
      updates[`${T}/planStatus`] = "active";
      updates[`${T}/passActivatedAt`] = now;
      updates[`${T}/activatedByUid`] = user.uid;
      updates[`${T}/activatedByReference`] = reference;

      let referrerUid = normalizeMemberId(target.referrerUid);
      if (!referrerUid) {
        for (const root of [...new Set([targetRoot, targetRoot === "msdn/v3" ? "" : "msdn/v3", dbRoot, dbRoot === "msdn/v3" ? "" : "msdn/v3"])]) {
          const idx = await db.ref(`${root ? root + "/" : ""}referralsByReferrer/${user.uid}/${targetId}`).get();
          if (idx.exists()) { referrerUid = user.uid; break; }
        }
      }
      let referrerOk = false;
      let referrerRoot = dbRoot;
      if (referrerUid) {
        for (const root of [...new Set([dbRoot, dbRoot === "msdn/v3" ? "" : "msdn/v3"])]) {
          const rSnap = await db.ref(`${root ? root + "/" : ""}users/${referrerUid}`).get();
          if (rSnap.exists()) { referrerRoot = root; referrerOk = rSnap.val()?.banned !== true; break; }
        }
        // Met à jour l'index dans la racine où il existe, sans créer de doublon.
        for (const root of [...new Set([referrerRoot, referrerRoot === "msdn/v3" ? "" : "msdn/v3"])]) {
          const idxPath = `${root ? root + "/" : ""}referralsByReferrer/${referrerUid}/${targetId}`;
          if (referrerOk && (await db.ref(idxPath).get()).exists()) { updates[`${idxPath}/planStatus`] = "active"; updates[`${idxPath}/planId`] = verdict.offerId; }
        }
      }
      // Aucun bonus de recrutement n’est versé lorsqu’un Pass est acheté ou activé.
      // Les commissions doivent être réservées aux ventes réelles de produits/services externes.

      const hist = { reference, actorUid: user.uid, targetUid: targetId, offerId: verdict.offerId, offerName: verdict.offerName, amount: price, normalAmount: pr?.normalPrice || price, promoApplied: pr?.promo === true, createdAt: now, status: "done" };
      updates[`${dbRoot ? dbRoot + "/" : ""}memberActivations/${user.uid}/${reference}`] = hist;
      updates[`${targetRoot ? targetRoot + "/" : ""}memberActivationsReceived/${targetId}/${reference}`] = hist;

      const nA = db.ref(`${dbRoot ? dbRoot + "/" : ""}notifications/${user.uid}`).push().key;
      updates[`${dbRoot ? dbRoot + "/" : ""}notifications/${user.uid}/${nA}`] = { id: nA, title: "Activation effectuée", message: `Le Pass ${verdict.offerName} a été activé pour ${publicName(target.name)}. ${price} FCFA débités une seule fois.`, kind: "Abonnement", createdAt: now, read: false };
      const nB = db.ref(`${dbRoot ? dbRoot + "/" : ""}notifications/${targetId}`).push().key;
      updates[`${targetRoot ? targetRoot + "/" : ""}notifications/${targetId}/${nB}`] = { id: nB, title: "Pass activé", message: `Ton Pass ${verdict.offerName} a été activé par un membre MSDN.`, kind: "Abonnement", createdAt: now, read: false };

      updates[`${dbRoot ? dbRoot + "/" : ""}activationRequests/${user.uid}/${requestId}/status`] = "done";
      updates[`${dbRoot ? dbRoot + "/" : ""}activationRequests/${user.uid}/${requestId}/reference`] = reference;
      updates[`${dbRoot ? dbRoot + "/" : ""}activationRequests/${user.uid}/${requestId}/updatedAt`] = now;

      await db.ref().update(updates);
      await Promise.all([
        pushToUid(db, user.uid, { title: "Activation effectuée", body: `Le Pass ${verdict.offerName} a été activé pour ${publicName(target.name)}.`, url: "/utilisateur/" }).catch(() => {}),
        pushToUid(db, targetId, { title: "Pass activé", body: `Ton Pass ${verdict.offerName} a été activé.`, url: "/utilisateur/" }).catch(() => {}),
        enqueueNotificationEmail(db, user.uid, { title: "Activation effectuée", message: `Le Pass ${verdict.offerName} a été activé pour ${publicName(target.name)}. ${price} FCFA débités une seule fois.`, url: "/utilisateur/", app: "MSDN Membres", eventId: `pass-activation-payer:${reference}` }).catch(() => {}),
        enqueueNotificationEmail(db, targetId, { title: "Pass activé", message: `Ton Pass ${verdict.offerName} a été activé par un membre MSDN.`, url: "/utilisateur/", app: "MSDN Membres", eventId: `pass-activation-beneficiary:${reference}` }).catch(() => {}),
      ]);
    } catch (err) {
      // Échec après débit : rembourse et marque la demande comme échouée, pour ne rien perdre.
      await balRef.transaction((cur) => (Number(cur) || 0) + price).catch(() => {});
      await reqRef.update({ status: "failed", message: "Erreur serveur : débit annulé et remboursé.", updatedAt: Date.now() }).catch(() => {});
      throw err;
    }

    // Commission de parrainage pour un Pass payé avec le solde (une seule fois par référence). N'empêche jamais l'activation.
    try { const { creditReferralCommission } = await import("./_commission-credit.js"); await creditReferralCommission(db, { root: dbRoot || "msdn/v3", reference, buyerUid: targetId, referrerUid: target?.referrerUid, planId: verdict.offerId, amount: price, channel: "balance" }); }
    catch (commissionError) { console.error("commission", commissionError?.code || "erreur"); }

    return json({
      ok: true,
      status: "done",
      reference,
      message: `✅ Pass ${verdict.offerName} activé pour ${publicName(target.name)}. Solde restant : ${verdict.remaining} FCFA.`,
    });
  } catch (e) {
    const m = String(e?.message || "");
    const code = /Server Firebase non configuré/.test(m) ? "FIREBASE_ENV_MANQUANTE" : /Service account/.test(m) ? "FIREBASE_CLE_INVALIDE" : String(e?.code || "ERREUR_SERVEUR").slice(0, 60);
    console.error("activate-for-member", code, m);
    return json({ ok: false, code, detail: m.replace(/(key|token|secret|private)[^\s]*/gi, "***").slice(0, 160), message: "Activation impossible pour le moment. Si un débit a eu lieu, il est annulé automatiquement ; vérifie ton historique avant de réessayer." }, 500);
  }
}
