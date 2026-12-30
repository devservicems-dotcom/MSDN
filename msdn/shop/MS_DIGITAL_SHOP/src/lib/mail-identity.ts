// Identité d'expéditeur MS DIGITAL NETWORK, identique à celle des Workers Membres et Fondateur.
//
// L'adresse professionnelle n'est placée dans « From » que pour les rôles listés dans MAIL_SEND_AS,
// c'est-à-dire ceux dont l'alias a été validé dans Gmail (« Envoyer des e-mails en tant que »).
// Sinon « From » reste la boîte Gmail réellement connectée ; « Reply-To » pointe toujours vers
// l'adresse professionnelle. Gmail fixe lui-même « Sender » et « Return-Path ».
const DOMAIN = "msdigitalnetwork.site";

export type MailRole = "noreply" | "officiel" | "support";

interface MailProfile {
  address: string;
  name: string;
  replyTo: string;
}

export const MAIL_ROLES: Record<MailRole, MailProfile> = {
  noreply: {
    address: `noreply@${DOMAIN}`,
    name: "MS DIGITAL NETWORK",
    replyTo: `support@${DOMAIN}`,
  },
  officiel: {
    address: `officiel@${DOMAIN}`,
    name: "MS DIGITAL NETWORK OFFICIEL",
    replyTo: `officiel@${DOMAIN}`,
  },
  support: {
    address: `support@${DOMAIN}`,
    name: "SUPPORT MS DIGITAL NETWORK",
    replyTo: `support@${DOMAIN}`,
  },
};

const ROLE_NAMES: ReadonlyArray<MailRole> = ["noreply", "officiel", "support"];

// MAIL_SEND_AS : rôles séparés par des virgules (« noreply,officiel,support »), ou « all ».
export function sendAsRoles(raw: string): Set<MailRole> {
  const listed = new Set(raw.toLowerCase().split(/[\s,;]+/u));
  if (listed.has("all")) {
    return new Set(ROLE_NAMES);
  }
  return new Set(ROLE_NAMES.filter((role) => listed.has(role)));
}

// En-têtes d'identité d'un message envoyé par la boîte Gmail `mailbox`.
export function mailHeaders(role: MailRole, mailbox: string, rawSendAs: string): Array<string> {
  const profile = MAIL_ROLES[role];
  const from = sendAsRoles(rawSendAs).has(role) || mailbox === "" ? profile.address : mailbox;
  const headers = [`From: ${profile.name} <${from}>`, `Reply-To: ${profile.replyTo}`];
  if (role === "noreply") {
    headers.push("Auto-Submitted: auto-generated");
  }
  return headers;
}
