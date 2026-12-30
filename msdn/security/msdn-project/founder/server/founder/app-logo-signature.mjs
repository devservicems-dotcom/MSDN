import { randomUUID } from 'node:crypto';
import { getDb, handleError, json, methodGuard, requireAccess } from './_shared.mjs';
import { signCloudinaryParams } from './cloudinary-signature.mjs';

export default async function handler(request) {
  const guard = methodGuard(request, ['POST']);
  if (guard) return guard;
  try {
    const body = await request.json().catch(() => ({}));
    const kind = ['content', 'content-video', 'content-file', 'marketplace', 'app-file'].includes(body?.kind) ? body.kind : 'app';
    const appExt = ['apk', 'aab', 'xapk', 'zip', 'pdf'].includes(String(body?.ext || '').toLowerCase()) ? String(body.ext).toLowerCase() : 'apk';
    const collection = String(body?.collection || '').toLowerCase();
    const contentPermission = ({ trainings: 'msdn.trainings.manage', videos: 'msdn.videos.manage', ebooks: 'msdn.ebooks.manage', products: 'msdn.marketplace.manage', landing: 'msdn.support.manage', publicsociallinks: 'msdn.support.manage', tasks: 'tasks.manage', campaigns: 'msdn.marketing.manage' })[collection] || 'msdn.content.manage';
    const requiredPermission = ['content', 'content-video', 'content-file'].includes(kind) ? contentPermission : kind === 'marketplace' ? 'msdn.marketplace.manage' : 'apps.manage';
    // requireAccess applique déjà hasPermission(), y compris les alias historiques.
    const { user } = await requireAccess(request, requiredPermission);
    const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();
    const apiKey = String(process.env.CLOUDINARY_API_KEY || '').trim();
    const secret = String(process.env.CLOUDINARY_API_SECRET || '').trim();
    if (!cloud || !apiKey || !secret) {
      return json({ error: 'Le service de médias n’est pas encore configuré. Contacte le Fondateur principal ou l’équipe technique.' }, 503, request);
    }
    if (!/^\d{6,20}$/.test(apiKey)) {
      return json({ error: 'Le compte de médias n’a pas pu être vérifié. Contacte l’équipe technique.' }, 503, request);
    }
    // Limite simple par administrateur : 30 signatures par heure.
    const now = Date.now();
    const bucket = Math.floor(now / 3600000);
    const counterRef = getDb().ref(`founderCenter/rateLimits/appLogo/${user.uid}/${bucket}`);
    const tx = await counterRef.transaction(current => (Number(current) || 0) + 1);
    if (Number(tx.snapshot.val()) > 30) return json({ error: 'Trop de demandes de logos. Réessaie dans une heure.' }, 429, request);
    const timestamp = Math.floor(now / 1000);
    const isVideo = kind === 'content-video';
    const isRawFile = kind === 'content-file';
    const folder = kind === 'app-file' ? 'msdn/app-files' : isRawFile ? 'msdn/ebook-pdfs' : kind === 'content' && collection === 'products' ? 'msdn/marketplace-images' : kind === 'content' ? 'msdn/content-images' : isVideo ? 'msdn/content-videos' : kind === 'marketplace' ? 'msdn/marketplace-images' : 'msdn/app-logos';
    const isAppFile = kind === 'app-file';
    const publicId = isAppFile ? `app_${randomUUID()}.${appExt}` : `${isRawFile ? 'ebook' : isVideo ? 'video' : 'asset'}_${randomUUID()}${isRawFile ? '.pdf' : ''}`;
    const allowedFormats = isAppFile ? 'apk,aab,xapk,zip,pdf' : isRawFile ? 'pdf' : isVideo ? 'mp4,mov,webm,m4v' : 'jpg,jpeg,png,webp,gif,bmp,tif,tiff,heic,heif,avif';
    const parameters = { allowed_formats: allowedFormats, folder, public_id: publicId, timestamp: String(timestamp) };
    const signature = signCloudinaryParams(parameters, secret);
    return json({ cloudName: cloud, apiKey, timestamp, folder, publicId, allowedFormats, signature, resourceType: isRawFile || isAppFile ? 'raw' : isVideo ? 'video' : 'image' }, 200, request);
  } catch (error) { return handleError(error, request); }
}
