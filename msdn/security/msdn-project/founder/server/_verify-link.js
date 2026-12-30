// Lien de vérification MSDN, indépendant de la limite Firebase sur la création de liens d'action.
// Jeton signé (HMAC-SHA256), sans stockage : identifiant du compte, empreinte de l'adresse, expiration.
// La confirmation exige un clic sur une page MSDN (POST) : l'ouverture automatique du lien par un
// antivirus de messagerie ne valide donc jamais un compte.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const VERIFY_LINK_TTL_MS = 24 * 60 * 60 * 1000;
const b64u = (buffer) => Buffer.from(buffer).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
const fromB64u = (value) => Buffer.from(String(value || "").replace(/-/g, "+").replace(/_/g, "/"), "base64");
export const emailFingerprint = (email) => createHash("sha256").update(String(email || "").trim().toLowerCase()).digest("hex").slice(0, 32);

// Clé dérivée de la clé privée du compte de service : aucun nouveau secret à configurer sur le Worker.
export function verifyLinkKey(serviceAccountJson) {
  let privateKey = "";
  try { privateKey = String(JSON.parse(String(serviceAccountJson || "")).private_key || ""); } catch { privateKey = ""; }
  if (privateKey.length < 100) throw new Error("FIREBASE_CONFIG_MISSING");
  return createHash("sha256").update("msdn-email-verify-v1\n" + privateKey).digest();
}

const sign = (key, payload) => b64u(createHmac("sha256", key).update(payload).digest());

export function createVerifyToken(key, { uid, email, app = "member", now = Date.now(), ttlMs = VERIFY_LINK_TTL_MS }) {
  if (!uid || !email) throw new Error("VERIFY_LINK_INPUT_INVALID");
  const payload = b64u(JSON.stringify({ u: String(uid), e: emailFingerprint(email), a: String(app), x: now + ttlMs }));
  return `${payload}.${sign(key, payload)}`;
}

// Renvoie { ok:true, uid, emailHash, app } ou { ok:false, reason } ; ne lève jamais d'erreur.
export function readVerifyToken(key, token, now = Date.now()) {
  const raw = String(token || "");
  if (raw.length > 600) return { ok: false, reason: "INVALID" };
  const [payload, signature, extra] = raw.split(".");
  if (!payload || !signature || extra !== undefined) return { ok: false, reason: "INVALID" };
  const expected = Buffer.from(sign(key, payload)), given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: "INVALID" };
  let data;
  try { data = JSON.parse(fromB64u(payload).toString("utf8")); } catch { return { ok: false, reason: "INVALID" }; }
  if (!data?.u || !data?.e || !Number.isFinite(data?.x)) return { ok: false, reason: "INVALID" };
  if (now > data.x) return { ok: false, reason: "EXPIRED" };
  return { ok: true, uid: String(data.u), emailHash: String(data.e), app: String(data.a || "member") };
}

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Page HTML autonome (confirmation, succès ou erreur). `formAction` = URL de la page elle-même pour le bouton.
// Politique « same-origin » : le jeton ne fuit pas vers un autre site, et le bouton envoie bien l'en-tête Origin
// attendu par le contrôle d'origine du Worker (« no-referrer » enverrait « null », refusé).
export function verifyPage({ title, text, formAction = "", buttonLabel = "", linkUrl = "", linkLabel = "", status = 200 }) {
  const action = formAction ? `<form method="post" action="${esc(formAction)}"><button type="submit">${esc(buttonLabel)}</button></form>` : "";
  const link = linkUrl ? `<a class="btn" href="${esc(linkUrl)}">${esc(linkLabel)}</a>` : "";
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="same-origin"><title>${esc(title)} — MS Digital Network</title><style>body{margin:0;padding:24px 14px;background:#f1f5fc;font-family:Arial,Helvetica,sans-serif;color:#0b1f44}main{max-width:480px;margin:6vh auto 0;background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 10px 30px rgba(11,31,68,.12)}header{background:#0b1f44;color:#b9d4f8;padding:22px;text-align:center;font-weight:700;letter-spacing:.16em;font-size:12px}section{padding:28px 24px 30px;text-align:center}h1{font-size:22px;line-height:1.3;margin:0 0 12px}p{font-size:15px;line-height:1.6;margin:0 0 22px}button,.btn{display:inline-block;border:0;border-radius:10px;background:#155eef;color:#fff;font-weight:700;font-size:16px;padding:14px 24px;text-decoration:none;cursor:pointer}</style></head><body><main><header>MS DIGITAL NETWORK</header><section><h1>${esc(title)}</h1><p>${esc(text)}</p>${action}${link}</section></main></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex, nofollow", "referrer-policy": "same-origin", "x-frame-options": "DENY" } });
}

// Traite GET (page avec bouton) et POST (validation) d'un lien ?confirm=… ; `auth` = Firebase Admin Auth.
export async function handleVerifyLink(req, { auth, key, returnUrl }) {
  const url = new URL(req.url);
  const parsed = readVerifyToken(key, url.searchParams.get("confirm"));
  const back = { linkUrl: returnUrl, linkLabel: "Ouvrir mon espace" };
  if (!parsed.ok) {
    return verifyPage({ status: 400, title: parsed.reason === "EXPIRED" ? "Ce lien a expiré" : "Lien invalide", text: "Connecte-toi à ton espace puis appuie sur « Renvoyer l’e-mail » pour recevoir un nouveau lien de vérification.", ...back });
  }
  if (req.method === "GET" || req.method === "HEAD") {
    return verifyPage({ title: "Confirme ton adresse e-mail", text: "Appuie sur le bouton pour activer ton compte MS Digital Network.", formAction: url.pathname + url.search, buttonLabel: "Confirmer mon adresse e-mail" });
  }
  let user;
  try { user = await auth.getUser(parsed.uid); }
  catch { return verifyPage({ status: 400, title: "Compte introuvable", text: "Ce lien ne correspond plus à un compte MSDN actif.", ...back }); }
  // L'adresse du compte doit être celle qui a reçu le lien : un changement d'adresse annule les anciens liens.
  if (user.disabled || !user.email || emailFingerprint(user.email) !== parsed.emailHash) {
    return verifyPage({ status: 400, title: "Lien invalide", text: "Ce lien ne correspond plus à l’adresse de ce compte. Demande un nouvel e-mail de vérification depuis ton espace.", ...back });
  }
  if (!user.emailVerified) await auth.updateUser(parsed.uid, { emailVerified: true });
  return verifyPage({ title: "Adresse e-mail vérifiée", text: "Ton adresse est confirmée. Reviens dans l’application et appuie sur « J’ai vérifié mon adresse », ou ouvre ton espace ci-dessous.", ...back });
}
