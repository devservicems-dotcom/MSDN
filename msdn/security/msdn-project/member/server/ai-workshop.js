// Atelier IA : génération guidée de contenus et brouillons privés avant publication explicite.
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from './_cloudflare-database.js';
import { generateGeminiText, hasAnyTextProvider } from './_gemini.js';
import { reserveAiRequest, refundAiRequest } from './_ai-access.js';
import { hitRateLimit } from './_ratelimit.js';

const ROOT = 'msdn/v3';
const TYPES = new Set(['ebook', 'product', 'business', 'course', 'podcast', 'social', 'discussion', 'plan']);
function resolvePublishedType(explicit, category, title, description) {
  const cleanText = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const kind = cleanText(explicit).trim(), cat = cleanText(category), all = cat + ' ' + cleanText(title) + ' ' + cleanText(description);
  if (/\b(vetements?|habillement|chaussures?|chaussettes?|pantalons?|jeans?|robes?|chemises?|vestes?|sweats?|capuches?|gants?|sacs?|textiles?|cosmetiques?|parfums?|bijoux|produits physiques?)\b/.test(cat) && (!kind || kind === 'service')) return 'physique';
  if (['fichier','formation','service','physique'].includes(kind)) return kind;
  if (/\b(e-?book|livre numerique)\b/.test(all)) return 'fichier';
  return 'service';
}

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error('Configuration Firebase serveur manquante.');
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
function safeText(v, max = 4000) { return String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ').trim().slice(0, max); }
function cleanAiText(value) {
  return String(value ?? '')
    .replace(/```(?:[a-z0-9_-]+)?\s*/gi, '')
    .replace(/`/g, '')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/^\s*[-*+•]\s+/gm, '• ')
    .replace(/\*{1,3}|_{1,3}|~~/g, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
function cleanAiValue(value) {
  if (typeof value === 'string') return cleanAiText(value);
  if (Array.isArray(value)) return value.map(cleanAiValue);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cleanAiValue(item)]));
  return value;
}
function parseOutput(text) {
  const raw = String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) { try { return JSON.parse(raw.slice(start, end + 1)); } catch {} }
  return { title: 'Création IA', summary: raw.slice(0, 600), content: raw, sections: [] };
}
function makePrompt(type, brief, answers) {
  const specs = {
    ebook: 'Rédige un e-book utile, structuré et original : introduction, 5 à 8 chapitres détaillés, exemples pratiques, conclusion et mini-plan d’action. Le contenu doit être assez développé pour constituer un vrai premier manuscrit.',
    product: 'Crée une fiche Marketplace convaincante et honnête : titre, catégorie, description, bénéfices vérifiables, public cible, contenu inclus, prix indicatif en FCFA (ne prétends pas qu’un prix est imposé).',
    business: 'Élabore une idée d’entreprise concrète adaptée au contexte africain francophone : problème, solution, clients, proposition de valeur, ressources, étapes, coûts à estimer, risques, revenus possibles sans garantie.',
    course: 'Construis un guide de formation complet et progressif : public cible, prérequis, objectifs pédagogiques, modules, leçons détaillées, explications simples, étapes numérotées, exemples adaptés au contexte africain, idées supplémentaires, exercices pratiques guidés, erreurs fréquentes, projet final concret et résumé. N’ajoute aucun quiz, QCM, questionnaire d’évaluation ni examen.',
    podcast: 'Écris un script de podcast prêt à enregistrer, avec animateur, séquences, transitions, introduction, conclusion et indications audio. Ne prétends pas avoir produit un fichier audio.',
    social: 'Rédige une série de publications sociales avec accroches, textes, appel à l’action et variantes WhatsApp/Facebook/LinkedIn.',
    discussion: 'Prépare une discussion animée : introduction, questions ouvertes, relances, règles de respect et synthèse attendue.',
    plan: 'Élabore un plan d’exécution : objectifs, étapes, livrables, calendrier indicatif, responsabilités, risques et critères de réussite.'
  };
  return `Type de création : ${type}\nBrief du membre : ${brief}\nRéponses complémentaires : ${answers}\n\n${specs[type]}\n\nRéponds UNIQUEMENT en JSON valide avec les clés : title (string), summary (string), category (string), description (string), price (number ou null), sections (tableau d'objets {heading, body}), content (string), tags (tableau de chaînes), followUpQuestions (tableau de chaînes). Pour le type course, followUpQuestions doit toujours être un tableau vide : commence la rédaction avec les informations disponibles, choisis des hypothèses pédagogiques raisonnables et indique-les brièvement dans le résumé si nécessaire. Pour les autres types, si des informations essentielles manquent, indique jusqu'à 4 questions dans followUpQuestions et ne fabrique pas de faits. N'invente pas de chiffres de marché, de partenaires, de résultats garantis ou de certifications. Langue : français clair. Pour tous les contenus, utilise un texte simple sans astérisques ni décoration Markdown inutile ; ajoute seulement 1 à 3 émojis pertinents comme repères visuels. Pour le type course, les exercices sont des mises en pratique guidées, jamais des quiz, QCM, questionnaires ou examens.`;
}
export default async function handler(req) {
  if (!['GET', 'POST'].includes(req.method)) return json({ ok: false, message: 'Méthode non autorisée.' }, 405);
  try {
    const header = req.headers.get('authorization') || '', bearer = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!bearer) return json({ ok: false, message: 'Connexion requise.' }, 401);
    const app = adminApp(), user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ ok: false, message: 'Vérifie ton adresse e-mail avant d’utiliser l’Atelier IA.' }, 403);
    const db = getDatabase(app), profileRef = db.ref(`${ROOT}/users/${user.uid}`), profileSnap = await profileRef.get(), profile = profileSnap.val() || {};
    if (!profileSnap.exists() || profile.banned === true || profile.status === 'blocked') return json({ ok: false, message: 'Compte indisponible.' }, 403);
    if (req.method === 'GET') {
      const [draftsSnap, access] = await Promise.all([db.ref(`${ROOT}/aiStudioDrafts/${user.uid}`).limitToLast(30).get(), Promise.resolve((await import('./_ai-access.js')).aiAccessFor(profile))]);
      const drafts = Object.entries(draftsSnap.val() || {}).map(([id, value]) => ({ id, ...value })).sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
      return json({ ok: true, access: { active: access.active, type: access.type, label: access.label, expiresAt: access.expiresAt }, drafts });
    }
    const body = await req.json().catch(() => ({})), action = String(body.action || 'generate');
    if (action === 'publish') {
      const id = safeText(body.id, 128);
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) return json({ ok: false, message: 'Brouillon invalide.' }, 400);
      const ref = db.ref(`${ROOT}/aiStudioDrafts/${user.uid}/${id}`), snap = await ref.get(), draft = snap.val();
      if (!draft || draft.ownerUid !== user.uid || draft.type !== 'product') return json({ ok: false, message: 'Seuls tes brouillons de produit peuvent être publiés depuis cet écran.' }, 404);
      if (draft.status === 'published' && draft.publishedProductId) return json({ ok: true, status: 'published', productId: draft.publishedProductId, message: 'Ce produit est déjà publié dans la Marketplace MSDN.' });
      if (draft.status !== 'draft') return json({ ok: false, message: 'Seuls tes brouillons de produit peuvent être publiés depuis cet écran.' }, 404);
      const title = safeText(draft.output?.title, 100), description = safeText(draft.output?.description || draft.output?.summary, 1800);
      if (!title || description.length < 40) return json({ ok: false, message: 'La fiche doit contenir un titre et une description détaillée.' }, 422);
      const price = Number(draft.output?.price);
      if (!Number.isSafeInteger(price) || price < 0 || price > 100000000) return json({ ok: false, message: 'Ajoute un prix en FCFA dans ton brouillon avant publication.' }, 422);
      const productId = draft.publishedProductId || `ai_${user.uid}_${id}`, now = Date.now();
      const category = safeText(draft.output?.category || 'Services numériques', 60), productType = resolvePublishedType(draft.output?.type, category, title, description);
      const product = { id: productId, sourceRequestId: productId, ownerUid: user.uid, sellerUid: user.uid, uid: user.uid, sellerName: safeText(profile.name || user.name || 'Vendeur', 100), title, category, description, type: productType, productType, price, whatsapp: safeText(profile.phone || '', 20), audience: 'users', status: 'published', active: true, published: true, aiGenerated: true, createdAt: now, publishedAt: now, publishedBy: user.uid, sourceDraftId: id };
      const updates = {};
      updates[`${ROOT}/publicMarketplace/${productId}`] = product;
      updates[`${ROOT}/publicConfig/marketplace/${productId}`] = product;
      updates[`${ROOT}/productRequests/${user.uid}/${productId}`] = { uid: user.uid, id: productId, productId, title, category: product.category, description, type: productType, price, whatsapp: product.whatsapp, sellerName: product.sellerName, status: 'approved', aiGenerated: true, createdAt: now, publishedAt: now };
      updates[`${ROOT}/aiStudioDrafts/${user.uid}/${id}/status`] = 'published';
      updates[`${ROOT}/aiStudioDrafts/${user.uid}/${id}/publishedAt`] = now;
      updates[`${ROOT}/aiStudioDrafts/${user.uid}/${id}/publishedProductId`] = productId;
      await db.ref().update(updates);
      await (await import('./_notify.js')).notifyMember(db, user.uid, {
        title: 'Produit publié depuis l’Atelier IA',
        message: 'Votre produit a été publié dans la Marketplace MSDN.',
        url: '/shop/', eventId: `ai-workshop-publish:${productId}`,
      }).catch(() => {});
      return json({ ok: true, status: 'published', productId, message: 'Produit publié dans la Marketplace MSDN.' });
    }
    if (action !== 'generate') return json({ ok: false, message: 'Action inconnue.' }, 400);
    const type = safeText(body.type, 30).toLowerCase(), brief = safeText(body.brief, 4000), answers = safeText(body.answers, 3000);
    if (!TYPES.has(type)) return json({ ok: false, message: 'Type de création non pris en charge.' }, 400);
    if (brief.length < 20) return json({ ok: false, message: 'Décris ton projet en au moins 20 caractères.' }, 422);
    const rate = await hitRateLimit(db, 'aiWorkshop', user.uid, { limit: 8, windowMs: 60000 });
    if (!rate.allowed) return json({ ok: false, message: 'Trop de créations rapprochées. Réessaie dans une minute.' }, 429);
    const reservation = await reserveAiRequest(db, user.uid, profile);
    if (!reservation.ok) return json({ ok: false, code: reservation.access.active ? 'AI_DAILY_LIMIT' : 'AI_PLAN_REQUIRED', access: reservation.access.label, message: reservation.access.active ? 'Tu as utilisé tes 4 demandes IA du jour. Réessaie demain ou active le pack illimité.' : 'Le Studio IA est inclus avec un espace Partenaire actif. Renouvelle ton espace Partenaire pour 4 000 FCFA / 30 jours.' }, 402);
    const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
    if (!hasAnyTextProvider(apiKey)) { await refundAiRequest(reservation); return json({ ok: false, message: 'Le service IA n’est pas configuré sur le Worker.' }, 503); }
    const model = String(process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim();
    // Repli automatique : si le modèle demandé n'existe pas ou n'est pas disponible, on essaie les modèles stables suivants.
    const modelChain = process.env.GROQ_API_KEY
      ? [model] // Groq→Gemini 2.5 est déjà un cycle complet ; éviter de rappeler des fournisseurs saturés.
      : [...new Set([model, 'gemini-flash-latest', 'gemini-2.5-flash'])];
    let result = { ok: false, status: 503, text: '', provider: '', model: '' }, usedModel = model;
    for (const candidate of modelChain) {
      usedModel = candidate;
      result = await generateGeminiText({ apiKey, model: candidate, temperature: 0.55, maxOutputTokens: type === 'ebook' ? 7000 : 3500, systemInstruction: 'Tu es l’atelier de création de MS Digital Network. Tu questionnes lorsque des éléments essentiels manquent, produis des brouillons professionnels, originaux et honnêtes. N’effectue aucune action financière, administrative ou de publication sans l’action explicite de l’utilisateur. Respecte les droits d’auteur et ne copie pas une œuvre existante.', contents: [{ role: 'user', content: makePrompt(type, brief, answers) }] });
      if (result.ok) { usedModel = result.model || (result.provider === 'groq' ? process.env.GROQ_MODEL || 'openai/gpt-oss-120b' : candidate); break; }
    }
    if (!result.ok) { await refundAiRequest(reservation); await (await import('./_notify.js')).notifyMember(db, user.uid, { title: 'Brouillon IA non généré', message: 'Aucun fournisseur IA disponible n’a pu produire le brouillon. La demande n’a pas abouti ; vérifie les connexions ou réessaie plus tard.', url: '/utilisateur/', eventId: `ai-workshop-failed:${crypto.randomUUID()}` }).catch(() => {}); return json({ ok: false, message: result.status === 429 ? 'Les quotas des fournisseurs IA disponibles sont atteints. Réessaie lorsque l’un d’eux sera réinitialisé.' : 'Aucun fournisseur IA disponible n’a pu produire le brouillon. Vérifie les clés et la disponibilité des services.' }, 502); }
    const output = cleanAiValue(parseOutput(result.text));
    // Une formation est générée directement avec les données disponibles : aucune étape de quiz ou de questions préalables.
    if (type === 'course') output.followUpQuestions = [];
    const id = db.ref(`${ROOT}/aiStudioDrafts/${user.uid}`).push().key, now = Date.now();
    const draft = { ownerUid: user.uid, type, provider: result.provider || 'gemini', status: Array.isArray(output.followUpQuestions) && output.followUpQuestions.length ? 'needs_info' : 'draft', brief, answers, output, model: usedModel, createdAt: now, updatedAt: now };
    await db.ref(`${ROOT}/aiStudioDrafts/${user.uid}/${id}`).set(draft);
    await (await import('./_notify.js')).notifyMember(db, user.uid, {
      title: 'Nouveau brouillon IA créé',
      message: 'Votre brouillon est enregistré dans l’Atelier IA MSDN.',
      url: '/utilisateur/', eventId: `ai-workshop-draft:${id}`,
    }).catch(() => {});
    return json({ ok: true, id, draft, access: reservation.access.label, remainingToday: reservation.remaining, message: draft.status === 'needs_info' ? 'Quelques informations sont nécessaires pour finaliser le contenu.' : 'Brouillon créé. Vérifie et modifie son contenu avant toute publication.' }, 200);
  } catch (error) {
    console.error('ai-workshop', String(error?.code || error?.message || 'server_error').slice(0, 180));
    return json({ ok: false, message: 'Atelier IA temporairement indisponible.' }, 500);
  }
}
