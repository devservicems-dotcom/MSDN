import { useQuery } from "@tanstack/react-query";
import { db } from "@/integrations/cloudflare/client";
import { billingEnabled } from "@/lib/core/limits";

/** Formules et limites de la plateforme actives ? `undefined` tant que le réglage n'est pas lu. */
export function useBillingEnabled(): boolean | undefined {
  const { data } = useQuery({
    queryKey: ["billing"],
    queryFn: async () => {
      const { data: row, error } = await db
        .from("platform_settings")
        .select("value")
        .eq("key", "billing")
        .maybeSingle();
      if (error) throw error;
      return billingEnabled(row?.value);
    },
    staleTime: 60000,
  });
  return data;
}
