// Renvoie la clé PUBLIQUE VAPID (non secrète) nécessaire à l'abonnement aux notifications du téléphone.
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
export default async function handler(req) {
  if (req.method !== "GET") return json({ message: "Méthode non autorisée." }, 405);
  const publicKey = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
  if (!publicKey || !/^[A-Za-z0-9_-]{80,100}$/.test(publicKey)) return json({ code: "PUSH_NON_CONFIGURE", message: "Les notifications ne sont pas encore configurées sur ce service. Réessaie plus tard ou contacte l’assistance." }, 503);
  if (!privateKey || !/^[A-Za-z0-9_-]{40,50}$/.test(privateKey)) return json({ code: "PUSH_NON_CONFIGURE", message: "Les notifications ne sont pas encore configurées sur ce service. Réessaie plus tard ou contacte l’assistance." }, 503);
  const { vapidFingerprint, vapidKeysMatch } = await import("./_webpush.js");
  const keyPairMatches = await vapidKeysMatch(publicKey, privateKey);
  if (!keyPairMatches) return json({ code: "PUSH_NON_CONFIGURE", message: "Le service de notifications doit être vérifié avant de pouvoir activer les alertes." }, 503);
  return json({ ok: true, publicKey, keyFingerprint: await vapidFingerprint(publicKey), keyPairMatches: true });
}
