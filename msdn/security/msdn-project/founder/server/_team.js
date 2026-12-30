// Équipe fondatrice (cahier §4) : validation pure des cofondateurs et de leurs permissions.
// Le fondateur principal gère les accès ; chaque cofondateur ne reçoit que les permissions cochées.

export const FOUNDER_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";

// Permissions précises. Gérer les rôles et les retraits restent réservés au fondateur principal,
// sauf « withdrawals » qui peut être délégué à un cofondateur de confiance.
export const PERMISSIONS = Object.freeze({
  content: "Contenus : formations, tutoriels, e-books, annonces",
  marketing: "Marketing : campagnes, projets et affiches",
  members: "Membres : consultation et vérification des travaux",
  missions: "Missions et preuves",
  marketplace: "Marketplace",
  lives: "Lives : modération et signalements",
  withdrawals: "Retraits : approbation et versement",
  activations: "Activations de Pass pour le compte de membres",
  stats: "Statistiques",
  finance: "Finance : commissions, barème, promotions et retraits",
});

// Modèles de rôles : un rôle = un ensemble de permissions. Vous pouvez aussi en créer sur mesure.
export const ROLE_PRESETS = Object.freeze({
  finance: { label: "Finance", permissions: ["finance", "withdrawals", "stats"] },
  marketing: { label: "Marketing", permissions: ["marketing", "content"] },
  moderation: { label: "Modération", permissions: ["lives", "members"] },
  contenu: { label: "Contenu", permissions: ["content", "marketplace"] },
  support: { label: "Support", permissions: ["members", "missions"] },
});

export function presetPermissions(role) {
  return ROLE_PRESETS[role] ? [...ROLE_PRESETS[role].permissions] : [];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validatePassword(pw) {
  const p = String(pw || "");
  if (p.length < 10 || p.length > 128) return { code: "PASSWORD", message: "Mot de passe : entre 10 et 128 caractères." };
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return { code: "PASSWORD", message: "Mot de passe : au moins une lettre et un chiffre." };
  return null;
}

export function validateCofounder({ name, email, permissions, password, founderUid, existingUids = [] }) {
  const errors = [];
  if (password !== undefined && password !== "" && validatePassword(password)) errors.push(validatePassword(password));
  const n = String(name || "").trim();
  if (n.length < 3 || n.length > 80) errors.push({ code: "NAME", message: "Nom : entre 3 et 80 caractères." });
  const e = String(email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(e) || e.length > 120) errors.push({ code: "EMAIL", message: "Adresse e-mail invalide." });
  const perms = Array.isArray(permissions) ? [...new Set(permissions)] : [];
  if (!perms.length) errors.push({ code: "PERMISSIONS", message: "Coche au moins une permission." });
  const unknown = perms.filter((p) => !Object.prototype.hasOwnProperty.call(PERMISSIONS, p));
  if (unknown.length) errors.push({ code: "PERMISSION_UNKNOWN", message: "Permission inconnue : " + unknown.join(", ") + "." });
  if (founderUid && existingUids.includes(founderUid)) errors.push({ code: "FOUNDER", message: "Le fondateur principal ne peut pas être ajouté comme cofondateur." });
  return errors.length ? { ok: false, errors } : { ok: true, name: n, email: e, permissions: perms.filter((p) => PERMISSIONS[p]) };
}

// Stockage : { "content": true, "lives": true } — lisible directement par les règles de sécurité.
export function permissionsMap(list) {
  const out = {};
  for (const p of Array.isArray(list) ? list : []) if (PERMISSIONS[p]) out[p] = true;
  return out;
}
export function permissionsList(map) {
  if (Array.isArray(map)) return [...new Set(map.filter((key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(PERMISSIONS, key)))].sort();
  return Object.keys(map && typeof map === "object" ? map : {}).filter((k) => map[k] === true && PERMISSIONS[k]).sort();
}
