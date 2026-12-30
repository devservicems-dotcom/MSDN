// Logique de cloud-sign.js, séparée de firebase-admin pour pouvoir être testée sans réseau.
// Le navigateur envoie ensuite le fichier DIRECTEMENT à Cloudinary ; le secret (CLOUDINARY_API_SECRET) ne quitte jamais le serveur.
import { createHash, randomBytes } from "node:crypto";
import { DB_ROOT, QUOTAS, reserve, settle, purgeOldDays, localDay } from "./_quota.js";

const IMG_FORMATS = "jpg,jpeg,png,webp";
const VID_FORMATS = "mp4,mov,webm,m4v,3gp";
const AUDIO_FORMATS = "webm,mp4,m4a,mp3,ogg,wav";
const HEX64 = /^[a-f0-9]{64}$/, HEX20 = /^[a-f0-9]{20}$/;

export const json = (d, s = 200) => new Response(JSON.stringify(d), {
  status: s,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }
});

export function errCode(e) {
  const m = String(e?.message || "");
  if (/Server Firebase non configuré/.test(m)) return "FIREBASE_ENV_MANQUANTE";
  if (/Service account Firebase invalide/.test(m)) return "FIREBASE_CLE_INVALIDE";
  return String(e?.code || e?.errorInfo?.code || "ERREUR_SERVEUR").slice(0, 60);
}

// Signature Cloudinary : SHA-1 de « k=v&k=v… » (clés triées) suivi du secret.
export const sign = (params, secret) =>
  createHash("sha1").update(Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join("&") + secret).digest("hex");

const limitMessage = (r) =>
  `Limite quotidienne atteinte : ${r.used}/${r.limit} ${r.label} aujourd’hui. Le compteur repart de zéro à minuit (heure du Niger).`;

// deps : { env, getDb(), verify(token) -> {uid,email_verified}, adminUid, now() }
export async function processSign(req, deps) {
  const now = deps.now ? deps.now() : Date.now();
  try {
    if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);

    // .trim() : un espace ou un retour à la ligne collé avec la variable Cloudflare ferait refuser la signature par Cloudinary.
    const cloudName = String(deps.env.CLOUDINARY_CLOUD_NAME || "").trim(), apiKey = String(deps.env.CLOUDINARY_API_KEY || "").trim(), apiSecret = String(deps.env.CLOUDINARY_API_SECRET || "").trim();
    if (!cloudName || !apiKey || !apiSecret) {
      return json({ message: "Stockage Cloudinary non configuré.", code: "CLOUDINARY_NON_CONFIGURE" }, 503);
    }
    if (!/^\d{6,20}$/.test(String(apiKey).trim())) {
      return json({ message: "CLOUDINARY_API_KEY invalide : mets le nombre « API Key » de Cloudinary (chiffres uniquement), pas l'API Secret.", code: "CLOUDINARY_CLE_INVALIDE" }, 503);
    }

    const b = await req.json().catch(() => ({}));
    if (b?.action === "status") return json({ ok: true, configured: true });

    const h = req.headers.get("authorization") || "", t = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!t) return json({ message: "Connexion requise.", code: "SESSION_REQUISE" }, 401);
    let u;
    try { u = await deps.verify(t); }
    catch (e) {
      if (String(e?.code || "").startsWith("auth/")) return json({ message: "Session expirée : reconnecte-toi puis réessaie.", code: "SESSION_EXPIREE" }, 401);
      throw e;
    }
    if (u.email_verified !== true) return json({ message: "Adresse e-mail non vérifiée.", code: "EMAIL_NON_VERIFIE" }, 403);

    const db = deps.getDb();
    const isAdmin = u.uid === deps.adminUid;
    const prof = (await db.ref(`${DB_ROOT}/users/${u.uid}`).get()).val();
    if (!isAdmin && (!prof || prof.banned === true)) return json({ message: "Compte indisponible." }, 403);

    const day = localDay(new Date(now));
    const yesterday = localDay(new Date(now - 86400000));

    // Libère l'empreinte d'une photo de preuve (envoi échoué), et/ou la réservation associée.
    const releaseHash = async (hash) => {
      if (!HEX64.test(String(hash || ""))) return;
      const ref = db.ref(`${DB_ROOT}/photoHashes/${hash}`), cur = (await ref.get()).val();
      if (cur && cur.uid === u.uid) await ref.remove();
    };
    const settleAny = async (reservationId, operation) => {
      for (const d of [day, yesterday]) {
        const r = await settle(db, { uid: u.uid, day: d, id: reservationId, operation, now });
        if (r.state !== "missing") return r.state;
      }
      return "missing";
    };

    if (b?.action === "release" || b?.action === "media-reservation") {
      const operation = b.action === "release" ? "release" : String(b.operation || "");
      if (!["complete", "release"].includes(operation)) return json({ message: "Opération de réservation invalide.", code: "RESERVATION_INVALIDE" }, 400);
      if (b.reservationId !== undefined && b.reservationId !== null && b.reservationId !== "") {
        if (!HEX20.test(String(b.reservationId))) return json({ message: "Réservation média invalide.", code: "RESERVATION_INVALIDE" }, 400);
        const state = await settleAny(String(b.reservationId), operation);
        if (operation === "release") await releaseHash(b.hash);
        return json({ ok: true, state });
      }
      if (operation === "release") { await releaseHash(b.hash); return json({ ok: true }); }
      return json({ message: "Réservation média invalide.", code: "RESERVATION_INVALIDE" }, 400);
    }

    const purpose = String(b?.purpose || "");
    const kind = b?.kind === "video" ? "video" : b?.kind === "pdf" ? "raw" : "image";
    const active = String(prof?.planStatus || "").toLowerCase() === "active";
    const plan = String(prof?.planId || prof?.planName || "").toLowerCase();
    const paidSeller = active && /vip/.test(plan);

    let folder, resourceType = kind, formats = kind === "video" ? VID_FORMATS : kind === "raw" ? "pdf" : IMG_FORMATS, quotaKind = null, hash = null;

    if (purpose === "proof") {
      if (!active) return json({ message: "Un Pass actif est requis pour envoyer une preuve.", code: "PASS_REQUIS" }, 403);
      hash = String(b?.hash || "");
      if (!HEX64.test(hash)) return json({ message: "Empreinte de l'image invalide.", code: "EMPREINTE_INVALIDE" }, 400);
      resourceType = "image"; formats = IMG_FORMATS; folder = "msdn/preuves"; quotaKind = "proof";
    } else if (purpose === "proofvideo") {
      if (!active) return json({ message: "Un Pass actif est requis pour envoyer une preuve.", code: "PASS_REQUIS" }, 403);
      resourceType = "video"; formats = VID_FORMATS; folder = "msdn/preuves-video"; quotaKind = "proofvideo";
    } else if (purpose === "product") {
      if (!paidSeller) return json({ message: "La photo de produit est réservée aux Pass VIP.", code: "PASS_REQUIS" }, 403);
      if (kind !== "image") return json({ message: "Le produit accepte une photo, pas une vidéo.", code: "TYPE_INVALIDE" }, 400);
      resourceType = "image"; formats = IMG_FORMATS; folder = "msdn/produits"; quotaKind = "product";
    } else if (purpose === "campaign") {
      if (!paidSeller) return json({ message: "Le visuel de campagne est réservé aux Pass VIP.", code: "PASS_REQUIS" }, 403);
      folder = "msdn/campagnes"; quotaKind = "campaign";
    } else if (purpose === "ebook") {
      if (!paidSeller) return json({ message: "Un Pass VIP actif est requis pour publier un e-book.", code: "PASS_REQUIS" }, 403);
      if (!["image","raw"].includes(kind)) return json({ message: "Un e-book accepte une couverture image et un fichier PDF.", code: "TYPE_INVALIDE" }, 400);
      resourceType = kind; formats = kind === "raw" ? "pdf" : IMG_FORMATS; folder = "msdn/ebooks";
    } else if (purpose === "content") {
      if (!isAdmin) return json({ message: "Réservé au Fondateur.", code: "FONDATEUR_REQUIS" }, 403);
      folder = "msdn/contenus";
    } else if (purpose === "voice") {
      if (kind !== "video") return json({ message: "Un message vocal doit être un fichier audio pris en charge.", code: "TYPE_INVALIDE" }, 400);
      resourceType = "video"; formats = AUDIO_FORMATS; folder = "msdn/messages-vocaux"; quotaKind = "voice";
    } else if (purpose === "status") {
      // Statuts : photo, GIF ou vidéo. Suppression automatique après 24 h (tâche planifiée).
      if (!active && !isAdmin) return json({ message: "Un Pass Starter ou VIP actif est requis pour publier un statut.", code: "PASS_REQUIS" }, 403);
      folder = "msdn/statuts";
      if (kind === "video") { resourceType = "video"; formats = VID_FORMATS; }
      else { resourceType = "image"; formats = "jpg,jpeg,png,webp,gif"; }
    } else if (purpose === "support") {
      // Pièces jointes de la messagerie support : images uniquement, dossier dédié, aucune vidéo.
      if (kind !== "image") return json({ message: "Pièce jointe : image uniquement.", code: "TYPE_INVALIDE" }, 400);
      resourceType = "image"; formats = IMG_FORMATS; folder = "msdn/support";
    } else {
      return json({ message: "Type d'envoi invalide.", code: "TYPE_INVALIDE" }, 400);
    }

    let reservationId = null;
    if (quotaKind) {
      const r = await reserve(db, { uid: u.uid, day, kind: quotaKind, id: randomBytes(10).toString("hex"), now });
      if (!r.ok) return json({ message: limitMessage(r), code: "QUOTA_" + quotaKind.toUpperCase(), used: r.used, limit: r.limit }, 429);
      reservationId = r.reservationId;
      purgeOldDays(db, u.uid, day).catch(() => {});
    }

    if (purpose === "proof") {
      // Empreinte anti-doublon : si elle est déjà prise, la réservation est aussitôt libérée (aucun compteur ne bouge).
      const claimId = randomBytes(8).toString("hex"), hashRef = db.ref(`${DB_ROOT}/photoHashes/${hash}`);
      let claim;
      try { claim = await hashRef.transaction((v) => (v === null || v === undefined ? { id: claimId, uid: u.uid, createdAt: now } : undefined)); }
      catch (e) { await settleAny(reservationId, "release"); throw e; }
      if (!claim.committed || claim.snapshot.val()?.id !== claimId) {
        await settleAny(reservationId, "release");
        return json({ message: "Cette image a déjà été utilisée comme preuve. Envoie une nouvelle photo prise pour cette tâche.", code: "IMAGE_DEJA_UTILISEE" }, 409);
      }
    }

    const publicId = `${u.uid.slice(0, 6)}_${now.toString(36)}_${randomBytes(5).toString("hex")}`;
    const timestamp = Math.floor(now / 1000);
    const signed = { allowed_formats: formats, folder, public_id: publicId, timestamp };
    return json({
      ok: true, cloudName, apiKey, timestamp, folder, publicId, resourceType,
      allowedFormats: formats, signature: sign(signed, apiSecret),
      uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`,
      hash, reservationId
    });
  } catch (e) {
    console.error("cloud-sign", e?.message || e);
    return json({ message: "Préparation de l'envoi impossible pour le moment.", code: errCode(e) }, 500);
  }
}
