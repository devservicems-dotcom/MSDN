import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
type User = { id: string; email?: string; user_metadata?: { display_name?: string } };
type Session = { user: User; access_token: string; token_type: string };
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { db } from "@/integrations/cloudflare/client";

interface AuthState {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isAdmin: boolean;
  signOut: () => Promise<void>;
}
const Ctx = createContext<AuthState>({
  user: null,
  session: null,
  loading: true,
  isAdmin: false,
  signOut: async () => undefined,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((_event: string, s: any) => {
      setSession(s);
      setLoading(false);
    });
    void db.auth.getSession().then(({ data: d }: { data: any }) => {
      setSession(d.session);
      setLoading(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  const userId = session?.user.id ?? null;
  // Affichage uniquement : chaque action d'administration est revérifiée par la base.
  const { data: isAdmin = false } = useQuery({
    queryKey: ["is-admin", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data } = await db
        .from("user_roles")
        .select("role")
        .eq("user_id", userId ?? "")
        .eq("role", "admin")
        .maybeSingle();
      return !!data;
    },
  });
  const value = useMemo<AuthState>(
    () => ({
      user: session?.user ?? null,
      session,
      loading,
      isAdmin,
      signOut: async () => {
        await db.auth.signOut();
        qc.clear();
      },
    }),
    [session, loading, isAdmin, qc],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  return useContext(Ctx);
}
