// Classement des échecs d'un fournisseur de modèles : temporaire, configuration ou requête.
// Pur et sans dépendance : c'est ce qui décide si l'on bascule, si l'on réessaie, ou si l'on s'arrête.

export type FailureKind =
  | "slow"
  | "rate_limit"
  | "quota"
  | "credits"
  | "auth"
  | "model_unavailable"
  | "outage"
  | "network"
  | "context_length"
  | "unsupported"
  | "invalid_request";
/** temporaire : réessayer ailleurs ; configuration : clé, crédit ou modèle à corriger ; requête : la demande elle-même est refusée. */
export type FailureCategory = "temporary" | "configuration" | "request";
/** Ce que l'échec condamne pour le reste de la mission : ce modèle, toute la connexion, ou la requête. */
export type FailureScope = "model" | "connection" | "request";

export interface Failure {
  kind: FailureKind;
  category: FailureCategory;
  scope: FailureScope;
  /** Un second essai sur le même modèle a-t-il un sens (coupure brève) ? */
  retrySame: boolean;
  /** Raison lisible, en français, affichée dans le chat. */
  reason: string;
}

const F = (
  kind: FailureKind,
  category: FailureCategory,
  scope: FailureScope,
  reason: string,
  retrySame = false,
): Failure => ({ kind, category, scope, retrySame, reason });

const RE = {
  context:
    /context.{0,12}(length|window|size)|maximum context|too many tokens|token limit|prompt is too long|input is too long|too long for|reduce the length|exceeds? the (maximum|model'?s)|request too large|string too long/,
  tools:
    /function\s+id.{0,160}\b(degraded|unavailable|failed)\b|(tools?|functions?|function calling|tool use|tool_choice)\b.{0,60}(not supported|unsupported|not support|isn't supported|not enabled|not available)|(does not|doesn't|do not|cannot|can't) support.{0,30}(tool|function)|no endpoints found that support tool/,
  image:
    /(image|vision|multimodal|image_url)s?\b.{0,60}(not supported|unsupported|not support|isn't supported)|(does not|doesn't|do not|cannot|can't) support.{0,30}(image|vision)/,
  model:
    /model.{0,80}(not found|does not exist|doesn't exist|not exist|decommissioned|deprecated|no longer|not a valid|is not valid|not available|not supported|not enabled|does not support|doesn't support)|no such model|invalid model|unknown model|no endpoints found/,
  key: /api.?key.{0,40}(not valid|invalid|incorrect|missing|expired)|invalid.{0,12}api.?key|incorrect api key|unauthorized|authentication/,
  servicePermission: /permission denied on the service|service_disabled|service.{0,40}(disabled|not enabled|not authorized|permission denied)|api.{0,50}(has not been used|is disabled|not enabled)|permission_denied/,
  credits:
    /insufficient.{0,12}(quota|credit|balance|fund)|out of credits|credit balance|billing|payment required|exceeded your current quota|negative balance/,
  quota: /quota|per.?day|daily|free-models-per-|monthly limit|usage limit/,
  afford: /can only afford|fewer max_tokens|requires more credits/,
  modelAccess: /model|region|country|location|not available|access to|permission/,
};

/** Classe un échec à partir du code HTTP (0 = réseau) et du message renvoyé par le fournisseur. */
export function classifyFailure(status: number, rawMessage: string): Failure {
  const m = rawMessage.toLowerCase();
  if (status === 0)
    return F("network", "temporary", "model", "erreur réseau ou délai dépassé", true);
  if (status === 429) {
    if (RE.credits.test(m))
      return F("credits", "configuration", "connection", "crédit du compte fournisseur épuisé");
    // OpenRouter peut signaler le rate-limit de l'endpoint amont d'un seul modèle.
    if (/\b(upstream|per-model|model-specific|endpoint)\b/.test(m))
      return F("rate_limit", "temporary", "model", "limite temporaire de ce modèle chez le fournisseur amont");
    // Une limite générique ou un quota global met en pause cette connexion pendant la mission.
    if (RE.quota.test(m))
      return F("quota", "temporary", "connection", "quota de la connexion fournisseur atteint");
    return F("rate_limit", "temporary", "connection", "limite de débit de la connexion fournisseur atteinte (HTTP 429)");
  }
  if (status === 402) {
    return RE.afford.test(m)
      ? F("credits", "configuration", "model", "crédit insuffisant pour ce modèle")
      : F("credits", "configuration", "connection", "crédit épuisé chez le fournisseur");
  }
  if (status === 401)
    return F("auth", "configuration", "connection", "clé refusée par le fournisseur");
  if (status === 403) {
    // Certains fournisseurs (notamment Google Generative Language) renvoient
    // PERMISSION_DENIED lorsque l'API n'est pas activée ou autorisée pour le projet.
    // Ce refus concerne toute la connexion : les autres modèles de la même clé échoueront aussi.
    if (RE.servicePermission.test(m))
      return F(
        "auth",
        "configuration",
        "connection",
        "API ou service non autorisé pour cette clé ou ce projet fournisseur",
      );
    return RE.key.test(m) || !RE.modelAccess.test(m)
      ? F("auth", "configuration", "connection", "accès refusé avec cette clé")
      : F("model_unavailable", "configuration", "model", "modèle non accessible avec ce compte");
  }
  if (status === 404 || status === 410)
    return F("model_unavailable", "configuration", "model", "modèle introuvable ou retiré");
  if (status === 413)
    return F("context_length", "request", "model", "conversation trop longue pour ce modèle");
  // Modèle trop lent : inutile de le réessayer, on passe tout de suite au suivant.
  if (status === 408 && /trop lent/.test(m))
    return F("slow", "temporary", "model", "modèle trop lent à répondre");
  if (status === 408 || status === 409 || status === 425 || status >= 500) {
    return F(
      "outage",
      "temporary",
      "model",
      status === 408 || status === 504
        ? "délai dépassé chez le fournisseur"
        : "panne du fournisseur",
      true,
    );
  }
  // 400, 422 et autres 4xx : lire le message avant de décider.
  if (RE.context.test(m))
    return F("context_length", "request", "model", "conversation trop longue pour ce modèle");
  if (RE.tools.test(m))
    return F("unsupported", "configuration", "model", "ce modèle n'accepte pas les outils");
  if (RE.image.test(m))
    return F("unsupported", "configuration", "model", "ce modèle n'accepte pas les images");
  if (RE.key.test(m))
    return F("auth", "configuration", "connection", "clé refusée par le fournisseur");
  if (RE.credits.test(m))
    return F("credits", "configuration", "connection", "crédit épuisé chez le fournisseur");
  if (RE.model.test(m))
    return F("model_unavailable", "configuration", "model", "modèle introuvable ou retiré");
  return F(
    "invalid_request",
    "request",
    "request",
    "requête refusée par le fournisseur (format non accepté)",
  );
}

export const FAILURE_CATEGORY_LABELS: Record<FailureCategory, string> = {
  temporary: "Erreur temporaire",
  configuration: "Erreur de configuration",
  request: "Erreur de requête",
};
