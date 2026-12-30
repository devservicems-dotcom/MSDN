import { describe, expect, it } from "vitest";
import { normalizeTelegramChatInput } from "../lib/growth/chat-input";

describe("normalizeTelegramChatInput", () => {
  it("accepts a private group numeric chat ID", () => {
    expect(normalizeTelegramChatInput("-1001234567890")).toEqual({ ok: true, chatRef: "-1001234567890" });
  });

  it("accepts a public @username", () => {
    expect(normalizeTelegramChatInput("@msdigitalnetwork")).toEqual({ ok: true, chatRef: "@msdigitalnetwork" });
  });

  it("normalizes a public t.me URL and bare username", () => {
    expect(normalizeTelegramChatInput("https://t.me/msdigitalnetwork")).toEqual({ ok: true, chatRef: "@msdigitalnetwork" });
    expect(normalizeTelegramChatInput("msdigitalnetwork")).toEqual({ ok: true, chatRef: "@msdigitalnetwork" });
  });

  it("explains why a private invite link cannot be resolved", () => {
    const result = normalizeTelegramChatInput("https://t.me/+AbCdEf123456");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("identifiant numérique du groupe");
  });

  it("explains the same for legacy joinchat invite links", () => {
    const result = normalizeTelegramChatInput("https://t.me/joinchat/AbCdEf123456");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("lien d’invitation privé");
  });

  it("rejects non-Telegram URLs", () => {
    expect(normalizeTelegramChatInput("https://example.com/anything").ok).toBe(false);
  });
});
