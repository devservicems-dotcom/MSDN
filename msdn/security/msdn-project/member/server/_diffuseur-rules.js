// Règles du Diffuseur côté membre (copie synchronisée avec founder/src/diffuseur/rules.mjs).
// Montants en demi-FCFA (entiers) : 1,5 FCFA = 3 demi-FCFA, sans arrondi.
export const RATE_HALF_FCFA = Object.freeze({ starter: 3, vip: 6, partner: 8 });

export function halfRateFromPerView(perViewFcfa) {
  const half = Math.round(Number(perViewFcfa) * 2);
  if (!Number.isSafeInteger(half) || half <= 0 || Math.abs(Number(perViewFcfa) * 2 - half) > 1e-9) {
    throw new Error("Tarif par vue invalide");
  }
  return half;
}

// Clé anti-doublon : même lien (sans paramètres de suivi ni slash final) = même preuve.
export function proofKey(url) {
  const u = new URL(String(url).trim());
  u.search = ""; u.hash = "";
  return (u.hostname.toLowerCase() + u.pathname.replace(/\/+$/, "")).toLowerCase();
}

// Réseaux autorisés pour une preuve. hosts = domaines acceptés pour le lien public (null = tout lien https).
// privateAllowed = canal sans lien public vérifiable (WhatsApp) : la preuve vidéo + contrôle manuel sert alors de justificatif.
// Réseau unique pour les preuves Diffuseur : WhatsApp (décision du 20 nov. 2026).
// Pas de lien public vérifiable : la vidéo d'enregistrement d'écran sert de justificatif, contrôlée manuellement.
export const PROOF_PLATFORMS = Object.freeze({
  whatsapp: { label: "WhatsApp", hosts: null, privateAllowed: true },
});

// Paramètres de suivi retirés avant comparaison. Les paramètres qui identifient la publication (ex. ?v= de YouTube) sont conservés.
const TRACKING_PARAM = /^(utm_[a-z_]+|fbclid|gclid|igshid|igsh|si|feature|ref|ref_src|ref_url|source)$/i;

// Clé canonique d'une publication : hôte sans www/m, chemin sans slash final, paramètres utiles triés, sans fragment.
// La casse du chemin est conservée (les identifiants YouTube sont sensibles à la casse).
export function publicationKey(url) {
  const u = new URL(String(url).trim());
  const kept = [...u.searchParams.entries()].filter(([k]) => !TRACKING_PARAM.test(k)).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const qs = new URLSearchParams(kept).toString();
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const path = u.pathname.replace(/\/+$/, "");
  return host + path + (qs ? "?" + qs : "");
}

// Valide les champs réseau + lien public de la preuve. Retourne { ok, message?, value? }.
export function validateProofInput(body) {
  const platform = String(body?.platform || "").trim().toLowerCase();
  if (platform !== "whatsapp") return { ok: false, message: "Seul WhatsApp est accepté pour les preuves Diffuseur." };
  // Le lien public n'est plus demandé : toute valeur fournie est ignorée (la preuve est la vidéo).
  return { ok: true, value: { platform: "whatsapp", publicationUrl: "" } };
}

// Clé de stockage RTDB sûre pour l'index anti-doublon : caractères interdits remplacés, clés trop longues hachées.
export async function proofIndexKey(canonical) {
  const safe = String(canonical).replace(/[.#$\[\]\/]/g, "_");
  if (safe.length <= 600) return safe;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return "h_" + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Types de signalement disponibles côté membre.
export const REPORT_KINDS = Object.freeze({
  campaign: "Campagne incorrecte",
  link: "Lien cassé",
  send: "Problème d’envoi de preuve",
  verification: "Contester une vérification",
});

// Valide un signalement : type connu, référence (campagne et/ou preuve), message de 10 à 1000 caractères.
export function validateReportInput(body) {
  const fail = (message) => ({ ok: false, message });
  const kind = String(body?.kind || "");
  if (!Object.prototype.hasOwnProperty.call(REPORT_KINDS, kind)) return fail("Choisis le type de signalement.");
  const campaignId = String(body?.campaignId || "").trim();
  const submissionId = String(body?.submissionId || "").trim();
  const idOk = /^[A-Za-z0-9_-]{1,180}$/;
  if (campaignId && !idOk.test(campaignId)) return fail("Campagne invalide.");
  if (submissionId && !idOk.test(submissionId)) return fail("Preuve invalide.");
  if (kind === "verification" && !submissionId) return fail("Pour contester une vérification, choisis la preuve concernée.");
  if (!campaignId && !submissionId) return fail("Indique la campagne ou la preuve concernée.");
  const message = String(body?.message || "").trim();
  if (message.length < 10) return fail("Décris le problème en au moins 10 caractères.");
  if (message.length > 1000) return fail("Message trop long (1000 caractères maximum).");
  return { ok: true, value: { kind, campaignId, submissionId, message } };
}

// Acceptation explicite des règles de la campagne : obligatoire avant tout envoi de preuve.
export function validateRulesAccepted(body) {
  if (body?.acceptedRules !== true) return { ok: false, message: "Coche « J’ai lu les consignes et j’accepte les règles » avant d’envoyer ta preuve." };
  return { ok: true };
}

// ── Statut WhatsApp du jour (décision du 20 nov. 2026) ──
// Code de 6 caractères propre à un membre, une campagne et un jour (fuseau Niamey, UTC+1).
// Il change chaque jour à minuit. Ce n'est pas un secret : il sert à relier la preuve au statut publié.
import { createHash } from "node:crypto";
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // sans 0/O/1/I/L pour éviter les confusions

export function todayKey(now = Date.now()) {
  return new Date(now + 3600000).toISOString().slice(0, 10);
}

export function dailyStatusCode(uid, campaignId, day) {
  const hex = createHash("sha256").update(`msdn-diffuseur|${uid}|${campaignId}|${day}`).digest("hex");
  let code = "";
  for (let i = 0; i < 6; i++) code += CODE_ALPHABET[parseInt(hex.slice(i * 2, i * 2 + 2), 16) % CODE_ALPHABET.length];
  return code;
}
