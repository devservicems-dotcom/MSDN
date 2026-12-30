// Passerelle : à appeler en tête de toute route sensible. Renvoie une Response 403 à retourner telle quelle, ou null.
import { authorizeDevice, DeviceTrustError } from "./_device-trust.js";

export async function requireTrustedDevice({ req, db, uid, now = Date.now() }) {
  const deviceId = req.headers.get("x-msdn-device-id") || "";
  const deviceSecret = req.headers.get("x-msdn-device-secret") || "";
  try {
    await authorizeDevice({ db, now, uid, deviceId, deviceSecret });
    return null;
  } catch (error) {
    const code = error instanceof DeviceTrustError ? error.code : "NOT_TRUSTED";
    // Message identique quel que soit le motif (pas d'oracle), sauf l'expiration pour guider le membre.
    const reason = code === "DEVICE_EXPIRED" ? "DEVICE_EXPIRED" : "DEVICE_NOT_TRUSTED";
    return new Response(JSON.stringify({ ok: false, code: reason, message: "Cet appareil doit être vérifié avant d'accéder à cette fonction." }), {
      status: 403, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
    });
  }
}
