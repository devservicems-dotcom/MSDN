/** Règles partagées (client + serveur) : quels moyens de paiement une boutique accepte. */
export type ProviderId = "komipay" | "moneyfusion";

export interface StoreMethods {
  storeId: string;
  name: string;
  /** null = la boutique n’a rien restreint : elle accepte tous les moyens actifs. */
  methods: Array<string> | null;
}

export function storeAccepts(
  methods: ReadonlyArray<string> | null | undefined,
  provider: string,
): boolean {
  if (methods === null || methods === undefined) {
    return true;
  }
  return methods.some((m) => m.trim().toLowerCase() === provider.toLowerCase());
}

export interface ProviderSupport {
  provider: ProviderId;
  available: boolean;
  /** Noms des boutiques du panier qui refusent ce moyen. */
  blockedBy: Array<string>;
}

export function cartProviderSupport(
  all: Array<ProviderId>,
  stores: Array<StoreMethods>,
): Array<ProviderSupport> {
  return all.map((provider) => {
    const blockedBy = stores.flatMap((s) => (storeAccepts(s.methods, provider) ? [] : [s.name]));
    return { provider, available: blockedBy.length === 0, blockedBy };
  });
}

export interface PaymentAvailability {
  /** Les moyens que toutes les boutiques du panier acceptent. */
  providers: Array<ProviderId>;
  /** Les moyens activés sur la plateforme. */
  all: Array<ProviderId>;
  stores: Array<StoreMethods>;
  komipayCardEnabled: boolean;
}
