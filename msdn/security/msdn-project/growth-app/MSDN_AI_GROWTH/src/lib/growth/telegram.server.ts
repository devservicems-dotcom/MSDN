// Telegram Bot API. Le jeton du bot ne quitte jamais le serveur : secret TELEGRAM_BOT_TOKEN,
// ou valeur enregistrée chiffrée (AES-GCM) avec le secret SETTINGS_ENCRYPTION_KEY.
import { storageDownload } from "./cloudinary.server";
import { AppError, getDoc, setDoc, toArrayBuffer } from "./fire.server";
import type { Asset, InlineButton, Post } from "./types";
import { discoverableChats } from "./telegram-discovery";
import { growthAssetsBucket } from "./r2.server";

const SECRET_DOC = "telegram_bot";

async function aesKey(): Promise<CryptoKey | null> {
  const secret = (process.env["SETTINGS_ENCRYPTION_KEY"] ?? "").trim();
  if (secret.length < 16) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function encryptionConfigured(): boolean {
  return (process.env["SETTINGS_ENCRYPTION_KEY"] ?? "").trim().length >= 16;
}

export async function saveBotToken(token: string): Promise<void> {
  if (!/^\d{6,12}:[A-Za-z0-9_-]{30,60}$/.test(token)) {
    throw new AppError(
      "Ce jeton ne ressemble pas à un jeton de bot Telegram (format 123456:ABC…).",
      400,
    );
  }
  const key = await aesKey();
  if (!key) {
    throw new AppError(
      "Pour enregistrer le jeton depuis l’application, ajoute d’abord le secret SETTINGS_ENCRYPTION_KEY (16 caractères ou plus). Sinon, ajoute directement le secret TELEGRAM_BOT_TOKEN.",
      503,
      "ENCRYPTION_KEY_MISSING",
    );
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(new TextEncoder().encode(token)),
  );
  await setDoc("founder_settings", SECRET_DOC, {
    iv: toBase64(iv),
    cipher: toBase64(new Uint8Array(cipher)),
    hint: `${token.slice(0, 4)}…${token.slice(-3)}`,
    createdAt: Date.now(),
  });
}

interface StoredToken {
  iv?: string;
  cipher?: string;
  hint?: string;
}

export async function botTokenInfo(): Promise<{
  source: "secret" | "saved" | "none";
  hint: string;
}> {
  const env = (process.env["TELEGRAM_BOT_TOKEN"] ?? "").trim();
  if (env !== "") return { source: "secret", hint: `${env.slice(0, 4)}…${env.slice(-3)}` };
  try {
    const stored = await getDoc<StoredToken>("founder_settings", SECRET_DOC);
    if (stored?.cipher) return { source: "saved", hint: stored.hint ?? "•••" };
  } catch {
    // Firebase non configuré : aucun jeton enregistré n'est lisible.
  }
  return { source: "none", hint: "" };
}

async function botToken(): Promise<string> {
  const env = (process.env["TELEGRAM_BOT_TOKEN"] ?? "").trim();
  if (env !== "") return env;
  const stored = await getDoc<StoredToken>("founder_settings", SECRET_DOC).catch(() => null);
  const key = await aesKey();
  if (stored?.cipher && stored.iv && key) {
    try {
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: toArrayBuffer(fromBase64(stored.iv)) },
        key,
        toArrayBuffer(fromBase64(stored.cipher)),
      );
      return new TextDecoder().decode(plain);
    } catch {
      throw new AppError(
        "Le jeton enregistré ne peut plus être lu. Enregistre-le de nouveau.",
        503,
      );
    }
  }
  throw new AppError(
    "Le bot Telegram n’est pas configuré : ajoute le secret TELEGRAM_BOT_TOKEN.",
    503,
    "TELEGRAM_NOT_CONFIGURED",
  );
}

interface TgResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: { retry_after?: number };
}

export class TelegramError extends AppError {
  retryAfter: number;
  constructor(message: string, status: number, retryAfter = 0) {
    super(message, status, "TELEGRAM_ERROR");
    this.retryAfter = retryAfter;
  }
}

async function read<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({ ok: false }))) as TgResponse<T>;
  // Telegram confirme chaque appel par ok:true et un résultat : rien d'autre ne vaut succès.
  if (!body.ok || body.result === undefined) {
    const description = body.description ?? `réponse ${response.status}`;
    console.error(`Telegram [${body.error_code ?? response.status}]: ${description}`);
    throw new TelegramError(
      `Telegram a refusé : ${description}`,
      body.error_code === 429 ? 429 : 502,
      body.parameters?.retry_after ?? 0,
    );
  }
  return body.result;
}

export async function tg<T>(method: string, payload: object = {}): Promise<T> {
  const token = await botToken();
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return read<T>(response);
}

async function tgForm<T>(method: string, form: FormData): Promise<T> {
  const token = await botToken();
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    body: form,
  });
  return read<T>(response);
}


export async function sendAudioToChannel(
  audio: Uint8Array,
  filename: string,
  caption: string,
  chatId: string,
): Promise<number> {
  if (audio.byteLength < 100 || audio.byteLength > 45 * 1024 * 1024) {
    throw new AppError("Fichier audio vide ou trop volumineux pour Telegram.", 413);
  }
  const form = new FormData();
  form.set("chat_id", chatId);
  form.set("caption", caption.slice(0, 1024));
  // Le PCM Gemini est un WAV : Telegram sendAudio cible les formats musicaux MP3/M4A.
  // sendDocument conserve le WAV et évite un refus du format audio.
  form.set("document", new Blob([toArrayBuffer(audio)], { type: "audio/wav" }), filename.endsWith(".wav") ? filename : `${filename}.wav`);
  const result = await tgForm<{ message_id: number }>("sendDocument", form);
  return result.message_id;
}

export interface BotInfo {
  id: number;
  first_name: string;
  username?: string;
  can_join_groups?: boolean;
}

export function getMe(): Promise<BotInfo> {
  return tg<BotInfo>("getMe");
}

interface TgChat {
  id: number;
  type: string;
  title?: string;
  username?: string;
}

interface TgMember {
  status: string;
  can_post_messages?: boolean;
  can_invite_users?: boolean;
}

export interface ChannelCheck {
  chatId: string;
  title: string;
  username: string;
  type: string;
  botIsAdmin: boolean;
  canPost: boolean;
}

export async function checkChat(chat: string): Promise<ChannelCheck> {
  const chatRef = /^-?\d+$/.test(chat) ? Number(chat) : chat.startsWith("@") ? chat : `@${chat}`;
  const info = await tg<TgChat>("getChat", { chat_id: chatRef });
  const me = await getMe();
  const member = await tg<TgMember>("getChatMember", { chat_id: info.id, user_id: me.id });
  const botIsAdmin = member.status === "administrator" || member.status === "creator";
  // Dans une chaîne, publier exige le droit « can_post_messages » ; dans un groupe, être membre suffit.
  const canPost =
    info.type === "channel"
      ? botIsAdmin && member.can_post_messages !== false
      : ["administrator", "creator", "member"].includes(member.status);
  return {
    chatId: String(info.id),
    title: info.title ?? info.username ?? String(info.id),
    username: info.username ?? "",
    type: info.type,
    botIsAdmin,
    canPost,
  };
}

/** Lit au plus 100 événements encore disponibles et n’en renvoie que les métadonnées de groupes/chaînes. */
export async function discoverBotChats() {
  const webhook = await tg<{ url?: string }>("getWebhookInfo");
  if (webhook.url) {
    throw new AppError(
      "La détection automatique est indisponible car un webhook Telegram est configuré pour ce bot. Utilise l’ID numérique privé -100… ou fais relever l’ID par le service qui reçoit déjà le webhook.",
      409,
      "TELEGRAM_WEBHOOK_ACTIVE",
    );
  }
  const updates = await tg<Array<Parameters<typeof discoverableChats>[0][number]>>("getUpdates", {
    limit: 100,
    timeout: 0,
    allowed_updates: [
      "message",
      "channel_post",
      "edited_channel_post",
      "my_chat_member",
      "chat_member",
      "chat_join_request",
    ],
  });
  // Aucun offset n’est transmis : la lecture ne confirme ni ne consomme les événements en attente.
  return discoverableChats(updates);
}

export async function createInviteLink(chatId: string, name: string): Promise<string> {
  const result = await tg<{ invite_link: string }>("createChatInviteLink", {
    chat_id: Number(chatId),
    name: name.slice(0, 32),
  });
  return result.invite_link;
}

export async function memberCount(chatId: string): Promise<number> {
  return tg<number>("getChatMemberCount", { chat_id: Number(chatId) });
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** Nettoie le texte généré sans supprimer les émojis ni la ponctuation utile. */
export function normalizeTelegramText(text: string): string {
  return text
    .replaceAll("\r\n", "\n")
    .replaceAll(/(?:^|\n)[ \t]*[=~_-]{3,}[ \t]*(?:\n|$)/g, "")
    .replaceAll(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replaceAll(/^[ \t]*[-–—][ \t]+/gm, "• ")
    .replaceAll(/^[ \t]*[|]+[ \t]*/gm, "")
    .replaceAll(/\n{3,}/g, "\n\n")
    .trim();
}

/** Texte de l'application vers le HTML accepté par Telegram : **gras**, __souligné__, `code`. */
export function toTelegramHtml(text: string): string {
  return escapeHtml(normalizeTelegramText(text))
    .replaceAll(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replaceAll(/__([^_\n]+)__/g, "<u>$1</u>")
    .replaceAll(/`([^`\n]+)`/g, "<code>$1</code>")
    .replaceAll(/\*|_|`|~/g, "");
}

/** Découpe un long texte en messages d'au plus `limit` caractères, sans couper un paragraphe si possible. */
export function splitText(text: string, limit = 3900): Array<string> {
  const clean = text.trim();
  if (clean.length <= limit) return clean === "" ? [] : [clean];
  const parts: Array<string> = [];
  let rest = clean;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf("\n\n", limit);
    if (cut < limit * 0.4) cut = rest.lastIndexOf("\n", limit);
    if (cut < limit * 0.4) cut = rest.lastIndexOf(" ", limit);
    if (cut < 1) cut = limit;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest !== "") parts.push(rest);
  return parts;
}

function keyboard(buttons: Array<InlineButton>): object | undefined {
  const rows = buttons
    .filter((button) => button.text.trim() !== "" && /^https:\/\//i.test(button.url))
    .slice(0, 8)
    .map((button) => [{ text: button.text.slice(0, 60), url: button.url }]);
  return rows.length > 0 ? { inline_keyboard: rows } : undefined;
}

interface Media {
  url: string;
  bytes: Uint8Array | null;
  name: string;
  mime: string;
}

async function loadMedia(post: Post): Promise<Array<Media>> {
  const media: Array<Media> = [];
  for (const assetId of post.mediaAssetIds) {
    const asset = await getDoc<Asset>("training_assets", assetId);
    if (!asset || !asset.stored) {
      throw new AppError(
        "Un fichier joint à cette publication n’est plus dans la bibliothèque.",
        409,
      );
    }
    let bytes: Uint8Array | null = null;
    if (asset.storageType === "r2") {
      // Garder le transfert Telegram en mémoire sous une limite prudente du Worker.
      // Les fichiers jusqu'à 200 Mo restent stockés dans R2, mais ne sont pas lus
      // intégralement en mémoire pour un envoi Telegram.
      const maxTelegramBytes = 20 * 1024 * 1024;
      const object = await growthAssetsBucket().get(asset.storagePath);
      if (!object) throw new AppError(`Le fichier « ${asset.name} » est introuvable dans R2.`, 409);
      if (object.size > maxTelegramBytes) {
        throw new AppError(`« ${asset.name} » est bien conservé dans R2, mais son envoi direct à Telegram est limité à 20 Mo.`, 413);
      }
      bytes = new Uint8Array(await object.arrayBuffer());
    } else {
      bytes = await storageDownload(asset.storageUrl);
    }
    if (!bytes)
      throw new AppError(`Le fichier « ${asset.name} » est introuvable dans le stockage.`, 409);
    media.push({ url: "", bytes, name: asset.name, mime: asset.mime });
  }
  for (const url of post.mediaUrls) {
    if (/^https:\/\//i.test(url)) media.push({ url, bytes: null, name: "", mime: "" });
  }
  return media;
}

interface TgMessage {
  message_id: number;
}

async function sendOne(
  method: "sendPhoto" | "sendDocument" | "sendVideo",
  field: "photo" | "document" | "video",
  chatId: number,
  item: Media,
  caption: string,
  markup: object | undefined,
): Promise<TgMessage> {
  if (item.bytes) {
    const form = new FormData();
    form.set("chat_id", String(chatId));
    form.set(
      field,
      new Blob([toArrayBuffer(item.bytes)], { type: item.mime || "application/octet-stream" }),
      item.name || field,
    );
    if (caption !== "") {
      form.set("caption", caption);
      form.set("parse_mode", "HTML");
    }
    if (markup) form.set("reply_markup", JSON.stringify(markup));
    return tgForm<TgMessage>(method, form);
  }
  return tg<TgMessage>(method, {
    chat_id: chatId,
    [field]: item.url,
    ...(caption !== "" ? { caption, parse_mode: "HTML" } : {}),
    ...(markup ? { reply_markup: markup } : {}),
  });
}

/** Envoie une publication et retourne les identifiants de message confirmés par Telegram. */
export async function sendPost(post: Post, chatIdRaw: string): Promise<Array<number>> {
  const chatId = Number(chatIdRaw);
  if (!Number.isFinite(chatId)) throw new AppError("Chaîne de destination invalide.", 400);
  const markup = keyboard(post.buttons);
  const ids: Array<number> = [];
  const sendText = async (text: string, withButtons: boolean) => {
    const parts = splitText(text);
    for (let i = 0; i < parts.length; i += 1) {
      const last = i === parts.length - 1;
      const message = await tg<TgMessage>("sendMessage", {
        chat_id: chatId,
        text: toTelegramHtml(parts[i] ?? ""),
        parse_mode: "HTML",
        link_preview_options: { is_disabled: !last },
        ...(last && withButtons && markup ? { reply_markup: markup } : {}),
      });
      ids.push(message.message_id);
    }
  };

  if (post.kind === "text") {
    if (post.text.trim() === "") throw new AppError("Cette publication n’a pas de texte.", 400);
    await sendText(post.text, true);
    return ids;
  }

  const media = await loadMedia(post);
  if (media.length === 0) throw new AppError("Cette publication n’a pas de média à envoyer.", 400);
  // Une légende Telegram est limitée à 1 024 caractères : au-delà, le texte part dans un message à part.
  const captionFits = post.text.trim().length <= 1000;
  const caption = captionFits ? toTelegramHtml(post.text.trim()) : "";

  if (post.kind === "album") {
    if (media.length < 2) throw new AppError("Un album demande au moins 2 images.", 400);
    const form = new FormData();
    form.set("chat_id", String(chatId));
    const group = media.slice(0, 10).map((item, index) => {
      const entry: { type: string; media: string; caption?: string; parse_mode?: string } = {
        type: "photo",
        media: item.url,
      };
      if (item.bytes) {
        form.set(
          `file${index}`,
          new Blob([toArrayBuffer(item.bytes)], { type: item.mime || "image/jpeg" }),
          item.name || `image${index}`,
        );
        entry.media = `attach://file${index}`;
      }
      if (index === 0 && caption !== "") {
        entry.caption = caption;
        entry.parse_mode = "HTML";
      }
      return entry;
    });
    form.set("media", JSON.stringify(group));
    const messages = await tgForm<Array<TgMessage>>("sendMediaGroup", form);
    for (const message of messages) ids.push(message.message_id);
    if (!captionFits) await sendText(post.text, true);
    else if (markup) await sendText("👇", true);
    return ids;
  }

  const first = media[0];
  if (!first) throw new AppError("Média introuvable.", 400);
  const method =
    post.kind === "photo" ? "sendPhoto" : post.kind === "video" ? "sendVideo" : "sendDocument";
  const field = post.kind === "photo" ? "photo" : post.kind === "video" ? "video" : "document";
  const message = await sendOne(
    method,
    field,
    chatId,
    first,
    caption,
    captionFits ? markup : undefined,
  );
  ids.push(message.message_id);
  if (!captionFits) await sendText(post.text, true);
  return ids;
}
