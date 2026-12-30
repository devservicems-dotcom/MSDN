import { getDb, handleError, json, methodGuard, requireAccess, appendAudit } from './_shared.mjs';
import { validateAiInput, aiSystemPrompt } from './_ai.mjs';
import { generateGeminiText } from '../_gemini.js';

// Assistant du Founder Center : génération de texte et discussions.
// Les créations image/vidéo passent par ai-studio.js ; les actions sensibles restent dans des routes dédiées.
// La clé GEMINI_API_KEY reste côté serveur ; le journal ne conserve jamais les prompts.

export default async function handler(request) {
  const guard = methodGuard(request, ['POST']);
  if (guard) return guard;
  try {
    const { user } = await requireAccess(request, 'msdn.ai.use');
    const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
    const body = await request.json().catch(() => ({}));
    const checked = validateAiInput(body);
    if (checked.error) return json({ error: checked.error }, 400, request);
    const result = await generateGeminiText({
      apiKey, model: process.env.GEMINI_MODEL || 'gemini-flash-latest',
      systemInstruction: aiSystemPrompt(),
      contents: [{ role: 'user', content: checked.prompt }],
      maxOutputTokens: 1200
    });
    if (!result.ok) {
      return json({ error: result.status === 429 ? 'Limite temporaire de l’assistant atteinte. Réessaie plus tard.' : 'Le service IA n’a pas répondu correctement. Vérifie la configuration serveur.' }, 502, request);
    }
    const answer = String(result.text || '').slice(0, 12000);
    const cleanAnswer = plainAnswer(answer);
    if (!answer) return json({ error: 'Aucune réponse textuelle reçue.' }, 502, request);
    await appendAudit({ uid: user.uid, action: 'ai.generate', targetType: 'assistant', targetId: 'gemini', details: { promptLength: checked.prompt.length, answerLength: answer.length } });
    return json({ answer: cleanAnswer, mode: 'text-only', provider: result.provider || 'gemini' }, 200, request);
  } catch (error) {
    return handleError(error, request);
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
