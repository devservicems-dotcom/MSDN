// Normalisation des réponses KomiPay documentées (B2C, carte 3-D Secure et suivi).
// Une réponse ambiguë reste pending : elle ne crédite jamais un Pass par défaut.
const SUCCESS = new Set(["SUCCESS", "SUCCES", "PAID", "COMPLETED"]);
const FAILURE = new Set(["FAILED", "FAILURE", "ECHEC", "CANCELLED", "CANCELED", "REJECTED"]);

const text = value => String(value ?? "").trim();
const first = values => values.find(value => value !== undefined && value !== null && text(value) !== "");

export function komipayEnvironment(value) {
  const environment = text(value || "live").toLowerCase();
  return environment === "sandbox" || environment === "live" ? environment : "";
}

function findNestedString(root, keys, maxDepth = 6) {
  const wanted = new Set(keys);
  const seen = new Set();
  const visit = (value, depth) => {
    if (!value || typeof value !== "object" || depth > maxDepth || seen.has(value)) return "";
    seen.add(value);
    for (const [key, child] of Object.entries(value)) {
      if (wanted.has(key) && typeof child === "string" && child.trim()) return child.trim();
    }
    for (const child of Object.values(value)) {
      const found = visit(child, depth + 1);
      if (found) return found;
    }
    return "";
  };
  return visit(root, 0);
}

// Champs de référence KomiPay documentés (reference_transaction à la racine,
// dans data ou dans dataTransaction) et leurs variantes de casse observées.
const KP_REF_KEY_LIST = ["reference", "ref", "reference_transaction", "referenceTransaction", "transaction_reference", "transactionReference", "ref_transaction", "reference_kp", "referenceKomiPay", "transaction_id", "transactionId", "id_transaction", "idTransaction"];
const KP_REF_KEY_SET = new Set(KP_REF_KEY_LIST.map(k => k.toLowerCase()));
const KP_REF_PLACEHOLDERS = /^(null|undefined|none|nan|n\/?a|false|true|0+|-+|attente|pending|success|succes|failed|echec|initiated|en_cours|encours)$/i;

// Une référence n'est retenue que si elle est vérifiable : texte ou nombre,
// 4 à 120 caractères sûrs, et jamais un état ou une valeur vide déguisée.
export function verifiableReference(value, { exclude = [] } = {}) {
  if (typeof value !== "string" && !(typeof value === "number" && Number.isSafeInteger(value) && value > 0)) return "";
  const ref = String(value).trim();
  // KomiPay peut renvoyer un identifiant court ou purement numérique : 1 à 160 caractères sûrs.
  if (!/^[A-Za-z0-9_.:\/+=#@|-]{1,160}$/.test(ref) || /^https?:/i.test(ref) || KP_REF_PLACEHOLDERS.test(ref)) return "";
  if (exclude.some(other => other && String(other).trim() === ref)) return "";
  return ref;
}

// KomiPay accepte l'identifiant de transaction ou la référence externe MSDN.
// Envoyer un seul champ évite qu'une référence vide ou contradictoire bloque le contrôle.
export function komipayStatusReference(order = {}) {
  const transaction = verifiableReference(order.referenceTransaction, { exclude: [order.referenceExterne, order.providerReferenceExterne] });
  if (transaction) return { field: "reference_transaction", value: transaction };
  const external = verifiableReference(order.referenceExterne);
  if (external) return { field: "reference_externe", value: external };
  return null;
}

export function komipayStatusRequestBody(apiKey, order = {}) {
  const reference = komipayStatusReference(order);
  return { apikey: String(apiKey ?? "").trim(), ...(reference ? { [reference.field]: reference.value } : {}) };
}
// KomiPay accepte « soit la reference_transaction, soit votre référence externe ».
// Avec la seule référence externe, on essaie d'abord reference_externe, puis la même valeur dans reference_transaction.
export function komipayStatusRequestBodies(apiKey, order = {}) {
  const reference = komipayStatusReference(order);
  const apikey = String(apiKey ?? "").trim();
  if (!reference) return [];
  if (reference.field === "reference_transaction") {
    const external = verifiableReference(order.referenceExterne);
    const attempts = [{ apikey, reference_transaction: reference.value }];
    // Une référence de transaction peut ne pas être indexée immédiatement par le point
    // de statut. KomiPay accepte aussi la référence externe envoyée à l'initiation.
    if (external) attempts.push({ apikey, reference_externe: external });
    return attempts;
  }
  // Certaines versions de l'API attendent reference_externe, d'autres acceptent la
  // référence externe dans reference_transaction : on essaie les deux noms.
  return [
    { apikey, reference_externe: reference.value },
    { apikey, reference_transaction: reference.value },
  ];
}
// Une réponse sans état transactionnel ne confirme ni paiement ni refus. Elle doit
// permettre un second essai avec l'autre forme de référence, même si statut vaut true.
export function statusLookupMiss(data) {
  if (!data || typeof data !== "object" || !Object.keys(data).length) return true;
  const state = transactionState(data);
  if (!state) return true;
  return /^(NOT[_\s-]?FOUND|UNKNOWN[_\s-]?(REFERENCE|TRANSACTION)|REFERENCE[_\s-]?(UNKNOWN|NOT[_\s-]?FOUND)|TRANSACTION[_\s-]?(UNKNOWN|NOT[_\s-]?FOUND))$/i.test(state);
}

const KP_EXACT_REF_KEYS = new Set(["reference_transaction", "referencetransaction", "transaction_reference", "transactionreference", "ref_transaction"]);
export function transactionReference(data, options = {}) {
  const priority = data && typeof data === "object" ? [data.dataTransaction, data.data?.dataTransaction, data.data, data, data.transaction, data.data?.transaction] : [];
  for (const exactOnly of [true, false]) {
    for (const level of priority) {
      if (!level || typeof level !== "object") continue;
      for (const [key, child] of Object.entries(level)) {
        const k = key.toLowerCase();
        if (exactOnly ? KP_EXACT_REF_KEYS.has(k) : KP_REF_KEY_SET.has(k)) { const ref = verifiableReference(child, options); if (ref) return ref; }
      }
    }
  }
  return deepFindReference(data, 0, options);
}

// Nettoie un lien renvoyé par KomiPay : espaces, barres échappées, &amp;, lien sans protocole ou relatif.
export function normalizeProviderUrl(value) {
  let raw = text(value).replace(/\\\//g, "/").replace(/&amp;/gi, "&").replace(/^["'<\s]+|["'>\s]+$/g, "");
  if (!raw || /[\s<>"]/.test(raw)) return "";
  if (/^\/\//.test(raw)) raw = "https:" + raw;
  else if (/^\//.test(raw)) raw = "https://www.komipay.com" + raw;
  else if (/^(www\.)?komipay\.com\b/i.test(raw)) raw = "https://" + raw;
  else if (/^http:\/\/([a-z0-9-]+\.)*komipay\.com(\/|$|\?)/i.test(raw)) raw = raw.replace(/^http:/i, "https:");
  return raw;
}

// Dernier recours : un lien https://…komipay.com cité dans un texte (champ message, par exemple).
export function redirectFromText(data, depth = 0) {
  if (depth > 6 || data === null || data === undefined) return "";
  if (typeof data === "string") {
    const found = data.replace(/\\\//g, "/").match(/https:\/\/(?:[a-z0-9-]+\.)*komipay\.com\/[^\s"'<>\\]+/i);
    return found ? found[0].replace(/[.,;)]+$/, "") : "";
  }
  if (typeof data !== "object") return "";
  for (const [key, item] of Object.entries(data)) {
    if (/callback|notify|webhook|return|retour/i.test(key)) continue;
    const found = redirectFromText(item, depth + 1);
    if (found) return found;
  }
  return "";
}

export function redirectFrom(data) {
  // KomiPay peut retourner une URL d'authentification à différents niveaux
  // selon le parcours 3-D Secure et la version du connecteur.
  return findNestedString(data, [
    "redirect_portail_auth", "redirectPortailAuth", "redirect_portail", "redirectPortail", "portail_auth", "lien_portail", "lien_portail_auth", "url_portail", "url_portail_auth", "redirect_url", "redirectUrl",
    "url_redirect", "url_authentification", "urlAuthentification", "url_3ds",
    "url3ds", "three_ds_url", "threeDSUrl", "authentication_url", "authenticationUrl",
  ]);
}

export function threeDsProtocolFrom(data) {
  const keys = new Set(["protocol3ds", "protocol_3ds", "three_ds_version", "threeDSVersion", "version3ds"]);
  const seen = new Set();
  const findValue = (value, depth = 0) => {
    if (!value || typeof value !== "object" || depth > 6 || seen.has(value)) return "";
    seen.add(value);
    for (const [key, child] of Object.entries(value)) if (keys.has(key) && (typeof child === "string" || typeof child === "number")) return String(child);
    for (const child of Object.values(value)) { const found = findValue(child, depth + 1); if (found) return found; }
    return "";
  };
  const value = findValue(data);
  const normalized = text(value).toLowerCase().replace(/[^a-z0-9]/g, "");
  if (["1", "v1", "3dsv1", "version1"].includes(normalized)) return "1";
  if (["2", "v2", "3dsv2", "version2"].includes(normalized)) return "2";
  if (["0", "false", "none", "no", "notrequired", "without3ds"].includes(normalized)) return "none";
  return normalized ? normalized.slice(0, 12) : "";
}

export function cardAuthenticationFlow(data) {
  const protocol = threeDsProtocolFrom(data);
  const redirect = redirectFrom(data);
  const state = transactionState(data);
  if (redirect || protocol === "1" || protocol === "2") {
    return { kind: "3ds", protocol: protocol === "1" || protocol === "2" ? protocol : "unknown", redirect: Boolean(redirect) };
  }
  if (SUCCESS.has(state)) return { kind: "direct_success", protocol: "none", redirect: false };
  if (FAILURE.has(state)) return { kind: "failed", protocol: protocol || "none", redirect: false };
  return { kind: "pending", protocol: protocol || "unknown", redirect: false };
}

export function isInsufficientBalance(data) {
  const message = text(data?.message || data?.data?.message || data?.error || data?.data?.error);
  return /solde.{0,30}(insuffisant|insuffisance)|insuffisant.{0,30}solde|insufficient.{0,30}(balance|funds)|not enough (balance|funds)|fonds insuffisants/i.test(message);
}

export function providerFailureMessage(data) {
  if (isInsufficientBalance(data)) return "Paiement refusé par KomiPay : solde marchand insuffisant. Aucun Pass n’a été activé. Contacte KomiPay pour approvisionner ou vérifier le solde marchand avant de réessayer.";
  const message = text(data?.message || data?.data?.message);
  return message ? `Paiement refusé par KomiPay : ${message.slice(0, 180)}` : "Paiement refusé par KomiPay. Aucun Pass n’a été activé.";
}

export function transactionState(data) {
  const d = data && typeof data === "object" ? data : {};
  const candidates = [
    d.etat, d.transactionStatus, d.status, d.state,
    d.dataTransaction?.etat, d.dataTransaction?.transactionStatus, d.dataTransaction?.status, d.dataTransaction?.state,
    d.data?.transactionStatus, d.data?.etat, d.data?.status, d.data?.state,
    d.data?.dataTransaction?.transactionStatus, d.data?.dataTransaction?.etat,
    d.transaction?.transactionStatus, d.transaction?.etat, d.transaction?.status, d.transaction?.state,
  ];
  const direct = first(candidates);
  const nested = direct ?? findNestedString(d, ["transactionStatus", "transaction_status", "etat", "state", "status", "payment_status", "paymentStatus"]);
  return text(nested).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
}

const STATUS_CHECK_METHODS = new Set(["bank_card", "visa", "mastercard", "nita_transfert", "amana_transfert"]);

// La documentation KomiPay ne documente /check-transaction-status que pour
// les cartes, MyNITA et Amanata. Ne pas appeler cette route pour Airtel/Moov/Zamani.
export function supportsTransactionStatus(methodCode) {
  return STATUS_CHECK_METHODS.has(text(methodCode).toLowerCase());
}

export function paymentStatusDecision(data, { httpOk = true } = {}) {
  const state = transactionState(data);
  const code = data?.code === undefined || data?.code === null || data?.code === "" ? null : Number(data.code);
  // Un succès n'est accepté que si KomiPay donne une preuve cohérente.
  if (SUCCESS.has(state) && httpOk && data?.statut === true && (code === null || code === 200)) return "success";
  // Un état d'échec explicitement renvoyé par KomiPay est terminal.
  if (FAILURE.has(state)) return "failed";
  return "pending";
}

export function explicitSuccess(data) {
  if (!data || data.statut !== true) return false;
  const code = data.code === undefined || data.code === null || data.code === "" ? null : Number(data.code);
  if (code !== null && code !== 200) return false;
  const state = transactionState(data);
  if (SUCCESS.has(state)) return true;
  const message = text(data.message || data.data?.message);
  return Number(data.code) === 200
    && /succ[eè]s|success/i.test(message)
    // « Transaction initiée / créée / envoyée avec succès » annonce une demande, pas un paiement.
    && !/attente|pending|echec|échec|failed|refus[eé]?|initi|en cours|cr[eé]{2}e?|g[eé]n[eé]r|envoy|soumis/i.test(message);
}

export function initiationDecision(data, { httpOk = true, httpStatus = 200 } = {}) {
  const decision = paymentStatusDecision(data, { httpOk });
  if (decision !== "pending") return decision;
  const providerCode = Number(data?.code) || 0;
  const serverError = httpStatus >= 500 || providerCode >= 500;
  const terminalHttp = (httpStatus >= 400 && httpStatus < 500) || (providerCode >= 400 && providerCode < 500);
  const explicitApiRejection = data?.statut === false && Boolean(text(data?.message || data?.data?.message)) || isInsufficientBalance(data);
  // Une erreur serveur/transport reste incertaine. Un refus explicite KomiPay
  // (notamment solde insuffisant) est terminal même si le proxy renvoie HTTP 200.
  if (serverError) return "pending";
  return explicitApiRejection && (terminalHttp || data?.statut === false || isInsufficientBalance(data)) ? "failed" : "pending";
}

// Domaines autorisés pour la redirection bancaire (3-D Secure / OTP). komipay.com et ses sous-domaines,
// plus ceux listés dans KOMIPAY_REDIRECT_HOSTS (ex. « exemple-paiement.com,portail.exemple.com »).
export function komipayAllowedHosts(extra) {
  const list = ["komipay.com"];
  for (const h of String(extra || "").split(",")) { const v = h.trim().toLowerCase().replace(/^\.+/, ""); if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(v)) list.push(v); }
  return [...new Set(list)];
}
export function safeKomiPayRedirect(value, allowedHosts = ["komipay.com"]) {
  try {
    const clean = normalizeProviderUrl(value);
    const url = new URL(clean);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || !allowedHosts.some(h => host === h || host.endsWith("." + h))) return "";
    if (url.username || url.password) return "";
    return clean; // lien fourni par KomiPay, seulement nettoyé
  } catch { return ""; }
}

// Lien 3-D Secure renvoyé par KomiPay dans un champ de redirection connu :
// la page d'authentification est souvent hébergée par la banque émettrice
// (ACS), donc sur un domaine autre que komipay.com. On exige HTTPS sans identifiants.
export function safeCardAuthRedirect(value, allowedHosts = ["komipay.com"]) {
  const strict = safeKomiPayRedirect(value, allowedHosts);
  if (strict) return strict;
  try {
    const clean = normalizeProviderUrl(value);
    const url = new URL(clean);
    if (url.protocol !== "https:" || url.username || url.password) return "";
    return clean;
  } catch { return ""; }
}

// Lien d'authentification carte : champs connus, puis tout champ « lien/url », puis un lien cité dans un texte.
export function cardRedirectFrom(data, allowedHosts = ["komipay.com"]) {
  const accept = u => safeCardAuthRedirect(u, allowedHosts);
  const raw = redirectFrom(data) || deepFindRedirect(data, 0, accept) || redirectFromText(data);
  return { raw: raw || "", url: accept(raw) };
}

export function encryptedCvvFrom(data) {
  return text(data?.cvv_encrpyt || data?.cvv_encrypt || data?.data?.cvv_encrpyt || data?.data?.cvv_encrypt);
}

// Ne jamais persister la réponse complète du fournisseur : elle pourrait contenir
// des champs de paiement sensibles ajoutés par le fournisseur ou un proxy.
export function safePaymentStatusSummary(data, checkedAt = Date.now()) {
  const d = data && typeof data === "object" ? data : {};
  const message = text(d.message || d.data?.message).replace(/[\r\n\t]+/g, " ").replace(/(?:\d[ -]?){13,19}/g, "[numéro masqué]").replace(/\b\d{3,4}\b/g, "[code masqué]").slice(0, 200);
  return {
    code: Number.isFinite(Number(d.code)) ? Number(d.code) : null,
    statut: d.statut === true,
    transactionStatus: transactionState(d).slice(0, 30),
    message,
    checkedAt: Number(checkedAt) || Date.now(),
  };
}

// Recherche dans toute la réponse KomiPay : la référence et le lien de vérification peuvent être à différents niveaux.
const KP_REF_KEYS = /^(reference_transaction|referenceTransaction|transaction_reference|transactionReference|ref_transaction|reference_kp|referenceKomiPay|transaction_id|transactionId|id_transaction|idTransaction)$/i;
const KP_LINK_KEYS = /(redirect|portail|lien|url|link)/i;
export function deepFindExternalReference(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 6) return "";
  for (const [key, item] of Object.entries(value)) {
    if (/^(reference_externe|referenceExterne|external_reference|externalReference)$/i.test(key) && typeof item === "string" && /^[A-Za-z0-9_-]{4,160}$/.test(item.trim())) return item.trim();
    if (item && typeof item === "object") { const found = deepFindExternalReference(item, depth + 1); if (found) return found; }
  }
  return "";
}
export function deepFindReference(value, depth = 0, options = {}) {
  if (!value || typeof value !== "object" || depth > 6) return "";
  for (const [key, item] of Object.entries(value)) {
    if (KP_REF_KEYS.test(key)) { const ref = verifiableReference(item, options); if (ref) return ref; }
  }
  for (const item of Object.values(value)) {
    if (item && typeof item === "object") { const found = deepFindReference(item, depth + 1, options); if (found) return found; }
  }
  return "";
}
// accept : filtre appliqué à chaque lien trouvé (par défaut komipay.com seulement).
// Pour la carte, le portail OTP peut être hébergé par la banque : on passe safeCardAuthRedirect.
export function deepFindRedirect(value, depth = 0, accept = safeKomiPayRedirect) {
  if (!value || typeof value !== "object" || depth > 6) return "";
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string" && KP_LINK_KEYS.test(key) && !/callback|notify|webhook|return|retour|success|cancel|annul/i.test(key)) { const url = accept(item); if (url) return url; }
    if (item && typeof item === "object") { const found = deepFindRedirect(item, depth + 1, accept); if (found) return found; }
  }
  return "";
}
// Forme de la réponse : noms des champs uniquement, jamais les valeurs (pour diagnostiquer sans exposer de données).
export function responseKeyShape(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 2) return "";
  return Object.keys(value).slice(0, 14).map((key) => {
    const item = value[key];
    if (item && typeof item === "object" && !Array.isArray(item)) return `${key}{${responseKeyShape(item, depth + 1)}}`;
    return key;
  }).join(",").slice(0, 240);
}

// Diagnostic affichable au membre sur la page de suivi : champs techniques uniquement, texte masqué.
// Le corps brut de la réponse n'est jamais renvoyé ; seuls un titre HTML et un court extrait masqué le sont.
export function paymentDiagnostic(summary) {
  if (!summary || typeof summary !== "object") return null;
  const mask = (value) => String(value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/https?:\/\/[^\s"<>]+/gi, "[URL]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email masqué]")
    .replace(/(?:\+?\d[\d ().-]{5,}\d)/g, "[numéro masqué]")
    .replace(/\b\d{6,}\b/g, "[nombre masqué]")
    .replace(/\s+/g, " ")
    .trim();
  return {
    environment: String(summary.environment || "").slice(0, 20),
    httpStatus: Number.isFinite(Number(summary.httpStatus)) ? Number(summary.httpStatus) : null,
    contentType: String(summary.contentType || "").slice(0, 100),
    responseServer: String(summary.responseServer || "").slice(0, 60),
    responseId: String(summary.responseId || "").slice(0, 100),
    shape: String(summary.shape || "").slice(0, 40),
    bodyLength: Number.isFinite(Number(summary.bodyLength)) && summary.bodyLength !== undefined && summary.bodyLength !== null ? Number(summary.bodyLength) : null,
    htmlTitle: mask(summary.htmlTitle).slice(0, 120),
    excerpt: mask(summary.rawHead).slice(0, 100),
    hasRedirect: summary.hasRedirect === true,
    hasReference: summary.hasReference === true,
  };
}

// Lecture tolérante d'une réponse KomiPay. Le serveur peut précéder le JSON d'une
// marque d'ordre d'octets, d'un avertissement PHP ou d'espaces, ou placer
// dataTransaction sous forme de texte JSON : dans ces cas l'ancienne lecture
// stricte donnait une réponse « vide » et la référence comme le lien OTP étaient perdus.
function expandJsonStrings(value, depth = 0) {
  if (depth > 4 || value === null || typeof value !== "object") return value;
  for (const key of Object.keys(value)) {
    const item = value[key];
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed.length > 1 && trimmed.length < 20000 && /^[{[]/.test(trimmed) && /[}\]]$/.test(trimmed)) {
        try { const parsed = JSON.parse(trimmed); if (parsed && typeof parsed === "object") value[key] = expandJsonStrings(parsed, depth + 1); } catch { /* texte ordinaire */ }
      }
    } else if (item && typeof item === "object") expandJsonStrings(item, depth + 1);
  }
  return value;
}
export function parseProviderBody(raw) {
  const body = String(raw ?? "").replace(/^\uFEFF+/, "").trim();
  if (!body) return { data: {}, recovered: false, empty: true };
  const accept = (value, recovered) => {
    let v = value;
    // JSON encodé deux fois : "{\"code\":200,...}"
    for (let i = 0; i < 2 && typeof v === "string"; i++) { try { v = JSON.parse(v); recovered = true; } catch { return null; } }
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    return { data: expandJsonStrings(v), recovered, empty: false };
  };
  try { const direct = accept(JSON.parse(body), false); if (direct) return direct; } catch { /* JSON précédé ou suivi de texte */ }
  const end = body.lastIndexOf("}");
  let start = body.indexOf("{");
  for (let tries = 0; start !== -1 && start < end && tries < 25; tries++) {
    try { const found = accept(JSON.parse(body.slice(start, end + 1)), true); if (found && Object.keys(found.data).length) return found; } catch { /* essai suivant */ }
    start = body.indexOf("{", start + 1);
  }
  return { data: {}, recovered: false, empty: false };
}
export async function readProviderJson(response) {
  const raw = await response.text().catch(() => "");
  return parseProviderBody(raw).data;
}
