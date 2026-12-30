// Notifications de la boutique : compteur de non-lues et détection des nouvelles arrivées.
export interface NoticeLike {
  id: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: number;
}

export function unreadCount(notices: ReadonlyArray<NoticeLike>): number {
  return notices.filter((n) => !n.read).length;
}

// Nouvelles notifications non lues depuis le dernier affichage.
// `seen` vaut null au premier chargement : rien n'est annoncé, pour ne pas rejouer l'historique.
export function freshNotices(
  seen: ReadonlySet<string> | null,
  notices: ReadonlyArray<NoticeLike>,
): Array<NoticeLike> {
  if (seen === null) {
    return [];
  }
  return notices.filter((n) => !n.read && !seen.has(n.id));
}

export interface NoticePush {
  title: string;
  body: string;
  url: string;
  tag: string;
}

// Contenu de l'alerte du téléphone pour une notification de la boutique :
// titre et texte tels qu'ils sont enregistrés, raccourcis aux limites d'affichage d'Android,
// et un lien qui ouvre la page Notifications de la boutique.
export function noticePushPayload(title: string, message: string, url = "/shop/?vue=notifications"): NoticePush {
  const cleanTitle = title.replace(/\s+/gu, " ").trim().slice(0, 120);
  const cleanBody = message.replace(/\s+/gu, " ").trim().slice(0, 240);
  let hash = 0;
  for (const ch of `${cleanTitle}|${cleanBody}`) {
    hash = (Math.imul(31, hash) + (ch.codePointAt(0) ?? 0)) | 0;
  }
  return {
    title: cleanTitle === "" ? "MS Digital Shop" : cleanTitle,
    body: cleanBody,
    url: url.startsWith("/shop/") && !url.startsWith("//") ? url : "/shop/?vue=notifications",
    tag: `n${(hash >>> 0).toString(36)}`,
  };
}
