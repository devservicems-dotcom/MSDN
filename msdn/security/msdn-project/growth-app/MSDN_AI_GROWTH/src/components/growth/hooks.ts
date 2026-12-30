import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { api } from "@/lib/growth/client";

import { useAuth } from "./auth";

/** Lecture d'une action serveur, lancée seulement quand le Fondateur est connecté. */
export function useAction<T>(action: string, payload: object = {}, options: { refetchInterval?: number } = {}) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["growth", action, payload],
    queryFn: () => api<T>(action, payload),
    enabled: user !== null,
    retry: false,
    staleTime: 10_000,
    ...(options.refetchInterval ? { refetchInterval: options.refetchInterval } : {}),
  });
}

/** Action d'écriture : affiche le résultat et rafraîchit toutes les listes. */
export function useRun<TInput extends object, TResult = unknown>(action: string, success?: string | ((result: TResult) => string)) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: TInput) => api<TResult>(action, input),
    onSuccess: (result) => {
      void client.invalidateQueries({ queryKey: ["growth"] });
      if (success) toast.success(typeof success === "function" ? success(result) : success);
    },
    onError: (error) => {
      void client.invalidateQueries({ queryKey: ["growth"] });
      toast.error(error instanceof Error ? error.message : "Action impossible.");
    },
  });
}
