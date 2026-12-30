import { z } from "zod";

import { ShopError } from "./firebase-admin.server";
import { formatCardForKomiPay, normalizeCardExpiry, normalizeNigerPhone } from "./payment-logic";
import type { PaymentEvidence, PaymentRecord } from "./payment-logic";
import {
  normalizeProviderUrl,
  parseProviderBody,
  providerUrlInText,
  usableProviderReference,
} from "./provider-body";
import { textOr } from "./shop-logic";
import { safeCardAuthRedirect, safePaymentRedirect } from "./shop-payment-client";
import type { BrowserInfoInput, CardDetailsInput, PaymentProvider } from "./shop-payment-client";

// A provider answer is read field by field: a field of an unexpected type reads as absent.
const absent = z.unknown().transform((): undefined => {});
const field = z.union([z.string(), z.number(), absent]).optional();
type Field = z.infer<typeof field>;

const transactionSchema = z.object({
  reference_transaction: field,
  referenceTransaction: field,
  transaction_reference: field,
  transactionReference: field,
  ref_transaction: field,
  transaction_id: field,
  transactionId: field,
  reference: field,
  etat: field,
  state: field,
  status: field,
  transactionStatus: field,
  carte: field,
  montant_total: field,
  montant_transaction: field,
  commission_totale: field,
});
const personSchema = z.object({ orderId: field, userId: field });
const sharedFields = {
  statut: z.unknown().optional(),
  message: field,
  code: field,
  etat: field,
  state: field,
  status: field,
  transactionStatus: field,
  reference_transaction: field,
  reference: field,
  redirect_portail_auth: field,
  redirect_portail: field,
  lien_portail: field,
  url_portail: field,
  redirect_url: field,
  code_achat: field,
  url: field,
  montant_total: field,
  montant_transaction: field,
  dataTransaction: z.union([transactionSchema, absent]).optional(),
  transaction: z.unknown().optional(),
};
const dataSchema = z.object({
  ...sharedFields,
  // KomiPay and MoneyFusion may return a boolean status at this level.
  statut: z.unknown().optional(),
  tokenPay: field,
  payment_url: field,
  Montant: field,
  frais: field,
  currency: field,
  devise: field,
  numeroTransaction: field,
  personal_Info: z
    .union([z.array(z.union([personSchema, absent])), personSchema, absent])
    .optional(),
});
const payloadSchema = z.object({
  ...sharedFields,
  token: field,
  access_token: field,
  protocol3ds: field,
  lien_guichet: field,
  cvv_encrpyt: field,
  cvv_encrypt: field,
  data: z.union([dataSchema, absent]).optional(),
});
type Payload = z.infer<typeof payloadSchema>;

function text(value: Field): string {
  return value === undefined ? "" : String(value).trim();
}

function numberOr(value: Field, fallback: number): number {
  return value === undefined ? fallback : Number(value);
}

// A positive amount or counter, absent when the provider sent none.
function positive(value: Field): number | undefined {
  const n = numberOr(value, 0);
  return Number.isNaN(n) || n === 0 ? undefined : n;
}

function setting(name: string): string {
  return (process.env[name] ?? "").trim();
}

export const MONEYFUSION_MERCHANT = "MS Digital Network (MSDN)";
export function moneyFusionPayinUrl(token: string, amount: number): string {
  return `https://payin.moneyfusion.net/payment/${encodeURIComponent(token)}/${Math.round(amount)}/${encodeURIComponent(MONEYFUSION_MERCHANT).replaceAll("(", "%28").replaceAll(")", "%29")}`;
}

function moneyFusionUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      (url.port === "" || url.port === "443") &&
      ["pay.moneyfusion.net", "payin.moneyfusion.net", "www.pay.moneyfusion.net"].includes(
        url.hostname,
      )
    );
  } catch {
    return false;
  }
}

export interface MoneyFusionInitiationReply {
  token: string;
  redirectUrl: string;
  providerMessage?: string;
}

export function parseMoneyFusionInitiationReply(
  payload: Payload,
  expectedAmount: number,
): MoneyFusionInitiationReply | null {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success || parsed.data.statut !== true || !Number.isSafeInteger(expectedAmount)) {
    return null;
  }
  const parsedPayload = parsed.data;
  const token = text(parsedPayload.data?.tokenPay ?? parsedPayload.token);
  const responseUrl = text(
    parsedPayload.url ?? parsedPayload.data?.url ?? parsedPayload.data?.payment_url,
  );
  if (!/^[A-Za-z0-9_-]{6,200}$/u.test(token) || !moneyFusionUrl(responseUrl)) {
    return null;
  }
  try {
    const url = new URL(responseUrl);
    const parts = url.pathname
      .split("/")
      .filter((part) => part !== "")
      .map((part) => decodeURIComponent(part));
    if (
      parts.length !== 4 ||
      parts[0] !== "payment" ||
      parts[1] !== token ||
      Number(parts[2]) !== expectedAmount ||
      !Number.isSafeInteger(Number(parts[2])) ||
      parts[3] !== MONEYFUSION_MERCHANT
    ) {
      return null;
    }
  } catch {
    return null;
  }
  const providerMessage = text(parsedPayload.message ?? parsedPayload.data?.message).slice(0, 240);
  const result: MoneyFusionInitiationReply = {
    token,
    redirectUrl: moneyFusionPayinUrl(token, expectedAmount),
  };
  if (providerMessage !== "") {
    result.providerMessage = providerMessage;
  }
  return result;
}

export function parseMoneyFusionStatusReply(
  payload: Payload,
  payment: PaymentRecord,
): PaymentEvidence | null {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success || parsed.data.statut !== true || parsed.data.data === undefined) {
    return null;
  }
  const { data } = parsed.data;
  const info = data.personal_Info;
  const personal = Array.isArray(info) ? info[0] : info;
  const token = text(data.tokenPay);
  const orderId = text(personal?.orderId);
  const uid = text(personal?.userId);
  const amount = numberOr(data.Montant, Number.NaN);
  const fees = numberOr(data.frais, 0);
  if (
    token === "" ||
    token !== payment.providerToken ||
    orderId !== payment.id ||
    uid !== payment.uid ||
    !Number.isSafeInteger(amount) ||
    !Number.isSafeInteger(fees) ||
    amount < 0 ||
    fees < 0
  ) {
    return null;
  }
  return {
    status: String(data.statut ?? "").trim(),
    amount: amount + fees,
    currency: textOr(text(data.currency ?? data.devise), "XOF").toUpperCase(),
    token,
    orderId,
    uid,
    transaction: textOr(text(data.numeroTransaction), token),
  };
}

export function availableProviders(): Array<PaymentProvider> {
  const result: Array<PaymentProvider> = [];
  if (moneyFusionUrl(process.env["MONEYFUSION_API_URL"] ?? "")) {
    result.push("moneyfusion");
  }
  if (
    (process.env["KOMIPAY_API_KEY"] ?? "") !== "" &&
    (process.env["KOMIPAY_LOGIN"] ?? "") !== "" &&
    (process.env["KOMIPAY_PASSWORD"] ?? "") !== ""
  ) {
    result.push("komipay");
  }
  return result;
}

export function komipayCardEnabled(): boolean {
  return availableProviders().includes("komipay") && (process.env["KOMIPAY_KEYPASS"] ?? "") !== "";
}

// A provider answer without readable JSON carries no field: the status code decides.
async function readPayload(response: Response): Promise<Payload> {
  try {
    const body = parseProviderBody(await response.text());
    const parsed = payloadSchema.safeParse(body ?? {});
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

async function jsonFetch(
  url: string,
  options: RequestInit = {},
  timeoutMs = 15_000,
): Promise<Payload> {
  const response = await fetch(url, {
    ...options,
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (response.status >= 300 && response.status < 400) {
    throw new ShopError("Le service de paiement a répondu de façon inattendue. Ne payez pas une seconde fois.", 502);
  }
  const payload = await readPayload(response);
  if (!response.ok) {
    throw new ShopError(
      textOr(
        text(payload.message).slice(0, 180),
        `Le fournisseur de paiement est indisponible (${response.status}). Ne payez pas une seconde fois.`,
      ),
      502,
    );
  }
  return payload;
}

interface KomiUrls {
  base: string;
  tokenUrl: string;
}

function komiUrls(): KomiUrls {
  const sandbox =
    process.env["KOMIPAY_ALLOW_SANDBOX"] === "true" &&
    (process.env["KOMIPAY_ENV"] ?? "live").trim().toLowerCase() === "sandbox";
  if (sandbox) {
    return {
      base:
        process.env["KOMIPAY_SANDBOX_BASE_URL"] ??
        "http://sandbox.komipay.com:8181/APIs/mobile_money.php/customers-api-kp/v1",
      tokenUrl:
        process.env["KOMIPAY_SANDBOX_TOKEN_URL"] ??
        "http://sandbox.komipay.com:8181/APIs/mobile_money.php/generateToken",
    };
  }
  return {
    base:
      process.env["KOMIPAY_LIVE_BASE_URL"] ??
      "https://www.komipay.com/APIs/mobile_money.php/customers-api-kp/v1",
    tokenUrl:
      process.env["KOMIPAY_LIVE_TOKEN_URL"] ??
      "https://www.komipay.com/APIs/mobile_money.php/generateToken",
  };
}

async function komiToken(): Promise<string> {
  const { tokenUrl } = komiUrls();
  const d = await jsonFetch(
    tokenUrl,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        login: process.env["KOMIPAY_LOGIN"],
        password: process.env["KOMIPAY_PASSWORD"],
        api_key: process.env["KOMIPAY_API_KEY"],
      }),
    },
    8000,
  );
  const token = text(d.token ?? d.access_token);
  if (token === "" || (d.statut !== undefined && d.statut !== true)) {
    throw new ShopError("KomiPay n’a pas autorisé la session de paiement.", 502);
  }
  return token;
}

function komiTransaction(d: Payload): z.infer<typeof transactionSchema> {
  return d.dataTransaction ?? d.data?.dataTransaction ?? {};
}

function extractKomiReference(d: Payload): string {
  const tx = komiTransaction(d);
  const candidates = [
    tx.reference_transaction,
    tx.referenceTransaction,
    tx.transaction_reference,
    tx.transactionReference,
    tx.ref_transaction,
    tx.transaction_id,
    tx.transactionId,
    d.reference_transaction,
    d.data?.reference_transaction,
    d.data?.dataTransaction?.reference_transaction,
    tx.reference,
    d.reference,
    d.data?.reference,
    d.data?.dataTransaction?.reference,
  ];
  const direct = candidates.map((candidate) => text(candidate)).find((value) => value !== "");
  if (direct) return direct;
  for (const value of [d.transaction, d.data?.transaction]) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
    const record = value as Record<string, unknown>;
    for (const key of ["reference_transaction", "referenceTransaction", "transaction_reference", "transactionReference", "reference", "ref"]) {
      const candidate = text(record[key] as Field);
      if (candidate && usableProviderReference(candidate)) return candidate;
    }
  }
  return "";
}

function komiTransactionStatus(d: Payload): string {
  const tx = komiTransaction(d);
  const candidates = [
    d.data?.transactionStatus,
    d.transactionStatus,
    d.data?.etat,
    d.etat,
    d.data?.state,
    d.state,
    d.data?.status,
    d.status,
    d.data?.dataTransaction?.transactionStatus,
    d.data?.dataTransaction?.etat,
    d.data?.dataTransaction?.state,
    d.data?.dataTransaction?.status,
    tx.transactionStatus,
    tx.etat,
    tx.state,
    tx.status,
  ];
  return candidates.map((candidate) => text(candidate)).find((value) => value !== "")?.toUpperCase() ?? "";
}

function komiStatusLookupMiss(d: Payload): boolean {
  const state = komiTransactionStatus(d);
  if (!state) return true;
  return /^(NOT[_\s-]?FOUND|UNKNOWN[_\s-]?(REFERENCE|TRANSACTION)|REFERENCE[_\s-]?(UNKNOWN|NOT[_\s-]?FOUND)|TRANSACTION[_\s-]?(UNKNOWN|NOT[_\s-]?FOUND))$/u.test(state);
}

function komiRefused(d: Payload): boolean {
  return d.statut === false || d.data?.statut === false || numberOr(d.code, 200) >= 400 || numberOr(d.data?.code, 0) >= 400;
}

function screenSize(value: number | undefined, fallback: number): number {
  const size = value === undefined || Number.isNaN(value) || value === 0 ? fallback : value;
  return Math.max(1, Math.min(10_000, size));
}

function challengeWindow(width: number, height: number): string {
  if (width <= 250 && height <= 400) {
    return "01";
  }
  if (width <= 390 && height <= 400) {
    return "02";
  }
  if (width <= 500 && height <= 600) {
    return "03";
  }
  if (width <= 600 && height <= 400) {
    return "04";
  }
  return "05";
}

interface KomiBrowserInfo {
  javaEnabled: boolean;
  javascriptEnabled: boolean;
  JavascriptEnabled: boolean;
  screenHeight: string;
  screenWidth: string;
  TZ: number;
  challengeWindowSize: string;
}

function buildBrowserInfo(input?: BrowserInfoInput): KomiBrowserInfo {
  const width = screenSize(input?.screenWidth, 390);
  const height = screenSize(input?.screenHeight, 844);
  const tz = input?.TZ ?? Number.NaN;
  return {
    javaEnabled: input?.javaEnabled === true,
    javascriptEnabled: true,
    // KomiPay's own helper spells this field with a capital J; its request example does not.
    JavascriptEnabled: true,
    screenHeight: String(Math.round(height)),
    screenWidth: String(Math.round(width)),
    TZ: Number.isFinite(tz) ? Math.max(-12, Math.min(14, Math.round(tz))) : 1,
    challengeWindowSize: challengeWindow(width, height),
  };
}

export interface InitiationResult {
  redirectUrl?: string;
  redirectPortalAuth?: string;
  providerToken?: string;
  providerReference?: string;
  providerState?: string;
  providerMessage?: string;
  protocol3ds?: number;
  cardBrand?: string;
  codeAchat?: string;
  montantTotal?: number;
  montantTransaction?: number;
  commissionTotale?: number;
  immediateSuccess?: boolean;
}

async function initiateMoneyFusion(
  payment: PaymentRecord,
  origin: string,
  signature: string,
  returnUrl: string,
): Promise<InitiationResult> {
  const apiUrl = process.env["MONEYFUSION_API_URL"] ?? "";
  if (!moneyFusionUrl(apiUrl)) {
    throw new ShopError("MoneyFusion n’est pas configuré.", 503);
  }
  const d = await jsonFetch(apiUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      totalPrice: payment.amount,
      article: [{ "MS Digital Shop": payment.amount }],
      personal_Info: [{ userId: payment.uid, orderId: payment.id }],
      numeroSend: payment.phone,
      nomclient: MONEYFUSION_MERCHANT,
      return_url: returnUrl,
      webhook_url: `${origin}/shop/api/public/shop-webhook?uid=${encodeURIComponent(payment.uid)}&payment=${encodeURIComponent(payment.id)}&signature=${signature}`,
    }),
  });
  const reply = parseMoneyFusionInitiationReply(d, payment.amount);
  if (reply === null || !safePaymentRedirect(reply.redirectUrl)) {
    throw new ShopError("MoneyFusion n’a pas fourni de lien de paiement vérifiable.", 502);
  }
  // Lien court et standard : https://payin.moneyfusion.net/payment/<token>/<montant>/<marchand>
  const result: InitiationResult = {
    redirectUrl: reply.redirectUrl,
    providerToken: reply.token,
  };
  if (reply.providerMessage !== undefined) {
    result.providerMessage = reply.providerMessage;
  }
  return result;
}

interface KomiSession {
  base: string;
  apiKey: string;
  token: string;
}

async function initiateCard(
  payment: PaymentRecord,
  session: KomiSession,
  card?: CardDetailsInput,
  browserInfo?: BrowserInfoInput,
): Promise<InitiationResult> {
  const { base, apiKey, token } = session;
  const keypass = setting("KOMIPAY_KEYPASS");
  if (keypass === "") {
    throw new ShopError(
      "Le paiement par carte bancaire nécessite KOMIPAY_KEYPASS côté serveur.",
      503,
    );
  }
  const cardNumber = formatCardForKomiPay(card?.number ?? "");
  const expiry = normalizeCardExpiry(card?.expiry ?? "");
  const cvv = (card?.cvv ?? "").trim();
  if (cardNumber === "") {
    throw new ShopError("Numéro de carte bancaire invalide.", 400);
  }
  if (expiry === "") {
    throw new ShopError("Date d’expiration invalide ou dépassée (MM/AA).", 400);
  }
  if (!/^\d{3,4}$/u.test(cvv)) {
    throw new ShopError("CVV invalide (3 ou 4 chiffres).", 400);
  }
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}`, keypass };

  const enc = await jsonFetch(
    `${base}/crypt-cvv`,
    { method: "POST", headers, body: JSON.stringify({ api_key: apiKey, cvv_number: cvv }) },
    20_000,
  );
  const encryptedCvv = text(enc.cvv_encrpyt ?? enc.cvv_encrypt);
  if (enc.statut !== true || encryptedCvv === "") {
    throw new ShopError(
      textOr(text(enc.message), "Impossible de chiffrer le CVV auprès de KomiPay."),
      502,
    );
  }

  const d = await jsonFetch(
    `${base}/b2c_standard`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        mobile_money: "bank_card",
        api_key: apiKey,
        nom_prenom_payeur: textOr(
          payment.payerName,
          textOr(payment.email.split("@")[0], "Membre MSDN"),
        ),
        numero_carte_bancaire: cardNumber,
        date_expiration: expiry,
        cvv_number: encryptedCvv,
        montant_a_payer: String(payment.amount),
        reference_externe: payment.id,
        ...buildBrowserInfo(browserInfo),
      }),
    },
    // La banque peut mettre du temps à préparer la page OTP : couper à 15 s perdait la référence
    // et le lien alors que le paiement était déjà lancé chez KomiPay.
    60_000,
  );
  if (komiRefused(d)) {
    throw new ShopError(
      textOr(text(d.message), "KomiPay a refusé la transaction carte bancaire."),
      400,
    );
  }
  const tx = komiTransaction(d);
  const redirectField = [
    d.redirect_portail_auth,
    d.data?.redirect_portail_auth,
    d.redirect_portail,
    d.lien_portail,
    d.url_portail,
    d.redirect_url,
    d.data?.redirect_portail,
    d.data?.lien_portail,
    d.data?.url_portail,
    d.data?.redirect_url,
  ]
    .map((candidate) => normalizeProviderUrl(text(candidate)))
    .find((candidate) => candidate !== "");
  const redirect = redirectField ?? providerUrlInText(text(d.message));
  const providerState = text(d.etat ?? tx.etat).toUpperCase();
  const cardBrand = text(tx.carte).toUpperCase();
  const protocol3ds = positive(d.protocol3ds);
  const montantTotal = positive(tx.montant_total);
  const montantTransaction = positive(tx.montant_transaction);
  const commissionTotale = positive(tx.commission_totale);
  const providerMessage = text(d.message).slice(0, 240);

  // Sans référence, sans page OTP et sans état, rien ne permet de suivre ce paiement :
  // l'afficher comme « en attente » laisserait l'acheteur devant un écran vide.
  if (extractKomiReference(d) === "" && redirect === "" && providerState === "") {
    throw new ShopError(
      "KomiPay n’a renvoyé ni référence ni page de code OTP. Aucun paiement n’est confirmé ; ne payez pas une seconde fois tout de suite : vérifiez d’abord Mes achats ou votre relevé bancaire.",
      502,
    );
  }

  const result: InitiationResult = {};
  const cardReference = extractKomiReference(d);
  if (cardReference !== "") {
    result.providerReference = cardReference;
  }
  // La page du code OTP peut être celle de la banque (hors komipay.com) : elle ne doit pas être écartée.
  if (redirect !== "" && safeCardAuthRedirect(redirect)) {
    result.redirectPortalAuth = redirect;
    if (safePaymentRedirect(redirect)) {
      result.redirectUrl = redirect;
    }
  }
  if (providerState !== "") {
    result.providerState = providerState;
  }
  if (providerMessage !== "") {
    result.providerMessage = providerMessage;
  }
  if (protocol3ds !== undefined) {
    result.protocol3ds = protocol3ds;
  }
  if (cardBrand !== "") {
    result.cardBrand = cardBrand;
  }
  if (montantTotal !== undefined) {
    result.montantTotal = montantTotal;
  }
  if (montantTransaction !== undefined) {
    result.montantTransaction = montantTransaction;
  }
  if (commissionTotale !== undefined) {
    result.commissionTotale = commissionTotale;
  }
  if (["SUCCESS", "SUCCES", "PAID", "COMPLETED"].includes(providerState)) {
    result.immediateSuccess = true;
  }
  return result;
}

async function initiateMobileMoney(
  payment: PaymentRecord,
  session: KomiSession,
  method: "nita_transfert" | "amana_transfert",
): Promise<InitiationResult> {
  const nigerPhone = normalizeNigerPhone(payment.phone);
  if (!/^\+227\d{8}$/u.test(nigerPhone)) {
    throw new ShopError("Numéro nigérien invalide pour MyNITA / AmanaTa (+227XXXXXXXX).", 400);
  }
  const d = await jsonFetch(
    `${session.base}/b2c_standard`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
      body: JSON.stringify({
        mobile_money: method,
        api_key: session.apiKey,
        montant_a_payer: String(payment.amount),
        numero_telephone_payeur: nigerPhone,
        pays_payeur: "NIGER",
        reference_externe: payment.id,
      }),
    },
    15_000,
  );
  if (komiRefused(d)) {
    throw new ShopError(
      textOr(text(d.message), "KomiPay a refusé l’initiation Mobile Money."),
      400,
    );
  }
  const codeAchat = text(d.code_achat ?? d.data?.code_achat).slice(0, 100);
  const providerMessage = text(d.message).slice(0, 240);
  const result: InitiationResult = {
    providerState: textOr(text(d.etat).toUpperCase(), "ATTENTE"),
  };
  const mobileReference = extractKomiReference(d);
  if (mobileReference !== "") {
    result.providerReference = mobileReference;
  }
  if (codeAchat !== "") {
    result.codeAchat = codeAchat;
  }
  if (providerMessage !== "") {
    result.providerMessage = providerMessage;
  }
  return result;
}

export async function initiateProvider(
  payment: PaymentRecord,
  origin: string,
  signature: string,
  card?: CardDetailsInput,
  browserInfo?: BrowserInfoInput,
): Promise<InitiationResult> {
  // The shop lives under /shop/: the site root belongs to the Members application.
  const returnUrl = `${origin}/shop/?payment=${encodeURIComponent(payment.id)}`;
  if (payment.provider === "moneyfusion") {
    return initiateMoneyFusion(payment, origin, signature, returnUrl);
  }

  const { base } = komiUrls();
  const session: KomiSession = {
    base,
    apiKey: setting("KOMIPAY_API_KEY"),
    token: await komiToken(),
  };
  const method = payment.komipayMethod ?? "gateway";
  if (method === "bank_card") {
    return initiateCard(payment, session, card, browserInfo);
  }
  if (method === "nita_transfert" || method === "amana_transfert") {
    return initiateMobileMoney(payment, session, method);
  }

  const d = await jsonFetch(`${base}/generate-payment-gateway`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
    body: JSON.stringify({
      api_key: session.apiKey,
      montant_a_payer: String(payment.amount),
      url_retour: returnUrl.replace(/^https:\/\//u, ""),
      reference_externe: payment.id,
    }),
  });
  const redirectUrl = text(d.lien_guichet);
  if (d.statut === false || !safePaymentRedirect(redirectUrl)) {
    throw new ShopError("KomiPay n’a pas fourni de lien officiel.", 502);
  }
  const gatewayReference = extractKomiReference(d);
  return gatewayReference === ""
    ? { redirectUrl }
    : { redirectUrl, providerReference: gatewayReference };
}

async function verifyMoneyFusion(payment: PaymentRecord): Promise<PaymentEvidence | null> {
  const providerToken = payment.providerToken ?? "";
  if (!/^[A-Za-z0-9_-]{6,200}$/u.test(providerToken)) {
    return null;
  }
  const d = await jsonFetch(
    `https://pay.moneyfusion.net/paiementNotif/${encodeURIComponent(providerToken)}`,
    { headers: { Accept: "application/json" } },
  );
  return parseMoneyFusionStatusReply(d, payment);
}

export async function verifyProvider(payment: PaymentRecord): Promise<PaymentEvidence | null> {
  if (payment.provider === "moneyfusion") {
    return verifyMoneyFusion(payment);
  }

  // KomiPay accepte reference_transaction ou la référence externe MSDN.
  // Si la première forme ne retrouve pas la transaction, on essaie la seconde.
  const rawProviderRef = payment.providerReference ?? "";
  const hasProviderRef =
    rawProviderRef !== "" && rawProviderRef !== payment.id && usableProviderReference(rawProviderRef);
  if (!usableProviderReference(payment.id)) return null;
  const attempts: Array<Record<string, string>> = hasProviderRef
    ? [{ reference_transaction: rawProviderRef }, { reference_externe: payment.id }]
    : [{ reference_externe: payment.id }, { reference_transaction: payment.id }];
  const { base } = komiUrls();
  let token: string;
  try {
    token = await komiToken();
  } catch {
    return null;
  }

  let d: Payload = {};
  let httpOk = false;
  let matchedReference = payment.id;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    for (const attempt of attempts) {
      matchedReference = attempt.reference_transaction ?? attempt.reference_externe ?? payment.id;
      const response = await fetch(`${base}/check-transaction-status`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ apikey: process.env["KOMIPAY_API_KEY"], ...attempt }),
        redirect: "manual",
        signal: controller.signal,
      });
      if (response.status >= 300 && response.status < 400) return null;
      d = await readPayload(response);
      httpOk = response.ok;
      if (!komiStatusLookupMiss(d)) break;
    }
  } catch {
    // Une coupure/temporisation n'est ni un paiement confirmé ni un refus.
    return null;
  } finally {
    clearTimeout(timeout);
  }

  const rawState = komiTransactionStatus(d);
  const codePresent = d.code !== undefined && d.code !== null && text(d.code) !== "";
  const codeOk = !codePresent || numberOr(d.code, 0) === 200;
  const confirmedReply = httpOk && d.statut === true && codeOk;
  const isSuccess = ["SUCCESS", "SUCCES", "PAID", "COMPLETED"].includes(rawState);
  const isFailure = ["FAILED", "FAILURE", "ECHEC", "CANCELLED", "CANCELED", "REJECTED"].includes(rawState);
  const status = isFailure ? rawState : isSuccess && confirmedReply ? rawState : "pending";
  const tx = komiTransaction(d);
  const totalAmount = positive(tx.montant_total ?? d.data?.montant_total ?? d.montant_total);
  const netAmount = positive(tx.montant_transaction ?? d.data?.montant_transaction ?? d.montant_transaction);
  const returnedRef = extractKomiReference(d) || matchedReference;
  const evidence: PaymentEvidence = {
    status,
    // L'état transactionnel et la référence doivent être explicites. Le montant attendu
    // provient de la commande enregistrée si le point de statut ne le répète pas.
    amount: totalAmount ?? payment.amount,
    currency: textOr(text(d.data?.currency ?? d.data?.devise), "XOF").toUpperCase(),
    token: returnedRef,
    transaction: returnedRef,
  };
  if (netAmount !== undefined) {
    evidence.netAmount = netAmount;
  }
  return evidence;
}
