import { effectivePrice } from "./_pricing.js";
// Logique métier pure (sans Firebase) pour :
// - l'activation d'un abonnement pour un autre membre (cahier des charges §5),
// - les règles de commissions (§6),
// - les états de demande pour l'idempotence (double clic, répétition réseau).
// Ce fichier ne doit importer aucun SDK : il est testé directement par node --test.

// Barème de parrainage confirmé : Starter 2 000 F -> 1 000 F ; VIP 5 000 F -> 2 000 F ; Partenaire 4 000 F -> 2 500 F.
export const REFERRAL_RATES = Object.freeze({ starter: 0.5, vip: 0.4 });
export const PLAN_RANK = Object.freeze({ starter: 1, vip: 2, partner: 3 });
// Commission fixe en FCFA par abonnement confirmé.
export const REFERRAL_FIXED_FCFA = Object.freeze({ starter: 1000, vip: 2000, partner: 2500 });

// Paramètres par défaut : prudence. Aucune commission entreprise et aucune commission
// sur activation par solde tant que les fondateurs ne les ont pas confirmés (cahier §14).
export const DEFAULT_COMMISSION_SETTINGS = Object.freeze({
  companyFeeEnabled: false,
  companyFeeAmount: 200,
  companyFeeEventId: "",
  // Les activations par le solde du parrain doivent aussi générer la commission
  // lorsque ce parrain est bien le référent enregistré du bénéficiaire.
  appliesToBalance: true,
  appliesToKomipay: true,
});

const UNAVAILABLE_STATUSES = ["draft", "paused", "expired", "archived", "suspended", "brouillon", "suspendue", "expiree", "expirée", "archivee", "archivée"];

// Normalise un identifiant de plan (ex. « VIP » → « vip »).
export function planKey(value) {
  const s = String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  return ["vip", "starter", "mentor"].find((k) => s.includes(k)) || s;
}

// Barème modifiable depuis l'espace Fondateur (publicConfig/commissionSettings.referralRates).
// Valeurs acceptées : fraction entre 0 et 0,5 (50 %). Toute autre valeur est ignorée.
export function normalizeRates(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const k of Object.keys(REFERRAL_RATES)) {
    const v = Number(raw[k]);
    if (Number.isFinite(v) && v >= 0 && v <= 0.5) out[k] = v;
  }
  return out;
}

export function referralRate(planId, rates) {
  const key = planKey(planId);
  const custom = normalizeRates(rates)[key];
  if (typeof custom === "number") return custom;
  return REFERRAL_RATES[key] || 0;
}

// Commission = montant payé × barème, arrondi à l'inférieur, en entiers FCFA.
export function referralFixedFor(planId) {
  const raw = String(planId || "").toLowerCase();
  if (/partner|partenaire/.test(raw)) return REFERRAL_FIXED_FCFA.partner;
  const key = planKey(planId);
  return REFERRAL_FIXED_FCFA[key] || 0;
}

export function computeReferralCommission(planId, amount, rates) {
  const fixed = referralFixedFor(planId);
  if (fixed > 0) return fixed;
  const rate = referralRate(planId, rates);
  const price = Number(amount);
  if (!Number.isSafeInteger(price) || price <= 0 || rate <= 0) return 0;
  // Arrondi à 6 décimales avant l’arrondi inférieur : 5 000 x 0,3 doit donner 1 500, pas 1 499.
  return Math.floor(Math.round(price * rate * 1e6) / 1e6);
}

// Identifiant MSDN (uid Firebase ou code de parrainage) : lettres, chiffres, _ et -.
export function normalizeMemberId(value) {
  const s = String(value ?? "").trim();
  return /^[A-Za-z0-9_-]{8,128}$/.test(s) ? s : "";
}

export function normalizeSettings(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const amount = Number(s.companyFeeAmount ?? DEFAULT_COMMISSION_SETTINGS.companyFeeAmount);
  return {
    companyFeeEnabled: s.companyFeeEnabled === true,
    companyFeeAmount: Number.isSafeInteger(amount) && amount >= 0 && amount <= 100000 ? amount : DEFAULT_COMMISSION_SETTINGS.companyFeeAmount,
    companyFeeEventId: String(s.companyFeeEventId || "").slice(0, 120),
    appliesToBalance: s.appliesToBalance !== false,
    appliesToKomipay: s.appliesToKomipay !== false,
    referralRates: normalizeRates(s.referralRates),
  };
}

// Nom affiché à l'autre membre : prénom + initiale du nom seulement (données publiques minimales).
export function publicName(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "Membre MSDN";
  const first = parts[0].slice(0, 30);
  const last = parts[1] ? " " + parts[1].charAt(0).toUpperCase() + "." : "";
  return first + last;
}

export function offerIsAvailable(offer, now) {
  if (!offer || typeof offer !== "object") return false;
  if (offer.active === false) return false;
  if (UNAVAILABLE_STATUSES.includes(String(offer.status || "").toLowerCase())) return false;
  if (typeof offer.startsAt === "number" && now < offer.startsAt) return false;
  if (typeof offer.endsAt === "number" && now > offer.endsAt) return false;
  return true;
}

function fail(code, message, extra = {}) {
  return { ok: false, code, message, ...extra };
}

// Vérifie une activation pour un tiers AVANT tout débit. Aucune écriture ici.
// Frais entreprise ajoutés au prix (décision : option 2). Montant nul si désactivés.
export function addedFeeOf(settings) {
  const s = normalizeSettings(settings);
  return s.companyFeeEnabled ? s.companyFeeAmount : 0;
}

export function validateActivation({ actorUid, actorBanned, actorBalance, targetUid, target, targetCurrentRank = 0, offer, now, addedFee = 0 }) {
  if (actorBanned === true) return fail("ACTOR_BLOCKED", "Compte bloqué. Contacte le support avant toute opération.");
  const tid = normalizeMemberId(targetUid);
  if (!tid) return fail("TARGET_INVALID", "Identifiant MSDN invalide.");
  if (tid === actorUid) return fail("SELF_ACTIVATION", "Pour ton propre compte, utilise l’achat classique du Pass.");
  if (!target) return fail("TARGET_NOT_FOUND", "Aucun membre ne correspond à cet identifiant.");
  if (target.banned === true) return fail("TARGET_BLOCKED", "Ce compte ne peut pas recevoir d’activation.");
  if (!offerIsAvailable(offer, now)) return fail("OFFER_UNAVAILABLE", "Cette offre n’est pas disponible actuellement.");

  const listed = Number(offer.price);
  if (!Number.isSafeInteger(listed) || listed <= 0) return fail("OFFER_PRICE_INVALID", "Prix de l’offre invalide.");
  // Prix réel = prix de l'offre, réduit si une promotion est active à cet instant (cahier §7).
  const pricing = effectivePrice(offer, now);
  const basePrice = pricing.price;
  const fee = Number.isSafeInteger(addedFee) && addedFee > 0 ? addedFee : 0;
  const price = basePrice + fee;
  if (!Number.isSafeInteger(price) || price <= 0) return fail("OFFER_PRICE_INVALID", "Prix de l’offre invalide.");

  const offerRank = PLAN_RANK[planKey(offer.id || offer.name)] || 0;
  if (targetCurrentRank >= offerRank && targetCurrentRank > 0) {
    const currentKey = planKey(target?.planId || target?.planName || "");
    const currentName = currentKey ? currentKey.toUpperCase() : "un Pass";
    if (targetCurrentRank === offerRank) {
      return fail("TARGET_SAME_PASS", `Ce compte possède déjà l’offre ${currentName}. Aucun débit effectué.`);
    }
    return fail("TARGET_HIGHER_PASS", `Ce compte possède déjà une offre supérieure (${currentName}). Aucun débit effectué.`);
  }

  const balance = Number(actorBalance) || 0;
  if (balance < price) {
    return fail("INSUFFICIENT_BALANCE", `Solde insuffisant : ${price} FCFA requis, solde ${balance} FCFA. Aucun débit effectué.`, { price, balance });
  }
  return { ok: true, price, basePrice, addedFee: fee, normalPrice: pricing.normal, promo: pricing.promo, remaining: balance - price, targetUid: tid, offerId: String(offer.id || planKey(offer.name)), offerName: String(offer.name || offer.id) };
}

// Décide quoi faire d'une demande d'activation existante (idempotence).
export function requestState(existing) {
  if (!existing) return { action: "proceed" };
  if (existing.status === "done") return { action: "already_done", reference: existing.reference };
  if (existing.status === "refused" || existing.status === "failed") return { action: "already_refused", message: existing.message || "Demande déjà traitée." };
  return { action: "in_progress" };
}

// Calcule les lignes de commission à écrire pour un paiement confirmé.
// Ne lit ni n'écrit rien : le serveur applique ces lignes dans une seule mise à jour.
export function commissionPlan({ settings, channel, actorUid, beneficiaryUid, referrerUid, planId, amount, reference, now }) {
  const s = normalizeSettings(settings);
  const out = { referral: null, company: null, reasons: [] };
  const channelOn = channel === "balance" ? s.appliesToBalance : s.appliesToKomipay;
  if (!channelOn) {
    out.reasons.push("canal non activé dans les paramètres de commissions");
    return out;
  }
  if (!beneficiaryUid || !reference) {
    out.reasons.push("bénéficiaire ou référence manquant");
    return out;
  }
  const ref = normalizeMemberId(referrerUid);
  if (!ref || ref === beneficiaryUid || (ref === actorUid && channel !== "balance")) {
    out.reasons.push("pas de parrain éligible (absent ou auto-parrainage)");
  } else {
    const commission = computeReferralCommission(planId, amount, s.referralRates);
    if (commission > 0) {
      out.referral = {
        referrerUid: ref,
        referredUid: beneficiaryUid,
        planId: planKey(planId),
        amount: Number(amount),
        rate: referralRate(planId, s.referralRates),
        commission,
        channel,
        reference,
        status: "confirmed",
        motif: "Activation confirmée et payée",
        createdAt: now,
      };
    } else {
      out.reasons.push("montant de commission nul");
    }
  }
  if (s.companyFeeEnabled && s.companyFeeAmount > 0) {
    out.company = {
      amount: s.companyFeeAmount,
      type: "commission_entreprise",
      eventId: s.companyFeeEventId,
      beneficiaryUid,
      reference,
      channel,
      status: "confirmed",
      createdAt: now,
    };
  }
  return out;
}
