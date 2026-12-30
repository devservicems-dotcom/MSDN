import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { sendWithMemberGmail } from "./_gmail-sender.js";
import { buildVerificationEmail, buildWelcomeEmail, buildResetEmail } from "./_premium-mail.js";
import { hitRateLimit, refundRateLimit } from "./_ratelimit.js";
import { createHash } from "node:crypto";
import { verifyLinkKey, createVerifyToken, handleVerifyLink } from "./_verify-link.js";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const clean = (v, max = 180) => String(v ?? "").trim().slice(0, max);
const hashKey = (value) => createHash("sha256").update(String(value || "")).digest("hex").slice(0, 40);

async function readJson(req) {
  const raw = await req.text();
  if (raw.length > 8192) throw new Error("REQUEST_TOO_LARGE");
  try { return raw ? JSON.parse(raw) : {}; } catch { throw new Error("REQUEST_JSON_INVALID"); }
}

function requestIp(req) {
  // Cloudflare fournit cette valeur à l'origine. Le repli XFF ne sert que si le Worker
  // transmet la requête depuis un proxy de confiance.
  return String(req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0] || "unknown").trim().slice(0, 120);
}

async function rateLimited(db, scope, uid, req, { limit = 3, windowMs = 900000, ipLimit = 10 } = {}) {
  const safeUid = hashKey(uid);
  const ipKey = hashKey(requestIp(req));
  try {
  const [userLimit, networkLimit] = await Promise.all([
    hitRateLimit(db, scope, safeUid, { limit, windowMs }),
    hitRateLimit(db, `${scope}Ip`, ipKey, { limit: ipLimit, windowMs })
  ]);
  return { allowed: userLimit.allowed && networkLimit.allowed, retryAfterMs: Math.max(userLimit.retryAfterMs, networkLimit.retryAfterMs), refund: () => Promise.all([refundRateLimit(db, scope, safeUid, { windowMs }), refundRateLimit(db, `${scope}Ip`, ipKey, { windowMs })]) };
  } catch (limiterError) {
    // Limiteur indisponible : on laisse l'envoi se faire (le cooldown navigateur et Firebase restent des garde-fous).
    console.warn("auth-email limiter unavailable", String(limiterError?.message || limiterError).slice(0, 120));
    return { allowed: true, retryAfterMs: 0, refund: async () => {} };
  }
}

function app() {
  if (getApps().length) return getApps()[0];
  const raw = clean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON, 20000), databaseURL = clean(process.env.FIREBASE_DATABASE_URL, 300);
  if (!raw || !databaseURL) throw new Error("FIREBASE_CONFIG_MISSING");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}

// Page de retour après l'action Firebase. Le domaine officiel est essayé en premier ; s'il n'est pas encore
// dans Firebase → Authentication → Paramètres → Domaines autorisés, on revient à l'adresse historique,
// puis au lien Firebase sans page de retour. Un compte inconnu n'est jamais masqué par ces replis.
const RETURN_URLS = {
  member: ["https://msdigitalnetwork.site/utilisateur/", "https://msdn-membres.msdigitalnetwork.workers.dev/utilisateur/"],
  shop: ["https://msdigitalnetwork.site/shop/"],
};
const appKey = (value) => (String(value || "").toLowerCase() === "shop" ? "shop" : "member");

async function createActionLink(generate, email, app) {
  let lastError;
  for (const url of RETURN_URLS[appKey(app)]) {
    try { return await generate(email, { url, handleCodeInApp: false }); }
    catch (error) {
      // Seul un domaine de retour refusé justifie un autre essai. Toute autre erreur (limite Firebase, réseau…)
      // se répéterait à l'identique : la relancer trois fois ne faisait qu'aggraver le blocage Firebase.
      if (!/continue-ur[il]|unauthorized-domain|invalid-dynamic-link/i.test(String(error?.code || ""))) throw error;
      lastError = error;
      console.warn("auth-email return URL fallback", String(error?.code || "URL_CONFIG_FAILED").slice(0, 80));
    }
  }
  try { return await generate(email); }
  catch (fallbackError) { throw fallbackError || lastError; }
}
const createVerificationLink = (auth, email, app) => createActionLink((e, s) => auth.generateEmailVerificationLink(e, s), email, app);
const createResetLink = (auth, email, app) => createActionLink((e, s) => auth.generatePasswordResetLink(e, s), email, app);

// Origine publique utilisée dans le lien MSDN : celle de la requête si elle est officielle, sinon le domaine principal.
const OFFICIAL_HOSTS = new Set(["msdigitalnetwork.site", "www.msdigitalnetwork.site", "msdn-membres.msdigitalnetwork.workers.dev"]);
function publicOrigin(req) {
  try { const u = new URL(req.url); if (u.protocol === "https:" && OFFICIAL_HOSTS.has(u.hostname)) return u.origin; } catch { /* domaine principal */ }
  return "https://msdigitalnetwork.site";
}
const linkKey = () => verifyLinkKey(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);

// Lien Firebase en premier ; s'il est refusé (limite « trop de demandes », domaine, panne), l'e-mail part quand même
// avec un lien signé par MSDN. Avant ce repli, tout refus de Firebase empêchait l'e-mail de partir.
async function verificationLink(auth, user, req) {
  try { return { link: await createVerificationLink(auth, user.email, user.app), linkType: "firebase" }; }
  catch (error) {
    if (String(error?.code || "").includes("user-not-found")) throw error;
    console.warn("auth-email firebase link refused, MSDN link used", String(error?.code || error?.message || "LINK_FAILED").slice(0, 80));
    const token = createVerifyToken(linkKey(), { uid: user.uid, email: user.email, app: appKey(user.app) });
    return { link: `${publicOrigin(req)}/fn/auth-email?confirm=${token}`, linkType: "msdn" };
  }
}

async function sendVerification(auth, db, user, welcome = false, req = null) {
  const { link, linkType } = await verificationLink(auth, user, req);
  const mail = buildVerificationEmail({ name: user.name || user.displayName || "", link });
  const sent = await sendWithMemberGmail({ db, to: user.email, subject: mail.subject, html: mail.html, text: mail.text });
  if (!sent?.ok || !sent?.id) throw new Error("GMAIL_SEND_FAILED");
  if (welcome) {
    const welcomeLimit = await hitRateLimit(db, "welcomeEmail", hashKey(user.uid), { limit: 1, windowMs: 86400000 });
    if (welcomeLimit.allowed) {
      const welcomeMail = buildWelcomeEmail({ name: user.name || user.displayName || "" });
      try {
        const welcomeSent = await sendWithMemberGmail({ db, to: user.email, subject: welcomeMail.subject, html: welcomeMail.html, text: welcomeMail.text });
        if (!welcomeSent?.ok || !welcomeSent?.id) console.warn("auth-email welcome: send not confirmed");
      } catch (error) {
        console.warn("auth-email welcome:", String(error?.code || error?.message || "error").slice(0, 100));
      }
    }
  }
  return { ok: true, messageId: String(sent.id), linkType };
}

async function verifyToken(auth, token) {
  try { return await auth.verifyIdToken(token, true); }
  catch (error) {
    const code = String(error?.code || "");
    // Jeton réellement refusé : on s'arrête. Panne technique de la vérification « révoqué » : second essai simple.
    if (/id-token-expired|id-token-revoked|argument-error|invalid-id-token|user-disabled|user-not-found/.test(code)) throw error;
    return auth.verifyIdToken(token);
  }
}

export default async function handler(req) {
  let stage = "init";
  // Lien de vérification MSDN ouvert depuis l'e-mail : page de confirmation (GET) puis validation (POST).
  let confirmUrl = null;
  try { confirmUrl = new URL(req.url); } catch { confirmUrl = null; }
  if (confirmUrl?.searchParams.has("confirm") && ["GET", "HEAD", "POST"].includes(req.method)) {
    try {
      const token = confirmUrl.searchParams.get("confirm");
      const target = String(token || "").split(".")[0];
      let shop = false;
      try { shop = JSON.parse(Buffer.from(target.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"))?.a === "shop"; } catch { shop = false; }
      return await handleVerifyLink(req, { auth: getAuth(app()), key: linkKey(), returnUrl: RETURN_URLS[shop ? "shop" : "member"][0] });
    } catch (error) {
      console.error("auth-email confirm", String(error?.code || error?.message || "CONFIRM_FAILED").slice(0, 100));
      return new Response("La vérification est momentanément indisponible. Réessaie dans quelques minutes.", { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    }
  }
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  try {
    const firebase = app(), auth = getAuth(firebase), db = getDatabase(firebase), body = await readJson(req), action = clean(body.action, 30);
    if (action === "reset") {
      const email = clean(body.email, 254).toLowerCase();
      const generic = "Si un compte correspond à cette adresse, un lien de réinitialisation pourra être envoyé.";
      const ipLimit = await hitRateLimit(db, "passwordResetIp", hashKey(requestIp(req)), { limit: 10, windowMs: 900000 });
      if (!ipLimit.allowed || !/^\S+@\S+\.\S{2,}$/.test(email)) return json({ ok: true, message: generic });
      const emailLimit = await hitRateLimit(db, "passwordResetEmail", hashKey(email), { limit: 3, windowMs: 900000 });
      if (!emailLimit.allowed) return json({ ok: true, message: generic });
      try {
        const link = await createResetLink(auth, email, body.app);
        const mail = buildResetEmail({ link });
        const sent = await sendWithMemberGmail({ db, to: email, subject: mail.subject, html: mail.html, text: mail.text });
        if (!sent?.ok || !sent?.id) throw new Error("GMAIL_SEND_FAILED");
        return json({ ok: true, message: "Gmail a accepté l’envoi du lien de réinitialisation. Vérifie aussi tes courriers indésirables." });
      } catch (error) {
        // Même réponse pour une adresse inconnue afin d'éviter l'énumération des comptes.
        if (error?.code === "auth/user-not-found" || error?.code === "auth/ user-not-found") return json({ ok: true, message: generic });
        throw error;
      }
    }

    if (action === "resend-verification") {
      // Un renvoi n'est permis qu'à l'utilisateur authentifié et pour l'adresse de sa session.
      const bearer = (req.headers.get("authorization") || "").match(/^Bearer\s+(\S+)$/i)?.[1];
      if (!bearer) return json({ ok: false, code: "AUTH_REQUIRED", message: "Reconnecte-toi avec le compte concerné pour renvoyer l’e-mail." }, 401);
      stage = "token";
      const identity = await verifyToken(auth, bearer);
      stage = "user";
      const target = await auth.getUser(identity.uid);
      if (body.email && String(body.email).trim().toLowerCase() !== String(target.email || "").toLowerCase()) {
        return json({ ok: false, code: "EMAIL_ACCOUNT_MISMATCH", message: "Reconnecte-toi avec le compte concerné pour renvoyer l’e-mail." }, 403);
      }
      if (!target.email) return json({ ok: false, code: "EMAIL_INVALID", message: "Aucune adresse e-mail valide n’est associée à ce compte." }, 422);
      if (target.emailVerified) return json({ ok: true, alreadyVerified: true, message: "Cette adresse est déjà vérifiée. Tu peux te connecter." });
      const rl = await rateLimited(db, "verificationEmail", target.uid, req, { limit: 3, windowMs: 900000, ipLimit: 10 });
      if (!rl.allowed) return json({ ok: false, code: "RATE_LIMIT", retryAfterMs: rl.retryAfterMs, message: "Trop de demandes. Attends quelques minutes avant de renvoyer l’e-mail." }, 429);
      let delivery;
      try { delivery = await sendVerification(auth, db, { email: target.email, uid: target.uid, name: target.displayName || "", app: body.app }, false, req); }
      catch (sendError) { await rl.refund().catch(() => {}); throw sendError; }
      return json({ ok: true, provider: "gmail", message: "Gmail a accepté l’envoi de l’e-mail de vérification.", deliveryId: delivery.messageId });
    }

    const bearer = (req.headers.get("authorization") || "").match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!bearer) return json({ ok: false, message: "Connexion requise." }, 401);
    stage = "token";
    const identity = await verifyToken(auth, bearer);
    if (!identity.email) return json({ ok: false, message: "Adresse e-mail absente." }, 422);
    const user = { ...identity, email: identity.email, name: clean(body.name || identity.name, 100), app: body.app };
    if (action === "verification") {
      const currentUser = await auth.getUser(identity.uid);
      if (!currentUser.email) return json({ ok: false, message: "Adresse e-mail absente." }, 422);
      if (currentUser.emailVerified) return json({ ok: true, alreadyVerified: true, message: "Cette adresse est déjà vérifiée. Tu peux te connecter." });
      user.email = currentUser.email;
      const rl = await rateLimited(db, "verificationEmail", identity.uid, req, { limit: 3, windowMs: 900000, ipLimit: 10 });
      if (!rl.allowed) return json({ ok: false, code: "RATE_LIMIT", retryAfterMs: rl.retryAfterMs, message: "Trop de demandes. Attends quelques minutes avant de renvoyer l’e-mail." }, 429);
      let delivery;
      try { delivery = await sendVerification(auth, db, user, body.welcome === true, req); }
      catch (sendError) { await rl.refund().catch(() => {}); throw sendError; }
      user.deliveryId = delivery.messageId;
    }
    else if (action === "welcome") {
      const currentUser = await auth.getUser(identity.uid);
      if (!currentUser.email) return json({ ok: false, message: "Adresse e-mail absente." }, 422);
      const welcomeLimit = await hitRateLimit(db, "welcomeEmail", hashKey(identity.uid), { limit: 1, windowMs: 86400000 });
      if (!welcomeLimit.allowed) return json({ ok: false, code: "WELCOME_ALREADY_SENT", message: "Le message de bienvenue a déjà été demandé récemment." }, 429);
      const mail = buildWelcomeEmail({ name: user.name });
      const sent = await sendWithMemberGmail({ db, to: currentUser.email, subject: mail.subject, html: mail.html, text: mail.text });
      if (!sent?.ok || !sent?.id) throw new Error("GMAIL_SEND_FAILED");
    }
    else return json({ ok: false, message: "Action inconnue." }, 400);
    return json({ ok: true, provider: action === "verification" ? "gmail" : undefined, message: action === "verification" ? "Gmail a accepté l’envoi de l’e-mail de vérification." : undefined, deliveryId: action === "verification" ? user.deliveryId : undefined });
  } catch (error) {
    const rawCode = String(error?.code || error?.message || "EMAIL_SEND_FAILED").slice(0, 120);
    const code = rawCode.replace(/[^A-Z0-9_]/gi, "_").slice(0, 80);
    console.error("auth-email", code);
    let message = "L’e-mail n’a pas pu être envoyé. Réessaie plus tard ou contacte le support MSDN.";
    if (code === "GMAIL_SEND_LIMIT_REACHED") message = "La limite d’envoi de la boîte Gmail officielle MSDN est atteinte. Réessaie dans quelques heures (elle se libère d’elle-même sous 24 h).";
    else if (code === "GMAIL_NOT_CONNECTED") message = "La messagerie officielle MSDN n’est pas encore connectée. Contacte le support.";
    else if (code === "GMAIL_REAUTH_REQUIRED") message = "L’autorisation Gmail de MSDN a expiré. L’équipe doit reconnecter la messagerie.";
    else if (code === "GOOGLE_OAUTH_CONFIG_MISSING" || code === "GMAIL_TOKEN_ENCRYPTION_KEY_INVALID" || code === "GMAIL_TOKEN_INVALID") message = "La configuration sécurisée de la messagerie MSDN doit être vérifiée par l’équipe.";
    else if (/GMAIL_(SEND|REFRESH)_FAILED_4(0[0-9]|1[0-9]|2[0-9])/.test(code)) message = "Gmail a refusé l’envoi. L’équipe MSDN doit vérifier l’autorisation de la boîte officielle.";
    else if (code === "FIREBASE_CONFIG_MISSING") message = "Le service de vérification MSDN est momentanément indisponible. Réessaie plus tard.";
    else if (/UNAUTHORIZED.*CONTINUE|INVALID.*CONTINUE/i.test(code)) message = "Le domaine de retour MSDN n’est pas autorisé dans Firebase Authentication. L’équipe doit ajouter msdigitalnetwork.site aux domaines autorisés du projet Firebase.";
    else if (/RECIPIENT_INVALID|INVALID_EMAIL/i.test(code)) message = "L’adresse e-mail du compte n’est pas valide. Vérifie l’adresse saisie à l’inscription.";
    message += ` (code : ${code}${stage ? " / " + stage : ""})`;
    return json({ ok: false, code, stage, message }, 502);
  }
}
