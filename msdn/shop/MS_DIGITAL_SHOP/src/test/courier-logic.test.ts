import { describe, expect, it } from "vitest";
import {
  courierStatusLabel,
  deliveredFeesTotal,
  disputeError,
  disputeStatus,
  missionStatusLabel,
  missionSteps,
  noticeTarget,
  prepareTariffs,
  unreadCount,
} from "@/lib/courier-logic";

describe("espace livreur : libellés", () => {
  it("n'affiche jamais un code technique inconnu", () => {
    expect(missionStatusLabel("in_transit")).toBe("En cours de livraison");
    expect(missionStatusLabel("weird_status")).toBe("Statut à confirmer");
    expect(courierStatusLabel("rejected")).toBe("Demande non retenue");
    expect(courierStatusLabel("")).toBe("À examiner");
    expect(disputeStatus("unknown").open).toBe(false);
    expect(disputeStatus("awaiting_evidence").open).toBe(true);
  });

  it("place l'étape en cours de la livraison", () => {
    expect(missionSteps("accepted").map((s) => s.state)).toEqual(["done", "current", "todo", "todo"]);
    expect(missionSteps("in_transit").map((s) => s.state)).toEqual(["done", "done", "current", "todo"]);
    expect(missionSteps("delivered").every((s) => s.state === "done")).toBe(true);
    expect(missionSteps("cancelled").every((s) => s.state === "todo")).toBe(true);
  });
});

describe("espace livreur : tarifs", () => {
  const row = { country: "", city: "Niamey", zone: "Yantala", fee: "1000" };

  it("refuse un prix hors limites, une ligne incomplète et un doublon", () => {
    expect(prepareTariffs([{ ...row, fee: "50" }], "Niger").ok).toBe(false);
    expect(prepareTariffs([{ ...row, fee: "500001" }], "Niger").ok).toBe(false);
    expect(prepareTariffs([{ ...row, city: "" }], "Niger").ok).toBe(false);
    expect(prepareTariffs([row, { ...row, city: "niamey ", zone: "YANTALA" }], "Niger").ok).toBe(false);
    expect(prepareTariffs(Array.from({ length: 41 }, (_, i) => ({ ...row, zone: `Zone ${i}` })), "Niger").ok).toBe(false);
  });

  it("n'envoie le pays que s'il diffère du pays du profil", () => {
    const result = prepareTariffs(
      [row, { country: "niger", city: "Zinder", zone: "Centre", fee: "1500" }, { country: "Bénin", city: "Cotonou", zone: "Tous les quartiers", fee: "2000" }],
      "Niger",
    );
    expect(result).toEqual({
      ok: true,
      rows: [
        { city: "Niamey", zone: "Yantala", fee: 1000 },
        { city: "Zinder", zone: "Centre", fee: 1500 },
        { country: "Bénin", city: "Cotonou", zone: "Tous les quartiers", fee: 2000 },
      ],
    });
  });

  it("le même quartier dans deux pays n'est pas un doublon", () => {
    expect(prepareTariffs([{ ...row, zone: "Centre" }, { ...row, country: "Mali", zone: "Centre" }], "Niger").ok).toBe(true);
  });

  it("additionne uniquement les missions livrées", () => {
    expect(
      deliveredFeesTotal([
        { status: "delivered", courierFee: 1000 },
        { status: "delivered", courierFee: null },
        { status: "accepted", courierFee: 5000 },
        { status: "delivered", courierFee: -3 },
      ]),
    ).toBe(1000);
  });
});

describe("espace livreur : réclamations et notifications", () => {
  it("valide le motif et la longueur comme le serveur", () => {
    expect(disputeError("other", "court")).not.toBeNull();
    expect(disputeError("invented", "une explication suffisante")).not.toBeNull();
    expect(disputeError("damaged", "Le colis est arrivé ouvert.")).toBeNull();
  });

  it("n'ouvre que des pages internes de l'espace livreur", () => {
    const origin = "https://msdigitalnetwork.site";
    expect(noticeTarget("/livreur/?m=1", origin)).toBe("/livreur/?m=1");
    expect(noticeTarget("https://evil.example/livreur/", origin)).toBe("/livreur/");
    expect(noticeTarget("/fondateur/", origin)).toBe("/livreur/");
    expect(noticeTarget("javascript:alert(1)", origin)).toBe("/livreur/");
    expect(noticeTarget("", origin)).toBe("/livreur/");
  });

  it("compte uniquement les notifications réellement non lues", () => {
    expect(unreadCount([])).toBe(0);
    expect(unreadCount([{ read: true }, { read: false }, { read: true }])).toBe(1);
  });
});
