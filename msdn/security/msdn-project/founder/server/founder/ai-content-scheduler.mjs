import { appendAudit, getDb } from './_shared.mjs';
import { generateGeminiText } from '../_gemini.js';
import { readAutomation } from './ceo-briefing.mjs';

// Les formations sont préparées à la demande du Fondateur, jamais par la tâche planifiée.
const CATEGORIES = ['tutoriel', 'marketing', 'idee_tache', 'annonce'];
const clean = (value, max = 4000) => String(value ?? '')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
  .replace(/^\s{0,3}#{1,6}\s*/gm, '')
  .replace(/\*\*|__|\*|~~|`/g, '')
  .replace(/^\s*[-+]\s+/gm, '• ')
  .replace(/^\s*>{1}\s?/gm, '')
  .replace(/[ \t]{2,}/g, ' ')
  .trim().slice(0, max);

function parseProposal(raw) {
  const source = String(raw || '').replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
  const parsed = JSON.parse(source);
  const category = CATEGORIES.includes(parsed.category) ? parsed.category : 'idee_tache';
  const title = clean(parsed.title, 140);
  const summary = clean(parsed.summary, 500);
  const content = clean(parsed.content, 8000);
  if (!title || !summary || !content) throw new Error('La proposition générée est incomplète.');
  return { category, title, summary, content };
}

export async function runHourlyContentDraft() {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  const groqKey = String(process.env.GROQ_API_KEY || '').trim();
  if (!apiKey && !process.env.GEMINI_API_KEYS && !groqKey) {
    return { ok: false, skipped: true, reason: 'Aucun fournisseur IA configuré.' };
  }

  const db = getDb();
  // Désactivé par défaut : le Fondateur l'active dans « CEO IA ».
  const automation = await readAutomation(db);
  if (!automation.hourlyDrafts) return { ok: true, skipped: true, reason: 'Brouillons automatiques désactivés par le Fondateur.' };
  const now = Date.now();
  const recentSnap = await db.ref('founderCenter/aiProposals').limitToLast(40).once('value');
  const recent = Object.values(recentSnap.val() || {});
  const recentTitles = recent.map(item => clean(item?.title, 140).toLocaleLowerCase()).filter(Boolean);
  const result = await generateGeminiText({
    apiKey,
    model: process.env.GEMINI_MODEL || 'gemini-flash-latest',
    systemInstruction: 'Tu es le rédacteur pédagogique et marketing de MS Digital Network (MSDN), une plateforme de formation et d’activités numériques. Génère une seule proposition originale, utile, réaliste et adaptée à des membres francophones en Afrique de l’Ouest. Ne promets jamais de revenus garantis. Ne demande jamais de paiement, de mot de passe ou de données personnelles. Réponds uniquement avec un objet JSON contenant category (tutoriel, marketing, idee_tache ou annonce ; jamais de formation), title, summary et content. La proposition doit être un brouillon soumis à validation humaine, jamais une publication. Écris un français clair, concret, sans astérisques ni décoration Markdown. Ajoute 1 à 3 émojis pertinents dans le résumé ou le contenu, sans les enchaîner.',
    contents: [{ role: 'user', content: 'Crée une nouvelle proposition MSDN qui ne ressemble pas aux titres récents suivants : ' + recentTitles.slice(-25).join(' | ') + '. Fournis un contenu concret, prêt à être relu par le Fondateur.' }],
    temperature: 0.75,
    maxOutputTokens: 1500
  });
  if (!result.ok) return { ok: false, skipped: false, reason: 'Le fournisseur IA n’a pas généré de contenu.' };

  let proposal;
  try { proposal = parseProposal(result.text); }
  catch { return { ok: false, skipped: false, reason: 'La réponse IA ne respecte pas le format attendu.' }; }

  const normalized = proposal.title.toLocaleLowerCase();
  if (recentTitles.includes(normalized)) return { ok: true, duplicate: true };

  const ref = db.ref('founderCenter/aiProposals').push();
  await ref.set({
    ...proposal,
    status: 'pending_founder_review',
    source: result.provider || 'ai',
    createdAt: now,
    updatedAt: now,
    automation: 'hourly-content-draft-v1'
  });
  await appendAudit({
    uid: 'system:msdn-hourly-content',
    action: 'ai.content_proposal.created',
    targetType: 'ai_proposal',
    targetId: ref.key,
    details: { category: proposal.category, title: proposal.title, provider: result.provider || 'ai' }
  });
  return { ok: true, proposalId: ref.key, status: 'pending_founder_review', provider: result.provider || 'ai' };
}
