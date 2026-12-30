import { AppError, getSharedAiProviderEntries } from "./fire.server";

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function pcmToWav(pcm: Uint8Array, sampleRate: number, channels: number): Uint8Array {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const write = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  const bytesPerSample = 2;
  const byteRate = sampleRate * channels * bytesPerSample;
  write(0, "RIFF"); view.setUint32(4, 36 + pcm.byteLength, true); write(8, "WAVE");
  write(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, channels, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true); view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, 16, true); write(36, "data"); view.setUint32(40, pcm.byteLength, true);
  const wav = new Uint8Array(44 + pcm.byteLength);
  wav.set(new Uint8Array(header), 0); wav.set(pcm, 44);
  return wav;
}

interface GeminiAudioResult {
  error?: { message?: string; status?: string };
  candidates?: Array<{
    content?: {
      parts?: Array<{
        inlineData?: { data?: string; mimeType?: string };
        inline_data?: { data?: string; mime_type?: string };
      }>;
    };
  }>;
}

interface GeminiTtsConnection {
  id: string;
  name: string;
  key: string;
  model?: string;
}

function environmentGeminiKeys(): GeminiTtsConnection[] {
  const raw = (process.env["GEMINI_API_KEYS"] ?? "").trim();
  let values: unknown[] = [];
  let parsedAsJson = false;
  if (raw.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) { values = parsed; parsedAsJson = true; }
    } catch {
      // Fallback to the documented comma/newline-separated format.
    }
  }
  if (!parsedAsJson && raw) values = raw.split(/[\r\n,;]+/u);
  const keys = values.filter((value): value is string => typeof value === "string").map((key) => key.trim()).filter(Boolean);
  const single = (process.env["GEMINI_API_KEY"] ?? "").trim();
  if (single) keys.push(single);
  return keys.map((key, index) => ({ id: `env-gemini-${index}`, name: `Gemini secret ${index + 1}`, key }));
}

async function geminiTtsConnections(): Promise<GeminiTtsConnection[]> {
  const shared = await getSharedAiProviderEntries();
  const fromVault = shared
    .filter((entry) => entry.provider.toLowerCase() === "gemini" && entry.key.trim().length >= 8)
    .map((entry) => ({ id: entry.id, name: entry.name, key: entry.key.trim(), model: entry.model }));
  const combined = [...fromVault, ...environmentGeminiKeys()];
  const seen = new Set<string>();
  return combined.filter((entry) => {
    if (!entry.key || seen.has(entry.key)) return false;
    seen.add(entry.key);
    return true;
  }).slice(0, 50);
}

function audioToWav(encoded: string, mime = "audio/L16;rate=24000"): Uint8Array {
  const audio = decodeBase64(encoded);
  if (audio.byteLength < 100) throw new AppError("Le fichier audio généré est incomplet.", 502, "GEMINI_AUDIO_EMPTY");
  if (audio[0] === 0x52 && audio[1] === 0x49 && audio[2] === 0x46 && audio[3] === 0x46) return audio;
  const rateMatch = /rate=(\d+)/iu.exec(mime);
  const sampleRate = rateMatch ? Math.max(8_000, Math.min(96_000, Number(rateMatch[1]))) : 24_000;
  return pcmToWav(audio, sampleRate, 1);
}

/**
 * Génère la voix avec les connexions Gemini configurées dans Growth/Founder Center.
 * Chaque clé est essayée dans l'ordre du coffre. Les secrets Worker restent acceptés
 * comme compatibilité historique, mais ne sont plus obligatoires si le coffre contient Gemini.
 */
export async function generateGeminiSpeech(text: string, voiceName = "Kore"): Promise<Uint8Array> {
  const input = text.trim().slice(0, 11_000);
  if (input.length < 20) throw new AppError("Le texte de la leçon est trop court pour créer une voix.", 400, "GEMINI_TTS_TEXT_SHORT");

  const connections = await geminiTtsConnections();
  if (!connections.length) {
    throw new AppError(
      "Aucune connexion Gemini disponible. Ajoute une clé Google Gemini dans Growth → Paramètres → Fournisseurs IA & clés API. Les secrets Worker GEMINI_API_KEY ou GEMINI_API_KEYS restent aussi acceptés.",
      503,
      "GEMINI_KEY_MISSING",
    );
  }

  const configuredModel = (process.env["GEMINI_TTS_MODEL"] ?? "").trim();
  const allowedVoices = new Set(["Kore", "Aoede", "Charon", "Fenrir", "Puck", "Zephyr"]);
  const voice = allowedVoices.has(voiceName) ? voiceName : "Kore";
  const failures: string[] = [];

  for (const connection of connections) {
    // A connection model may be a chat model. Only an explicitly TTS-named model
    // can override the TTS model; otherwise use the dedicated TTS model setting.
    const entryTtsModel = connection.model && /tts/i.test(connection.model) ? connection.model : "";
    const model = configuredModel || entryTtsModel || "gemini-2.5-flash-preview-tts";
    if (!/^[A-Za-z0-9._-]{3,100}$/u.test(model)) {
      failures.push(`${connection.name}: modèle TTS invalide`);
      continue;
    }

    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": connection.key },
        signal: AbortSignal.timeout(45_000),
        body: JSON.stringify({
          contents: [{ parts: [{ text: `Lis fidèlement ce texte de formation en français. Voix claire, naturelle, pédagogique, débit modéré. Ne résume pas, ne rajoute pas de phrase, ne lis pas les balises.\n\n${input}` }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
          },
        }),
      });
      const result = await response.json().catch(() => null) as GeminiAudioResult | null;
      if (!response.ok) {
        const detail = result?.error?.message ?? `HTTP ${response.status}`;
        failures.push(`${connection.name}: HTTP ${response.status} ${detail}`.slice(0, 240));
        // Permission, key, quota, credit and provider failures all move to the next Gemini key.
        continue;
      }
      const parts = result?.candidates?.[0]?.content?.parts ?? [];
      const audioPart = parts.find((part) => part.inlineData?.data || part.inline_data?.data);
      const encoded = audioPart?.inlineData?.data ?? audioPart?.inline_data?.data;
      const mime = audioPart?.inlineData?.mimeType ?? audioPart?.inline_data?.mime_type ?? "audio/L16;rate=24000";
      if (!encoded) {
        failures.push(`${connection.name}: aucun fichier audio retourné`);
        continue;
      }
      try {
        return audioToWav(encoded, mime);
      } catch (error) {
        failures.push(`${connection.name}: ${error instanceof Error ? error.message : "audio invalide"}`);
      }
    } catch (error) {
      failures.push(`${connection.name}: ${error instanceof Error ? error.message : "connexion interrompue"}`);
    }
  }

  const last = failures[failures.length - 1] ?? "aucune réponse audio";
  const permission = failures.some((message) => /HTTP 403|PERMISSION_DENIED|permission denied|service_disabled/i.test(message));
  const quota = failures.some((message) => /HTTP 429|quota|rate.?limit/i.test(message));
  const guidance = permission
    ? "Vérifie que Generative Language API est activée et autorisée pour le projet Google de chaque clé Gemini."
    : quota
      ? "Toutes les connexions Gemini disponibles semblent limitées ; vérifie leurs quotas ou ajoute une autre clé Gemini."
      : "Vérifie le modèle GEMINI_TTS_MODEL et l'accès TTS de tes connexions Gemini.";
  throw new AppError(
    `Aucune connexion Gemini n'a pu générer la voix. Dernier résultat : ${last}. ${guidance}`.slice(0, 800),
    502,
    permission ? "GEMINI_TTS_PERMISSION" : quota ? "GEMINI_TTS_QUOTA" : "GEMINI_TTS_FAILED",
  );
}
