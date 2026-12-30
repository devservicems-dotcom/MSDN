const ROOT = 'msdn/v3';
const PLATFORMS = Object.freeze([
  'whatsapp', 'telegram', 'facebook', 'tiktok', 'youtube', 'instagram',
  'x', 'linkedin', 'threads', 'website'
]);
const AUDIENCES = new Set(['all', 'starter', 'vip']);

function cleanText(value, max = 500) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function httpsUrlOrThrow(raw, label) {
  let parsed;
  try { parsed = new URL(String(raw || '').trim()); }
  catch { throw Object.assign(new Error(`${label} : lien HTTPS invalide.`), { statusCode: 422 }); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !parsed.hostname) {
    throw Object.assign(new Error(`${label} : seul un lien HTTPS valide est accepté.`), { statusCode: 422 });
  }
  return parsed.href;
}

function activeValue(value) {
  return !(value === false || value === 0 || String(value).toLowerCase() === 'false' || String(value) === '0');
}

function valueOf(snapshot) {
  return snapshot && typeof snapshot.val === 'function' ? snapshot.val() : null;
}

export async function saveSocialLink(db, actorUid, body = {}) {
  if (!db || typeof db.ref !== 'function') throw new TypeError('Base de données indisponible.');
  const platform = cleanText(body.platform, 30).toLowerCase();
  if (!PLATFORMS.includes(platform)) throw Object.assign(new Error('Plateforme inconnue. Choisis un réseau dans la liste.'), { statusCode: 422 });

  const name = cleanText(body.name, 60) || platform;
  const url = httpsUrlOrThrow(body.url, 'Lien de la chaîne');
  const logo = cleanText(body.logo, 500) ? httpsUrlOrThrow(body.logo, 'Logo') : '';
  const audienceValue = cleanText(body.audience, 20).toLowerCase();
  const audience = AUDIENCES.has(audienceValue) ? audienceValue : 'all';
  const suppliedId = cleanText(body.id, 80);
  if (suppliedId && !/^[A-Za-z0-9_-]{1,80}$/.test(suppliedId)) {
    throw Object.assign(new Error('Identifiant de chaîne invalide. Actualise la page et réessaie.'), { statusCode: 422 });
  }

  const id = suppliedId || db.ref(`${ROOT}/publicSocialLinks`).push()?.key;
  if (!id || !/^[A-Za-z0-9_-]{1,80}$/.test(String(id))) {
    throw Object.assign(new Error('La base de données n’a pas pu créer un identifiant de chaîne.'), { statusCode: 503 });
  }

  const canonicalPath = `${ROOT}/publicSocialLinks/${id}`;
  const currentRecords = suppliedId ? await Promise.all([
    db.ref(canonicalPath).once('value'),
    db.ref(`publicSocialLinks/${id}`).once('value'),
  ]) : [];
  const current = currentRecords.map(valueOf).find(value => value && typeof value === 'object') || null;
  const now = Date.now();
  const record = {
    id: String(id), platform, name, url, logo, audience,
    active: activeValue(body.active),
    createdAt: Number(current?.createdAt) || now,
    updatedAt: now,
    updatedBy: cleanText(actorUid, 128),
  };

  // Une seule mise à jour multi-chemins : le Founder Center et l’application
  // Membres reçoivent exactement le même enregistrement.
  await db.ref().update({
    [`${ROOT}/publicSocialLinks/${id}`]: record,
    [`publicSocialLinks/${id}`]: record,
  });

  const [canonical, memberFeed] = await Promise.all([
    db.ref(canonicalPath).once('value'),
    db.ref(`publicSocialLinks/${id}`).once('value'),
  ]);
  const matches = raw => {
    const saved = raw && typeof raw === 'object' ? raw : {};
    return saved.id === String(id)
      && saved.platform === platform
      && saved.name === name
      && saved.url === url
      && saved.logo === logo
      && saved.audience === audience
      && saved.active === record.active;
  };
  if (!matches(valueOf(canonical)) || !matches(valueOf(memberFeed))) {
    throw Object.assign(new Error('La chaîne n’a pas pu être confirmée dans les deux espaces. Vérifie la connexion et réessaie.'), { statusCode: 503 });
  }
  return { message: suppliedId ? 'Chaîne officielle mise à jour.' : 'Chaîne officielle enregistrée.', id: String(id), platform };
}

export async function removeSocialLink(db, actorUid, body = {}) {
  if (!db || typeof db.ref !== 'function') throw new TypeError('Base de données indisponible.');
  const id = cleanText(body.id, 80);
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw Object.assign(new Error('Identifiant de chaîne invalide.'), { statusCode: 422 });
  const [canonical, legacy] = await Promise.all([
    db.ref(`${ROOT}/publicSocialLinks/${id}`).once('value'),
    db.ref(`publicSocialLinks/${id}`).once('value'),
  ]);
  if (!valueOf(canonical) && !valueOf(legacy)) throw Object.assign(new Error('Cette chaîne n’existe plus. Actualise la page.'), { statusCode: 404 });
  await db.ref().update({
    [`${ROOT}/publicSocialLinks/${id}`]: null,
    [`publicSocialLinks/${id}`]: null,
  });
  return { message: 'Chaîne officielle retirée.', id };
}

export const socialLinkPlatforms = PLATFORMS;
