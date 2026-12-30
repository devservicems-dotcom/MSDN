import { randomUUID } from 'node:crypto';
import { getDb, handleError, json, methodGuard, requireAccess } from './_shared.mjs';
import { signCloudinaryParams } from './cloudinary-signature.mjs';

export default async function handler(request) {
  const guard = methodGuard(request, ['POST']);
  if (guard) return guard;
  try {
    const { user, owner, access } = await requireAccess(request);
    const permissions = Array.isArray(access?.permissions) ? access.permissions : [];
    if (!owner && !permissions.includes('team.invite') && !permissions.includes('team.manage')) {
      return json({ error: 'Tu ne disposes pas de l’autorisation nécessaire pour ajouter une photo à un profil.' }, 403, request);
    }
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
    const counterRef = getDb().ref(`founderCenter/rateLimits/teamPhoto/${user.uid}/${bucket}`);
    const tx = await counterRef.transaction(current => (Number(current) || 0) + 1);
    if (Number(tx.snapshot.val()) > 30) return json({ error: 'Trop de demandes de photos. Réessaie dans une heure.' }, 429, request);
    const timestamp = Math.floor(now / 1000);
    const folder = 'msdn/founder-team';
    const publicId = `member_${randomUUID()}`;
    const allowedFormats = 'jpg,jpeg,png,webp,gif,bmp,tif,tiff,heic,heif,avif';
    const parameters = { allowed_formats: allowedFormats, folder, public_id: publicId, timestamp: String(timestamp) };
    const signature = signCloudinaryParams(parameters, secret);
    return json({ cloudName: cloud, apiKey, timestamp, folder, publicId, allowedFormats, signature }, 200, request);
  } catch (error) { return handleError(error, request); }
}
