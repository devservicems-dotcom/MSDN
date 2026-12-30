import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { FOUNDER_UID } from "./_team.js";

const env = (prefix, name) => process.env[prefix + name];
const json = (data, status = 200) => new Response(JSON.stringify(data, null, 2), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

function ownerUid() {
  return String(process.env.FOUNDER_OWNER_UID || process.env.ADMIN_UID || process.env.FOUNDER_UID || FOUNDER_UID).trim();
}

export default async function handler(request) {
  if (request.method !== "GET") return json({ error: "Méthode non autorisée." }, 405);
  const match = String(request.headers.get("authorization") || "").match(/^Bearer\s+(\S+)$/i);
  if (!match) return json({ error: "Authentification Fondateur requise." }, 401);

  const raw = env("FIREBASE_", "SERVICE_ACCOUNT_JSON");
  const databaseUrl = env("FIREBASE_", "DATABASE_URL");
  if (!raw) return json({ error: "Service d'authentification indisponible." }, 503);

  let serviceAccount;
  try { serviceAccount = JSON.parse(raw); }
  catch { return json({ error: "Service d'authentification indisponible." }, 503); }
  if (!serviceAccount.client_email || !serviceAccount.private_key || !serviceAccount.project_id) {
    return json({ error: "Service d'authentification indisponible." }, 503);
  }

  let app;
  try {
    app = getApps()[0] || initializeApp({
      credential: cert(serviceAccount),
      ...(databaseUrl ? { databaseURL: databaseUrl.trim() } : {})
    });
    const decoded = await getAuth(app).verifyIdToken(match[1], true);
    if (decoded.uid !== ownerUid()) return json({ error: "Accès réservé au Fondateur principal." }, 403);
  } catch {
    return json({ error: "Session invalide ou service d'authentification indisponible." }, 401);
  }

  const out = {
    version: "v18-5",
    firebase_service_account: "absent",
    firebase_database_url: "absent",
    firebase_connexion: "non testée",
    firebase_auth: "non testé",
    komipay: {
      api_key: !!env("KOMIPAY_", "API_KEY"),
      login: !!env("KOMIPAY_", "LOGIN"),
      password: !!env("KOMIPAY_", "PASSWORD"),
      env: env("KOMIPAY_", "ENV") || "live (défaut)"
    }
  };

  let sa = serviceAccount;
  out.firebase_service_account = "valide";
  if (databaseUrl) {
    out.firebase_database_url = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(firebaseio\.com|firebasedatabase\.app)\/?$/.test(databaseUrl.trim())
      ? "format valide"
      : "format suspect : URL HTTPS Realtime Database attendue";
  }
  if (sa && databaseUrl) {
    try {
      try {
        await getDatabase(app).ref("msdn/v3/healthcheck").get();
        out.firebase_connexion = "ok";
      } catch (error) {
        out.firebase_connexion = "ERREUR : " + String(error?.code || error?.message || "inconnue").slice(0, 120);
      }
      try {
        await getAuth(app).listUsers(1);
        out.firebase_auth = "ok";
      } catch (error) {
        out.firebase_auth = "ERREUR : " + String(error?.code || error?.message || "inconnue").slice(0, 120);
      }
    } catch (error) {
      out.firebase_connexion = "ERREUR d'initialisation : " + String(error?.message || "inconnue").slice(0, 120);
    }
  }

  out.groq_ia = { api_key: !!env("GROQ_", "API_KEY") };
  const chariowKey = env("CHARIOW_", "API_KEY");
  out.chariow = { api_key: !!chariowKey, connexion: "non testée", boutique: "", produits_publies: 0 };
  if (chariowKey) {
    const call = async path => {
      const response = await fetch("https://api.chariow.com/v1" + path, {
        headers: { Authorization: "Bearer " + chariowKey.trim(), Accept: "application/json" },
        signal: AbortSignal.timeout(6000)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(response.status === 401 ? "clé API invalide (HTTP 401)" : "HTTP " + response.status);
      return data;
    };
    try {
      const store = await call("/store");
      out.chariow.boutique = String(store?.data?.url || "URL boutique absente");
      out.chariow.statut_boutique = String(store?.data?.status || "");
      const products = await call("/products?per_page=100");
      const box = products?.data;
      const items = Array.isArray(box) ? box : Array.isArray(box?.data) ? box.data : [];
      out.chariow.produits_publies = items.length;
      out.chariow.connexion = items.length ? "ok" : "ok mais aucun produit publié trouvé";
    } catch (error) {
      out.chariow.connexion = "ERREUR : " + String(error?.message || "inconnue").slice(0, 120);
    }
  } else {
    out.chariow.connexion = "clé CHARIOW_API_KEY absente dans Cloudflare";
  }

  const cloudName = String(env("CLOUDINARY_", "CLOUD_NAME") || "").trim();
  const cloudKey = String(env("CLOUDINARY_", "API_KEY") || "").trim();
  const cloudSecret = String(env("CLOUDINARY_", "API_SECRET") || "").trim();
  out.cloudinary = {
    cloud_name: !!cloudName,
    api_key: !!cloudKey,
    api_secret: !!cloudSecret,
    format_api_key: cloudKey ? (/^\d{6,20}$/.test(cloudKey) ? "valide (nombre)" : "format invalide") : "absente",
    connexion: "non testée"
  };
  if (cloudName && cloudKey && cloudSecret && /^\d{6,20}$/.test(cloudKey)) {
    try {
      const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/usage`, {
        headers: { Authorization: "Basic " + Buffer.from(cloudKey + ":" + cloudSecret).toString("base64") },
        signal: AbortSignal.timeout(6000)
      });
      out.cloudinary.connexion = response.ok ? "ok"
        : response.status === 401 ? "identifiants refusés"
        : response.status === 403 ? "clé reconnue mais API d'administration non autorisée"
        : response.status === 404 ? "cloud name introuvable"
        : "ERREUR HTTP " + response.status;
    } catch (error) {
      out.cloudinary.connexion = "ERREUR : " + String(error?.message || "réseau").slice(0, 100);
    }
  } else if (!cloudName || !cloudKey || !cloudSecret) {
    out.cloudinary.connexion = "variable(s) CLOUDINARY_* absente(s) dans Cloudflare";
  }

  return json(out);
}
