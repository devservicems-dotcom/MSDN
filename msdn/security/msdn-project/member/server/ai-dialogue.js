// Discussion audio à deux voix (style « notebook audio ») : script généré par Gemini, une voix par personnage,
// fichier WAV unique. Même règle d'accès et de quota que le Studio IA (1 demande par discussion).
import { generateGeminiText, fetchGeminiInteractions, hasAnyTextProvider } from './_gemini.js';
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from './_cloudflare-database.js';
import { reserveAiRequest, refundAiRequest } from './_ai-access.js';

const ROOT = 'msdn/v3';
const VOICES = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Aoede', 'Fenrir', 'Leda', 'Orus', 'Sulafat'];
const MAX_LINES = 10, MAX_LINE_CHARS = 320, MAX_SOURCE = 6000, MAX_OUTPUT_BYTES = 9_000_000;
const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error('Configuration Firebase serveur manquante.');
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}

// Extrait le tableau JSON de la réponse du modèle (tolère les balises de code).
export function parseDialogue(text) {
  const s = String(text || ''), a = s.indexOf('['), b = s.lastIndexOf(']');
  if (a < 0 || b <= a) return null;
  try {
    const arr = JSON.parse(s.slice(a, b + 1));
    if (!Array.isArray(arr)) return null;
    const lines = arr
      .map(l => ({ speaker: String(l?.speaker || '').trim().toUpperCase() === 'B' ? 'B' : 'A', text: cleanDialogueLine(l?.text) }))
      .filter(l => l.text.length > 1)
      .slice(0, MAX_LINES);
    return lines.length >= 2 ? lines : null;
  } catch { return null; }
}

function extractAudio(data) {
  const direct = data?.output_audio || data?.output?.output_audio;
  if (direct && typeof direct.data === 'string' && direct.data.length) return { data: direct.data, mimeType: String(direct.mime_type || 'audio/wav') };
  for (const step of Array.isArray(data?.steps) ? data.steps : []) {
    if (step?.type !== 'model_output') continue;
    for (const item of Array.isArray(step?.content) ? step.content : []) {
      if (item?.type === 'audio' && typeof item.data === 'string' && item.data.length) return { data: item.data, mimeType: String(item.mime_type || 'audio/wav') };
    }
  }
  return null;
}

// Lit un WAV PCM : retourne le format et les données brutes.
export function readWav(buf) {
  const v = new DataView(buf);
  const str = (o, n) => String.fromCharCode(...new Uint8Array(buf, o, n));
  if (buf.byteLength < 44 || str(0, 4) !== 'RIFF' || str(8, 4) !== 'WAVE') return null;
  let off = 12, fmt = null, data = null;
  while (off + 8 <= buf.byteLength) {
    const id = str(off, 4), size = v.getUint32(off + 4, true);
    if (id === 'fmt ') fmt = { channels: v.getUint16(off + 10, true), rate: v.getUint32(off + 12, true), bits: v.getUint16(off + 22, true) };
    if (id === 'data') data = new Uint8Array(buf, off + 8, Math.min(size, buf.byteLength - off - 8));
    off += 8 + size + (size % 2);
  }
  return fmt && data ? { fmt, data } : null;
}

export function joinWavs(parts) {
  const first = readWav(parts[0]);
  if (!first) return null;
  const chunks = [];
  for (const p of parts) {
    const w = readWav(p);
    if (!w || w.fmt.rate !== first.fmt.rate || w.fmt.channels !== first.fmt.channels || w.fmt.bits !== first.fmt.bits) return null;
    chunks.push(w.data);
    chunks.push(new Uint8Array(Math.round(first.fmt.rate * 0.35) * first.fmt.channels * (first.fmt.bits / 8))); // pause 0,35 s
  }
  const dataLen = chunks.reduce((n, c) => n + c.byteLength, 0);
  const out = new ArrayBuffer(44 + dataLen), v = new DataView(out), u8 = new Uint8Array(out);
  const writeStr = (o, s) => { for (let i = 0; i < s.length; i++) u8[o + i] = s.charCodeAt(i); };
  writeStr(0, 'RIFF'); v.setUint32(4, 36 + dataLen, true); writeStr(8, 'WAVE');
  writeStr(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, first.fmt.channels, true);
  v.setUint32(24, first.fmt.rate, true); v.setUint32(28, first.fmt.rate * first.fmt.channels * first.fmt.bits / 8, true);
  v.setUint16(32, first.fmt.channels * first.fmt.bits / 8, true); v.setUint16(34, first.fmt.bits, true);
  writeStr(36, 'data'); v.setUint32(40, dataLen, true);
  let o = 44; for (const c of chunks) { u8.set(c, o); o += c.byteLength; }
  return out;
}

function fromBase64(b64) {
  const bin = atob(String(b64).replace(/\s/g, ''));
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8.buffer;
}

function toBase64(buf) {
  let bin = ''; const u8 = new Uint8Array(buf);
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(bin);
}

export default async function handler(request) {
  if (request.method !== 'POST') return json({ message: 'Méthode non autorisée.' }, 405);
  let reservation = null, quotaReserved = false;
  try {
    const h = request.headers.get('authorization') || '', bearer = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!bearer) return json({ message: 'Connexion requise.' }, 401);
    const app = adminApp();
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ message: 'Vérifie ton adresse e-mail avant de créer des médias.' }, 403);
    const db = getDatabase(app);
    const profile = (await db.ref(`${ROOT}/users/${user.uid}`).get()).val() || {};
    if (profile.banned === true || profile.status === 'blocked') return json({ message: 'Compte bloqué. Contacte le support.' }, 403);
    const body = await request.json().catch(() => ({}));
    const source = typeof body?.text === 'string' ? body.text.trim() : '';
    if (source.length < 40) return json({ message: 'Colle un texte d’au moins 40 caractères (article, e-book, notes).' }, 400);
    if (source.length > MAX_SOURCE) return json({ message: `Le texte ne doit pas dépasser ${MAX_SOURCE} caractères.` }, 400);
    const voiceA = VOICES.includes(body?.voiceA) ? body.voiceA : 'Kore';
    const voiceB = VOICES.includes(body?.voiceB) && body.voiceB !== voiceA ? body.voiceB : (voiceA === 'Kore' ? 'Puck' : 'Kore');
    const style = String(body?.style || '').trim().slice(0, 200);
    const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
    if (!hasAnyTextProvider(apiKey)) return json({ message: 'Le studio de création n’est pas encore configuré.' }, 503);

    reservation = await reserveAiRequest(db, user.uid, profile);
    if (!reservation.ok) return json({ code: reservation.access.active ? 'AI_DAILY_LIMIT' : 'AI_PLAN_REQUIRED', message: reservation.access.active ? 'Tu as utilisé tes 4 demandes IA du jour.' : 'Le Studio IA est inclus avec un espace Partenaire actif. Renouvelle ton espace Partenaire pour 4 000 FCFA / 30 jours.' }, 402);
    quotaReserved = true;

    // 1) Script du dialogue
    const system = 'Tu écris un dialogue court et naturel en français entre deux personnes, A (animateur curieux) et B (expert pédagogue), qui explique le contenu fourni. Réponds UNIQUEMENT avec un tableau JSON du type [{"speaker":"A","text":"..."},{"speaker":"B","text":"..."}]. Maximum 10 répliques, chacune de moins de 300 caractères. Ne copie pas de longs passages : reformule. Aucun autre texte.';
    const userMsg = `Contenu à expliquer :\n${source}${style ? `\n\nStyle souhaité : ${style}` : ''}`;
    const script = await generateGeminiText({ apiKey, model: String(process.env.GEMINI_MODEL || 'gemini-flash-latest'), temperature: 0.7, maxOutputTokens: 2500, systemInstruction: system, contents: [{ role: 'user', content: userMsg }] });
    const lines = script.ok ? parseDialogue(script.text) : null;
    if (!lines) {
      await refundAiRequest(reservation); quotaReserved = false;
      return json({ message: 'Le script du dialogue n’a pas pu être généré. Reformule le texte et réessaie.' }, 502);
    }

    // 2) Une synthèse vocale par réplique, dans l'ordre (3 en parallèle)
    const model = String(process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-tts');
    const synth = async (line) => {
      const voice = line.speaker === 'B' ? voiceB : voiceA;
      const payload = {
        model,
        input: [{ type: 'user_input', content: [{ type: 'text', text: line.text, annotations: [{ type: 'speech_metadata', style: style || 'voix naturelle, claire, français articulé' }] }] }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice }] },
      };
      const response = await fetchGeminiInteractions(payload, { timeout: 55000 });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(`TTS ${response.status}`);
      const media = extractAudio(result);
      if (!media) throw new Error('TTS vide');
      return fromBase64(media.data);
    };
    const parts = [];
    for (let i = 0; i < lines.length; i += 3) {
      const batch = await Promise.all(lines.slice(i, i + 3).map(synth));
      parts.push(...batch);
    }

    // 3) Assemblage en un seul WAV
    const wav = joinWavs(parts);
    if (!wav || wav.byteLength > MAX_OUTPUT_BYTES) {
      await refundAiRequest(reservation); quotaReserved = false;
      return json({ message: 'Le fichier audio n’a pas pu être assemblé. Raccourcis le texte et réessaie.' }, 502);
    }
    return json({ ok: true, mimeType: 'audio/wav', dataUrl: `data:audio/wav;base64,${toBase64(wav)}`, lines, message: 'Discussion audio prête. Écoute-la puis télécharge-la.' });
  } catch (e) {
    console.error('ai-dialogue', String(e?.message || e).slice(0, 200));
    if (reservation && quotaReserved) await refundAiRequest(reservation);
    return json({ message: 'La discussion audio n’a pas pu être générée. Réessaie dans un instant.' }, 502);
  }
}
