import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  XCircle,
} from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { deleteConnection, saveConnection, testConnection } from "@/lib/providers.functions";
import { BILLING_MODES, getProvider, PROVIDERS } from "@/lib/core/providers";
import { audit } from "@/lib/client-actions";
import type { Row } from "@/lib/db-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState, errMsg, fmtDate, Monogram, Pill } from "./ui";

type Conn = Row<"provider_connections">;
interface FormState {
  id?: string;
  provider: string;
  name: string;
  apiKey: string;
  baseUrl: string;
  accountId: string;
  billingMode: string;
}

export function ConnectionsPanel({ provider }: { provider?: string }) {
  const qc = useQueryClient();
  const save = useServerFn(saveConnection);
  const test = useServerFn(testConnection);
  const del = useServerFn(deleteConnection);
  const [form, setForm] = useState<FormState | null>(null);
  const [toDelete, setToDelete] = useState<Conn | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const { data: conns, isLoading } = useQuery({
    queryKey: ["connections", provider ?? "all"],
    queryFn: async () => {
      let q = db.from("provider_connections").select("*").order("created_at");
      if (provider) q = q.eq("provider", provider);
      const { data, error } = await q;
      if (error) throw error;
      const counts = await Promise.all(
        data.map(
          async (c) =>
            (
              await db
                .from("provider_models")
                .select("id", { count: "exact", head: true })
                .eq("connection_id", c.id)
                .eq("available", true)
            ).count ?? 0,
        ),
      );
      return data.map((c, i) => ({ ...c, modelCount: counts[i] ?? 0 }));
    },
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["connections"] });
    void qc.invalidateQueries({ queryKey: ["models"] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
    void qc.invalidateQueries({ queryKey: ["agents"] });
    void qc.invalidateQueries({ queryKey: ["agent"] });
  };

  const runTest = async (id: string) => {
    setTesting(id);
    try {
      const r = await test({ data: { id } });
      if (r.ok)
        toast.success(
          `Connexion valide : ${r.count} modèle(s) accessibles, dont ${r.chatCount} de conversation ajouté(s) à votre catalogue de secours automatique.`,
        );
      else toast.error(r.error);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setTesting(null);
      refresh();
    }
  };

  const submit = useMutation({
    mutationFn: async (f: FormState) => {
      const r = await save({
        data: {
          ...(f.id ? { id: f.id } : {}),
          provider: f.provider,
          name: f.name,
          billingMode: f.billingMode as "unknown" | "free_tier" | "paid",
          ...(f.apiKey ? { apiKey: f.apiKey } : {}),
          ...(f.baseUrl ? { baseUrl: f.baseUrl } : {}),
          ...(f.accountId ? { accountId: f.accountId } : {}),
        },
      });
      if (!r.ok) throw new Error(r.error);
      return { id: r.id, isNew: !f.id, keyChanged: !!f.apiKey };
    },
    onSuccess: async (r) => {
      setForm(null);
      refresh();
      if (r.isNew) void audit("connection_created", r.id);
      if (r.isNew || r.keyChanged) await runTest(r.id as string);
      else toast.success("Connexion mise à jour.");
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const patch = async (id: string, values: Partial<Conn>) => {
    const { error } = await db.from("provider_connections").update(values).eq("id", id);
    if (error) toast.error(error.message);
    refresh();
  };
  const makeDefault = async (c: Conn) => {
    await db.from("provider_connections").update({ is_default: false }).eq("provider", c.provider);
    await patch(c.id, { is_default: true });
    toast.success(
      `« ${c.name} » est la connexion par défaut pour ${getProvider(c.provider)?.name ?? c.provider}.`,
    );
  };

  const def = form ? getProvider(form.provider) : undefined;
  const openNew = () =>
    setForm({
      provider: provider ?? "openrouter",
      name: "",
      apiKey: "",
      baseUrl: "",
      accountId: "",
      billingMode: "unknown",
    });

  return (
    <div>
      <div className="mb-3 flex min-w-0 flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Mes connexions</h2>
          <p className="mt-1 text-xs text-muted-foreground">Une connexion en erreur est ignorée pendant la mission si sa clé, son quota ou son crédit est refusé.</p>
        </div>
        <Button onClick={openNew} className="w-full shrink-0 bg-brand tap border-0 text-primary-foreground sm:w-auto">
          <Plus /> Ajouter une connexion
        </Button>
      </div>
      {isLoading ? (
        <div className="skeleton-shimmer h-24 rounded-2xl" />
      ) : !conns?.length ? (
        <EmptyState
          icon={KeyRound}
          title="Aucune connexion"
          text="Ajoutez votre propre clé API. Elle est chiffrée, n'est jamais réaffichée et n'est utilisée que par vos agents."
          action={
            <Button onClick={openNew} variant="outline">
              <Plus /> Ajouter une connexion
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {conns.map((c, i) => {
            const p = getProvider(c.provider);
            return (
              <li
                key={c.id}
                className="glass animate-rise rounded-2xl p-4"
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3">
                  <Monogram text={p?.monogram ?? "?"} />
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 truncate font-semibold">
                      {c.name}
                      {c.is_default && (
                        <Star
                          className="size-3.5 shrink-0 fill-warning text-warning"
                          aria-label="Par défaut"
                        />
                      )}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {p?.name ?? c.provider} · clé {c.key_hint ?? "non enregistrée"}
                    </p>
                  </div>
                  <Switch
                    checked={c.enabled}
                    onCheckedChange={(v) => void patch(c.id, { enabled: v })}
                    aria-label={`Activer ${c.name}`}
                  />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {c.last_test_status === "ok" ? (
                    <Pill tone="ok">
                      <CheckCircle2 className="size-3" /> Testée {fmtDate(c.last_test_at)}
                    </Pill>
                  ) : c.last_test_status === "error" ? (
                    <Pill tone="error">
                      <XCircle className="size-3" /> Échec {fmtDate(c.last_test_at)}
                    </Pill>
                  ) : (
                    <Pill>Jamais testée</Pill>
                  )}
                  <Pill tone="info">{c.modelCount} modèle(s)</Pill>
                  <Pill
                    tone={
                      c.billing_mode === "free_tier"
                        ? "ok"
                        : c.billing_mode === "paid"
                          ? "warn"
                          : "muted"
                    }
                  >
                    {c.billing_mode === "free_tier"
                      ? "Offre gratuite déclarée"
                      : c.billing_mode === "paid"
                        ? "Compte payant"
                        : "Facturation non précisée"}
                  </Pill>
                </div>
                {c.last_error && (
                  <p className="mt-2 rounded-lg border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">
                    {c.last_error}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={testing === c.id}
                    onClick={() => void runTest(c.id)}
                  >
                    {testing === c.id ? <Loader2 className="animate-spin" /> : <RefreshCw />} Tester
                    et découvrir les modèles
                  </Button>
                  {!c.is_default && (
                    <Button size="sm" variant="ghost" onClick={() => void makeDefault(c)}>
                      <Star /> Par défaut
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setForm({
                        id: c.id,
                        provider: c.provider,
                        name: c.name,
                        apiKey: "",
                        baseUrl: c.base_url ?? "",
                        accountId:
                          typeof c.extra === "object" &&
                          c.extra !== null &&
                          !Array.isArray(c.extra) &&
                          typeof c.extra["accountId"] === "string"
                            ? c.extra["accountId"]
                            : "",
                        billingMode: c.billing_mode,
                      })
                    }
                  >
                    <Pencil /> Modifier
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => setToDelete(c)}
                  >
                    <Trash2 /> Supprimer
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form?.id ? "Modifier la connexion" : "Nouvelle connexion"}</DialogTitle>
            <DialogDescription>
              Votre clé est chiffrée sur le serveur. Elle n'est jamais affichée après
              l'enregistrement ni partagée avec d'autres membres.
            </DialogDescription>
          </DialogHeader>
          {form && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                submit.mutate(form);
              }}
            >
              {!form.id && !provider && (
                <div className="space-y-1.5">
                  <Label>Fournisseur</Label>
                  <Select
                    value={form.provider}
                    onValueChange={(v) => setForm({ ...form, provider: v })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PROVIDERS.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="cn">Nom de la connexion</Label>
                <Input
                  id="cn"
                  required
                  maxLength={80}
                  placeholder={`${def?.name ?? "Connexion"} Personnel`}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ck">
                  Clé API{" "}
                  {form.id && (
                    <span className="text-muted-foreground">
                      (laisser vide pour conserver la clé actuelle)
                    </span>
                  )}
                </Label>
                <Input
                  id="ck"
                  type="password"
                  autoComplete="off"
                  required={!form.id && form.provider !== "custom"}
                  maxLength={4000}
                  value={form.apiKey}
                  onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                />
                {def?.keyUrl && (
                  <a
                    href={def.keyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-electric hover:underline"
                  >
                    Où trouver ma clé ?
                  </a>
                )}
              </div>
              {(def?.needsBaseUrl || form.baseUrl) && (
                <div className="space-y-1.5">
                  <Label htmlFor="cu">Adresse de l'API (https)</Label>
                  <Input
                    id="cu"
                    required={!!def?.needsBaseUrl}
                    placeholder="https://api.exemple.com/v1"
                    value={form.baseUrl}
                    onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                  />
                </div>
              )}
              {def?.needsAccountId && (
                <div className="space-y-1.5">
                  <Label htmlFor="ca">Identifiant de compte Cloudflare</Label>
                  <Input
                    id="ca"
                    required
                    placeholder="32 caractères hexadécimaux"
                    value={form.accountId}
                    onChange={(e) => setForm({ ...form, accountId: e.target.value })}
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label>Facturation de ce compte</Label>
                <Select
                  value={form.billingMode}
                  onValueChange={(v) => setForm({ ...form, billingMode: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(BILLING_MODES).map(([k, v]) => (
                      <SelectItem key={k} value={k}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {def?.billingNote} En mode « gratuit uniquement », seuls les modèles gratuits
                  confirmés par l'API ou les connexions déclarées en offre gratuite sont utilisés.
                  Cette déclaration est sous votre responsabilité.
                </p>
              </div>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setForm(null)}>
                  Annuler
                </Button>
                <Button
                  type="submit"
                  disabled={submit.isPending}
                  className="bg-brand border-0 text-primary-foreground"
                >
                  {submit.isPending && <Loader2 className="animate-spin" />}Enregistrer et tester
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer « {toDelete?.name} » ?</AlertDialogTitle>
            <AlertDialogDescription>
              La clé chiffrée et tous les modèles associés seront supprimés. Les agents seront
              automatiquement débarrassés de ces modèles dans leurs choix de secours ; leurs
              conversations et fichiers de projet seront conservés.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground"
              disabled={!!deleting}
              onClick={async () => {
                if (!toDelete || deleting) return;
                const target = toDelete;
                setDeleting(target.id);
                try {
                  const r = await del({ data: { id: target.id } });
                  if (r.ok) {
                    toast.success("Connexion, clé et modèles supprimés. Les agents ont été actualisés.");
                    void audit("connection_deleted", target.id);
                    setToDelete(null);
                  } else {
                    toast.error(r.error);
                  }
                } catch (error) {
                  toast.error(errMsg(error));
                } finally {
                  setDeleting(null);
                  refresh();
                }
              }}
            >
              {deleting ? <Loader2 className="animate-spin" /> : null}
              {deleting ? "Suppression…" : "Supprimer"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
