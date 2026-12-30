import { describe, expect, it } from "vitest";
import { discoverableChats } from "../lib/growth/telegram-discovery";

describe("discoverableChats", () => {
  it("returns only group/channel metadata and deduplicates repeated updates", () => {
    const result = discoverableChats([
      { message: { chat: { id: -1001234567890, type: "supergroup", title: "Groupe privé MSDN" }, text: "message confidentiel" } },
      { chat_member: { chat: { id: -1001234567890, type: "supergroup", title: "Groupe privé MSDN" } } },
      { channel_post: { chat: { id: -1009876543210, type: "channel", title: "Chaîne publique", username: "msdn_public" } } },
      { message: { chat: { id: 12345, type: "private", title: "Ne pas afficher" } } },
    ]);

    expect(result).toEqual([
      { chatId: "-1009876543210", title: "Chaîne publique", username: "msdn_public", type: "channel" },
      { chatId: "-1001234567890", title: "Groupe privé MSDN", username: "", type: "group" },
    ]);
    expect(JSON.stringify(result)).not.toContain("message confidentiel");
    expect(JSON.stringify(result)).not.toContain("Ne pas afficher");
  });
});
