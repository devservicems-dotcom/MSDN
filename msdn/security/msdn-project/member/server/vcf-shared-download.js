import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from './_cloudflare-database.js';

const ROOT = 'msdn/v3';
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers:{ 'content-type':'application/json; charset=utf-8', 'cache-control':'no-store', 'x-content-type-options':'nosniff' } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error('Configuration Firebase serveur manquante.');
  return initializeApp({ credential:cert(JSON.parse(raw)), databaseURL });
}
export default async function handler(request, env = {}) {
  if (request.method !== 'POST') return json({ message:'Méthode non autorisée.' }, 405);
  try {
    if (!env.MSDN_VCF_BUCKET) return json({ message:'Le stockage du carnet VCF est momentanément indisponible.' }, 503);
    const match = String(request.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
    if (!match) return json({ message:'Connexion requise.' }, 401);
    const app = adminApp();
    const identity = await getAuth(app).verifyIdToken(match[1], true);
    const db = getDatabase(app);
    const profile = (await db.ref(`${ROOT}/users/${identity.uid}`).once('value')).val() || {};
    if (profile.banned === true || profile.status === 'blocked') return json({ message:'Compte bloqué.' }, 403);
    const metadata = (await db.ref(`${ROOT}/publicConfig/vcfSharedFile`).once('value')).val();
    const objectKey = String(metadata?.objectKey || '');
    if (!objectKey || !objectKey.startsWith('vcf/') || !objectKey.endsWith('.vcf')) return json({ message:'Aucun carnet VCF officiel disponible.' }, 404);
    const object = await env.MSDN_VCF_BUCKET.get(objectKey);
    if (!object) return json({ message:'Le carnet VCF est introuvable dans le stockage.' }, 404);
    const fileName = String(metadata.fileName || 'MSDN_Contacts_Officiels.vcf').replace(/[^A-Za-z0-9_.-]/g, '_');
    return new Response(object.body, { status:200, headers:{
      'content-type':'text/vcard; charset=utf-8',
      'content-length':String(object.size),
      'content-disposition':`attachment; filename="${fileName}"`,
      'cache-control':'private, no-store',
      'x-content-type-options':'nosniff',
      'content-security-policy':"default-src 'none'"
    }});
  } catch (error) {
    const status = error?.code === 'auth/id-token-revoked' || error?.code === 'auth/argument-error' ? 401 : 500;
    return json({ message:status === 401 ? 'Session invalide. Reconnecte-toi.' : 'Téléchargement VCF impossible pour le moment.' }, status);
  }
}
