export interface DiscoveredTelegramChat {
  chatId: string;
  title: string;
  username: string;
  type: "channel" | "group";
}

interface TelegramChatShape {
  id: number;
  type: string;
  title?: string;
  username?: string;
}

interface TelegramUpdateShape {
  message?: { chat?: TelegramChatShape; text?: string };
  channel_post?: { chat?: TelegramChatShape };
  edited_channel_post?: { chat?: TelegramChatShape };
  my_chat_member?: { chat?: TelegramChatShape };
  chat_member?: { chat?: TelegramChatShape };
  chat_join_request?: { chat?: TelegramChatShape };
}

/** Ne renvoie que les métadonnées des groupes/chaînes; aucun texte ni identité de membre. */
export function discoverableChats(updates: TelegramUpdateShape[]): DiscoveredTelegramChat[] {
  const chats = new Map<string, DiscoveredTelegramChat>();
  for (const update of updates) {
    const candidates = [
      update.message?.chat,
      update.channel_post?.chat,
      update.edited_channel_post?.chat,
      update.my_chat_member?.chat,
      update.chat_member?.chat,
      update.chat_join_request?.chat,
    ];
    for (const chat of candidates) {
      if (!chat || !["group", "supergroup", "channel"].includes(chat.type)) continue;
      const chatId = String(chat.id);
      chats.set(chatId, {
        chatId,
        title: chat.title?.trim() || chat.username || chatId,
        username: chat.username ?? "",
        type: chat.type === "channel" ? "channel" : "group",
      });
    }
  }
  return [...chats.values()].sort((a, b) => a.title.localeCompare(b.title));
}
