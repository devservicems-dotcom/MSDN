import { z } from "zod";

import { firebaseAdmin } from "./firebase-admin.server";
import {
  privateCloudinaryDownload,
  watermarkedCloudinaryPdfDownload,
} from "./cloudinary-download.server";
import { textOr } from "./shop-logic";
import { mailHeaders } from "./mail-identity";
import type { MailRole } from "./mail-identity";

export interface MailAttachment {
  filename: string;
  content: string;
}
export type MailResult = { ok: true; id: string } | { ok: false; error: string };

const TOKEN_PATH = "msdn/v3/private/mail/google";
const STORAGE_URL =
  "https://storage.googleapis.com/storage/v1/b/ms-digital-network.firebasestorage.app/o";
const HTML_ENTITIES = new Map([
  ["&", "&amp;"],
  ["<", "&lt;"],
  [">", "&gt;"],
  ['"', "&quot;"],
  ["'", "&#39;"],
]);

const boxSchema = z.object({ iv: z.string(), tag: z.string(), data: z.string() });
type EncryptedBox = z.infer<typeof boxSchema>;
const gmailRecordSchema = z.object({
  provider: z.string().optional(),
  email: z.string().optional(),
  refreshToken: boxSchema.optional(),
});
const tokenSchema = z.object({ access_token: z.string().min(1) });
const sentSchema = z.object({ id: z.string().min(1) });
const fileSchema = z.object({
  storagePath: z.string().optional(),
  name: z.string().optional(),
  cloudinaryPublicId: z.string().optional(),
  cloudinaryFormat: z.string().optional(),
  cloudinaryResourceType: z.string().optional(),
  cloudinaryDeliveryType: z.string().optional(),
});

function b64(s: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(s), (c) => c.codePointAt(0) ?? 0);
}

function binaryString(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x80_00) {
    binary += String.fromCodePoint(...bytes.subarray(i, i + 0x80_00));
  }
  return binary;
}

// Base64 of the UTF-8 bytes of a text, as e-mail headers and bodies expect.
function utf8Base64(s: string): string {
  return btoa(binaryString(new TextEncoder().encode(s)));
}

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

function esc(v: string): string {
  return v.replaceAll(/[&<>"']/gu, (c) => HTML_ENTITIES.get(c) ?? c);
}

function keyBytes(): Uint8Array<ArrayBuffer> {
  const raw = env("GMAIL_TOKEN_ENCRYPTION_KEY");
  if (/^[a-f0-9]{64}$/iu.test(raw)) {
    return Uint8Array.from(raw.match(/.{2}/gu) ?? [], (x) => Number.parseInt(x, 16));
  }
  const bytes = b64(
    raw.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (raw.length % 4)) % 4),
  );
  if (bytes.length !== 32) {
    throw new Error("GMAIL_TOKEN_ENCRYPTION_KEY invalide.");
  }
  return bytes;
}

async function decrypt(box: EncryptedBox): Promise<string> {
  const key = await crypto.subtle.importKey("raw", keyBytes(), { name: "AES-GCM" }, false, [
    "decrypt",
  ]);
  const cipher = new Uint8Array([...b64(box.data), ...b64(box.tag)]);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64(box.iv), tagLength: 128 },
    key,
    cipher,
  );
  return new TextDecoder().decode(plain);
}

function wrap(s: string): string {
  return s.replaceAll(/.{1,76}/gu, "$&\r\n").trim();
}

interface OutgoingMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments: Array<MailAttachment>;
  sender: string;
  role: MailRole;
}

function rawMessage(message: OutgoingMessage): string {
  const boundary = `msdn_${crypto.randomUUID().replaceAll("-", "")}`;
  const alt = `alt_${boundary}`;
  const lines = [
    ...mailHeaders(message.role, message.sender, env("MAIL_SEND_AS")),
    `To: ${message.to}`,
    `Subject: =?UTF-8?B?${utf8Base64(message.subject)}?=`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    `--${alt}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(utf8Base64(message.text)),
    `--${alt}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(utf8Base64(message.html)),
    `--${alt}--`,
  ];
  for (const file of message.attachments) {
    lines.push(
      `--${boundary}`,
      `Content-Type: application/octet-stream; name="${file.filename}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${file.filename}"`,
      "",
      wrap(file.content),
    );
  }
  lines.push(`--${boundary}--`, "");
  return utf8Base64(lines.join("\r\n"))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

interface GmailAccess {
  accessToken: string;
  sender: string;
}

async function gmailAccess(): Promise<GmailAccess> {
  const admin = await firebaseAdmin();
  const record = await admin.read(TOKEN_PATH, gmailRecordSchema);
  if (record?.provider !== "gmail" || record.refreshToken === undefined) {
    throw new Error("GMAIL_NOT_CONNECTED");
  }
  const refreshToken = await decrypt(record.refreshToken);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env("GOOGLE_OAUTH_CLIENT_ID"),
      client_secret: env("GOOGLE_OAUTH_CLIENT_SECRET"),
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
    redirect: "manual",
  });
  const body: unknown = await response.json();
  const data = tokenSchema.safeParse(body);
  if (!response.ok || !data.success) {
    throw new Error("GMAIL_TOKEN_REFRESH_FAILED");
  }
  return {
    accessToken: data.data.access_token,
    sender: textOr(record.email, "msdigitalnetworkofficiel@gmail.com"),
  };
}

const LOGO_URL = "https://msdigitalnetwork.site/icons/icon-192.png";

function money(n: number): string {
  return `${new Intl.NumberFormat("fr-FR").format(Math.round(n)).replaceAll(/\u202F|\u00A0/gu, " ")} FCFA`;
}

export interface MailBlock {
  title: string;
  preheader: string;
  intro: string;
  body?: string;
  cta?: { label: string; url: string };
  note?: string;
}
export type ShopMail = MailBlock & { subject: string };

// Gabarit e-mail MS Digital Shop : même charte premium que MS Digital Network (HTML inline, sans script).
export function shopLayout({
  title,
  preheader,
  intro,
  body = "",
  cta,
  note = "",
}: MailBlock): string {
  const button =
    cta === undefined
      ? ""
      : `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px auto"><tr><td bgcolor="#155eef" style="border-radius:10px"><a href="${esc(cta.url)}" style="display:inline-block;padding:14px 26px;color:#ffffff;font:bold 15px Arial,sans-serif;text-decoration:none">${esc(cta.label)}</a></td></tr></table><div style="margin:0 0 18px;padding:12px 14px;background:#f1f5fc;border:1px solid #b9d4f8;border-radius:10px;color:#0b1f44;font-size:12px;line-height:1.6;overflow-wrap:anywhere"><b>Le bouton ne fonctionne pas ?</b> Copiez ce lien :<br><a href="${esc(cta.url)}" style="color:#155eef;word-break:break-all">${esc(cta.url)}</a></div>`;
  const noteBox =
    note === ""
      ? ""
      : `<div style="margin:8px 0 18px;padding:14px 16px;background:#e8f0fe;border-left:4px solid #155eef;border-radius:8px;color:#0b1f44;font-size:13px;line-height:1.55">${esc(note)}</div>`;
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head><body style="margin:0;padding:0;background:#f1f5fc;font-family:Arial,Helvetica,sans-serif;color:#0b1f44"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5fc;padding:24px 12px"><tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 10px 35px rgba(11,31,68,.14)"><tr><td style="background:#0b1f44;padding:28px 24px;text-align:center"><img src="${LOGO_URL}" width="60" height="60" alt="MS Digital Shop" style="display:block;margin:0 auto 12px;border-radius:14px"><div style="color:#b9d4f8;font-weight:700;letter-spacing:.16em;font-size:12px">MS DIGITAL SHOP</div></td></tr><tr><td style="padding:30px 26px 10px"><h1 style="margin:0 0 12px;color:#0b1f44;font-size:24px;line-height:1.25">${esc(title)}</h1><p style="margin:0 0 18px;color:#0b1f44;font-size:15px;line-height:1.65">${esc(intro)}</p>${body}${button}${noteBox}</td></tr><tr><td style="background:#0b1f44;padding:20px 24px;text-align:center;color:#b9d4f8;font-size:12px;line-height:1.6">Message automatique de MS Digital Shop · MS DIGITAL NETWORK<br>© ${new Date().getFullYear()} MS DIGITAL NETWORK. Tous droits réservés.</td></tr></table></td></tr></table></body></html>`;
}

function row(label: string, value: string, strong = false): string {
  return `<tr><td style="padding:8px 0;color:#475569;font-size:14px">${esc(label)}</td><td style="padding:8px 0;text-align:right;font-size:14px;${strong ? "font-weight:bold;color:#155eef;font-size:16px" : "color:#0b1f44"}">${esc(value)}</td></tr>`;
}

export interface ReceiptItem {
  title: string;
  quantity: number;
  unitPrice: number;
  type?: string | undefined;
  shippingFee?: number | undefined;
}

export interface Receipt {
  reference: string;
  date: number;
  items: Array<ReceiptItem>;
  discount?: number;
  shipping?: number;
  courierFee?: number;
  total: number;
  provider: string;
}

export function receiptTable({
  reference,
  date,
  items,
  discount = 0,
  shipping = 0,
  courierFee = 0,
  total,
  provider,
}: Receipt): string {
  const lines = items
    .map(
      (i) =>
        `<tr><td style="padding:10px 0;border-bottom:1px solid #e2e8f0;font-size:14px;color:#0b1f44">${esc(i.title)}<br><span style="color:#64748b;font-size:12px">${i.quantity} × ${esc(money(i.unitPrice))}</span></td><td style="padding:10px 0;border-bottom:1px solid #e2e8f0;text-align:right;font-size:14px;color:#0b1f44;white-space:nowrap">${esc(money(i.unitPrice * i.quantity))}</td></tr>`,
    )
    .join("");
  return `<div style="margin:0 0 18px;padding:18px;border:1px solid #b9d4f8;border-radius:14px;background:#fbfdff"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:12px;letter-spacing:.12em;color:#155eef;font-weight:bold">REÇU DE PAIEMENT</td><td style="text-align:right;font-size:12px;color:#64748b">N° ${esc(reference)}</td></tr></table><p style="margin:6px 0 12px;font-size:12px;color:#64748b">${esc(new Date(date).toLocaleString("fr-FR", { timeZone: "Africa/Niamey" }))} · ${esc(provider)}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lines}${shipping > 0 ? row("Frais boutique", money(shipping)) : ""}${courierFee > 0 ? row("Tarif livreur à régler à la réception", money(courierFee)) : ""}${discount > 0 ? row("Remise", `− ${money(discount)}`) : ""}${row("Total payé", money(total), true)}</table></div>`;
}

function plainText(mail: ShopMail): string {
  const cta = mail.cta === undefined ? "" : `\n\n${mail.cta.label} : ${mail.cta.url}`;
  const note = mail.note === undefined || mail.note === "" ? "" : `\n\n${mail.note}`;
  return `MS Digital Shop — ${mail.title}\n\n${mail.intro}${cta}${note}`;
}

export async function sendShopMail(
  to: string,
  mail: ShopMail,
  files: Array<MailAttachment> = [],
): Promise<MailResult> {
  if (!/^\S+@\S+\.\S{2,}$/u.test(to) || to.length > 254 || files.length > 5) {
    return { ok: false, error: "Destinataire ou pièces jointes invalides." };
  }
  try {
    const { accessToken, sender } = await gmailAccess();
    const raw = rawMessage({
      to,
      subject: mail.subject.slice(0, 200),
      html: shopLayout(mail),
      text: plainText(mail),
      attachments: files,
      sender,
      role: "noreply",
    });
    const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ raw }),
      redirect: "manual",
    });
    const body: unknown = await response.json();
    const data = sentSchema.safeParse(body);
    if (!response.ok || !data.success) {
      return { ok: false, error: `Gmail a refusé l’envoi (${response.status}).` };
    }
    return { ok: true, id: data.data.id };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Envoi impossible";
    return { ok: false, error: reason.slice(0, 180) };
  }
}

export interface PurchaseMail {
  to: string;
  origin: string;
  files: Array<MailAttachment>;
  payment: {
    id: string;
    amount: number;
    provider: string;
    verifiedAt?: number;
    createdAt: number;
    discount?: number;
    courierFee?: number;
    items: Array<ReceiptItem>;
  };
}

export function sendShopPurchaseMail({
  to,
  origin,
  files,
  payment,
}: PurchaseMail): Promise<MailResult> {
  const link = `${origin.replace(/\/$/u, "")}/?vue=achats`;
  const digital = payment.items.filter(
    (i) => i.type !== undefined && ["ebook", "fichier", "formation"].includes(i.type),
  );
  const physical = payment.items.some((i) => i.type === "physique");
  const shipping = payment.items.reduce(
    (s, i) => s + (i.type === "physique" ? (i.shippingFee ?? 0) : 0),
    0,
  );
  const title =
    payment.items.length === 1
      ? textOr(payment.items[0]?.title, "Votre achat")
      : `${payment.items.length} produits`;
  const books =
    digital.length > 0
      ? `<div style="margin:0 0 18px;padding:16px;border-radius:12px;background:#0b1f44;color:#ffffff"><p style="margin:0 0 6px;font-weight:bold;font-size:15px">📘 Vos fichiers numériques</p><p style="margin:0;font-size:13px;line-height:1.6;color:#dbe7fb">${digital.map((d) => esc(d.title)).join("<br>")}</p><p style="margin:10px 0 0;font-size:12px;color:#b9d4f8">${files.length > 0 ? "Le fichier est joint à cet e-mail." : "Téléchargez-le depuis votre bibliothèque sécurisée."} Il reste disponible à tout moment dans « Mes achats ».</p></div>`
      : "";
  return sendShopMail(
    to,
    {
      subject: `Merci pour votre achat — ${title}`,
      title: "Merci pour votre achat",
      preheader: `Reçu ${money(payment.amount)} · ${title}`,
      intro: `Votre paiement est confirmé. Voici votre reçu officiel MS Digital Shop.${physical ? " Le vendeur prépare votre colis : vous recevrez le numéro de suivi par e-mail dès l’expédition." : ""}`,
      body:
        receiptTable({
          reference: payment.id.slice(-10).toUpperCase(),
          date: payment.verifiedAt ?? payment.createdAt,
          items: payment.items,
          discount: payment.discount ?? 0,
          shipping,
          courierFee: payment.courierFee ?? 0,
          total: payment.amount,
          provider: payment.provider === "moneyfusion" ? "MoneyFusion" : "KomiPay",
        }) + books,
      cta: { label: digital.length > 0 ? "Télécharger mes achats" : "Voir ma commande", url: link },
      note: "Votre paiement est protégé : MS Digital Shop conserve les fonds jusqu’à la bonne réception de votre commande.",
    },
    files,
  );
}

export interface ShippedMail {
  title: string;
  carrier: string;
  trackingNumber: string;
  trackingUrl?: string;
  shipping: number;
  origin: string;
}

export function shippedMail({
  title,
  carrier,
  trackingNumber,
  trackingUrl,
  shipping,
  origin,
}: ShippedMail): ShopMail {
  return {
    subject: `Votre colis est en route — ${title}`,
    title: "Votre commande est expédiée",
    preheader: `Suivi ${carrier} : ${trackingNumber}`,
    intro: `Bonne nouvelle : le vendeur a expédié « ${title} ». Suivez votre colis avec les informations ci-dessous.`,
    body: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;padding:6px 18px;border:1px solid #b9d4f8;border-radius:14px">${row("Transporteur", carrier)}${row("Numéro de suivi", trackingNumber, true)}${shipping > 0 ? row("Frais de livraison payés", money(shipping)) : ""}</table>`,
    cta:
      trackingUrl !== undefined && trackingUrl !== ""
        ? { label: "Suivre mon colis", url: trackingUrl }
        : { label: "Voir ma commande", url: `${origin.replace(/\/$/u, "")}/?vue=achats` },
    note: "À la réception, confirmez-la dans « Mes achats ». En cas de problème, ouvrez une demande avant de confirmer.",
  };
}

export interface EmailChangeMail {
  newEmail: string;
  origin: string;
  toOld: boolean;
}

export function emailChangeMail({ newEmail, origin, toOld }: EmailChangeMail): ShopMail {
  return {
    subject: toOld
      ? "Sécurité — changement d’adresse e-mail demandé"
      : "Confirmez votre nouvelle adresse e-mail",
    title: toOld ? "Changement d’adresse e-mail" : "Nouvelle adresse e-mail",
    preheader: "Sécurité de votre compte MS Digital Shop",
    intro: toOld
      ? `Une demande de changement d’adresse vers ${newEmail} a été faite sur votre compte. Le changement ne sera effectif qu’après confirmation depuis la nouvelle adresse.`
      : `Cette adresse a été choisie pour votre compte MS Digital Shop. Ouvrez le lien de confirmation reçu dans un e-mail séparé pour valider le changement.`,
    cta: { label: "Ouvrir mon compte", url: `${origin.replace(/\/$/u, "")}/?vue=compte` },
    note: toOld
      ? "Si vous n’êtes pas à l’origine de cette demande, changez immédiatement votre mot de passe."
      : "Ne partagez jamais vos liens de connexion ou codes de sécurité.",
  };
}

async function loadFile(
  productId: string,
  token: string,
  file: z.infer<typeof fileSchema>,
  buyerName: string,
  buyerEmail: string,
  paymentId: string,
): Promise<MailAttachment | null> {
  try {
    const isPdf = (file.cloudinaryFormat ?? "").toLowerCase() === "pdf" ||
      /\.pdf(?:$|[?#])/iu.test(file.name ?? "") ||
      /\.pdf(?:$|[?#])/iu.test(file.storagePath ?? "");
    const cloudinaryPublicId = file.cloudinaryPublicId ?? "";
    let response: Response;
    if (isPdf) {
      // Only deliver a PDF after Cloudinary has confirmed its authenticated image storage;
      // the signed transformation adds the buyer identity to every page.
      if (
        cloudinaryPublicId === "" ||
        file.cloudinaryResourceType !== "image" ||
        file.cloudinaryDeliveryType !== "authenticated" ||
        (file.cloudinaryFormat ?? "").toLowerCase() !== "pdf"
      ) return null;
      response = await watermarkedCloudinaryPdfDownload(
        cloudinaryPublicId,
        buyerName,
        buyerEmail,
        paymentId,
      );
    } else if (cloudinaryPublicId === "") {
      const storagePath = file.storagePath ?? "";
      if (storagePath === "") {
        return null;
      }
      response = await fetch(`${STORAGE_URL}/${encodeURIComponent(storagePath)}?alt=media`, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: "manual",
        signal: AbortSignal.timeout(30_000),
      });
    } else if (file.cloudinaryResourceType === "raw") {
      response = await privateCloudinaryDownload(
        cloudinaryPublicId,
        textOr(file.cloudinaryFormat, "pdf"),
      );
    } else {
      return null;
    }
    if (!response.ok || response.body === null) {
      return null;
    }
    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > 20 * 1024 * 1024) {
      return null;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > 20 * 1024 * 1024) {
      return null;
    }
    return {
      filename: textOr(file.name, `produit-${productId}`)
        .replaceAll(/[\\"\r\n]/gu, "_")
        .slice(0, 120),
      content: btoa(binaryString(bytes)),
    };
  } catch {
    // L’e-mail reste envoyable sans pièce jointe.
    return null;
  }
}

export async function loadPurchasedFiles(
  productIds: Array<string>,
  buyerName: string,
  buyerEmail: string,
  paymentId: string,
): Promise<Array<MailAttachment>> {
  const admin = await firebaseAdmin();
  const loaded = await Promise.all(
    productIds.slice(0, 5).map(async (productId) => {
      const file = await admin.read(`msdn/v3/shop/productFiles/${productId}`, fileSchema);
      if (file === null) {
        return null;
      }
      return loadFile(productId, admin.token, file, buyerName, buyerEmail, paymentId);
    }),
  );
  return loaded.flatMap((file) => (file === null ? [] : [file]));
}
