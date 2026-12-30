import { fetchGeminiInteractions, getGeminiApiKeysAsync } from './_gemini.js';
// Studio IA MSDN Membres — génération image/vidéo via Gemini Interactions API.
// Accès Firebase vérifié côté serveur ; aucun secret n'est transmis au navigateur.
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from './_cloudflare-database.js';
import { reserveAiRequest, refundAiRequest } from './_ai-access.js';

const ROOT = 'msdn/v3';
const DAY = () => new Date().toISOString().slice(0, 10).replace(/-/g, '');
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error('Configuration Firebase serveur manquante.');
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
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
  if (request.method !== 'POST') return json({ message: 'Méthode non autorisée.' }, 405);
  let reservation = null, quotaReserved = false, notificationDb = null, notificationUid = '';
  try {
    const header = request.headers.get('authorization') || '';
    const bearer = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!bearer) return json({ message: 'Authentification requise.' }, 401);
    const app = adminApp();
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ message: 'Vérifie ton adresse e-mail avant de créer des médias.' }, 403);
    const db = getDatabase(app);
    notificationDb = db;
    notificationUid = user.uid;
    const profile = (await db.ref(`${ROOT}/users/${user.uid}`).get()).val() || {};
    if (profile.banned === true || profile.status === 'blocked') return json({ message: 'Compte bloqué. Contacte le support.' }, 403);
    const body = await request.json().catch(() => ({}));
    const kind = ['image', 'video', 'audio'].includes(String(body?.kind || '')) ? String(body.kind) : '';
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    const aspectRatio = ['1:1', '16:9', '9:16', '4:3', '3:4'].includes(body?.aspectRatio) ? body.aspectRatio : '16:9';
    const duration = ['3s','5s','8s','10s'].includes(String(body?.duration || '')) ? String(body.duration) : '10s';
    if (!kind) return json({ message: 'Choisis une génération image ou vidéo.' }, 400);
    if (!prompt) return json({ message: kind === 'audio' ? 'Colle le texte à lire à voix haute.' : 'Décris ce que tu veux créer.' }, 400);
    const promptLimit = kind === 'audio' ? 6000 : 2400;
    if (prompt.length > promptLimit) return json({ message: `Le texte ne doit pas dépasser ${promptLimit.toLocaleString('fr-FR')} caractères.` }, 400);
    const apiKeys = await getGeminiApiKeysAsync();
    if (!apiKeys.length) return json({ message: 'Le Studio IA n’est pas configuré : ajoute au moins une connexion Gemini dans Paramètres du Founder Center.' }, 503);
    reservation = await reserveAiRequest(db, user.uid, profile);
    if (!reservation.ok) return json({ code: reservation.access.active ? 'AI_ACCESS_UNAVAILABLE' : 'AI_PLAN_REQUIRED', message: reservation.access.active ? 'L’accès au Studio IA est momentanément indisponible. Réessaie dans un instant.' : 'Le Studio IA est inclus avec un espace Partenaire actif. Renouvelle ton espace Partenaire pour 4 000 FCFA / 30 jours.' }, 402);
    quotaReserved = true;
    const voiceOptions = new Set(['Zephyr','Puck','Charon','Kore','Fenrir','Leda','Orus','Aoede','Callirrhoe','Autonoe','Enceladus','Iapetus','Umbriel','Algieba','Despina','Erinome','Algenib','Rasalgethi','Laomedeia','Achernar','Alnilam','Schedar','Gacrux','Pulcherrima','Achird','Zubenelgenubi','Vindemiatrix','Sadachbia','Sadaltager','Sulafat']);
    const voice = voiceOptions.has(String(body?.voice || '')) ? String(body.voice) : 'Kore';
    const style = String(body?.style || 'voix naturelle, claire et chaleureuse, français articulé').trim().slice(0, 220);
    const model = kind === 'image'
      ? String(process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-image')
      : kind === 'video'
        ? String(process.env.GEMINI_VIDEO_MODEL || 'gemini-omni-1.1-flash')
        : String(process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-tts');
    let payload;
    if (kind === 'audio') {
      payload = {
        model,
        input: [{ type: 'user_input', content: [{ type: 'text', text: prompt, annotations: [{ type: 'speech_metadata', style }] }] }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice }] }
      };
    } else {
      payload = {
        model,
        input: prompt,
        response_format: kind === 'image'
          ? { type: 'image', aspect_ratio: aspectRatio, image_size: '1K' }
          : { type: 'video', aspect_ratio: ['9:16','16:9'].includes(aspectRatio) ? aspectRatio : '16:9', duration: duration }
      };
    }
    // Le client partagé essaie chaque clé Gemini configurée (GEMINI_API_KEYS
    // puis GEMINI_API_KEY) lorsqu'un projet est limité ou temporairement indisponible.
    const response = await fetchGeminiInteractions(payload, { timeout: kind === 'video' ? 110000 : 65000 });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      await refundAiRequest(reservation); quotaReserved = false;
      console.error('Gemini member studio failure', response.status, String(result?.error?.message || '').slice(0, 160));
      await (await import('./_notify.js')).notifyMember(db, user.uid, {
        title: `Génération ${kind} non terminée`,
        message: response.status === 429
          ? 'Le fournisseur IA a atteint sa limite. Aucun média n’a été créé et la réservation a été remboursée.'
          : 'Le fournisseur IA n’a pas pu terminer cette génération. Aucun média n’a été créé et la réservation a été remboursée.',
        url: '/utilisateur/', eventId: `ai-media-failed:${kind}:${crypto.randomUUID()}`,
      }).catch(() => {});
      const message = response.status === 429
        ? 'Toutes les clés Gemini configurées ont atteint leur limite. Attends la réinitialisation du quota ou ajoute une autre clé Gemini, puis relance.'
        : [401, 403].includes(response.status)
          ? 'Les clés Gemini configurées ne sont pas autorisées. Vérifie les clés API et leurs autorisations.'
          : response.status === 404
            ? 'Le modèle Gemini demandé est introuvable. Vérifie le modèle configuré dans les variables Cloudflare.'
            : response.status === 503
              ? 'Aucune clé Gemini valide n’est disponible pour le moment. Vérifie GEMINI_API_KEYS.'
              : 'La génération a échoué. Vérifie la disponibilité du modèle et réessaie.';
      return json({ message, code: response.status === 429 ? 'GEMINI_QUOTA' : 'GEMINI_PROVIDER_ERROR' }, 502);
    }
    const media = extractMedia(result, kind);
    if (!media) {
      await refundAiRequest(reservation); quotaReserved = false;
      await (await import('./_notify.js')).notifyMember(db, user.uid, {
        title: `Génération ${kind} sans résultat`,
        message: 'Le fournisseur n’a renvoyé aucun fichier exploitable. La réservation a été remboursée.',
        url: '/utilisateur/', eventId: `ai-media-empty:${kind}:${crypto.randomUUID()}`,
      }).catch(() => {});
      return json({ message: 'Aucun fichier média exploitable reçu. Reformule ta demande et réessaie.' }, 502);
    }
    if (media.data.length > (kind === 'image' ? 10_000_000 : kind === 'audio' ? 8_000_000 : 16_000_000)) {
      await refundAiRequest(reservation); quotaReserved = false;
      await (await import('./_notify.js')).notifyMember(db, user.uid, {
        title: `Génération ${kind} à récupérer autrement`,
        message: 'Le média généré dépasse la limite de téléchargement direct. La réservation a été remboursée.',
        url: '/utilisateur/', eventId: `ai-media-too-large:${kind}:${crypto.randomUUID()}`,
      }).catch(() => {});
      return json({ message: 'Le fichier généré est trop volumineux pour un téléchargement direct. Une sauvegarde cloud devra être activée.' }, 413);
    }
    await (await import('./_notify.js')).notifyMember(db, user.uid, {
      title: `Génération ${kind} terminée`,
      message: `Votre génération ${kind} est prête dans le Studio IA MSDN.`,
      url: '/utilisateur/', eventId: `ai-media:${kind}:${crypto.randomUUID()}`,
    }).catch(() => {});
    return json({ ok: true, kind, mimeType: media.mimeType || (kind === 'audio' ? 'audio/wav' : kind === 'video' ? 'video/mp4' : 'image/png'), dataUrl: `data:${media.mimeType || (kind === 'audio' ? 'audio/wav' : kind === 'video' ? 'video/mp4' : 'image/png')};base64,${media.data}`, filename: `msdn-${kind}-${Date.now()}.${kind === 'image' ? (media.mimeType.split('/')[1] || 'png').replace('jpeg', 'jpg') : kind === 'audio' ? 'wav' : 'mp4'}`, model, remainingToday: reservation.remaining, access: reservation.access.label });
  } catch (error) {
    if (quotaReserved && reservation) { await refundAiRequest(reservation); }
    if (notificationDb && notificationUid) {
      await (await import('./_notify.js')).notifyMember(notificationDb, notificationUid, {
        title: 'Studio IA temporairement indisponible',
        message: 'Le traitement a rencontré une erreur technique. Vérifie ton historique avant de relancer la demande.',
        url: '/utilisateur/', eventId: `ai-media-error:${crypto.randomUUID()}`,
      }).catch(() => {});
    }
    console.error('ai-studio', String(error?.message || error).slice(0, 180));
    return json({ message: 'Le studio IA est temporairement indisponible.' }, 500);
  }
}
