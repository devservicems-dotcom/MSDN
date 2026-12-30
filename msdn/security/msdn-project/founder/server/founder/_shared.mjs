import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from '../_cloudflare-database.js';
import { sanitizePermissions, normalizePermissions, isAllowedRole, validFirebaseUid, hasPermission } from './policy.mjs';


const COLLECTIONS = {
  'sites-platforms': { read: 'settings.manage', write: 'settings.manage' },
  'help-center': { read: 'msdn.support.read', write: 'msdn.support.manage' },
  'disputes': { read: 'msdn.support.read', write: 'msdn.support.manage' },
  'incidents': { read: 'security.read', write: 'settings.manage' },
  'service-monitoring': { read: 'security.read', write: 'settings.manage' },
  'backups': { read: 'settings.manage', write: 'settings.manage' },
  departments: { read: 'departments.read', write: 'departments.manage' },
  projects: { read: 'projects.read', write: 'projects.manage' },
  tasks: { read: 'tasks.read', write: 'tasks.manage' },
  apps: { read: 'apps.read', write: 'apps.manage' },
  announcements: { read: 'announcements.read', write: 'announcements.manage' },
  meetings: { read: 'meetings.read', write: 'meetings.manage' },
  documents: { read: 'documents.read', write: 'documents.manage' },
  trainings: { read: 'msdn.trainings.read', write: 'msdn.trainings.manage' },
  videos: { read: 'msdn.videos.read', write: 'msdn.videos.manage' },
  ebooks: { read: 'msdn.ebooks.read', write: 'msdn.ebooks.manage' },
  products: { read: 'msdn.marketplace.read', write: 'msdn.marketplace.manage' }
};

let appInstance;
export function getAdminAuth() {
  getDb();
  return getAuth(appInstance);
}

export function getDb() {
  if (!appInstance) {
    const databaseURL = process.env.FIREBASE_DATABASE_URL;
    const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!databaseURL || !rawServiceAccount) {
      throw new Error('Le service de données n’est pas configuré correctement. Contacte l’équipe technique.');
    }
    let serviceAccount;
    try { serviceAccount = JSON.parse(rawServiceAccount); }
    catch { throw new Error('La configuration du service de données est invalide. Contacte l’équipe technique.'); }
    appInstance = getApps().length ? getApps()[0] : initializeApp({
      credential: cert(serviceAccount),
      databaseURL
    });
  }
  return getDatabase(appInstance);
}

function normalizeOrigin(value) {
  try { return new URL(String(value || '')).origin; } catch { return ''; }
}
function configuredOrigins() {
  return [...new Set([
    ...String(process.env.FOUNDER_ALLOWED_ORIGIN || '').split(','),
    process.env.URL,
    process.env.DEPLOY_PRIME_URL,
    process.env.DEPLOY_URL
  ].map(normalizeOrigin).filter(Boolean))];
}

export function json(data, status = 200, request = null) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Vary': 'Origin' };
  const origin = normalizeOrigin(request?.headers.get('origin'));
  if (origin && configuredOrigins().includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
  headers['Access-Control-Allow-Methods'] = 'GET, POST, PATCH, OPTIONS';
  return new Response(JSON.stringify(data), { status, headers });
}

export function methodGuard(request, allowedMethods) {
  if (request.method === 'OPTIONS') return json({ ok: true }, 200, request);
  if (!allowedMethods.includes(request.method)) return json({ error: 'Méthode non autorisée.' }, 405, request);
  const origin = normalizeOrigin(request.headers.get('origin'));
  const origins = configuredOrigins();
  // Le domaine Cloudflare actif (URL / DEPLOY_PRIME_URL) reste autorisé même si
  // une ancienne valeur FOUNDER_ALLOWED_ORIGIN est restée dans les variables.
  if (origin && origins.length && !origins.includes(origin)) return json({ error: 'Origine non autorisée.' }, 403, request);
  return null;
}

const badRequest = message => Object.assign(new Error(message), { statusCode: 400 });

export function isHttpUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch { return false; }
}

export async function readBody(request) {
  const text = await request.text();
  if (!text) return {};
  if (text.length > 64_000) throw Object.assign(new Error('Requête trop volumineuse.'), { statusCode: 413 });
  try { return JSON.parse(text); } catch { throw badRequest('Corps JSON invalide.'); }
}

export async function requireAuth(request) {
  const header = request.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) throw Object.assign(new Error('Connexion requise.'), { statusCode: 401 });
  const auth = getAdminAuth();
  let decoded;
  try { decoded = await auth.verifyIdToken(match[1], true); }
  catch { throw Object.assign(new Error('Session invalide ou expirée. Reconnecte-toi.'), { statusCode: 401 }); }
  if (!decoded.uid) throw Object.assign(new Error('Identité Firebase introuvable.'), { statusCode: 401 });
  return decoded;
}

export async function getAccess(uid) {
  const snap = await getDb().ref(`founderCenter/access/${uid}`).once('value');
  return snap.exists() ? snap.val() : null;
}

export async function requireAccess(request, permission = null) {
  const user = await requireAuth(request);
  const access = await getAccess(user.uid);
  if (!access || access.status !== 'active') {
    throw Object.assign(new Error('Accès Founder Center non autorisé. Demande une invitation au fondateur principal.'), { statusCode: 403 });
  }
  const owner = access.role === 'owner';
  if (permission && !hasPermission(access, permission)) {
    throw Object.assign(new Error('Tu ne disposes pas de l’autorisation nécessaire.'), { statusCode: 403 });
  }
  return { user, access, owner };
}

export async function appendAudit({ uid, action, targetType, targetId = '', details = {} }) {
  const ref = getDb().ref('founderCenter/audit').push();
  const safeDetails = {};
  for (const [key, value] of Object.entries(details || {}).slice(0, 15)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') safeDetails[key] = String(value).slice(0, 180);
  }
  await ref.set({ uid, action, targetType, targetId: String(targetId).slice(0, 120), details: safeDetails, createdAt: Date.now() });
}

export function cleanText(value, max = 180) {
  return typeof value === 'string' ? value.trim().replace(/[\u0000-\u001F\u007F]/g, '').slice(0, max) : '';
}

export function validUid(value) {
  return validFirebaseUid(value);
}

export function cleanPermissions(value) {
  return normalizePermissions(value);
}

export function getCollection(collection) {
  return COLLECTIONS[collection] || null;
}

export function safeRecord(input, collection) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw badRequest('Données invalides.');
  const fields = {
    'sites-platforms': ['name', 'type', 'url', 'domain', 'provider', 'status', 'notes'],
    'help-center': ['question', 'answer', 'category', 'status'],
    'disputes': ['subject', 'memberUid', 'description', 'status', 'resolution'],
    'incidents': ['title', 'severity', 'service', 'description', 'status', 'resolvedAt'],
    'service-monitoring': ['service', 'url', 'lastCheckAt', 'status', 'notes'],
    'backups': ['name', 'type', 'date', 'location', 'status', 'notes'],
    departments: ['name', 'description', 'headName', 'status'],
    projects: ['name', 'description', 'ownerName', 'status', 'priority', 'startDate', 'dueDate'],
    tasks: ['title', 'description', 'assigneeName', 'assigneeUid', 'status', 'priority', 'dueDate', 'projectId'],
    apps: ['name', 'description', 'url', 'downloadUrl', 'logo', 'version', 'status', 'responsibleName', 'category'],
    announcements: ['title', 'body', 'audience', 'status'],
    meetings: ['title', 'description', 'date', 'location', 'status', 'participants'],
    documents: ['title', 'description', 'category', 'externalUrl', 'status'],
    trainings: ['title', 'category', 'description', 'image', 'thumbnail', 'videoUrl', 'url', 'telegramUrl', 'requiredPass', 'accessLevel', 'status', 'order', 'audience', 'author'],
    videos: ['title', 'url', 'videoUrl', 'description', 'image', 'thumbnail', 'section', 'audience', 'status', 'format', 'orientation', 'order'],
    ebooks: ['title', 'category', 'description', 'image', 'thumbnail', 'fileUrl', 'author', 'sellerName', 'chariowUrl', 'url', 'contentSource', 'accessLevel', 'audience', 'status', 'price', 'paymentProvider'],
    products: ['title', 'category', 'description', 'image', 'thumbnail', 'seller', 'sellerName', 'whatsapp', 'productUrl', 'chariowUrl', 'url', 'ownerUid', 'sellerUid', 'audience', 'status', 'price']
  }[collection];
  if (!fields) throw badRequest('Type de fiche non pris en charge.');
  const output = {};
  for (const field of fields) {
    const value = input[field];
    if (field === 'price' || field === 'order') {
      if (value === undefined || value === null || value === '') continue;
      const n = Number(value);
      if (!Number.isSafeInteger(n) || n < 0 || n > 100000000) throw badRequest(field === 'price' ? 'Le prix doit être un entier positif.' : 'L’ordre d’affichage doit être un entier positif.');
      output[field] = n;
      continue;
    }
    if (typeof value === 'string') output[field] = cleanText(value, field === 'description' || field === 'body' ? 4000 : field === 'url' || field === 'videoUrl' || field === 'telegramUrl' || field === 'image' || field === 'thumbnail' || field === 'chariowUrl' || field === 'productUrl' || field === 'fileUrl' ? 1000 : 240);
    else if (typeof value === 'number' && Number.isFinite(value)) output[field] = value;
    else if (typeof value === 'boolean') output[field] = value;
    else if (Array.isArray(value) && field === 'participants') output[field] = value.filter(v => typeof v === 'string').slice(0, 30).map(v => cleanText(v, 120));
  }
  for (const field of ['url', 'externalUrl', 'downloadUrl', 'logo', 'image', 'thumbnail', 'videoUrl', 'telegramUrl', 'chariowUrl', 'productUrl', 'fileUrl']) {
    if (output[field] && !isHttpUrl(output[field])) throw badRequest('Le lien doit commencer par https:// ou http://.');
  }
  if (output.assigneeUid && !validUid(output.assigneeUid)) throw badRequest('UID du responsable invalide.');
  for (const field of ['ownerUid', 'sellerUid']) {
    if (output[field] && !validUid(output[field])) throw badRequest('UID du propriétaire invalide.');
  }
  const titleRequired = ['tasks', 'trainings', 'videos', 'ebooks', 'products', 'announcements', 'meetings', 'documents'].includes(collection);
  if (titleRequired) {
    if (!output.title) throw badRequest('Le titre est obligatoire.');
  } else if (!output.name) throw badRequest('Le nom est obligatoire.');
  if (collection === 'products' && output.whatsapp && !/^\+?[0-9 ()\-.]{8,24}$/.test(output.whatsapp)) throw badRequest('Numéro WhatsApp invalide.');
  const publishing = String(output.status || 'published').toLowerCase() === 'published';
  if (collection === 'ebooks' && publishing) {
    if (!output.fileUrl && !output.chariowUrl && !output.url) throw badRequest('Importe le fichier PDF de l’e-book avant de le publier.');
    const provider = Number(output.price || 0) <= 0 ? 'free' : (String(output.paymentProvider || (output.chariowUrl ? 'chariow' : 'komipay')).toLowerCase() === 'chariow' ? 'chariow' : 'komipay');
    output.paymentProvider = provider;
    if (provider === 'chariow' && Number(output.price || 0) > 0 && !output.chariowUrl) throw badRequest('Ajoute le lien de paiement Chariow.');
    if (provider === 'komipay' && Number(output.price || 0) > 0 && !output.fileUrl) throw badRequest('Un e-book MSDN payant doit avoir son PDF importé.');
    if (provider !== 'chariow') output.chariowUrl = '';
  }
  if (collection === 'videos' && publishing && !(output.url || output.videoUrl)) throw badRequest('Ajoute un lien vidéo HTTPS avant de publier le tutoriel.');
  if (collection === 'trainings' && publishing && !(output.videoUrl || output.url || output.telegramUrl || output.description)) throw badRequest('Ajoute une ressource ou une description avant de publier la formation.');
  return output;
}

export function handleError(error, request) {
  const status = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
  const message = status === 500 ? 'Une erreur serveur est survenue. Vérifie la configuration Cloudflare et Firebase.' : error.message;
  return json({ error: message }, status, request);
}

export function emailKey(email) {
  return Buffer.from(String(email).trim().toLowerCase()).toString('base64url');
}

export const ALLOWED_ROLES = { has: isAllowedRole };
