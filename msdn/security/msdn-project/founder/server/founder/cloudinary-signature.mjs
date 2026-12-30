import { createHash } from 'node:crypto';

// Cloudinary signs the alphabetically sorted parameter string followed by the API secret.
export function signCloudinaryParams(params, secret) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) throw new TypeError('Paramètres Cloudinary invalides.');
  if (typeof secret !== 'string' || !secret) throw new TypeError('Secret Cloudinary manquant.');
  const toSign = Object.keys(params).sort().map(key => `${key}=${params[key]}`).join('&');
  return createHash('sha1').update(`${toSign}${secret}`).digest('hex');
}
