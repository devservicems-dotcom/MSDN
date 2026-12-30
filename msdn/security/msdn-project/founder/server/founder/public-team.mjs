// Copie publique des fondateurs publiés (lisible avant connexion dans l'App Membres).
// Source : msdn/v3/publicConfig/team (réservé aux comptes connectés). Cible : msdn/v3/publicSettings/team.
const ROOT = 'msdn/v3';
const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const safePhoto = value => {
  const v = String(value || '').trim();
  return /^https:\/\/res\.cloudinary\.com\//.test(v) && v.length <= 1000 ? v : '';
};

export async function rebuildPublicTeam(db) {
  const snap = await db.ref(`${ROOT}/publicConfig/team`).once('value');
  const all = snap.exists() ? (snap.val() || {}) : {};
  const out = {};
  for (const [uid, v] of Object.entries(all)) {
    if (!v || v.published !== true || !/^[A-Za-z0-9_-]{5,128}$/.test(uid)) continue;
    out[uid] = {
      uid,
      name: clip(v.name, 120),
      role: clip(v.role, 100),
      bio: clip(v.bio, 400),
      photoUrl: safePhoto(v.photoUrl),
      order: Number(v.order) || 0,
      published: true,
    };
  }
  await db.ref(`${ROOT}/publicSettings/team`).set(Object.keys(out).length ? out : null);
  return { count: Object.keys(out).length };
}
