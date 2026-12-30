// Règles d'affichage de l'espace livreur (MSDN Delivery). Fonctions pures, testées dans
// src/test/courier-logic.test.ts. Le serveur (Worker Membres) reste la seule autorité.

export type Tone = "info" | "success" | "warning" | "danger" | "neutral";

export interface TariffDraft {
  country: string;
  region?: string;
  city: string;
  zone: string;
  fee: string;
}

export interface TariffRow {
  country?: string;
  region?: string;
  city: string;
  zone: string;
  fee: number;
}

export const MAX_TARIFFS = 40;
export const MIN_FEE = 100;
export const MAX_FEE = 500_000;

const MISSION_LABELS: Record<string, string> = {
  offered: "Nouvelle proposition",
  accepted: "Acceptée · colis à récupérer",
  picked_up: "Colis récupéré",
  in_transit: "En cours de livraison",
  transfer_pending: "Transfert en attente",
  delivered: "Livrée",
  declined: "Refusée",
  transferred: "Transférée",
  cancelled: "Annulée",
};

/** Libellé lisible d'un statut de mission ; jamais le code technique brut. */
export function missionStatusLabel(status: string): string {
  return MISSION_LABELS[status] ?? "Statut à confirmer";
}

export function missionTone(status: string, late: boolean): Tone {
  if (status === "delivered") return "success";
  if (status === "declined" || status === "cancelled") return "neutral";
  if (late) return "danger";
  if (status === "offered") return "warning";
  return "info";
}

const COURIER_LABELS: Record<string, string> = {
  pending: "En cours de vérification",
  approved: "Profil vérifié",
  rejected: "Demande non retenue",
  suspended: "Accès suspendu",
};

export function courierStatusLabel(status: string): string {
  return COURIER_LABELS[status] ?? "À examiner";
}

export function courierStatusTone(status: string): Tone {
  if (status === "approved") return "success";
  if (status === "pending") return "warning";
  if (status === "rejected" || status === "suspended") return "danger";
  return "neutral";
}

export type StepState = "done" | "current" | "todo";

/** Les quatre étapes d'une livraison, avec l'étape en cours. */
export function missionSteps(status: string): Array<{ label: string; state: StepState }> {
  const order = ["offered", "accepted", "picked_up", "delivered"];
  const labels = ["Proposition reçue", "Mission acceptée", "Colis récupéré", "Colis remis"];
  const normalized = status === "in_transit" || status === "transfer_pending" ? "picked_up" : status;
  const index = order.indexOf(normalized);
  return labels.map((label, i) => {
    let state: StepState = "todo";
    if (index >= 0) {
      if (normalized === "delivered" || i < index) state = "done";
      else if (i === index) state = "current";
    }
    return { label, state };
  });
}

export const DISPUTE_REASONS: Array<{ value: string; label: string }> = [
  { value: "not_received", label: "Colis non reçu" },
  { value: "damaged", label: "Colis endommagé" },
  { value: "wrong_delivery", label: "Erreur de livraison" },
  { value: "other", label: "Autre problème" },
];

export function disputeReasonLabel(reason: string): string {
  return DISPUTE_REASONS.find((r) => r.value === reason)?.label ?? "Autre problème";
}

const DISPUTE_STATUS: Record<string, { label: string; tone: Tone; open: boolean }> = {
  new: { label: "Transmise au support", tone: "warning", open: true },
  in_review: { label: "En cours d’examen", tone: "info", open: true },
  awaiting_evidence: { label: "Preuve attendue", tone: "warning", open: true },
  resolved_buyer: { label: "Clôturée · en faveur de l’acheteur", tone: "neutral", open: false },
  resolved_seller: { label: "Clôturée · en faveur du vendeur", tone: "neutral", open: false },
  closed_no_finding: { label: "Clôturée sans suite", tone: "neutral", open: false },
};

export function disputeStatus(status: string): { label: string; tone: Tone; open: boolean } {
  return DISPUTE_STATUS[status] ?? { label: "Clôturée", tone: "neutral", open: false };
}

/** Motif et détails acceptés par le serveur : motif reconnu, 10 à 1 000 caractères. */
export function disputeError(reason: string, details: string): string | null {
  if (!DISPUTE_REASONS.some((r) => r.value === reason)) return "Choisis un motif dans la liste.";
  const length = details.trim().length;
  if (length < 10) return "Explique le problème en 10 caractères minimum.";
  if (length > 1000) return "Le message ne doit pas dépasser 1 000 caractères.";
  return null;
}

/**
 * Prépare la grille tarifaire avant envoi. Renvoie les lignes propres ou un message d'erreur :
 * mêmes limites que le serveur (40 lignes, 100 à 500 000 FCFA, pas de doublon).
 */
export function prepareTariffs(
  drafts: Array<TariffDraft>,
  homeCountry: string,
): { ok: true; rows: Array<TariffRow> } | { ok: false; message: string } {
  if (drafts.length > MAX_TARIFFS) {
    return { ok: false, message: `Tu peux publier au maximum ${MAX_TARIFFS} tarifs.` };
  }
  const normalize = (value: string) =>
    value.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").replace(/[’ʼ]/gu, "'").trim().toLowerCase().replace(/\s+/gu, " ");
  const seen = new Set<string>();
  const rows: Array<TariffRow> = [];
  for (const draft of drafts) {
    const country = draft.country.trim();
    const region = (draft.region || "").trim();
    const city = draft.city.trim();
    const zone = draft.zone.trim();
    const fee = Number(draft.fee);
    if (city.length < 2 || zone.length < 2 || !Number.isSafeInteger(fee) || fee < MIN_FEE || fee > MAX_FEE) {
      return {
        ok: false,
        message: "Complète chaque ville, quartier et prix (100 à 500 000 FCFA). Supprime les lignes inutilisées.",
      };
    }
    if (country !== "" && country.length < 2) {
      return { ok: false, message: "Le nom du pays est trop court." };
    }
    const key = `${normalize(country || homeCountry)}|${normalize(region)}|${normalize(city)}|${normalize(zone)}`;
    if (seen.has(key)) {
      return { ok: false, message: `Le tarif « ${city} · ${zone} » est en double.` };
    }
    seen.add(key);
    // Le pays n'est envoyé que s'il diffère du pays du profil : les grilles existantes restent identiques.
    const explicit = country !== "" && normalize(country) !== normalize(homeCountry);
    rows.push({ ...(explicit ? { country } : {}), ...(region ? { region } : {}), city, zone, fee });
  }
  return { ok: true, rows };
}

/** Somme des tarifs convenus des missions livrées (montants réglés directement au livreur). */
export function deliveredFeesTotal(missions: Array<{ status: string; courierFee?: number | null }>): number {
  return missions
    .filter((m) => m.status === "delivered")
    .reduce((sum, m) => sum + Math.max(0, Number(m.courierFee ?? 0) || 0), 0);
}

/** Une notification ne peut ouvrir qu'une page interne de l'espace livreur. */
export function noticeTarget(url: string, origin: string): string {
  try {
    const parsed = new URL(url || "/livreur/", origin);
    if (parsed.origin === origin && /^\/livreur(?:\/|$)/u.test(parsed.pathname)) {
      return parsed.pathname + parsed.search + parsed.hash;
    }
  } catch {
    // adresse invalide : page livreur par défaut
  }
  return "/livreur/";
}

export function unreadCount(notices: Array<{ read: boolean }>): number {
  return notices.filter((n) => !n.read).length;
}
