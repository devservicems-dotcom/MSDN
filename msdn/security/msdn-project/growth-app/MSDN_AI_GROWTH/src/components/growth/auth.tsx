import type { User } from "firebase/auth";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { watchUser } from "@/lib/growth/client";

interface AuthState {
  user: User | null;
  ready: boolean;
}

const AuthContext = createContext<AuthState>({ user: null, ready: false });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ user: null, ready: false });
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void watchUser((user) => setState({ user, ready: true }))
      .then((unsubscribe) => {
        if (cancelled) unsubscribe();
        else stop = unsubscribe;
      })
      .catch(() => {
        // Une configuration Firebase invalide ou un blocage réseau ne doit pas
        // laisser l’application dans un chargement infini ni remonter jusqu’à
        // la boundary globale de TanStack Router.
        if (!cancelled) setState({ user: null, ready: true });
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  const value = useMemo(() => state, [state]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}
