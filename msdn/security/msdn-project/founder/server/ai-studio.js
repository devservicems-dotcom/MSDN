import { fetchGeminiInteractions } from './_gemini.js';
// Studio IA MSDN — génération image/vidéo via Gemini Interactions API.
// Les clés restent côté serveur. Les fichiers sont renvoyés au navigateur pour téléchargement local.
import { getDb, handleError, json, methodGuard, requireAccess, appendAudit } from './founder/_shared.mjs';

const MAX_PROMPT = 6000;
const DAY = () => new Date().toISOString().slice(0, 10).replace(/-/g, '');

function extractMedia(data, kind) {
  const direct = data?.[`output_${kind}`] || data?.output?.[`output_${kind}`];
  if (direct && typeof direct.data === 'string' && direct.data.length) {
    return { data: direct.data, mimeType: String(direct.mime_type || (kind === 'image' ? 'image/png' : kind === 'audio' ? 'audio/wav' : 'video/mp4')) };
  }
  for (const step of Array.isArray(data?.steps) ? data.steps : []) {
    if (step?.type !== 'model_output') continue;
    for (const item of Array.isArray(step?.content) ? step.content : []) {
      if (item?.type === kind && typeof item.data === 'string' && item.data.length) {
        return { data: item.data, mimeType: String(item.mime_type || (kind === 'image' ? 'image/png' : kind === 'audio' ? 'audio/wav' : 'video/mp4')) };
      }
    }
  }
  return null;
}

export default async function handler(request) {
  const guard = methodGuard(request, ['POST']);
  if (guard) return guard;
  let usageRef;
  let quotaReserved = false;
  try {
    const { user, access, owner } = await requireAccess(request, 'msdn.ai.use');
    const body = await request.json().catch(() => ({}));
    const kind = ['image', 'video', 'audio'].includes(String(body?.kind || '')) ? String(body.kind) : '';
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    const aspectRatio = ['1:1', '16:9', '9:16', '4:3', '3:4'].includes(body?.aspectRatio) ? body.aspectRatio : '16:9';
    const duration = ['3s','5s','8s','10s'].includes(String(body?.duration || '')) ? String(body.duration) : '10s';
    if (!kind) return json({ error: 'Choisis une génération image ou vidéo.' }, 400, request);
    if (!prompt) return json({ error: 'Décris ce que tu veux créer.' }, 400, request);
    const promptLimit = kind === 'audio' ? 6000 : 2400;
    if (prompt.length > promptLimit) return json({ error: `La description est trop longue (maximum ${promptLimit} caractères).` }, 400, request);
    if (!String(process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || '').trim()) return json({ error: 'Le service de génération n’est pas configuré côté serveur.' }, 503, request);

    const limit = Math.max(1, Math.min(30, Number(process.env.AI_STUDIO_DAILY_MEDIA_LIMIT_FOUNDER) || (owner ? 10 : 4)));
    usageRef = getDb().ref(`founderCenter/aiStudioUsage/${user.uid}/${DAY()}`);
    const tx = await usageRef.transaction(current => (Number(current) || 0) >= limit ? undefined : (Number(current) || 0) + 1);
    if (!tx.committed) return json({ error: `Limite quotidienne de création atteinte (${limit} médias). Réessaie demain.` }, 429, request);
    quotaReserved = true;

    const voiceOptions = new Set(['Zephyr','Puck','Charon','Kore','Fenrir','Leda','Orus','Aoede','Callirrhoe','Autonoe','Enceladus','Iapetus','Umbriel','Algieba','Despina','Erinome','Algenib','Rasalgethi','Laomedeia','Achernar','Alnilam','Schedar','Gacrux','Pulcherrima','Achird','Zubenelgenubi','Vindemiatrix','Sadachbia','Sadaltager','Sulafat']);
    const voice = voiceOptions.has(String(body?.voice || '')) ? String(body.voice) : 'Kore';
    const style = String(body?.style || 'voix naturelle, claire et chaleureuse, français articulé').trim().slice(0, 220);
    const model = kind === 'image'
      ? String(process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-image')
      : kind === 'video'
        ? String(process.env.GEMINI_VIDEO_MODEL || 'gemini-omni-1.1-flash')
        : String(process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-tts');
    const payload = kind === 'audio' ? {
      model,
      input: [{ type: 'user_input', content: [{ type: 'text', text: prompt, annotations: [{ type: 'speech_metadata', style }] }] }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice }] }
    } : {
      model,
      input: prompt,
      response_format: kind === 'image'
        ? { type: 'image', aspect_ratio: aspectRatio, image_size: '1K' }
        : { type: 'video', aspect_ratio: ['9:16','16:9'].includes(aspectRatio) ? aspectRatio : '16:9', duration: duration }
    };
    const response = await fetchGeminiInteractions(payload, { timeout: kind === 'video' ? 110000 : 65000 });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      await usageRef.transaction(n => Math.max(0, (Number(n) || 0) - 1)); quotaReserved = false;
      console.error('Gemini Studio failure', response.status, String(result?.error?.message || '').slice(0, 160));
      return json({ error: response.status === 429 ? 'Quota Gemini atteint. Réessaie plus tard.' : 'Gemini n’a pas pu générer ce média. Vérifie la disponibilité du modèle et la facturation de ton compte API.' }, 502, request);
    }
    const media = extractMedia(result, kind);
    if (!media) {
      await usageRef.transaction(n => Math.max(0, (Number(n) || 0) - 1)); quotaReserved = false;
      return json({ error: 'Gemini a terminé sans fournir de fichier média exploitable. Réessaie avec une description plus précise.' }, 502, request);
    }
    const maxBytesBase64 = kind === 'image' ? 10_000_000 : kind === 'audio' ? 8_000_000 : 16_000_000;
    if (media.data.length > maxBytesBase64) {
      await usageRef.transaction(n => Math.max(0, (Number(n) || 0) - 1)); quotaReserved = false;
      return json({ error: 'Le fichier généré est trop volumineux pour être transmis directement. Réduis la durée ou active un stockage cloud.' }, 413, request);
    }
    await appendAudit({ uid: user.uid, action: `ai.studio.${kind}`, targetType: 'ai-media', targetId: String(result.id || ''), details: { role: access.role || 'collaborator', promptLength: prompt.length, model } });
    return json({ ok: true, kind, mimeType: media.mimeType || (kind === 'audio' ? 'audio/wav' : kind === 'video' ? 'video/mp4' : 'image/png'), dataUrl: `data:${media.mimeType || (kind === 'audio' ? 'audio/wav' : kind === 'video' ? 'video/mp4' : 'image/png')};base64,${media.data}`, filename: `msdn-${kind}-${Date.now()}.${kind === 'image' ? (media.mimeType.split('/')[1] || 'png').replace('jpeg', 'jpg') : kind === 'audio' ? 'wav' : 'mp4'}`, model, remainingToday: Math.max(0, limit - Number(tx.snapshot.val() || 0)) }, 200, request);
  } catch (error) {
    if (quotaReserved && usageRef) { try { await usageRef.transaction(n => Math.max(0, (Number(n) || 0) - 1)); } catch {} }
    return handleError(error, request);
  }
}
