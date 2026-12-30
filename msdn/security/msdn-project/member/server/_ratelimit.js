// Limitation de débit par fenêtre de temps, stockée dans la base (valable entre instances serveur).
// Une entrée par (action, utilisateur, fenêtre) ; les anciennes fenêtres sont ignorées.

const ROOT = "msdn/v3/rateLimits";

// Incrémente le compteur de la fenêtre courante et indique si l'appel reste autorisé.
export async function hitRateLimit(db, scope, uid, { limit, windowMs, now = Date.now() }) {
  const bucket = Math.floor(now / windowMs);
  const ref = db.ref(`${ROOT}/${scope}/${uid}/${bucket}`);
  const t = await ref.transaction((cur) => (Number(cur) || 0) + 1);
  const count = Number(t.snapshot.val()) || 0;
  return { allowed: count <= limit, count, retryAfterMs: windowMs - (now % windowMs) };
}

// Rend une tentative quand l'envoi a échoué côté serveur (Gmail indisponible, etc.) : une panne ne doit pas consommer le quota du membre.
export async function refundRateLimit(db, scope, uid, { windowMs, now = Date.now() }) {
  const bucket = Math.floor(now / windowMs);
  try { await db.ref(`${ROOT}/${scope}/${uid}/${bucket}`).transaction((cur) => Math.max(0, (Number(cur) || 0) - 1)); } catch { /* sans effet sur la réponse */ }
}
