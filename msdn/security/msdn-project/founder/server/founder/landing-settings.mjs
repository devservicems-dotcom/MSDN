const ROOT = 'msdn/v3';
export const MAX_HERO_IMAGES = 10;

const fail = message => { throw Object.assign(new Error(message), { statusCode: 422 }); };
const text = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function safeLink(value, label, { optional = true } = {}) {
  const raw = text(value, 500);
  if (!raw && optional) return '';
  if (!raw) fail(label + ' est obligatoire.');
  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\')) return raw;
  let parsed;
  try { parsed = new URL(raw); } catch { fail(label + ' : adresse invalide.'); }
  if (parsed.protocol === 'https:' && parsed.hostname && !parsed.username && !parsed.password) return parsed.href;
  if (label.startsWith('Lien de bas de page') && parsed.protocol === 'mailto:' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parsed.pathname)) return parsed.href;
  fail(label + ' : utilise un lien HTTPS, mailto: ou un chemin interne commençant par /.');
}

export async function saveLanding(db, actorUid, body = {}) {
  if (!db || typeof db.ref !== 'function') throw new TypeError('Base de données indisponible.');
  const title = text(body.title, 120);
  const description = text(body.text, 400);
  const ctaLabel = text(body.ctaLabel, 40) || 'Devenir co-fondateur';
  const ctaUrl = safeLink(body.ctaUrl, 'Lien du bouton');
  // Plusieurs photos d'accueil (carrousel) : liste ordonnée, sans doublon, 10 au maximum.
  // heroImage reste la première photo pour les écrans qui n'affichent qu'une image.
  const rawImages = Array.isArray(body.heroImages) ? body.heroImages : (body.heroImage ? [body.heroImage] : []);
  if (rawImages.length > MAX_HERO_IMAGES) fail('Tu peux afficher ' + MAX_HERO_IMAGES + ' photos au maximum.');
  const heroImages = [];
  rawImages.forEach((value, index) => {
    const link = safeLink(value, 'Photo ' + (index + 1));
    if (link && !heroImages.includes(link)) heroImages.push(link);
  });
  const heroImage = heroImages[0] || '';
  if (!title) fail('Le titre de l’écran d’accueil est obligatoire.');
  if (!description) fail('Le texte de présentation est obligatoire.');
  const inputLinks = Array.isArray(body.footerLinks) ? body.footerLinks.slice(0, 8) : [];
  const footerLinks = inputLinks.map((item, index) => {
    const label = text(item?.label, 40);
    const url = safeLink(item?.url, 'Lien de bas de page ' + (index + 1), { optional: false });
    if (!label) fail('Le libellé du lien ' + (index + 1) + ' est obligatoire.');
    return { label, url };
  });
  const now = Date.now();
  const landing = { title, text: description, heroImage, heroImages, ctaLabel, ctaUrl, footerLinks, updatedAt: now, updatedBy: String(actorUid || '').slice(0, 128) };
  await db.ref().update({
    [ROOT + '/publicSettings/landing']: landing,
    ['publicSettings/landing']: landing
  });
  return { message: 'Écran d’accueil enregistré et synchronisé.', links: footerLinks.length, photos: heroImages.length };
}
