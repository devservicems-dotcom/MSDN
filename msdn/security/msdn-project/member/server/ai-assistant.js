// Assistant Gemini sécurisé pour le Centre IA MSDN. Assistant conversationnel ; les actions de gestion restent protégées par des routes dédiées.

import { generateGeminiText, hasAnyTextProvider } from "./_gemini.js";

export function validateInput(body) {
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) return { error: "Écris une demande avant de lancer l’assistant." };
  if (prompt.length > 6000) return { error: "La demande est trop longue (maximum 6 000 caractères)." };
  return { prompt };
}

export function safeSystemPrompt() {
  return "Tu es l’assistant de rédaction de MS Digital Network. Aide à préparer des textes, scripts vidéo, projets et formations complètes. Pour toute formation, construis un guide progressif avec objectif, prérequis, outils, explications, étapes détaillées, exemple concret, idées supplémentaires, pratique guidée, erreurs fréquentes et résumé ; aucun quiz, QCM, questionnaire ou examen. Détaille chaque étape au lieu de donner seulement un plan. Ajoute 1 à 3 émojis pertinents comme repères visuels de type sticker, sans les enchaîner. Écris en texte brut, sans astérisques ni décoration Markdown inutile. Tu ne prétends jamais avoir publié, déployé, testé ou modifié un système. Ne demande jamais de mots de passe, clés API, codes de connexion ou données personnelles. N’affirme pas que des gains sont garantis. Si une demande concerne une action externe, explique qu’elle nécessite une intégration et une approbation distinctes. Réponds en français sauf demande contraire.";
}

async function getFirebaseAuth() {
  const { initializeApp, getApps, cert } = await import("firebase-admin/app");
  const { getAuth } = await import("firebase-admin/auth");
  if (!getApps().length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    const databaseURL = process.env.FIREBASE_DATABASE_URL;
    if (!raw || !databaseURL) throw new Error("Firebase serveur non configuré");
    initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
  }
  return getAuth();
}

export default async function handler(req) {
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  if (req.method !== "POST") return json({ error: "POST uniquement." }, 405);
  const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
  const founderUid = String(process.env.FOUNDER_UID || "").trim();
  if (!hasAnyTextProvider(apiKey) || !founderUid) return json({ error: "Assistant non configuré côté serveur. Une clé IA (GEMINI_API_KEY, XAI_API_KEY ou GROQ_API_KEY) et FOUNDER_UID sont nécessaires." }, 503);
  const authHeader = req.headers.get("authorization") || "";
  if (!authHeader.startsWith("Bearer ")) return json({ error: "Connexion Fondateur requise." }, 401);
  try {
    const auth = await getFirebaseAuth();
    const decoded = await auth.verifyIdToken(authHeader.slice(7));
    if (decoded.uid !== founderUid) return json({ error: "Accès réservé au Fondateur autorisé." }, 403);
  } catch {
    return json({ error: "Jeton de connexion invalide ou expiré." }, 401);
  }
  let body;
  try { body = await req.json(); } catch { return json({ error: "JSON invalide." }, 400); }
  const checked = validateInput(body);
  if (checked.error) return json({ error: checked.error }, 400);
  try {
    const result = await generateGeminiText({
      apiKey, model: process.env.GEMINI_MODEL || "gemini-flash-latest",
      systemInstruction: safeSystemPrompt(),
      contents: [{ role: "user", content: checked.prompt }],
      maxOutputTokens: 1200
    });
    if (!result.ok) {
      console.error("AI provider failure", result.provider || "unknown", result.status);
      return json({ error: result.status === 429 ? "Les quotas des fournisseurs IA disponibles sont atteints. Réessaie plus tard." : "Aucun fournisseur IA disponible n’a répondu correctement. Vérifie la configuration serveur." }, 502);
    }
    const answer = String(result.text || "").slice(0, 12000);
    const cleanAnswer = plainAnswer(answer);
    if (!answer) return json({ error: "Aucune réponse textuelle reçue." }, 502);
    try {
      const { getDatabase } = await import("./_cloudflare-database.js");
      const { notifyFounder } = await import("./_notify.js");
      await notifyFounder(getDatabase(), { title: "Résultat de l’assistant IA prêt", message: "Votre réponse est disponible dans le Centre IA MSDN.", url: "/fondateur/" });
    } catch {}
    return json({ answer: cleanAnswer, mode: "text-only", provider: result.provider || "gemini", model: result.model || undefined });
  } catch {
    return json({ error: "Connexion au service IA impossible. Réessaie plus tard." }, 502);
  }
}

// Texte brut pour l’affichage : retire la mise en forme superflue et conserve les émojis utiles.
export function plainAnswer(t) {
  let s = String(t || "");
  s = s.replace(/```[\s\S]*?```/g, " ").replace(/`/g, "");
  s = s.replace(/^\s{0,3}#{1,6}\s*/gm, "");
  s = s.replace(/^\s*[-*•+]\s+/gm, "");
  s = s.replace(/\*\*|__|\*|~~/g, "");
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  s = s.replace(/[|<>\\]/g, " ");
  s = s.replace(/^\s*>\s?/gm, "");
    return s.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}
