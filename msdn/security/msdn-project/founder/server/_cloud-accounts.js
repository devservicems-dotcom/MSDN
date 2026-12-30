// Comptes Cloudinary disponibles : 1) variables Cloudflare CLOUDINARY_* ; 2) comptes ajoutés dans les paramètres (chiffrés).
// La signature utilise le compte demandé (accountIndex) ; le navigateur passe au suivant si un compte atteint sa limite.
import { readSecret } from "./_secret-store.js";

export async function cloudAccounts(app) {
  const out = [];
  const cn = (process.env.CLOUDINARY_CLOUD_NAME || "").trim();
  const ck = (process.env.CLOUDINARY_API_KEY || "").trim();
  const cs = (process.env.CLOUDINARY_API_SECRET || "").trim();
  if (cn && ck && cs) out.push({ cloudName: cn, apiKey: ck, apiSecret: cs, source: "cloudflare" });
  try {
    const raw = await readSecret(app, "cloudinary");
    const list = raw ? JSON.parse(raw) : [];
    if (Array.isArray(list)) {
      for (const a of list) {
        if (a && a.cloudName && a.apiKey && a.apiSecret) out.push({ cloudName: String(a.cloudName), apiKey: String(a.apiKey), apiSecret: String(a.apiSecret), source: "paramètres" });
      }
    }
  } catch { /* liste illisible : on ignore les comptes enregistrés */ }
  return out;
}
export const maskAccount = (a) => ({ cloudName: a.cloudName, last4: String(a.apiKey).slice(-4), source: a.source });
