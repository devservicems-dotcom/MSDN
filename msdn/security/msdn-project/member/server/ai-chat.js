// Assistant IA MS Digital Network — Google Gemini.
// Variables Cloudflare : GROQ_API_KEY (prioritaire), GEMINI_API_KEY(S) (secours), GEMINI_FALLBACK_MODEL (facultatif).
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { generateGeminiText } from "./_gemini.js";
import { reserveAiRequest, refundAiRequest } from "./_ai-access.js";

const DB_ROOT = "msdn/v3";
const env = (p, n) => process.env[p + n];
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = env("FIREBASE_", "SERVICE_ACCOUNT_JSON"), databaseURL = env("FIREBASE_", "DATABASE_URL");
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  let sa; try { sa = JSON.parse(raw); } catch { throw new Error("Service account Firebase invalide"); }
  return initializeApp({ credential: cert(sa), databaseURL });
}

const KNOWLEDGE = `
Tu es l'assistant officiel de l'application MS Digital Network (espace membre). Tu connais toute l'application et tu aides le membre à la comprendre, à l'utiliser et à développer ses revenus de façon réaliste.

LES PASS (abonnement unique à payer pour activer le compte)
- Sans Pass actif le compte est suspendu : accès verrouillé, aucun gain.
- Starter 2 000 FCFA : VCF, tâches de base, formations Starter, e-books, tutoriels, marketplace, affiliation.
- VIP 5 000 FCFA : tout Starter + Marketing et visibilité.
- Seuls les Pass Starter et VIP sont proposés. Seuls Starter et VIP existent dans l’offre actuelle : ne proposer aucun autre Pass ni autre prix.
- Paiement MSDN par carte Visa/Mastercard via KomiPay ou via MoneyFusion. Le Pass s'active dès que KomiPay confirme. Si le Pass reste inactif, aller dans Activité ou Abonnement et appuyer sur Vérifier. On ne peut pas descendre vers un Pass inférieur, seulement évoluer vers un Pass supérieur.

MENU DE L'APPLICATION
- Accueil : solde, statut du Pass, accès rapide Formations, Tâches, Tutoriels, Marketing. Menu du bas sur mobile : Accueil, Tâches, Boutique, Portefeuille.
- Support : contacter le support (WhatsApp, Telegram) si configurés.
- Activité : historique de tout (paiements, tâches, marketing, produits, retraits) avec bouton Vérifier pour les paiements en attente.
- Abonnement : voir et acheter un Pass.
- Formations : cours classés par Pass. Les formations d'un Pass supérieur sont verrouillées.
- Tutoriels : vidéos publiées par le Fondateur.
- E-books : livres vendus via Chariow.
- Tâches : missions à réaliser. Le membre envoie une preuve (capture d'écran ou lien). Le Fondateur vérifie. Si c'est validé, la récompense est créditée. Une photo noire ou vide est refusée, il faut renvoyer la preuve.
- Les tâches et formations disponibles dépendent uniquement du Pass Starter ou VIP. Ne pas promettre de gain.
- Marketing (Pass VIP et plus) : le membre crée une campagne pour promouvoir son produit, service ou contenu. Il paie directement par KomiPay, puis la campagne est publiée automatiquement et une mission est créée pour les autres membres. Packs : 100 actions 1 500 FCFA, 500 actions 4 500, 1 000 actions 8 000, 2 500 actions 18 000, 5 000 actions 32 000. Le suivi est dans Mes demandes avec un bouton Vérifier. Aucun résultat n'est garanti.
- Marketplace : produits et services des membres (VIP et plus peuvent vendre). Les achats Marketplace sont désactivés dans MSDN : aucun formulaire, lien de paiement ou checkout ne doit être proposé. Il faut uniquement contacter le vendeur via WhatsApp ou la messagerie MSDN pour les modalités.
- Affiliation : lien personnel à partager. Quand une personne inscrite avec ce lien paie un Pass et que KomiPay confirme, le parrain reçoit une commission sur son solde : Starter 12 pour cent, VIP 15 du prix du Pass.
- Réseau VCF : télécharger les contacts des membres en un fichier.
- Portefeuille : solde disponible. Retrait minimum 2 000 FCFA au Niger. Frais plateforme : 10 % à chaque retrait, délai annoncé 24 heures, traité par le Fondateur vers le moyen de retrait choisi. Il n'y a pas de dépôt : les Pass et la visibilité se paient directement avec KomiPay.
- Communauté, Notifications (cloche), Mon profil (photo, suppression du compte).

COMMENT AUGMENTER SES REVENUS (conseils honnêtes)
1. Activer un Pass et faire les tâches chaque jour avec des preuves claires.
2. Utiliser son lien d'affiliation : partager sur WhatsApp, TikTok, Facebook avec une explication honnête de l'application.
3. Suivre les formations de son Pass et appliquer ce qu'elles enseignent.
4. Vendre un produit ou service dans la Marketplace avec une bonne description et un contact WhatsApp réactif.
5. Avec un Pass VIP ou plus, promouvoir son offre avec une campagne Marketing.
6. Évoluer de Pass quand les gains le permettent, car les commissions d'affiliation augmentent.
Ne promets jamais de gains précis ni garantis. Dis que les résultats dépendent du travail et de la régularité.

RÈGLES DE RÉPONSE
- Réponds en français simple et naturel. Pour une question ordinaire, reste bref ; quand le membre demande une formation ou un guide, donne un contenu complet et détaillé, sans te limiter à six lignes.
- Pour une formation, construis un guide progressif : objectif, prérequis, outils, explications, étapes détaillées, exemple concret, idées supplémentaires, pratique guidée, erreurs à éviter et résumé. N'inclus jamais de quiz, QCM, questionnaire ou examen.
- Écris en texte brut sans astérisques, dièses, tableaux, blocs de code ni décoration Markdown. Pour les étapes, utilise une ligne par étape avec « Etape 1 », « Etape 2 », etc.
- Ajoute seulement 1 à 3 petits emojis pertinents, espacés, comme repères visuels de type sticker ; ne les enchaîne jamais.
- Tu ne connais que cette application. Si tu ne sais pas ou si c'est un problème de paiement ou de compte, dis de contacter le Support depuis le menu.
- Ne demande jamais de mot de passe, code ou numéro de carte. Ne donne jamais de conseil financier risqué.
- N'invente aucune fonction qui n'existe pas dans la liste ci-dessus.
- Pour les listes (formations, tâches, vidéos, annonces, produits) et pour le solde ou les demandes du membre, utilise uniquement les DONNÉES RÉELLES fournies à la fin. Si une information n'y est pas, dis-le simplement. Ne donne jamais de lien privé ni de donnée d'un autre membre.
`;

const RANK = { starter: 1, vip: 2 };
const rk = v => RANK[String(v || "").toLowerCase().trim()] || 0;
const cut = (v, n = 70) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const STATUS = { pending: "en attente", approved: "validé", rejected: "refusé", paid: "payé", failed: "échoué", processing: "en traitement", published: "publié" };
const fcfa = n => (Number(n) || 0).toLocaleString("fr-FR") + " FCFA";
const vals = o => Object.values(o || {}).filter(x => x && typeof x === "object");
const visible = (x, myRank) => {
  if (x.active === false || x.published === false || x.status === "draft" || x.status === "paused" || x.status === "completed") return false;
  const a = String(x.audience || "all").toLowerCase();
  return !RANK[a] || myRank >= RANK[a];
};
// Lit les données réelles de l'application + celles du membre (uniquement les siennes).
async function liveContext(db, uid, profile) {
  const read = async p => (await db.ref(`${DB_ROOT}/${p}`).get()).val() || {};
  const [cfg, lf, lt, lc, le, lm, la, user, pay, wd, cr, ts, refs] = await Promise.all([
    read("publicConfig"), read("publicFormations"), read("publicTasks"), read("publicCampaigns"), read("publicEbooks"), read("publicMarketplace"), read("publicAnnouncements"),
    read(`users/${uid}`), read(`paymentRequests/${uid}`), read(`withdrawalRequests/${uid}`), read(`campaignRequests/${uid}`), read(`taskSubmissions/${uid}`), read(`referralCommissions/${uid}`)
  ]).catch(() => []);
  if (!cfg) return "";
  const me = user || profile || {}, active = String(me.planStatus || "").toLowerCase() === "active", myRank = active ? rk(me.planId || me.planName) : 0;
  const merge = (a, b) => { const m = new Map(); [...vals(b), ...vals(a)].forEach(x => m.set(String(x.id || x.title || Math.random()), x)); return [...m.values()]; };
  const list = (title, arr, fmt, max = 15) => { const r = arr.slice(0, max).map(fmt).filter(Boolean); return `${title} (${arr.length}) : ${r.length ? r.join(" ; ") : "aucun pour le moment"}`; };
  const L = [];
  L.push("DONNÉES RÉELLES ET À JOUR (elles priment sur les infos générales ci-dessus)");
  const plans = vals(cfg.passPlans).filter(x => x.active !== "no" && x.active !== false);
  if (plans.length) L.push("Pass configurés : " + plans.map(x => `${cut(x.name, 30)} ${fcfa(x.price)}${x.commission ? " (commission " + x.commission + " pour cent)" : ""}`).join(" ; "));
  L.push(list("Formations", merge(cfg.trainings, lf).filter(x => visible(x, myRank)), x => `${cut(x.title)} [Pass ${cut(x.requiredPass || "starter", 10)}${rk(x.requiredPass) > myRank ? ", verrouillée pour ce membre" : ""}]`));
  L.push(list("Tâches disponibles", merge(cfg.tasks, lt).filter(x => visible(x, myRank)), x => `${cut(x.title)} récompense ${fcfa(x.reward)}`));
  
  L.push(list("Tutoriels vidéo", vals(cfg.videos).filter(x => visible(x, myRank)), x => cut(x.title)));
  L.push(list("E-books", merge(cfg.ebooks, le).filter(x => visible(x, myRank)), x => `${cut(x.title)}${x.price ? " " + fcfa(x.price) : ""}`));
  L.push(list("Campagnes marketing actives", merge(cfg.campaigns, lc).filter(x => visible(x, myRank)), x => `${cut(x.title)} (${cut(x.channel, 20)}, ${Number(x.completedActions) || 0} sur ${Number(x.goal) || 0} actions)`, 10));
  L.push(list("Produits Marketplace", merge(cfg.marketplace, lm).filter(x => visible(x, myRank)), x => `${cut(x.title)}${x.price ? " " + fcfa(x.price) : ""}`, 12));
  L.push(list("Annonces", vals(cfg.announcements).concat(vals(la)).filter(x => x.active !== false && (!RANK[String(x.audience || "all").toLowerCase()] || RANK[String(x.audience).toLowerCase()] === myRank)), x => `${cut(x.title, 50)} : ${cut(x.message, 140)}`, 6));
  const soc = vals((await read("publicSocialLinks"))).filter(x => x.active !== false && x.url).map(x => cut(x.platform || x.name, 20)).filter(Boolean);
  if (soc.length) L.push("Chaînes et réseaux officiels : " + soc.join(", "));
  const st = x => STATUS[String(x || "").toLowerCase()] || cut(x, 20);
  const recent = (o, f) => vals(o).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 5).map(f);
  L.push("");
  L.push(`DONNÉES PERSONNELLES DU MEMBRE (ne parle que de celles-ci, jamais d'un autre membre)`);
  L.push(`Prénom : ${cut(String(me.name || "").split(/\s+/)[0], 30) || "inconnu"}. Pass : ${active ? cut(me.planName || me.planId, 30) : "aucun Pass actif (compte suspendu)"}.`);
  L.push(`Solde disponible : ${fcfa(me.balance)}. Récompenses de tâches validées : ${fcfa(me.taskBalance)}. Commissions d'affiliation : ${fcfa(me.commissionBalance || me.commissions)}. Filleuls : ${Number(me.referralsCount) || 0}.`);
  const parts = [];
  const pr = recent(pay, x => `Pass ${cut(x.planName, 20)} ${fcfa(x.amount)} ${st(x.status)}`); if (pr.length) parts.push("Paiements de Pass : " + pr.join(" ; "));
  const wr = recent(wd, x => `${fcfa(x.amount)} ${st(x.status)}`); if (wr.length) parts.push("Retraits : " + wr.join(" ; "));
  const cq = recent(cr, x => `${cut(x.title, 40)} ${st(x.status)}`); if (cq.length) parts.push("Campagnes : " + cq.join(" ; "));
  const tq = recent(ts, x => `${cut(x.taskTitle || x.title, 40)} ${st(x.status)}`); if (tq.length) parts.push("Preuves de tâches : " + tq.join(" ; "));
  const rc = vals(refs).length; if (rc) parts.push(`Commissions reçues : ${rc} au total`);
  L.push(parts.length ? parts.join(". ") + "." : "Aucune opération récente.");
  return L.join("\n");
}

// Retire la mise en forme inutile et conserve les repères visuels pertinents.
export function cleanReply(t) {
  let s = String(t || "");
  s = s.replace(/```[\s\S]*?```/g, " ").replace(/`/g, "");
  s = s.replace(/^\s{0,3}#{1,6}\s*/gm, "");
  s = s.replace(/^\s*[-*•+]\s+/gm, "");
  s = s.replace(/\*\*|__|\*|~~/g, "");
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  s = s.replace(/[|<>\\]/g, " ").replace(/(https?:\/\/\S+)|\//g, (m, u) => u || " ").replace(/^\s*>\s?/gm, "");
  return s.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

export default async function handler(req) {
  let refund = null; // rend la question au membre si l'assistant n'a pas pu répondre
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const key = env("GEMINI_", "API_KEY");
    const model = (env("GEMINI_", "MODEL") || "gemini-flash-latest").trim();
    const app = adminApp(), h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ message: "Adresse e-mail non vérifiée." }, 403);
    const db = getDatabase(app);
    const profile = (await db.ref(`${DB_ROOT}/users/${user.uid}`).get()).val() || {};
    if (profile.banned === true) return json({ message: "Compte bloqué. Contacte le support." }, 403);

    const body = await req.json().catch(() => ({}));
    const history = Array.isArray(body?.messages) ? body.messages.slice(-12) : [];
    const messages = history
      .map(m => ({ role: m?.role === "assistant" ? "assistant" : "user", content: String(m?.content || "").slice(0, 800) }))
      .filter(m => m.content.trim());
    if (!messages.length || messages[messages.length - 1].role !== "user") return json({ message: "Écris ta question." }, 400);

    // Le chat, le texte et les médias partagent le droit IA acheté et le même compteur.
    const reservation = await reserveAiRequest(db, user.uid, profile);
    if (!reservation.ok) return json({ code: reservation.access.active ? "AI_DAILY_LIMIT" : "AI_PLAN_REQUIRED", message: reservation.access.active ? "Tu as utilisé tes 4 demandes IA du jour. Réessaie demain." : "Le Studio IA est inclus avec un espace Partenaire actif. Renouvelle ton espace Partenaire pour 4 000 FCFA / 30 jours." }, 402);
    refund = async () => { await refundAiRequest(reservation); };

    let ctx = "";
    try { ctx = await liveContext(db, user.uid, profile); } catch (e) { console.error("ai context", String(e?.message || e).slice(0, 160)); }
    if (!ctx) ctx = `Contexte du membre : Pass ${profile.planStatus === "active" ? (profile.planName || profile.planId || "actif") : "aucun Pass actif"}.`;
    const result = await generateGeminiText({
      apiKey: key, model, temperature: 0.4, maxOutputTokens: 1200,
      systemInstruction: KNOWLEDGE + "\n" + ctx,
      contents: messages.map(m => ({ role: m.role, content: m.content }))
    });
    if (!result.ok) {
      console.error("AI provider error", result.provider || "unknown", result.status, String(result.error || "").slice(0, 160));
      if (refund) await refund();
      await (await import("./_notify.js")).notifyMember(db, user.uid, {
        title: "Demande du Studio IA non terminée",
        message: "Aucun fournisseur IA n’a pu répondre. Aucune réponse n’a été enregistrée ; vérifie les connexions ou réessaie plus tard.",
        url: "/utilisateur/", eventId: `ai-chat-failed:${crypto.randomUUID()}`,
      }).catch(() => {});
      return json({ message: result.status === 401 || result.status === 403 ? "Les clés des fournisseurs IA configurés sont refusées ou non autorisées." : result.status === 429 ? "Les quotas des fournisseurs IA disponibles sont atteints. Réessaie après leur réinitialisation." : "Aucun fournisseur IA disponible n’a répondu correctement. Réessaie plus tard.", code: "AI_PROVIDER_" + result.status }, 502);
    }
    const reply = cleanReply(result.text);
    await (await import("./_notify.js")).notifyMember(db, user.uid, {
      title: "Réponse du Studio IA prête",
      message: "Votre réponse IA est disponible dans votre espace MSDN.",
      url: "/utilisateur/", eventId: `ai-chat:${crypto.randomUUID()}`,
    }).catch(() => {});
    return json({ ok: true, reply: reply || "Je n'ai pas bien compris, peux-tu reformuler ?", provider: result.provider || "gemini" });
  } catch (e) {
    console.error("ai-chat", String(e?.message || e).slice(0, 200));
    try { if (refund) await refund(); } catch {}
    return json({ message: "Assistant indisponible pour le moment." }, 500);
  }
}
