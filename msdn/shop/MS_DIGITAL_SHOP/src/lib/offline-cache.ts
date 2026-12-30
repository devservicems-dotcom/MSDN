// Dernière copie connue du catalogue public, pour consulter les produits hors connexion.
export function readOffline<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(`mschop-offline-v1:${key}`);
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

export function writeOffline(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(`mschop-offline-v1:${key}`, JSON.stringify(value));
  } catch {
    // Stockage plein ou bloqué : la boutique continue sans copie hors connexion.
  }
}
