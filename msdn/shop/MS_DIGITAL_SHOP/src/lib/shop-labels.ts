// Plain French labels for values stored in the database, shared by buyer, seller and admin screens.

const PROVIDERS = new Map([
  ["moneyfusion", "Mobile Money"],
  ["komipay", "MyNITA / AmanaTa"],
]);

const PAYMENT_STATUS = new Map([
  ["paid", "Confirmé"],
  ["failed", "Échoué"],
  ["pending", "En attente"],
  ["initiation_unknown", "À vérifier"],
]);

const PURPOSES = new Map([
  ["verified_badge", "Badge vérifié · un an"],
  ["shop_creation", "Création de boutique"],
  ["cart", "Paiement de commande"],
]);

export function providerLabel(provider: string | undefined): string {
  if (provider === undefined || provider === "") {
    return "Paiement";
  }
  return PROVIDERS.get(provider.toLowerCase()) ?? provider;
}

export function paymentStatusLabel(status: string): string {
  return PAYMENT_STATUS.get(status) ?? "En attente";
}

export function purposeLabel(purpose: string | undefined): string {
  return PURPOSES.get(purpose ?? "") ?? "Paiement de commande";
}

// An order id is "<payment id>-<seller id>": the seller part is the same for every order of a shop,
// so the short number shown to people comes from the payment part.
export function orderNumber(orderId: string): string {
  const cut = orderId.lastIndexOf("-");
  const base = cut > 0 ? orderId.slice(0, cut) : orderId;
  return base.slice(-8);
}
