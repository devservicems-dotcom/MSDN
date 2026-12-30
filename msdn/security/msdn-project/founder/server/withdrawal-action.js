import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { enqueueNotificationEmail } from "../../member/server/_notify.js";
import { hitRateLimit } from "./_ratelimit.js";
import { pushToUid } from "./_push-helper.js";
import { walletTotals, debitWalletWithdrawal, restoreWalletWithdrawal, debitWalletWithdrawalAtSubmit, refundWalletWithdrawalAtSubmit, releaseWalletWithdrawalReservation } from "./_wallet-balance.js";
import { validateSubmission, validateReview, canReview, normStatus, canTransition, WD_FEE_PCT, feeOf } from "./_withdrawal.js";

// Circuit de retrait contrôlé : débit immédiat à la soumission, remboursement au refus/annulation,
// puis marquage payé sans second débit. Les anciens retraits réservés restent compatibles.

const DB_ROOT = "msdn/v3";

function json(d, s = 200) {
  return new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  let sa; try { sa = JSON.parse(raw); } catch { throw new Error("Service account Firebase invalide"); }
  return initializeApp({ credential: cert(sa), databaseURL });
}
const idOk = (v) => /^[A-Za-z0-9_-]{8,80}$/.test(String(v || ""));

import { enforceTotp, FOUNDER_UID } from "./_totp.js";
export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "";
    const bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ ok: false, message: "Adresse e-mail non vérifiée." }, 403);
    const body = await req.json().catch(() => ({}));
    const db = getDatabase(app);
    // Examen : réservé au fondateur ou aux rôles autorisés (pas besoin d'un profil membre).
    if (["review", "approve", "reject", "pay"].includes(body.action)) {
      const perms = (await db.ref(`${DB_ROOT}/adminRoles/${user.uid}/permissions`).get()).val();
      if (!canReview(user.uid, perms)) return json({ ok: false, code: "FORBIDDEN", message: "Action réservée aux personnes autorisées." }, 403);
      { const totp = await enforceTotp(db, user.uid); if (totp) return totp; }
      return await review(db, user, body);
    }
    // Soumission et annulation : un profil membre non bloqué est requis.
    const actorSnap = await db.ref(`${DB_ROOT}/users/${user.uid}`).get();
    if (!actorSnap.exists()) return json({ ok: false, message: "Profil membre introuvable." }, 404);
    const actor = actorSnap.val() || {};
    if (actor.banned === true) return json({ ok: false, message: "Compte bloqué." }, 403);
    if (body.action === "submit") {
      return await submit(db, user, actor, body);
    }
    if (body.action === "cancel") return await cancel(db, user, body);
    return json({ ok: false, code: "ACTION_INVALID", message: "Action inconnue." }, 400);
  } catch (e) {
    const m = String(e?.message || "");
    console.error("withdrawal-action:", m.slice(0, 200));
    const code = /Server Firebase non configuré/.test(m) ? "FIREBASE_ENV_MANQUANTE" : "ERREUR_SERVEUR";
    return json({ ok: false, code, message: "Opération impossible pour le moment. Aucun paiement n’a été confirmé : vérifie l’historique avant de réessayer." }, 500);
  }
}

async function audit(db, entry) {
  const key = db.ref(`${DB_ROOT}/adminLogs`).push().key;
  await db.ref(`${DB_ROOT}/adminLogs/${Date.now()}_${key}`).set({ ...entry, createdAt: Date.now() });
}

async function submit(db, user, actor, body) {
  const requestId = String(body.requestId || "");
  if (!idOk(requestId)) return json({ ok: false, code: "REQUEST_ID", message: "Identifiant de demande invalide." }, 400);
  const uid = user.uid, now = Date.now();
  const rl = await hitRateLimit(db, "withdrawalSubmit", uid, { limit: 5, windowMs: 600000 });
  if (!rl.allowed) return json({ ok: false, code: "RATE_LIMIT", message: "Trop de demandes. Réessaie dans quelques minutes." }, 429);
  // Verrou d'idempotence : un double envoi ne crée qu'une demande.
  const lockRef = db.ref(`${DB_ROOT}/withdrawalSubmissions/${uid}/${requestId}`);
  const lock = await lockRef.transaction((cur) => (cur === null ? { status: "processing", createdAt: now } : undefined));
  if (!lock.committed) {
    const ex = lock.snapshot.val() || {};
    if (ex.status === "done") return json({ ok: true, status: "done", withdrawalId: ex.withdrawalId, message: "Demande déjà enregistrée. Aucun second retrait créé." });
    if (ex.status === "refused") return json({ ok: false, code: ex.code, message: ex.message }, 422);
    return json({ ok: false, code: "IN_PROGRESS", message: "Cette demande est déjà en cours de traitement." }, 409);
  }
  const refuse = async (v) => {
    await lockRef.update({ status: "refused", code: v.code, message: v.message });
    return json({ ok: false, code: v.code, message: v.message }, 422);
  };
  // Les récompenses de tâches restent séparées, mais sont retirable. Le contrôle
  // et le débit sont atomiques : le montant quitte le solde dès l'enregistrement
  // de la demande. Le détail source est journalisé pour un remboursement exact.
  const totals = walletTotals(actor);
  const check = validateSubmission({ amount: body.amount, method: body.method, recipient: body.recipient, balance: totals.total, reserved: totals.reserved });
  if (!check.ok) return refuse(check);

  const profileRef = db.ref(`${DB_ROOT}/users/${uid}`);
  const id = db.ref(`${DB_ROOT}/withdrawalRequests/${uid}`).push().key;
  const debit = await profileRef.transaction((current) => {
    const base = current === null ? actor : current;
    if (!base || typeof base !== "object" || Array.isArray(base) || base.banned === true) return undefined;
    const result = debitWalletWithdrawalAtSubmit(base, check.amount, id, now);
    return result?.profile || undefined;
  });
  if (!debit.committed) {
    const v = { code: "ABOVE_FREE", message: "Montant supérieur à ton solde retirable disponible. Vérifie le solde et les retraits déjà en cours." };
    return refuse(v);
  }
  const debitLedger = debit.snapshot.val()?.withdrawalDebitLedger?.[id];
  if (!debitLedger || debitLedger.status !== "debited") {
    await profileRef.transaction((current) => refundWalletWithdrawalAtSubmit(current, id) || undefined).catch(() => {});
    const v = { code: "DEBIT_UNCONFIRMED", message: "Le débit du retrait n’a pas pu être confirmé. Aucune demande n’a été validée." };
    return refuse(v);
  }
  const record = {
    uid, id, name: String(actor.name || "").slice(0, 80), email: user.email || "",
    amount: check.amount, feeRate: WD_FEE_PCT, fee: check.fee, net: check.net,
    method: String(body.method).slice(0, 40), recipient: String(body.recipient).trim().slice(0, 50),
    status: "submitted", reserved: false, debitedAtSubmit: true,
    debitedFromBalance: Number(debitLedger.fromBalance) || 0,
    debitedFromTaskBalance: Number(debitLedger.fromTaskBalance) || 0,
    requestId, createdAt: now, deadline: now + 86400000,
  };
  try {
    await db.ref().update({
      [`${DB_ROOT}/withdrawalRequests/${uid}/${id}`]: record,
      [`${DB_ROOT}/withdrawalSubmissions/${uid}/${requestId}`]: { status: "done", withdrawalId: id, createdAt: now },
    });
  } catch (err) {
    // En cas de réponse réseau ambiguë, vérifier d'abord si l'écriture atomique
    // a tout de même abouti avant de rembourser le membre.
    const saved = await db.ref(`${DB_ROOT}/withdrawalRequests/${uid}/${id}`).get().catch(() => null);
    if (saved?.exists() && saved.val()?.requestId === requestId) {
      await lockRef.update({ status: "done", withdrawalId: id, recoveredAfterAmbiguousWrite: true }).catch(() => {});
    } else {
      let refundConfirmed = false;
      try {
        const rollback = await profileRef.transaction((current) => refundWalletWithdrawalAtSubmit(current, id) || undefined);
        refundConfirmed = rollback.committed || rollback.snapshot.val()?.withdrawalDebitLedger?.[id]?.status === "refunded";
      } catch (rollbackError) {
        console.error("withdrawal-submit rollback", String(rollbackError?.message || rollbackError).slice(0, 120));
      }
      await lockRef.update({ status: refundConfirmed ? "failed" : "refund_pending", withdrawalId: id, updatedAt: Date.now() }).catch(() => {});
      if (!refundConfirmed) {
        return json({ ok: false, code: "SUBMIT_REFUND_PENDING", message: "La demande n’a pas pu être enregistrée et le remboursement automatique doit être vérifié par le support. Ne refais pas la demande avant vérification." }, 503);
      }
      return json({ ok: false, code: "REQUEST_SAVE_FAILED_REFUNDED", message: "La demande n’a pas pu être enregistrée. Le montant a été recrédité sur ton portefeuille." }, 503);
    }
  }
  // Les notifications ne font pas partie de la transaction financière : une
  // panne push ne doit pas transformer une demande enregistrée en faux échec.
  try {
    const { notifyMember, notifyFounder } = await import("./_notify.js");
    const money = `${Math.round(Number(check.amount) || 0).toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, " ")} FCFA`;
    await Promise.allSettled([
      notifyFounder(db, { title: "Nouvelle demande de retrait", message: `${String(actor.name || "Un membre").slice(0, 60)} demande ${money}.`, url: "/" }),
      notifyMember(db, uid, { title: "Demande de retrait envoyée", message: `Ta demande de ${money} est en cours de traitement (sous 24 h).` }),
    ]);
  } catch (notifyError) { console.warn("withdrawal-submit notification", String(notifyError?.message || notifyError).slice(0, 120)); }
  return json({ ok: true, status: "done", withdrawalId: id, message: "✅ Demande envoyée. Traitement sous 24 h." });
}

async function cancel(db, user, body) {
  const id = String(body.withdrawalId || "");
  if (!idOk(id)) return json({ ok: false, code: "ID_INVALID", message: "Identifiant invalide." }, 400);
  const path = `${DB_ROOT}/withdrawalRequests/${user.uid}/${id}`;
  const requestRef = db.ref(path);
  const req = (await requestRef.get()).val();
  if (!req) return json({ ok: false, code: "NOT_FOUND", message: "Demande introuvable." }, 404);
  const resuming = req.status === "cancelling";
  const v = validateReview({ action: "cancel", status: resuming ? (req.cancelFromStatus || "submitted") : req.status });
  if (!v.ok) return json({ ok: false, code: v.code, message: v.message }, 422);

  if (!resuming) {
    const claim = await requestRef.transaction((cur) => {
      if (!cur || normStatus(cur.status) !== normStatus(req.status) || !canTransition(cur.status, "cancelled")) return undefined;
      return { ...cur, status: "cancelling", cancelFromStatus: cur.status };
    });
    if (!claim.committed) return json({ ok: false, code: "CONCURRENT", message: "Cette demande vient d’être traitée." }, 409);
  }

  const memberRef = db.ref(`${DB_ROOT}/users/${user.uid}`);
  let refunded = false;
  try {
    if (req.debitedAtSubmit === true) {
      const tx = await memberRef.transaction((current) => refundWalletWithdrawalAtSubmit(current, id) || undefined);
      const latest = tx.snapshot.val();
      refunded = tx.committed || latest?.withdrawalDebitLedger?.[id]?.status === "refunded";
      if (!refunded) throw new Error("WITHDRAWAL_REFUND_NOT_CONFIRMED");
    } else if (req.reserved === true) {
      const tx = await memberRef.transaction((current) => releaseWalletWithdrawalReservation(current, id, Number(req.amount)) || undefined);
      const latest = tx.snapshot.val();
      refunded = tx.committed || latest?.withdrawalReleaseLedger?.[id]?.status === "released";
      if (!refunded) throw new Error("WITHDRAWAL_RESERVATION_RELEASE_NOT_CONFIRMED");
    }
    await requestRef.update({ status: "cancelled", cancelledAt: Date.now(), ...(refunded ? { refundedAt: Date.now() } : {}) });
  } catch (error) {
    // En cas de coupure après le remboursement, le statut « cancelling » permet
    // de relancer l'action ; les marqueurs du profil empêchent tout double crédit.
    console.error("withdrawal cancel settlement", String(error?.message || error).slice(0, 120));
    return json({ ok: false, code: "CANCEL_SETTLEMENT_PENDING", message: "Le remboursement est en cours de finalisation. Rouvre l’historique et réessaie l’annulation ; aucun second crédit ne sera effectué." }, 503);
  }

  await audit(db, { actorUid: user.uid, action: "withdrawal.cancel", targetUid: user.uid, withdrawalId: id, from: normStatus(req.status), to: "cancelled", amount: Number(req.amount) || 0, refunded }).catch((error) => console.error("withdrawal cancel audit", String(error?.message || error).slice(0, 100)));
  try {
    const { notifyMember, notifyFounder } = await import("./_notify.js");
    const money = `${Math.round(Number(req.amount) || 0).toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, " ")} FCFA`;
    await Promise.allSettled([
      notifyFounder(db, { title: "Demande de retrait annulée", message: `Un membre a annulé sa demande de retrait de ${money}.`, url: "/" }),
      notifyMember(db, user.uid, { title: "Demande de retrait annulée", message: refunded ? `Ta demande de retrait de ${money} a été annulée et le montant a été recrédité.` : `Ta demande de retrait de ${money} a été annulée.`, }),
    ]);
  } catch (error) { console.warn("withdrawal cancel notification", String(error?.message || error).slice(0, 100)); }
  return json({ ok: true, status: "cancelled", refunded, message: refunded ? "Demande annulée. Le montant a été recrédité." : "Demande annulée." });
}

async function review(db, user, body) {
  const id = String(body.withdrawalId || ""), memberUid = String(body.memberUid || "");
  if (!idOk(id) || !idOk(memberUid)) return json({ ok: false, code: "ID_INVALID", message: "Identifiants invalides." }, 400);
  // Compatibilité avec les retraits historiques encore stockés à la racine.
  const versionedPath = `${DB_ROOT}/withdrawalRequests/${memberUid}/${id}`;
  const legacyPath = `withdrawalRequests/${memberUid}/${id}`;
  const versionedRequestRef = db.ref(versionedPath), versionedRequestSnap = await versionedRequestRef.get();
  const path = versionedRequestSnap.exists() ? versionedPath : legacyPath, requestRef = db.ref(path);
  const req = (versionedRequestSnap.exists() ? versionedRequestSnap : await requestRef.get()).val();
  if (!req) return json({ ok: false, code: "NOT_FOUND", message: "Demande introuvable." }, 404);
  // Séparation des tâches : un cofondateur ne peut pas examiner ou payer son propre retrait.
  if (memberUid === user.uid && user.uid !== FOUNDER_UID) return json({ ok: false, code: "SELF_REVIEW", message: "Un cofondateur ne peut pas examiner ni payer son propre retrait. Le fondateur principal le valide." }, 403);
  const resumingReject = req.status === "rejecting" && body.action === "reject";
  const effectiveStatus = resumingReject ? (req.rejectFromStatus || "submitted") : req.status;
  const v = validateReview({ action: body.action, status: effectiveStatus, reason: body.reason || req.rejectReason, reference: body.reference });
  if (!v.ok) return json({ ok: false, code: v.code, message: v.message }, 422);
  const amount = Number(req.amount) || 0, now = Date.now();

  const versionedUserPath = `${DB_ROOT}/users/${memberUid}`, legacyUserPath = `users/${memberUid}`;
  const versionedUserRef = db.ref(versionedUserPath), versionedUserSnap = await versionedUserRef.get();
  const userRef = versionedUserSnap.exists() ? versionedUserRef : db.ref(legacyUserPath);
  const initialUser = (versionedUserSnap.exists() ? versionedUserSnap : await userRef.get()).val();
  if (!initialUser || typeof initialUser !== "object" || Array.isArray(initialUser)) {
    return json({ ok: false, code: "MEMBER_NOT_FOUND", message: "Profil du membre introuvable. Aucun solde modifié." }, 404);
  }

  // Refus : statut intermédiaire avant le remboursement pour reprendre sans
  // double crédit en cas de coupure entre la transaction du profil et la demande.
  if (v.to === "rejected") {
    if (!resumingReject) {
      const claim = await requestRef.transaction((cur) => {
        if (!cur || normStatus(cur.status) !== normStatus(req.status) || !canTransition(cur.status, "rejected")) return undefined;
        return { ...cur, status: "rejecting", rejectFromStatus: cur.status, rejectReason: String(body.reason || "").trim().slice(0, 300) };
      });
      if (!claim.committed) return json({ ok: false, code: "CONCURRENT", message: "Cette demande vient d’être traitée." }, 409);
    }
    let refunded = false;
    try {
      if (req.debitedAtSubmit === true) {
        const tx = await userRef.transaction((current) => refundWalletWithdrawalAtSubmit(current, id) || undefined);
        refunded = tx.committed || tx.snapshot.val()?.withdrawalDebitLedger?.[id]?.status === "refunded";
        if (!refunded) throw new Error("WITHDRAWAL_REFUND_NOT_CONFIRMED");
      } else if (req.reserved === true) {
        const tx = await userRef.transaction((current) => releaseWalletWithdrawalReservation(current, id, amount) || undefined);
        refunded = tx.committed || tx.snapshot.val()?.withdrawalReleaseLedger?.[id]?.status === "released";
        if (!refunded) throw new Error("WITHDRAWAL_RESERVATION_RELEASE_NOT_CONFIRMED");
      }
      await requestRef.update({ status: "rejected", rejectReason: String(body.reason || req.rejectReason || "").trim().slice(0, 300), reviewedAt: now, reviewedBy: user.uid, ...(refunded ? { refundedAt: now } : {}) });
    } catch (error) {
      console.error("withdrawal reject settlement", String(error?.message || error).slice(0, 120));
      return json({ ok: false, code: "REJECT_SETTLEMENT_PENDING", message: "Le refus est enregistré en cours de finalisation. Réessaie depuis la demande ; le solde ne sera jamais recrédité deux fois." }, 503);
    }
    await audit(db, { actorUid: user.uid, action: "withdrawal.reject", targetUid: memberUid, withdrawalId: id, from: normStatus(effectiveStatus), to: "rejected", amount, reason: String(body.reason || req.rejectReason || "").trim().slice(0, 300), refunded }).catch((error) => console.error("withdrawal reject audit", String(error?.message || error).slice(0, 100)));
    return json({ ok: true, status: "rejected", refunded, message: refunded ? "Demande refusée. Le montant a été recrédité au membre." : "Demande refusée." });
  }

  // Les autres transitions sont revendiquées par statut avant leur traitement.
  const statusRef = requestRef.child("status");
  const claim = await statusRef.transaction((cur) => {
    const currentStatus = cur === null ? req.status : cur;
    return normStatus(currentStatus) === normStatus(req.status) && canTransition(currentStatus, v.to) ? v.to : undefined;
  });
  if (!claim.committed) return json({ ok: false, code: "CONCURRENT", message: "Cette demande a déjà été traitée." }, 409);
  const restoreStatus = () => statusRef.transaction((cur) => (cur === v.to ? req.status : undefined)).catch(() => {});

  if (v.to === "paid") {
    if (req.debitedAtSubmit === true) {
      // Le membre a déjà été débité à la soumission : ne surtout pas débiter une
      // deuxième fois. Vérifier simplement que le journal confirme le débit.
      const latest = (await userRef.get()).val();
      const debit = latest?.withdrawalDebitLedger?.[id];
      if (!debit || debit.status !== "debited" || Number(debit.amount) !== amount) {
        await restoreStatus();
        return json({ ok: false, code: "DEBIT_LEDGER_MISMATCH", message: "Le débit initial de cette demande n’est pas confirmé. Aucun versement ne peut être marqué payé." }, 422);
      }
      try {
        await requestRef.update({
          payoutReference: String(body.reference).trim().slice(0, 120),
          fee: Number(req.fee) || feeOf(amount), net: Number(req.net) || amount - feeOf(amount),
          reviewedAt: now, reviewedBy: user.uid, paidAt: now,
        });
      } catch (err) {
        await restoreStatus();
        throw err;
      }
    } else {
      // Anciennes demandes : leur solde était réservé, puis doit encore être débité au paiement.
      let split = null;
      const debit = await userRef.transaction((current) => {
        const base = current === null ? initialUser : current;
        const result = debitWalletWithdrawal(base, amount, { requireReservation: req.reserved === true });
        if (!result) return undefined;
        split = { fromBalance: result.fromBalance, fromTaskBalance: result.fromTaskBalance };
        return result.profile;
      });
      if (!debit.committed || !split) {
        await restoreStatus();
        return json({ ok: false, code: "INSUFFICIENT_BALANCE", message: "Solde retirable insuffisant ou réservation incohérente. Aucun versement confirmé." }, 422);
      }
      try {
        await requestRef.update({
          payoutReference: String(body.reference).trim().slice(0, 120),
          fee: Number(req.fee) || feeOf(amount), net: Number(req.net) || amount - feeOf(amount),
          debitedFromBalance: split.fromBalance, debitedFromTaskBalance: split.fromTaskBalance,
          reviewedAt: now, reviewedBy: user.uid, paidAt: now,
        });
      } catch (err) {
        await userRef.transaction((current) => restoreWalletWithdrawal(current || debit.snapshot.val(), amount, split, { restoreReservation: req.reserved === true }) || undefined).catch(() => {});
        await restoreStatus();
        throw err;
      }
    }
  } else {
    await requestRef.update({ reviewedAt: now, reviewedBy: user.uid });
  }

  await audit(db, {
    actorUid: user.uid, action: `withdrawal.${body.action}`, targetUid: memberUid, withdrawalId: id,
    from: normStatus(effectiveStatus), to: v.to, amount,
    ...(v.to === "rejected" ? { reason: String(body.reason || req.rejectReason || "").trim().slice(0, 300) } : {}),
    ...(v.to === "paid" ? { reference: String(body.reference).trim().slice(0, 120) } : {}),
  }).catch((error) => console.error("withdrawal review audit", String(error?.message || error).slice(0, 100)));

  // Le paiement externe reste manuel. Le reçu est envoyé après confirmation,
  // sans remettre en cause un règlement déjà enregistré si l'e-mail échoue.
  let receiptEmail = null;
  if (v.to === "paid") {
    try {
      const { sendWithdrawalReceiptEmail } = await import("./founder/_withdrawal-receipt-email.mjs");
      receiptEmail = await sendWithdrawalReceiptEmail({ db, uid: memberUid, id, actorUid: user.uid, force: false });
    } catch (error) {
      receiptEmail = { ok: false, error: String(error?.message || "Envoi automatique indisponible.").slice(0, 180) };
      await requestRef.update({ receiptEmailTriedAt: Date.now(), receiptEmailError: receiptEmail.error }).catch(() => {});
    }
  }
  const fmt = (n) => `${Math.round(Number(n) || 0).toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, " ")} FCFA`;
  const copy = v.to === "approved" ? { title: "Retrait approuvé", message: `Ton retrait de ${fmt(amount)} est approuvé. Le paiement reste à effectuer par l’équipe.` }
    : v.to === "rejected" ? { title: "Retrait refusé", message: `Ton retrait de ${fmt(amount)} a été refusé. Le montant a été recrédité. ${String(body.reason || req.rejectReason || "").trim().slice(0, 180)}`.trim() }
    : v.to === "paid" ? { title: "Retrait payé", message: `Ton retrait de ${fmt(amount)} a été versé.` }
    : v.to === "under_review" ? { title: "Retrait en cours d’examen", message: `Ta demande de ${fmt(amount)} est en cours d’examen.` }
    : null;
  if (copy) {
    await db.ref(`${DB_ROOT}/notifications/${memberUid}`).push({ ...copy, createdAt: now, read: false }).catch(() => {});
    await pushToUid(db, memberUid, { title: copy.title, body: copy.message.slice(0, 160), url: "/utilisateur/" }).catch(() => {});
    if (v.to !== "paid") {
      await enqueueNotificationEmail(db, memberUid, { title: copy.title, message: copy.message, url: "/utilisateur/", app: "MSDN Membres", eventId: `withdrawal-review:${id}:${v.to}` }).catch(() => {});
    }
  }
  const message = v.to === "paid"
    ? (receiptEmail?.ok ? "Versement enregistré. Aucun second débit et reçu envoyé par e-mail." : "Versement enregistré. Aucun second débit. L’e-mail automatique n’a pas abouti : le reçu reste disponible pour un envoi manuel.")
    : v.to === "rejected" ? "Demande refusée. Le montant a été recrédité au membre."
    : v.to === "approved" ? "Demande approuvée. Le montant était déjà débité à la soumission ; effectue le transfert externe puis marque le retrait comme payé."
    : "Statut mis à jour.";
  return json({ ok: true, status: v.to, message, ...(v.to === "paid" ? { receiptEmail: { sent: receiptEmail?.ok === true, reason: receiptEmail?.ok ? "sent" : String(receiptEmail?.error || "E-mail non envoyé.").slice(0, 180) } } : {}) });
}
