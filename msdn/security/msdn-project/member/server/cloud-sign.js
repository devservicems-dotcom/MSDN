// Signature d'envoi Cloudinary (photos et vidéos). Le navigateur envoie ensuite le fichier DIRECTEMENT à Cloudinary.
// Comptes : variables CLOUDINARY_* puis comptes ajoutés dans les paramètres Fondateur ; accountIndex choisit le compte.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { processSign } from "./_cloud-core.js";
import { cloudAccounts } from "./_cloud-accounts.js";

const ADMIN_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";
const env = (p, n) => process.env[p + n];

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = env("FIREBASE_", "SERVICE_ACCOUNT_JSON"), databaseURL = env("FIREBASE_", "DATABASE_URL");
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  let sa; try { sa = JSON.parse(raw); } catch { throw new Error("Service account Firebase invalide"); }
  return initializeApp({ credential: cert(sa), databaseURL });
}

export default async function handler(req) {
  let app = null;
  try { app = adminApp(); } catch { app = null; }
  let accountIndex = 0;
  try {
    const b = await req.clone().json();
    if (Number.isInteger(b?.accountIndex) && b.accountIndex >= 0) accountIndex = b.accountIndex;
  } catch { /* corps absent : compte principal */ }
  const accounts = app ? await cloudAccounts(app).catch(() => []) : [];
  const acc = accounts[accountIndex] || accounts[0];
  const cloudEnv = acc ? { ...process.env, CLOUDINARY_CLOUD_NAME: acc.cloudName, CLOUDINARY_API_KEY: acc.apiKey, CLOUDINARY_API_SECRET: acc.apiSecret } : process.env;
  return processSign(req, {
    env: cloudEnv,
    adminUid: ADMIN_UID,
    getDb: () => getDatabase(app),
    verify: (token) => getAuth(app).verifyIdToken(token)
  });
}
