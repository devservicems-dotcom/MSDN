import { useEffect, useState } from "react";
import { onValue, ref } from "firebase/database";
import { z } from "zod";
import { db, DB_ROOT } from "@/lib/firebase";
import { snapshotEntries } from "@/lib/firebase-read";

const methodSchema = z.object({
  name: z.string().trim().min(1).max(40),
  image: z.string().optional(),
  active: z.boolean().optional(),
}).passthrough();

export interface WithdrawalMethod {
  id: string;
  name: string;
  image: string;
}

/** The only methods displayed to users are the active methods configured by the Founder. */
export function useWithdrawalMethods(): { methods: WithdrawalMethod[]; loading: boolean } {
  const [methods, setMethods] = useState<WithdrawalMethod[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    return onValue(
      ref(db(), `${DB_ROOT}/publicConfig/withdrawMethods`),
      (snapshot) => {
        const rows = snapshotEntries(snapshot, methodSchema)
          .filter(([, item]) => item.active !== false)
          .map(([id, item]) => ({ id, name: item.name, image: item.image ?? "" }))
          .sort((a, b) => a.name.localeCompare(b.name, "fr"));
        setMethods(rows);
        setLoading(false);
      },
      () => {
        setMethods([]);
        setLoading(false);
      },
    );
  }, []);
  return { methods, loading };
}
