import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentTemplate } from "@/lib/core/agent-templates";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Loader2,
  Plus,
  Save,
  Search,
  Shuffle,
  X,
} from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { BUILTIN_TOOLS } from "@/lib/core/tools";
import { CAPABILITY_LABELS } from "@/lib/core/providers";
import {
  buildCandidates,
  labelOf,
  summarizeRejections,
  supports,
  type RouterModel,
} from "@/lib/core/router";
import { audit } from "@/lib/client-actions";
import type { Json, Row } from "@/lib/db-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errMsg, Pill, Section } from "./ui";

type Agent = Row<"agents">;
type Model = Pick<
  Row<"provider_models">,
  | "id"
  | "model_id"
  | "connection_id"
  | "capabilities"
  | "capabilities_source"
  | "is_free"
  | "available"
  | "pricing"
  | "context_length"
>;
const toRouter = (m: Model): RouterModel => {
  const p = (
    typeof m.pricing === "object" && m.pricing !== null && !Array.isArray(m.pricing)
      ? m.pricing
      : null
  ) as Record<string, unknown> | null;
  return {
    ...m,
    pricing: p
      ? { prompt: Number(p["prompt"]) || 0, completion: Number(p["completion"]) || 0 }
      : null,
  };
};
const AVATARS = ["IA", "Code", "Texte", "Image", "Audio", "Vidéo"];
const NONE = "__none__";

export interface AgentFormValue {
  name: string;
  avatar: string;
  description: string;
  role: string;
  instructions: string;
  language: string;
  style: string;
  routing_strategy: string;
  primary_model_id: string | null;
  fallback_model_ids: string[];
  tools: string[];
  memory_enabled: boolean;
  memory: string;
  confirm_sensitive: boolean;
  allow_public_browsing: boolean;
  cost_limit_usd: number;
  runner_id: string | null;
  project_id: string | null;
  skillIds: string[];
  connectorIds: string[];
}
export const EMPTY_AGENT: AgentFormValue = {
  name: "",
  avatar: "IA",
  description: "",
  role: "",
  instructions: "",
  language: "fr",
  style: "",
  routing_strategy: "auto",
  primary_model_id: null,
  fallback_model_ids: [],
  tools: ["files", "web_fetch"],
  memory_enabled: false,
  memory: "",
  confirm_sensitive: true,
  allow_public_browsing: false,
  cost_limit_usd: 0,
  runner_id: null,
  project_id: null,
  skillIds: [],
  connectorIds: [],
};
export function agentToForm(a: Agent, skillIds: string[], connectorIds: string[]): AgentFormValue {
  const p = (
    typeof a.permissions === "object" && a.permissions !== null && !Array.isArray(a.permissions)
      ? a.permissions
      : {}
  ) as Record<string, unknown>;
  return {
    name: a.name,
    avatar: a.avatar,
    description: a.description,
    role: a.role,
    instructions: a.instructions,
    language: a.language,
    style: a.style,
    routing_strategy: a.routing_strategy,
    primary_model_id: a.primary_model_id,
    fallback_model_ids: a.fallback_model_ids,
    tools: a.tools,
    memory_enabled: a.memory_enabled,
    memory: a.memory,
    confirm_sensitive: p["confirm_sensitive"] !== false,
    allow_public_browsing: p["allow_public_browsing"] === true,
    cost_limit_usd: Number(a.cost_limit_usd),
    runner_id: a.runner_id,
    project_id: a.project_id,
    skillIds,
    connectorIds,
  };
}

function ModelPicker({
  open,
  onClose,
  onPick,
  models,
  connName,
  exclude,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (id: string) => void;
  models: Model[];
  connName: (id: string) => string;
  exclude: string[];
}) {
  const [q, setQ] = useState("");
  const [freeOnly, setFreeOnly] = useState(false);
  const list = useMemo(
    () =>
      models
        .filter(
          (m) =>
            !exclude.includes(m.id) &&
            m.available &&
            supports(toRouter(m), "text") !== false &&
            (!freeOnly || m.is_free === true) &&
            (!q || m.model_id.toLowerCase().includes(q.toLowerCase())),
        )
        .slice(0, 80),
    [models, q, freeOnly, exclude],
  );
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-hidden">
        <DialogHeader>
          <DialogTitle>Choisir un modèle</DialogTitle>
          <DialogDescription>
            Uniquement les modèles de conversation accessibles avec vos connexions.
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            aria-label="Rechercher un modèle"
            placeholder="Rechercher…"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={freeOnly} onCheckedChange={setFreeOnly} /> Gratuits confirmés uniquement
        </label>
        <ul className="max-h-[50dvh] space-y-1.5 overflow-y-auto pr-1">
          {list.length === 0 && (
            <li className="py-6 text-center text-sm text-muted-foreground">
              Aucun modèle.{" "}
              <Link to="/providers" className="text-electric underline">
                Ajoutez une connexion
              </Link>{" "}
              puis lancez la découverte.
            </li>
          )}
          {list.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(m.id);
                  onClose();
                }}
                className="tap w-full rounded-xl border border-border p-2.5 text-left hover:border-electric/50"
              >
                <p className="truncate font-mono text-xs font-medium">{m.model_id}</p>
                <p className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                  {connName(m.connection_id)}
                  {m.is_free === true && <Pill tone="ok">Gratuit</Pill>}
                  {m.capabilities.includes("tools") && <Pill tone="info">Outils</Pill>}
                  {m.capabilities.includes("vision") && <Pill tone="info">Vision</Pill>}
                  {m.capabilities_source !== "api" && <Pill>Capacités non publiées</Pill>}
                </p>
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** Valeurs du formulaire à partir d'un modèle d'agent (les Skills sont rattachés ensuite par leur slug). */
export function templateToForm(t: AgentTemplate): AgentFormValue {
  return {
    ...EMPTY_AGENT,
    name: t.name,
    avatar: t.avatar,
    role: t.role,
    description: t.description,
    instructions: t.instructions,
    tools: t.tools,
    memory_enabled: t.memory_enabled,
  };
}

export function AgentForm({
  agentId,
  initial,
  presetSlugs,
}: {
  agentId?: string;
  initial: AgentFormValue;
  presetSlugs?: string[];
}) {
  const [v, setV] = useState<AgentFormValue>(initial);
  const [picker, setPicker] = useState<"primary" | "fallback" | null>(null);
  const [saving, setSaving] = useState(false);
  const [advanced, setAdvanced] = useState(
    initial.routing_strategy !== "auto" || initial.fallback_model_ids.length > 0,
  );
  const navigate = useNavigate();
  const qc = useQueryClient();
  const set = <K extends keyof AgentFormValue>(k: K, val: AgentFormValue[K]) =>
    setV((p) => ({ ...p, [k]: val }));
  const { data } = useQuery({
    queryKey: ["agent-form-options"],
    queryFn: async () => {
      const allModels: Model[] = [];
      for (let from = 0; from < 6000; from += 1000) {
        const page = await db
          .from("provider_models")
          .select(
            "id,model_id,connection_id,capabilities,capabilities_source,is_free,available,pricing,context_length",
          )
          .order("model_id")
          .order("id")
          .range(from, from + 999);
        allModels.push(...(page.data ?? []));
        if ((page.data ?? []).length < 1000) break;
      }
      const [conns, skills, connectors, runners, projects, settings] = await Promise.all([
        db.from("provider_connections").select("id,name,enabled,provider,billing_mode"),
        db
          .from("skills")
          .select("id,slug,name,description,is_builtin,enabled,required_tools")
          .order("name"),
        db.from("connectors").select("id,name,type,enabled,user_id").order("name"),
        db.from("runners").select("id,name,enabled,capabilities").order("name"),
        db.from("projects").select("id,name").order("name"),
        db.from("user_settings").select("free_only,spend_cap_usd").maybeSingle(),
      ]);
      const { data: me } = await db.auth.getUser();
      return {
        models: allModels,
        settings: settings.data,
        conns: conns.data ?? [],
        skills: (skills.data ?? []).filter((s) => s.enabled),
        connectors: (connectors.data ?? []).filter((c) => c.user_id === me.user?.id),
        runners: runners.data ?? [],
        projects: projects.data ?? [],
      };
    },
  });
  const presetDone = useRef(false);
  useEffect(() => {
    if (presetDone.current || !presetSlugs?.length || !data) return;
    presetDone.current = true;
    const ids = data.skills.filter((s) => presetSlugs.includes(s.slug)).map((s) => s.id);
    setV((p) => ({ ...p, skillIds: [...new Set([...p.skillIds, ...ids])] }));
  }, [data, presetSlugs]);
  const connName = (id: string) => data?.conns.find((c) => c.id === id)?.name ?? "connexion";
  const model = (id: string | null) => data?.models.find((m) => m.id === id);
  const runner = data?.runners.find((r) => r.id === v.runner_id);
  const runnerCaps = (
    typeof runner?.capabilities === "object" &&
    runner.capabilities !== null &&
    !Array.isArray(runner.capabilities)
      ? runner.capabilities
      : {}
  ) as Record<string, unknown>;
  const toggle = (key: "tools" | "skillIds" | "connectorIds", id: string, on: boolean) =>
    set(key, on ? [...v[key], id] : v[key].filter((x) => x !== id));
  const move = (i: number, d: number) => {
    const arr = [...v.fallback_model_ids];
    const j = i + d;
    const a = arr[i];
    const b = arr[j];
    if (a === undefined || b === undefined) return;
    arr[i] = b;
    arr[j] = a;
    set("fallback_model_ids", arr);
  };

  async function save() {
    if (!v.name.trim()) return void toast.error("Donnez un nom à l'agent.");
    setSaving(true);
    try {
      const row = {
        name: v.name.trim(),
        avatar: v.avatar,
        description: v.description,
        role: v.role,
        instructions: v.instructions,
        language: v.language,
        style: v.style,
        routing_strategy: v.routing_strategy,
        primary_model_id: v.primary_model_id,
        fallback_model_ids: v.fallback_model_ids,
        tools: v.tools,
        memory_enabled: v.memory_enabled,
        memory: v.memory,
        permissions: {
          confirm_sensitive: v.confirm_sensitive,
          allow_public_browsing: v.allow_public_browsing,
        } as Json,
        cost_limit_usd: Math.max(0, v.cost_limit_usd || 0),
        runner_id: v.runner_id,
        project_id: v.project_id,
        updated_at: new Date().toISOString(),
      };
      let id = agentId;
      if (id) {
        const { error } = await db.from("agents").update(row).eq("id", id);
        if (error) throw error;
      } else {
        const { data: created, error } = await db.from("agents").insert(row).select("id").single();
        if (error) throw error;
        id = created.id;
        void audit("agent_created", id);
      }
      await db.from("agent_skills").delete().eq("agent_id", id);
      if (v.skillIds.length)
        await db
          .from("agent_skills")
          .insert(v.skillIds.map((skill_id) => ({ agent_id: id, skill_id })));
      await db.from("agent_connectors").delete().eq("agent_id", id);
      if (v.connectorIds.length)
        await db
          .from("agent_connectors")
          .insert(v.connectorIds.map((connector_id) => ({ agent_id: id, connector_id })));
      toast.success(agentId ? "Agent mis à jour." : "Agent créé.");
      void qc.invalidateQueries({ queryKey: ["agents"] });
      void qc.invalidateQueries({ queryKey: ["agent", id] });
      void navigate({ to: "/agents" });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  }

  const primary = model(v.primary_model_id);
  const auto = v.routing_strategy === "auto";
  // Même calcul que le moteur : ce que l'agent essaiera réellement, dans l'ordre.
  const routing = useMemo(
    () =>
      buildCandidates({
        primaryId: v.primary_model_id,
        fallbackIds: v.fallback_model_ids,
        strategy: v.routing_strategy,
        models: (data?.models ?? []).map(toRouter),
        connections: data?.conns ?? [],
        policy: {
          freeOnly: data?.settings?.free_only ?? true,
          spendCapUsd: Number(data?.settings?.spend_cap_usd ?? 0),
          monthSpendUsd: 0,
        },
        needs: ["tools"],
      }),
    [data, v.primary_model_id, v.fallback_model_ids, v.routing_strategy],
  );
  const routedConns = new Set(routing.candidates.map((c) => c.connection.id)).size;
  const rejectedLines = summarizeRejections(routing.rejected, 4);
  return (
    <form
      className="space-y-4 pb-24"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Section title="Identité">
        <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Avatar</legend>
            <div className="grid w-44 grid-cols-3 gap-1">
              {AVATARS.map((a) => (
                <button
                  key={a}
                  type="button"
                  aria-label={`Avatar ${a}`}
                  aria-pressed={v.avatar === a}
                  onClick={() => set("avatar", a)}
                  className={`tap grid min-h-8 min-w-8 place-items-center rounded-lg px-1 text-[10px] font-semibold ${v.avatar === a ? "bg-primary/40 ring-1 ring-electric" : "hover:bg-accent"}`}
                >
                  {a}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="name">Nom</Label>
              <Input
                id="name"
                required
                maxLength={60}
                value={v.name}
                onChange={(e) => set("name", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="role">Rôle</Label>
              <Input
                id="role"
                maxLength={120}
                placeholder="Agent polyvalent, développeur full-stack, monteur vidéo…"
                value={v.role}
                onChange={(e) => set("role", e.target.value)}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="desc">Description</Label>
              <Input
                id="desc"
                maxLength={300}
                value={v.description}
                onChange={(e) => set("description", e.target.value)}
              />
            </div>
          </div>
        </div>
      </Section>

      <Section
        title="Instructions"
        hint="Un agent n'est pas limité à une spécialité : ses instructions, ses Skills et ses outils déterminent ce qu'il sait faire."
      >
        <div className="space-y-3">
          <Textarea
            aria-label="Instructions personnalisées"
            rows={6}
            maxLength={12000}
            placeholder="Comment cet agent doit travailler, ce qu'il doit privilégier, ce qu'il ne doit jamais faire…"
            value={v.instructions}
            onChange={(e) => set("instructions", e.target.value)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Langue</Label>
              <Select value={v.language} onValueChange={(x) => set("language", x)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fr">Français</SelectItem>
                  <SelectItem value="en">Anglais</SelectItem>
                  <SelectItem value="haoussa">Haoussa</SelectItem>
                  <SelectItem value="arabe">Arabe</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="style">Style</Label>
              <Input
                id="style"
                maxLength={120}
                placeholder="concis, pédagogique, formel…"
                value={v.style}
                onChange={(e) => set("style", e.target.value)}
              />
            </div>
          </div>
        </div>
      </Section>

      <Section
        title="Modèles et routage"
        hint="Si un modèle atteint son quota, manque de crédit ou tombe en panne, l'agent passe seul au modèle compatible suivant, y compris chez un autre fournisseur, vous le signale et conserve tout le contexte."
      >
        <div className="space-y-4">
          <div
            className={`rounded-xl border p-3 ${auto ? "border-electric/40 bg-primary/10" : "border-border bg-surface/60"}`}
            data-testid="routing-summary"
          >
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
              <Shuffle className="size-4 text-electric" />
              {auto ? "Routage automatique actif" : "Routage automatique désactivé"}
              {auto ? <Pill tone="ok">Recommandé</Pill> : <Pill tone="warn">Manuel</Pill>}
            </p>
            {routing.candidates.length > 0 ? (
              <>
                <p className="mt-1 text-xs text-muted-foreground">
                  {auto
                    ? `${routing.candidates.length} modèle(s) compatible(s) prêt(s) sur ${routedConns} connexion(s), sans rien choisir. Ordre de passage :`
                    : `Seuls ces ${routing.candidates.length} modèle(s) seront utilisés, dans cet ordre :`}
                </p>
                <ol className="mt-2 space-y-1">
                  {routing.candidates.slice(0, 6).map((c, i) => (
                    <li
                      key={c.model.id}
                      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-xs"
                    >
                      <span className="text-muted-foreground">{i + 1}.</span>
                      <span className="truncate font-mono">{labelOf(c)}</span>
                      {c.origin === "auto" ? (
                        <Pill>Auto</Pill>
                      ) : (
                        <Pill tone="info">{c.origin === "primary" ? "Préféré" : "Choisi"}</Pill>
                      )}
                    </li>
                  ))}
                </ol>
                {routing.candidates.length > 6 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    … et {routing.candidates.length - 6} autre(s).
                  </p>
                )}
              </>
            ) : (
              <p className="mt-1 text-xs text-warning">
                {auto
                  ? "Aucun modèle autorisé pour l'instant."
                  : "Aucun modèle choisi : l'agent ne pourra pas répondre."}{" "}
                {!data?.models.length && (
                  <Link to="/providers" className="text-electric underline">
                    Ajoutez une clé API et lancez la découverte
                  </Link>
                )}
              </p>
            )}
            {rejectedLines.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-[11px] text-muted-foreground">
                {rejectedLines.map((l) => (
                  <li key={l}>{l.replace(/^• /, "Écarté : ")}</li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <Label>{auto ? "Modèle préféré (facultatif)" : "Modèle principal"}</Label>
            <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-border bg-surface/60 p-2.5">
              {primary ? (
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs">{primary.model_id}</p>
                  <p className="mt-0.5 flex flex-wrap gap-1 text-[11px] text-muted-foreground">
                    {connName(primary.connection_id)}
                    {primary.is_free === true ? (
                      <Pill tone="ok">Gratuit</Pill>
                    ) : (
                      <Pill tone="warn">Peut être facturé</Pill>
                    )}
                    {primary.capabilities
                      .filter((c) => c !== "text")
                      .slice(0, 3)
                      .map((c) => (
                        <Pill key={c} tone="info">
                          {CAPABILITY_LABELS[c] ?? c}
                        </Pill>
                      ))}
                  </p>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {v.primary_model_id
                    ? "Modèle supprimé ou indisponible"
                    : auto
                      ? "Aucun : le meilleur modèle autorisé est choisi automatiquement"
                      : "Aucun modèle choisi"}
                </p>
              )}
              <div className="flex gap-1">
                {v.primary_model_id && (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Retirer le modèle préféré"
                    onClick={() => set("primary_model_id", null)}
                  >
                    <X />
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setPicker("primary")}
                >
                  Choisir
                </Button>
              </div>
            </div>
          </div>
          <div className="rounded-xl border border-border">
            <button
              type="button"
              aria-expanded={advanced}
              onClick={() => setAdvanced(!advanced)}
              className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-2 p-3 text-left text-sm font-medium"
            >
              {advanced ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
              Mode avancé
            </button>
            {advanced && (
              <div className="space-y-4 border-t border-border p-3">
                <label className="flex items-start gap-3 text-sm">
                  <Switch
                    aria-label="Routage automatique"
                    checked={auto}
                    onCheckedChange={(on) => set("routing_strategy", on ? "auto" : "manual")}
                  />
                  <span>
                    <span className="font-medium">Routage automatique</span>
                    <span className="block text-xs text-muted-foreground">
                      Désactivé, l'agent utilise uniquement le modèle principal et les secours choisis
                      ci-dessous. Le pool global des Paramètres peut toutefois ajouter les autres
                      connexions comme secours si le membre l'a activé.
                    </span>
                  </span>
                </label>
                <div>
                  <Label>
                    {auto
                      ? "Secours prioritaires (facultatif, essayés avant le catalogue automatique)"
                      : "Modèles de secours (dans l'ordre)"}
                  </Label>
                  <ul className="mt-1.5 space-y-1.5">
                    {v.fallback_model_ids.map((id, i) => {
                      const m = model(id);
                      return (
                        <li
                          key={id}
                          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-border bg-surface/60 p-2"
                        >
                          <p className="truncate font-mono text-xs">
                            {i + 1}.{" "}
                            {m ? `${m.model_id} · ${connName(m.connection_id)}` : "modèle supprimé"}
                          </p>
                          <div className="flex">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label="Monter"
                              disabled={i === 0}
                              onClick={() => move(i, -1)}
                            >
                              <ArrowUp />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label="Descendre"
                              disabled={i === v.fallback_model_ids.length - 1}
                              onClick={() => move(i, 1)}
                            >
                              <ArrowDown />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label="Retirer"
                              onClick={() =>
                                set(
                                  "fallback_model_ids",
                                  v.fallback_model_ids.filter((x) => x !== id),
                                )
                              }
                            >
                              <X />
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="mt-2"
                    onClick={() => setPicker("fallback")}
                  >
                    <Plus /> Ajouter un secours
                  </Button>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cost">
                    Limite de coût pour cet agent (USD, 0 = pas de limite propre)
                  </Label>
                  <Input
                    id="cost"
                    type="number"
                    min={0}
                    step="0.01"
                    className="max-w-40"
                    value={v.cost_limit_usd}
                    onChange={(e) => set("cost_limit_usd", Number(e.target.value))}
                  />
                </div>
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Dans tous les cas, seuls vos propres modèles sont utilisés, et le mode « gratuit
            uniquement » ou votre plafond de dépense s'appliquent à chaque appel : aucun modèle
            payant n'est ajouté sans votre autorisation.
          </p>
        </div>
      </Section>

      <Section title="Outils" hint="Aucun outil n'est disponible sans votre autorisation ici.">
        <ul className="grid gap-2 md:grid-cols-2">
          {BUILTIN_TOOLS.map((t) => {
            const blocked =
              (t.requires === "runner" && !v.runner_id) ||
              (t.requires === "runner_browser" && (!v.runner_id || runnerCaps["browser"] !== true));
            return (
              <li key={t.id}>
                <label className="flex h-full items-start gap-3 rounded-xl border border-border bg-surface/60 p-3">
                  <Checkbox
                    className="mt-0.5"
                    checked={v.tools.includes(t.id)}
                    onCheckedChange={(on) => toggle("tools", t.id, on === true)}
                  />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {t.label}
                      {blocked && v.tools.includes(t.id) && (
                        <Pill tone="warn">
                          Nécessite un environnement
                          {t.requires === "runner_browser" ? " avec navigateur" : ""}
                        </Pill>
                      )}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {t.description}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Environnement d'exécution (terminal, FFmpeg, navigateur)</Label>
            <Select
              value={v.runner_id ?? NONE}
              onValueChange={(x) => set("runner_id", x === NONE ? null : x)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Aucun</SelectItem>
                {(data?.runners ?? []).map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.name}
                    {r.enabled ? "" : " (désactivé)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!data?.runners.length && (
              <p className="text-xs text-muted-foreground">
                Aucun environnement connecté.{" "}
                <Link to="/tools" className="text-electric hover:underline">
                  En ajouter un
                </Link>
                .
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Espace de travail (projet par défaut)</Label>
            <Select
              value={v.project_id ?? NONE}
              onValueChange={(x) => set("project_id", x === NONE ? null : x)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Créé automatiquement au premier chat</SelectItem>
                {(data?.projects ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Skills" hint={`${v.skillIds.length} sélectionnée(s)`}>
          <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {(data?.skills ?? []).map((s) => (
              <li key={s.id}>
                <label className="flex items-start gap-3 rounded-lg border border-border p-2.5">
                  <Checkbox
                    className="mt-0.5"
                    checked={v.skillIds.includes(s.id)}
                    onCheckedChange={(on) => toggle("skillIds", s.id, on === true)}
                  />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                      {s.name}
                      {s.is_builtin ? <Pill>Bibliothèque</Pill> : <Pill tone="info">Perso</Pill>}
                    </span>
                    <span className="line-clamp-1 text-xs text-muted-foreground">
                      {s.description}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Connecteurs" hint={`${v.connectorIds.length} sélectionné(s)`}>
          {data?.connectors.length ? (
            <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {data.connectors.map((c) => (
                <li key={c.id}>
                  <label className="flex items-center gap-3 rounded-lg border border-border p-2.5 text-sm">
                    <Checkbox
                      checked={v.connectorIds.includes(c.id)}
                      onCheckedChange={(on) => toggle("connectorIds", c.id, on === true)}
                    />
                    <span className="truncate">{c.name}</span>
                    {!c.enabled && <Pill>Désactivé</Pill>}
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              Aucun connecteur.{" "}
              <Link to="/connectors" className="text-electric hover:underline">
                Créer un connecteur
              </Link>
              .
            </p>
          )}
        </Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Permissions">
          <div className="space-y-3">
            <label className="flex items-start gap-3 text-sm">
              <Switch
                checked={v.confirm_sensitive}
                onCheckedChange={(x) => set("confirm_sensitive", x)}
              />
              <span>
                <span className="font-medium">Confirmer les actions sensibles</span>
                <span className="block text-xs text-muted-foreground">
                  Écritures via connecteur, ouverture de sites externes. Les suppressions de
                  fichiers, les commandes à risque et les actions marquées « confirmation »
                  demandent toujours votre accord.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-3 text-sm">
              <Switch
                checked={v.allow_public_browsing}
                onCheckedChange={(x) => set("allow_public_browsing", x)}
              />
              <span>
                <span className="font-medium">
                  Autoriser le navigateur sur des sites externes sans confirmation
                </span>
                <span className="block text-xs text-muted-foreground">
                  Par défaut, seules les pages d'aperçu locales du terminal sont ouvertes librement.
                </span>
              </span>
            </label>
          </div>
        </Section>
        <Section title="Mémoire de projet">
          <label className="mb-3 flex items-center gap-3 text-sm">
            <Switch checked={v.memory_enabled} onCheckedChange={(x) => set("memory_enabled", x)} />{" "}
            L'agent peut retenir des notes d'une conversation à l'autre
          </label>
          {v.memory_enabled && (
            <Textarea
              aria-label="Contenu de la mémoire"
              rows={5}
              maxLength={8000}
              placeholder="Notes durables : conventions, préférences, décisions…"
              value={v.memory}
              onChange={(e) => set("memory", e.target.value)}
            />
          )}
        </Section>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/85 px-4 py-3 backdrop-blur-xl lg:left-64">
        <div className="mx-auto flex max-w-7xl items-center justify-end gap-2">
          <Button type="button" variant="ghost" asChild>
            <Link to="/agents">Annuler</Link>
          </Button>
          <Button
            type="submit"
            disabled={saving}
            className="bg-brand tap border-0 text-primary-foreground shadow-glow"
          >
            {saving ? <Loader2 className="animate-spin" /> : <Save />}{" "}
            {agentId ? "Enregistrer" : "Créer l'agent"}
          </Button>
        </div>
      </div>

      <ModelPicker
        open={picker !== null}
        onClose={() => setPicker(null)}
        models={data?.models ?? []}
        connName={connName}
        exclude={
          picker === "fallback"
            ? [...v.fallback_model_ids, ...(v.primary_model_id ? [v.primary_model_id] : [])]
            : []
        }
        onPick={(id) =>
          picker === "primary"
            ? setV((p) => ({
                ...p,
                primary_model_id: id,
                fallback_model_ids: p.fallback_model_ids.filter((x) => x !== id),
              }))
            : set("fallback_model_ids", [...v.fallback_model_ids, id])
        }
      />
    </form>
  );
}
