// Identité d'expéditeur MS DIGITAL NETWORK, commune à tous les e-mails.
//
// Trois rôles : noreply (notifications automatiques), officiel (communications officielles), support (assistance).
// L'adresse professionnelle n'est placée dans « From » que pour les rôles listés dans MAIL_SEND_AS,
// c'est-à-dire ceux dont l'alias a été validé dans Gmail → Paramètres → Comptes → « Envoyer des e-mails en tant que ».
// Sans cette validation, « From » reste la boîte Gmail réellement connectée (aucune identité falsifiée) ;
// « Reply-To » pointe dans tous les cas vers l'adresse professionnelle, reçue par Cloudflare Email Routing.
// « Return-Path » et « Sender » ne sont pas écrits : Gmail les fixe lui-même et ignore toute valeur fournie.
const DOMAIN = "msdigitalnetwork.site";
export const MAIL_ROLES = Object.freeze({
  noreply: { address: `noreply@${DOMAIN}`, name: "MS DIGITAL NETWORK", replyTo: `support@${DOMAIN}` },
  officiel: { address: `officiel@${DOMAIN}`, name: "MS DIGITAL NETWORK OFFICIEL", replyTo: `officiel@${DOMAIN}` },
  support: { address: `support@${DOMAIN}`, name: "SUPPORT MS DIGITAL NETWORK", replyTo: `support@${DOMAIN}` },
});
export const SUPPORT_EMAIL = MAIL_ROLES.support.address;

// MAIL_SEND_AS : rôles séparés par des virgules (« noreply,officiel,support »), ou « all ».
export function sendAsRoles(raw = process.env.MAIL_SEND_AS) {
  const list = String(raw ?? "").toLowerCase().split(/[\s,;]+/).filter(Boolean);
  if (list.includes("all")) return new Set(Object.keys(MAIL_ROLES));
  return new Set(list.filter((role) => Object.hasOwn(MAIL_ROLES, role)));
}

export function mailIdentity(role, mailbox, rawSendAs = process.env.MAIL_SEND_AS) {
  const key = Object.hasOwn(MAIL_ROLES, String(role)) ? String(role) : "noreply";
  const profile = MAIL_ROLES[key];
  const box = String(mailbox || "").trim();
  const alias = sendAsRoles(rawSendAs).has(key) || !box;
  return { role: key, name: profile.name, from: alias ? profile.address : box, replyTo: profile.replyTo, alias };
}

// En-têtes d'identité d'un message. `unsubscribe: true` ajoute la désinscription des communications promotionnelles.
export function mailHeaders({ role, mailbox, unsubscribe = false, rawSendAs } = {}) {
  const id = mailIdentity(role, mailbox, rawSendAs === undefined ? process.env.MAIL_SEND_AS : rawSendAs);
  const headers = [`From: ${id.name} <${id.from}>`, `Reply-To: ${id.replyTo}`];
  if (id.role === "noreply") headers.push("Auto-Submitted: auto-generated");
  if (unsubscribe) headers.push(`List-Unsubscribe: <mailto:${SUPPORT_EMAIL}?subject=Desinscription>`);
  return headers;
}
