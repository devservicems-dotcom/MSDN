// Pré-contrôle prudent des preuves : seul un cas manifestement non conforme est refusé automatiquement.
// Toute incertitude, indisponibilité Gemini ou pièce illisible revient à la validation humaine.
function cleanAiMessage(value, max = 450) {
  return String(value || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`/g, '')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/\*{1,3}|_{1,3}|~~/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[|<>\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}
function parseJson(text) {
  const raw = String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
}
export async function precheckTaskProof({ task, proof, proofUrl, proofVideoUrl, tiktokUrl, verifyCode } = {}) {
  const key = String(process.env.GEMINI_API_KEY || '').trim();
  if (!key) return { decision: 'review', confidence: 0, reason: 'Pré-contrôle IA indisponible; validation du Fondateur requise.', model: null };
  const evidenceText = [
    `Tâche : ${String(task?.title || '').slice(0, 160)}`,
    `Consignes officielles : ${String(task?.instructions || task?.description || '').slice(0, 3000)}`,
    `Description fournie par le membre : ${String(proof || '').slice(0, 1800)}`,
    `Code demandé : ${String(task?.verifyCode || '').slice(0, 100)} ; code fourni : ${String(verifyCode || '').slice(0, 100)}`,
    `Lien TikTok : ${String(tiktokUrl || '').slice(0, 500)}`,
    `Preuve vidéo fournie : ${proofVideoUrl ? 'oui' : 'non'}`,
  ].join('\n');
  const parts = [{ text: evidenceText }];
  let imageFetched = false;
  try {
    const url = new URL(String(proofUrl || ''));
    if (url.protocol === 'https:' && (url.hostname === 'res.cloudinary.com' || url.hostname.endsWith('.res.cloudinary.com'))) {
      const response = await fetch(url.toString(), { headers: { accept: 'image/jpeg,image/png,image/webp' }, signal: AbortSignal.timeout(5000) });
      const type = String(response.headers.get('content-type') || '').split(';')[0].toLowerCase();
      const len = Number(response.headers.get('content-length')) || 0;
      if (response.ok && /^image\/(jpeg|png|webp)$/.test(type) && (!len || len <= 4_000_000)) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.length <= 4_000_000) {
          let binary = ''; for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          parts.push({ inlineData: { mimeType: type, data: btoa(binary) } }); imageFetched = true;
        }
      }
    }
  } catch { /* Image indisponible => revue humaine, jamais de refus automatique. */ }
  const model = String(process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim();
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: 'Tu es un pré-contrôleur de preuves de tâches. Applique uniquement les consignes explicitement fournies. Ne devine pas. Une preuve doit être rejetée seulement si elle contredit clairement une exigence obligatoire, montre une autre tâche, est manifestement vide/falsifiée ou manque une condition objectivement vérifiable. Une image inaccessible, un lien externe non vérifié, un doute ou une information insuffisante doivent toujours être classés en review. Ne crédite jamais de récompense et ne modifie jamais un compte. Réponds uniquement en JSON : {"decision":"reject"|"review","confidence":0..1,"reason":"motif bref en français","checks":["..." ]}.' }] },
        contents: [{ role: 'user', parts }], generationConfig: { temperature: 0, maxOutputTokens: 500, responseMimeType: 'application/json' }
      }), signal: AbortSignal.timeout(12000)
    });
    const data = await response.json().catch(() => ({}));
    const text = (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('\n');
    if (!response.ok) throw new Error(`Gemini ${response.status}`);
    const result = parseJson(text);
    if (!result || !['reject', 'review'].includes(result.decision)) throw new Error('Réponse IA illisible');
    const confidence = Math.max(0, Math.min(1, Number(result.confidence) || 0));
    const clearReject = result.decision === 'reject' && confidence >= 0.92 && String(result.reason || '').trim().length >= 12;
    return { decision: clearReject ? 'reject' : 'review', confidence, reason: cleanAiMessage(result.reason || 'Validation humaine requise.'), checks: Array.isArray(result.checks) ? result.checks.slice(0, 6).map(x => cleanAiMessage(x, 120)) : [], model, imageReviewed: imageFetched };
  } catch (error) {
    console.warn('task-ai-precheck', String(error?.message || error).slice(0, 120));
    return { decision: 'review', confidence: 0, reason: 'Pré-contrôle IA indisponible ou incertain; validation du Fondateur requise.', model, imageReviewed: imageFetched };
  }
}
