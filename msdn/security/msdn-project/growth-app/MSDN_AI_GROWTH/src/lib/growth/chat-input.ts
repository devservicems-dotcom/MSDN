export type ChatInputResult =
  | { ok: true; chatRef: string }
  | { ok: false; message: string };

const PRIVATE_INVITE_MESSAGE =
  "Le lien d’invitation privé ne révèle pas l’identifiant du groupe à Telegram. Pour l’ajouter, saisis l’identifiant numérique du groupe (souvent -100…) dans ce champ. Le bot doit déjà être membre du groupe; pour publier dans une chaîne, il doit être administrateur avec le droit de publier.";

/** Convertit les formats publics usuels en @username et préserve les identifiants numériques privés. */
export function normalizeTelegramChatInput(input: string): ChatInputResult {
  const value = input.trim();
  if (!value) return { ok: false, message: "Saisis un nom public ou l’identifiant numérique du groupe." };

  if (/^(?:https?:\/\/)?(?:www\.)?t\.me\/(?:\+|joinchat\/)/i.test(value)) {
    return { ok: false, message: PRIVATE_INVITE_MESSAGE };
  }

  if (/^-?\d+$/.test(value)) return { ok: true, chatRef: value };
  if (/^@[A-Za-z0-9_]{5,32}$/.test(value)) return { ok: true, chatRef: value };

  if (/^https?:\/\//i.test(value)) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return { ok: false, message: "Le lien Telegram n’est pas valide." };
    }
    if (!/(^|\.)t\.me$/i.test(url.hostname)) {
      return { ok: false, message: "Utilise un lien t.me public, un @nom public ou l’identifiant numérique du groupe privé." };
    }
    const segments = url.pathname.split("/").filter(Boolean);
    const username = segments[0] ?? "";
    if (/^(?:\+|joinchat)$/i.test(username)) {
      return { ok: false, message: PRIVATE_INVITE_MESSAGE };
    }
    if (/^[A-Za-z0-9_]{5,32}$/.test(username)) return { ok: true, chatRef: `@${username}` };
    return { ok: false, message: "Lien public non reconnu. Saisis @nompublic ou l’identifiant numérique du groupe privé." };
  }

  if (/^[A-Za-z0-9_]{5,32}$/.test(value)) return { ok: true, chatRef: `@${value}` };
  return {
    ok: false,
    message: "Format non reconnu. Utilise @nompublic, un lien public t.me/nompublic ou l’identifiant numérique privé -100…; pas le lien t.me/+ d’invitation.",
  };
}
