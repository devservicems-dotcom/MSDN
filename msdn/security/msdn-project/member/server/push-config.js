// Renvoie la clé PUBLIQUE VAPID et un diagnostic non sensible de la configuration Web Push.
// Aucune clé privée ni valeur de secret ne quitte le Worker.
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

function validSubject(value) {
  const subject = String(value || "").trim();
  if (subject.startsWith("mailto:")) return /^[^\s@]+@[^\s@]+$/.test(subject.slice(7));
  try { const url = new URL(subject); return url.protocol === "https:" && !url.username && !url.password; } catch { return false; }
}

export default async function handler(req) {
  if (req.method !== "GET") return json({ message: "Méthode non autorisée." }, 405);
  const publicKey = (process.env.VAPID_PUBLIC_KEY || "").trim();
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(publicKey)) {
    return json({ code: "PUSH_NON_CONFIGURE", message: "Les notifications ne sont pas encore configurées sur ce service. Contacte l’assistance MSDN." }, 503);
  }

  const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = (process.env.VAPID_SUBJECT || "").trim();
  let keyPairMatches = false;
  try {
    if (/^[A-Za-z0-9_-]{40,50}$/.test(privateKey)) {
      const { vapidKeysMatch } = await import("./_webpush.js");
      keyPairMatches = await vapidKeysMatch(publicKey, privateKey);
    }
  } catch { keyPairMatches = false; }

  const subjectConfigured = validSubject(subject);
  let keyFingerprint = "", subjectFingerprint = "";
  try {
    const { vapidFingerprint, vapidSubjectFingerprint } = await import("./_webpush.js");
    keyFingerprint = await vapidFingerprint(publicKey);
    if (subjectConfigured) subjectFingerprint = await vapidSubjectFingerprint(subject);
  } catch { /* Le diagnostic restera incomplet ; aucun secret n'est exposé. */ }

  return json({ ok: true, publicKey, keyFingerprint, keyPairMatches, subjectConfigured, subjectFingerprint });
}
