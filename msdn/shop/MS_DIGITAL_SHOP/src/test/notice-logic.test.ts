import { describe, expect, it } from "vitest";

import { freshNotices, noticePushPayload, unreadCount } from "@/lib/notice-logic";

const notice = (id: string, read: boolean) => ({
  id,
  title: "Titre",
  message: "Message",
  read,
  createdAt: 1,
});

describe("notifications de la boutique", () => {
  it("compte seulement les notifications non lues", () => {
    expect(unreadCount([notice("a", false), notice("b", true), notice("c", false)])).toBe(2);
  });
  it("n'annonce rien au premier chargement", () => {
    expect(freshNotices(null, [notice("a", false)])).toEqual([]);
  });
  it("annonce une nouvelle notification non lue, une seule fois", () => {
    const seen = new Set(["a"]);
    const list = [notice("a", false), notice("b", false), notice("c", true)];
    expect(freshNotices(seen, list).map((n) => n.id)).toEqual(["b"]);
    expect(freshNotices(new Set(["a", "b", "c"]), list)).toEqual([]);
  });
  it("prépare l'alerte du téléphone avec le titre, le texte et le lien vers les notifications", () => {
    const push = noticePushPayload("Commande payée", "Votre  commande\nest confirmée.");
    expect(push.title).toBe("Commande payée");
    expect(push.body).toBe("Votre commande est confirmée.");
    expect(push.url).toBe("/shop/?vue=notifications");
    expect(noticePushPayload("Commande payée", "Votre commande est confirmée.").tag).toBe(push.tag);
    expect(noticePushPayload("Autre", "Message").tag).not.toBe(push.tag);
  });
  it("raccourcit une alerte trop longue et garde un titre quand il manque", () => {
    const push = noticePushPayload("  ", "x".repeat(500));
    expect(push.title).toBe("MS Digital Shop");
    expect(push.body).toHaveLength(240);
  });
});
