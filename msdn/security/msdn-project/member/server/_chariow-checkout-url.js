// L’URL du checkout est produite par l’API Chariow et peut utiliser le domaine
// externe du prestataire de paiement. La conserver telle quelle, sans ouvrir HTTP.
export function safeChariowCheckoutUrl(value) {
  const raw = String(value || "");
  if (!raw || raw !== raw.trim()) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !!url.hostname && !url.username && !url.password ? raw : "";
  } catch {
    return "";
  }
}
