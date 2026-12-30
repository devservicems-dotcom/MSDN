// Routes /fn/device-trust/* — logique pure, dépendances injectées (vérification de jeton, base, envoi, horloge).
// Aucune route ne bloque un membre : la passerelle n'est appliquée aux routes existantes que si DEVICE_TRUST_ENFORCE=1.
import { DeviceTrustError, startChallenge, verifyChallenge, listDevices, revokeDevice, generateRecoveryCodes, consumeRecoveryCode, authorizeDevice } from "./_device-trust.js";
import { requireTrustedDevice } from "./_device-gate.js";

const NO_STORE = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
const STATUS_BY_CODE = {
  COOLDOWN: 429, RATE_LIMITED: 429, RATE_LIMITED_IP: 429,
  LOCKED: 423, MAIL_FAILED: 502, WRONG_CODE: 400, EXPIRED: 400, NO_CHALLENGE: 400,
  DEVICE_ID_INVALID: 400, EMAIL_MISSING: 400, RECOVERY_INVALID: 400,
  NOT_TRUSTED: 403, DEVICE_EXPIRED: 403, TOO_MANY_DEVICES: 409, DEVICE_NOT_FOUND: 404
};
const MESSAGES = {
  COOLDOWN: "Attends un instant avant de demander un nouveau code.",
  RATE_LIMITED: "Trop de demandes de code. Réessaie plus tard.",
  RATE_LIMITED_IP: "Trop de demandes depuis ce réseau. Réessaie plus tard.",
  LOCKED: "Trop de tentatives. Demande un nouveau code.",
  MAIL_FAILED: "Le code n'a pas pu être envoyé. Réessaie dans un instant.",
  WRONG_CODE: "Code incorrect.",
  EXPIRED: "Ce code a expiré. Demande un nouveau code.",
  NO_CHALLENGE: "Aucun code en cours pour cet appareil. Demande un nouveau code.",
  DEVICE_ID_INVALID: "Identifiant d'appareil invalide.",
  EMAIL_MISSING: "Ton adresse e-mail doit être vérifiée avant de continuer.",
  RECOVERY_INVALID: "Code de récupération invalide ou déjà utilisé.",
  NOT_TRUSTED: "Cet appareil doit être vérifié avant d'accéder à cette fonction.",
  DEVICE_EXPIRED: "Cet appareil n'a pas été utilisé depuis 30 jours. Vérifie-le à nouveau.",
  TOO_MANY_DEVICES: "Tu as atteint le nombre maximum d'appareils de confiance. Révoque un appareil inutilisé.",
  DEVICE_NOT_FOUND: "Appareil introuvable."
};

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: NO_STORE });
const fail = (code, extra = {}) => json({ ok: false, code, message: MESSAGES[code] || "Une erreur est survenue.", ...extra }, STATUS_BY_CODE[code] || 500);

async function readJson(req) {
  const text = await req.text();
  if (text.length > 4096) return { __tooLarge: true };
  try { return text ? JSON.parse(text) : {}; } catch { return null; }
}

export async function handleDeviceTrust(req, deps) {
  const url = new URL(req.url);
  const route = url.pathname.replace(/\/+$/, "").replace(/^\/fn\/device-trust/, "");
  const bearer = (req.headers.get("authorization") || "").match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!bearer) return json({ ok: false, code: "AUTH_REQUIRED", message: "Connexion requise." }, 401);
  let user;
  try { user = await deps.verifyIdToken(bearer); }
  catch { return json({ ok: false, code: "SESSION_INVALID", message: "Session invalide. Reconnecte-toi." }, 401); }
  const { uid, email, email_verified: verified } = user;
  const now = deps.now();
  const deviceId = req.headers.get("x-msdn-device-id") || "";
  const deviceSecret = req.headers.get("x-msdn-device-secret") || "";
  const ip = req.headers.get("cf-connecting-ip") || "unknown";
  const enforce = !!deps.enforce;
  const cfg = { db: deps.db, key: deps.key, now, uid };

  try {
    if (req.method === "GET" && route === "/status") {
      const devices = await listDevices({ db: deps.db, now, uid, currentDeviceId: deviceId });
      let trusted = false;
      try { await authorizeDevice({ db: deps.db, now, uid, deviceId, deviceSecret }); trusted = true; } catch { trusted = false; }
      return json({ ok: true, enforce, trusted, enrolled: devices.some(d => d.active) });
    }

    if (req.method === "POST" && route === "/challenge") {
      if (!verified || !email) throw new DeviceTrustError("EMAIL_MISSING");
      const body = await readJson(req);
      if (!body || body.__tooLarge) return fail("DEVICE_ID_INVALID");
      const label = String(body.label || "Nouvel appareil");
      return json(await startChallenge({ ...cfg, deviceId: String(body.deviceId || ""), email, ip, sendCode: (args) => deps.sendCode({ ...args, deviceLabel: label }) }));
    }

    if (req.method === "POST" && route === "/verify") {
      const body = await readJson(req);
      if (!body || body.__tooLarge) return fail("WRONG_CODE");
      const result = await verifyChallenge({ ...cfg, deviceId: String(body.deviceId || ""), code: String(body.code || ""), label: String(body.label || "") });
      return json(result); // deviceSecret remis une seule fois : le navigateur le stocke dans IndexedDB
    }

    if (req.method === "GET" && route === "/devices") {
      const denied = await requireTrustedDevice({ req, db: deps.db, uid, now });
      if (denied) return denied;
      return json({ ok: true, devices: await listDevices({ db: deps.db, now, uid, currentDeviceId: deviceId }) });
    }

    if (req.method === "POST" && route === "/revoke") {
      const denied = await requireTrustedDevice({ req, db: deps.db, uid, now });
      if (denied) return denied;
      const body = await readJson(req);
      if (!body || body.__tooLarge) return fail("DEVICE_ID_INVALID");
      await revokeDevice({ db: deps.db, now, uid, deviceId: String(body.deviceId || "") });
      return json({ ok: true, revokedCurrent: String(body.deviceId || "") === deviceId });
    }

    if (req.method === "POST" && route === "/recovery/generate") {
      const denied = await requireTrustedDevice({ req, db: deps.db, uid, now });
      if (denied) return denied;
      return json(await generateRecoveryCodes({ db: deps.db, key: deps.key, now, uid }));
    }

    if (req.method === "POST" && route === "/recovery/use") {
      const body = await readJson(req);
      if (!body || body.__tooLarge) return fail("RECOVERY_INVALID");
      const result = await consumeRecoveryCode({ db: deps.db, key: deps.key, now, uid, code: String(body.code || ""), deviceId: String(body.deviceId || ""), label: String(body.label || "Appareil de récupération") });
      if (deps.notifyRecoveryUse && email) await deps.notifyRecoveryUse({ to: email, when: now, label: String(body.label || "") }).catch(() => {});
      return json(result);
    }

    return json({ ok: false, code: "ROUTE_INVALID", message: "Route inconnue." }, 404);
  } catch (error) {
    if (error instanceof DeviceTrustError) return fail(error.code, error.retryAfterMs ? { retryAfterMs: error.retryAfterMs } : {});
    console.error("device-trust", String(error?.message || error).slice(0, 120));
    return json({ ok: false, code: "SERVER_ERROR", message: "Une erreur serveur est survenue." }, 500);
  }
}
