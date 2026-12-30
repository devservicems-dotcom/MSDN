/**
 * Reserve a real user-gesture popup before asynchronous payment initiation.
 * The checkout URL is still checked by safePaymentRedirect before navigation.
 */
export function reservePaymentWindow(): Window | null {
  if (typeof window === "undefined") return null;
  try {
    const popup = window.open("about:blank", "_blank");
    if (popup) {
      try {
        popup.document.title = "Paiement sécurisé MS CHOP";
        if (popup.document.body) popup.document.body.textContent = "Préparation du portail de paiement sécurisé…";
      } catch { /* Some browsers restrict access to the initial blank document. */ }
      try { popup.opener = null; } catch { /* Keep the main checkout independent. */ }
    }
    return popup ?? null;
  } catch {
    return null;
  }
}

export function openReservedPaymentWindow(popup: Window | null, url: string): boolean {
  if (!popup || popup.closed) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
      popup.close();
      return false;
    }
    popup.location.replace(parsed.href);
    return true;
  } catch {
    try { popup.close(); } catch { /* Ignore a closed or blocked popup. */ }
    return false;
  }
}

export function closeReservedPaymentWindow(popup: Window | null): void {
  try { if (popup && !popup.closed) popup.close(); } catch { /* Ignore a popup already closed by the user. */ }
}
