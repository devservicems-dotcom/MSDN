// Code membre à 6 chiffres (identifiant public court, unique).
// Attribution serveur seulement : jamais choisi par le navigateur.

export const CODE_RE = /^\d{6}$/;

export function isMemberCode(v) {
  return CODE_RE.test(String(v || ""));
}

// rng : fonction renvoyant un nombre dans [0, 1). Injectable pour les tests.
export function randomCode(rng = Math.random) {
  const n = 100000 + Math.floor(rng() * 900000);
  return String(Math.min(999999, Math.max(100000, n)));
}

// Pseudonyme affiché au filleul : prénom + initiale du nom (aucune donnée privée).
export function pseudonymFromName(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  return parts[0].slice(0, 30) + (parts[1] ? " " + parts[1].charAt(0).toUpperCase() + "." : "");
}
