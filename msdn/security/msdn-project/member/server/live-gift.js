// Envoi d'un cadeau pendant un Live : débit du spectateur, crédit de l'hôte (70 %), le reste revient à la plateforme.
// Tout se fait côté serveur (transactions Firebase) : le navigateur ne peut pas modifier un solde.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { msLiveGate } from "./_live-gate.js";
import { notifyMember } from "./_notify.js";

const DB_ROOT = "msdn/v3";
const HOST_SHARE = 0.7;
const GIFTS = {
  rose: { name: "Rose", icon: "🌹", price: 100 }, coeur: { name: "Cœur", icon: "❤️", price: 200 },
  cafe: { name: "Café", icon: "☕", price: 500 }, couronne: { name: "Couronne", icon: "👑", price: 1000 },
  fusee: { name: "Fusée", icon: "🚀", price: 5000 }, lion: { name: "Lion", icon: "🦁", price: 10000 }
};
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}

export default async function handler(req) {
  let debited = 0, senderRef = null;
  try {
    if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
    const h = req.headers.get("authorization") || "", t = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!t) return json({ message: "Connexion requise." }, 401);
    const app = adminApp(), db = getDatabase(app), u = await getAuth(app).verifyIdToken(t, true);
    if (u.email_verified !== true) return json({ message: "Adresse e-mail non vérifiée." }, 403);
    const b = await req.json().catch(() => ({}));
    const liveId = String(b.liveId || ""), gift = GIFTS[String(b.giftId || "")];
    if (!/^[-\w]{6,40}$/.test(liveId) || !gift) return json({ message: "Cadeau invalide." }, 400);
    const gate = await msLiveGate(db, u.uid);
    if (!gate.ok) return json({ code: gate.code, message: gate.message }, gate.status);
    const me = (await db.ref(`${DB_ROOT}/users/${u.uid}`).get()).val();
    if (!me || me.banned === true || String(me.planStatus || "").toLowerCase() !== "active") return json({ message: "Un Pass actif est requis pour envoyer un cadeau." }, 403);
    const liveRef = db.ref(`${DB_ROOT}/lives/${liveId}`), live = (await liveRef.get()).val();
    if (!live || live.status !== "live") return json({ message: "Ce live est terminé." }, 409);
    if (live.mode !== "agora" || !(process.env.AGORA_APP_ID || "").trim() || !(process.env.AGORA_APP_CERTIFICATE || "").trim()) {
      return json({ code: "LIVE_GIFTS_NOT_READY", message: "Les cadeaux MS Live seront activés après l’ouverture officielle des directs intégrés." }, 503);
    }
    if (live.hostUid === u.uid) return json({ message: "Tu ne peux pas t'envoyer un cadeau." }, 400);
    const host = (await db.ref(`${DB_ROOT}/users/${live.hostUid}`).get()).val();
    if (!host || host.banned === true) return json({ message: "L'hôte n'est plus disponible." }, 409);

    senderRef = db.ref(`${DB_ROOT}/users/${u.uid}/balance`);
    // Une transaction est d'abord appelée avec une valeur en cache souvent nulle : y répondre « solde insuffisant »
    // annulerait le débit à tort. On laisse donc le SDK relire la vraie valeur, et on ne conclut que dessus.
    let enough = false;
    const d = await senderRef.transaction(v => {
      enough = false;
      if (v === null) return v;
      if ((Number(v) || 0) < gift.price) return undefined;
      enough = true;
      return (Number(v) || 0) - gift.price;
    });
    if (!d.committed || !enough) return json({ message: "Solde insuffisant. Il te faut " + gift.price.toLocaleString("fr-FR") + " FCFA.", code: "SOLDE_INSUFFISANT" }, 402);
    debited = gift.price;

    const hostGain = Math.floor(gift.price * HOST_SHARE), now = Date.now(), gid = db.ref().push().key;
    await db.ref(`${DB_ROOT}/users/${live.hostUid}/balance`).transaction(v => (Number(v) || 0) + hostGain);
    debited = 0; // le crédit est fait : plus de remboursement automatique
    await Promise.all([
      notifyMember(db, live.hostUid, {
        title: "Cadeau reçu pendant ton Live",
        message: `${me.name || "Un membre"} t'a envoyé ${gift.icon} ${gift.name}. Ton gain est de ${hostGain.toLocaleString("fr-FR")} FCFA.`,
        url: "/utilisateur/", eventId: `live-gift-host:${gid}`,
      }).catch(() => {}),
      notifyMember(db, u.uid, {
        title: "Cadeau envoyé",
        message: `Ton cadeau ${gift.icon} ${gift.name} a été envoyé. ${gift.price.toLocaleString("fr-FR")} FCFA ont été débités.`,
        url: "/utilisateur/", eventId: `live-gift-sender:${gid}`,
      }).catch(() => {}),
    ]);
    await Promise.all([
      db.ref(`${DB_ROOT}/liveGifts/${liveId}/${gid}`).set({ id: gid, liveId, fromUid: u.uid, fromName: me.name || "Membre", hostUid: live.hostUid, giftId: b.giftId, price: gift.price, hostGain, createdAt: now }),
      liveRef.child("giftTotal").transaction(v => (Number(v) || 0) + gift.price),
      db.ref(`${DB_ROOT}/liveChat/${liveId}`).push({ uid: u.uid, name: me.name || "Membre", text: `a envoyé ${gift.icon} ${gift.name}`, gift: true, createdAt: now })
    ]);
    return json({ ok: true, message: `${gift.icon} ${gift.name} envoyé !` });
  } catch (e) {
    console.error("live-gift", e?.message || e);
    if (debited && senderRef) { try { await senderRef.transaction(v => (Number(v) || 0) + debited); } catch {} }
    return json({ message: "Envoi du cadeau impossible. Ton solde n'a pas été débité.", code: String(e?.code || "ERREUR_SERVEUR").slice(0, 60) }, 500);
  }
}
