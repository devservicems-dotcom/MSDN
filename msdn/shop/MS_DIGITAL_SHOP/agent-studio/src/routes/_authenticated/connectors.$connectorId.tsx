import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowLeft,
  FileJson,
  FlaskConical,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Save,
  Share2,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { deleteConnector, saveConnectorSecret, testConnector } from "@/lib/connectors.functions";
import {
  actionSchema,
  AUTH_TYPES,
  CONNECTOR_TYPES,
  definitionSchema,
  TEMPLATES,
  type ActionDefinition,
} from "@/lib/core/connector-templates";
import { downloadBlob } from "@/lib/client-actions";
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errMsg, fmtDate, PageHeader, Pill, Section } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/connectors/$connectorId")({
  head: () => ({
    meta: [
      { title: "Connecteur — MS AGENT STUDIO" },
      { name: "description", content: "Configuration, secret, actions et tests d'un connecteur." },
      { property: "og:title", content: "Connecteur — MS AGENT STUDIO" },
      { property: "og:description", content: "Configuration d'un connecteur." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ConnectorDetail,
});

type Action = Row<"connector_actions">;
interface ActionDraft {
  id?: string;
  name: string;
  description: string;
  method: string;
  path: string;
  schema: string;
  output_note: string;
  error_note: string;
  requires_confirmation: boolean;
}
const EMPTY_SCHEMA = '{\n  "type": "object",\n  "properties": {},\n  "required": []\n}';

function ConnectorDetail() {
  const { connectorId } = Route.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const saveSecret = useServerFn(saveConnectorSecret);
  const test = useServerFn(testConnector);
  const del = useServerFn(deleteConnector);
  const { data, isLoading } = useQuery({
    queryKey: ["connector", connectorId],
    queryFn: async () => {
      const [{ data: c }, { data: actions }, { data: agents }, { data: links }, { data: feat }] =
        await Promise.all([
          db.from("connectors").select("*").eq("id", connectorId).maybeSingle(),
          db.from("connector_actions").select("*").eq("connector_id", connectorId).order("name"),
          db.from("agents").select("id,name,avatar").eq("archived", false).order("name"),
          db.from("agent_connectors").select("agent_id").eq("connector_id", connectorId),
          db.from("platform_settings").select("value").eq("key", "features").maybeSingle(),
        ]);
      const f = feat?.value;
      return {
        c,
        actions: actions ?? [],
        agents: agents ?? [],
        linked: new Set((links ?? []).map((l) => l.agent_id)),
        sharing: !(
          typeof f === "object" &&
          f !== null &&
          !Array.isArray(f) &&
          f["connector_sharing"] === false
        ),
      };
    },
  });
  const c = data?.c;
  const [form, setForm] = useState<{
    name: string;
    description: string;
    base_url: string;
    auth_type: string;
    header_name: string;
    param_name: string;
    username: string;
    domains: string;
    note: string;
    confirm_all: boolean;
  } | null>(null);
  const [secret, setSecret] = useState("");
  const [draft, setDraft] = useState<ActionDraft | null>(null);
  const [testing, setTesting] = useState<{ action: Action | null; args: string } | null>(null);
  const [result, setResult] = useState<{ ok: boolean; detail: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [json, setJson] = useState<string | null>(null);

  useEffect(() => {
    if (!c) return;
    const cfg = (
      typeof c.auth_config === "object" && c.auth_config !== null && !Array.isArray(c.auth_config)
        ? c.auth_config
        : {}
    ) as Record<string, unknown>;
    const lim = (
      typeof c.limits === "object" && c.limits !== null && !Array.isArray(c.limits) ? c.limits : {}
    ) as Record<string, unknown>;
    setForm({
      name: c.name,
      description: c.description,
      base_url: c.base_url,
      auth_type: c.auth_type,
      header_name: String(cfg["header_name"] ?? ""),
      param_name: String(cfg["param_name"] ?? ""),
      username: String(cfg["username"] ?? ""),
      domains: c.allowed_domains.join(", "),
      note: String(lim["note"] ?? ""),
      confirm_all: lim["confirm_all"] === true,
    });
  }, [c]);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["connector", connectorId] });
    void qc.invalidateQueries({ queryKey: ["connectors"] });
  };

  if (isLoading) return <div className="skeleton-shimmer h-64 rounded-2xl" />;
  if (!c || !form)
    return (
      <p className="p-8 text-center text-muted-foreground">
        Connecteur introuvable.{" "}
        <Link to="/connectors" className="text-electric underline">
          Retour
        </Link>
      </p>
    );
  const isMcp = c.type === "mcp";
  const currentDef = () => ({
    name: c.name,
    description: c.description,
    icon: c.icon,
    type: c.type,
    base_url: c.base_url,
    auth_type: c.auth_type,
    auth_config: c.auth_config,
    allowed_domains: c.allowed_domains,
    limits: c.limits,
    actions: (data?.actions ?? []).map((a) => ({
      name: a.name,
      description: a.description,
      method: a.method,
      path: a.path,
      params_schema: a.params_schema,
      output_note: a.output_note,
      error_note: a.error_note,
      requires_confirmation: a.requires_confirmation,
    })),
  });

  async function saveInfo() {
    if (!form || !c) return;
    try {
      const auth_config: Record<string, string> = {};
      if (form.auth_type === "header") auth_config["header_name"] = form.header_name;
      if (form.auth_type === "query") auth_config["param_name"] = form.param_name;
      if (form.auth_type === "basic") auth_config["username"] = form.username;
      const parsed = definitionSchema.omit({ actions: true }).parse({
        name: form.name,
        description: form.description,
        icon: c.icon,
        type: c.type,
        base_url: form.base_url,
        auth_type: form.auth_type,
        auth_config,
        allowed_domains: form.domains
          .split(",")
          .map((d) => d.trim())
          .filter(Boolean),
        limits: {
          ...(form.note ? { note: form.note } : {}),
          ...(isMcp ? { confirm_all: form.confirm_all } : {}),
        },
      });
      const { error } = await db
        .from("connectors")
        .update({ ...parsed, limits: parsed.limits as Json })
        .eq("id", c.id);
      if (error) throw error;
      toast.success("Connecteur enregistré.");
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }
  async function saveAction(d: ActionDraft) {
    try {
      const parsed: ActionDefinition = actionSchema.parse({
        name: d.name,
        description: d.description,
        method: d.method,
        path: d.path,
        params_schema: JSON.parse(d.schema),
        output_note: d.output_note,
        error_note: d.error_note,
        requires_confirmation: d.requires_confirmation,
      });
      const row = { ...parsed, params_schema: parsed.params_schema as Json };
      const { error } = d.id
        ? await db.from("connector_actions").update(row).eq("id", d.id)
        : await db.from("connector_actions").insert({ ...row, connector_id: connectorId });
      if (error) throw error;
      setDraft(null);
      refresh();
      toast.success("Action enregistrée.");
    } catch (e) {
      toast.error(e instanceof SyntaxError ? "Schéma JSON invalide." : errMsg(e));
    }
  }
  async function runTest() {
    if (!testing) return;
    setBusy(true);
    try {
      const args = testing.action
        ? (JSON.parse(testing.args || "{}") as Record<string, unknown>)
        : undefined;
      const r = await test({
        data: {
          connectorId,
          ...(testing.action ? { actionId: testing.action.id } : {}),
          ...(args ? { args } : {}),
        },
      });
      setResult(r);
      setTesting(null);
      refresh();
    } catch (e) {
      toast.error(e instanceof SyntaxError ? "Arguments JSON invalides." : errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  async function applyJson() {
    try {
      const def = definitionSchema.parse(JSON.parse(json ?? ""));
      const { actions, ...rest } = def;
      const { error } = await db
        .from("connectors")
        .update({ ...rest, limits: rest.limits as Json })
        .eq("id", connectorId);
      if (error) throw error;
      await db.from("connector_actions").delete().eq("connector_id", connectorId);
      if (actions.length)
        await db.from("connector_actions").insert(
          actions.map((a) => ({
            ...a,
            params_schema: a.params_schema as Json,
            connector_id: connectorId,
          })),
        );
      setJson(null);
      toast.success("Définition appliquée.");
      refresh();
    } catch (e) {
      toast.error(e instanceof SyntaxError ? "JSON invalide." : errMsg(e));
    }
  }
  const tpl = TEMPLATES.find((t) => t.definition.type === c.type);

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
        <Link to="/connectors">
          <ArrowLeft /> MS Connector Hub
        </Link>
      </Button>
      <PageHeader
        title={c.name}
        description={`${CONNECTOR_TYPES[c.type] ?? c.type} · créé ${fmtDate(c.created_at)}`}
        actions={
          <>
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={c.enabled}
                onCheckedChange={async (v) => {
                  await db.from("connectors").update({ enabled: v }).eq("id", c.id);
                  refresh();
                }}
              />{" "}
              Actif
            </label>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setTesting({ action: null, args: "" })}
            >
              <FlaskConical /> Tester la connexion
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setJson(JSON.stringify(currentDef(), null, 2))}
            >
              <FileJson /> Éditeur avancé
            </Button>
          </>
        }
      />

      {result && (
        <div
          className={`mb-4 rounded-2xl border p-4 text-sm ${result.ok ? "border-success/30 bg-success/10" : "border-destructive/30 bg-destructive/10"}`}
        >
          <p className="font-medium">{result.ok ? "Test réussi" : "Test échoué"}</p>
          <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap font-mono text-xs">
            {result.detail}
          </pre>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Informations et authentification">
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="n">Nom</Label>
              <Input
                id="n"
                maxLength={80}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="d">Description</Label>
              <Textarea
                id="d"
                rows={2}
                maxLength={500}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="u">
                {isMcp ? "Adresse du serveur MCP" : "Adresse de base"} (https)
              </Label>
              <Input
                id="u"
                className="font-mono text-xs"
                value={form.base_url}
                onChange={(e) => setForm({ ...form, base_url: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dom">Domaines supplémentaires autorisés</Label>
              <Input
                id="dom"
                placeholder="uploads.exemple.com, cdn.exemple.com"
                value={form.domains}
                onChange={(e) => setForm({ ...form, domains: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                Le domaine de l'adresse de base est toujours autorisé. Toute autre destination est
                refusée, y compris après redirection.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label>Authentification</Label>
              <Select
                value={form.auth_type}
                onValueChange={(v) => setForm({ ...form, auth_type: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(AUTH_TYPES)
                    .filter(([k]) => !isMcp || ["none", "bearer", "header"].includes(k))
                    .map(([k, v]) => (
                      <SelectItem key={k} value={k}>
                        {v}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            {form.auth_type === "header" && (
              <div className="space-y-1.5">
                <Label htmlFor="hn">Nom de l'en-tête</Label>
                <Input
                  id="hn"
                  placeholder="X-API-Key"
                  value={form.header_name}
                  onChange={(e) => setForm({ ...form, header_name: e.target.value })}
                />
              </div>
            )}
            {form.auth_type === "query" && (
              <div className="space-y-1.5">
                <Label htmlFor="pn">Nom du paramètre</Label>
                <Input
                  id="pn"
                  placeholder="api_key"
                  value={form.param_name}
                  onChange={(e) => setForm({ ...form, param_name: e.target.value })}
                />
              </div>
            )}
            {form.auth_type === "basic" && (
              <div className="space-y-1.5">
                <Label htmlFor="un">Identifiant</Label>
                <Input
                  id="un"
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="lim">Limites connues (information pour l'agent)</Label>
              <Input
                id="lim"
                placeholder="ex. 60 requêtes par minute"
                maxLength={200}
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
            </div>
            {isMcp && (
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={form.confirm_all}
                  onCheckedChange={(v) => setForm({ ...form, confirm_all: v })}
                />{" "}
                Demander confirmation avant chaque outil de ce serveur
              </label>
            )}
            <Button
              onClick={() => void saveInfo()}
              className="bg-brand border-0 text-primary-foreground"
            >
              <Save /> Enregistrer
            </Button>
          </div>
        </Section>

        <div className="space-y-4">
          <Section
            title="Secret"
            hint="Chiffré sur le serveur, jamais réaffiché, jamais partagé, exclu de toute définition exportée."
          >
            {form.auth_type === "none" ? (
              <p className="text-sm text-muted-foreground">
                Ce connecteur n'utilise pas d'authentification.
              </p>
            ) : (
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await saveSecret({ data: { connectorId, secret } });
                  if (r.ok) {
                    toast.success("Secret enregistré.");
                    setSecret("");
                    refresh();
                  } else toast.error(r.error);
                }}
              >
                <p className="text-sm">
                  {c.key_hint ? (
                    <Pill tone="ok">
                      <KeyRound className="size-3" /> Enregistré {c.key_hint}
                    </Pill>
                  ) : (
                    <Pill tone="warn">Aucun secret enregistré</Pill>
                  )}
                </p>
                <div className="space-y-1.5">
                  <Label htmlFor="sec">{tpl?.secretLabel ?? "Secret"}</Label>
                  <Input
                    id="sec"
                    type="password"
                    autoComplete="off"
                    required
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                  />
                </div>
                <Button type="submit" variant="secondary">
                  {c.key_hint ? "Remplacer le secret" : "Enregistrer le secret"}
                </Button>
              </form>
            )}
          </Section>
          <Section
            title="Agents autorisés"
            hint="Seuls les agents cochés peuvent utiliser ce connecteur."
          >
            {data?.agents.length ? (
              <ul className="grid gap-2 sm:grid-cols-2">
                {data.agents.map((a) => (
                  <li key={a.id}>
                    <label className="flex items-center gap-2 rounded-lg border border-border p-2 text-sm">
                      <Checkbox
                        checked={data.linked.has(a.id)}
                        onCheckedChange={async (v) => {
                          if (v)
                            await db
                              .from("agent_connectors")
                              .insert({ agent_id: a.id, connector_id: connectorId });
                          else
                            await db
                              .from("agent_connectors")
                              .delete()
                              .eq("agent_id", a.id)
                              .eq("connector_id", connectorId);
                          refresh();
                        }}
                      />
                      <span>{a.avatar}</span>
                      <span className="truncate">{a.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Aucun agent pour l'instant.</p>
            )}
          </Section>
          <Section title="Partage de la définition">
            <label className="flex items-start gap-3 text-sm">
              <Switch
                disabled={!data?.sharing}
                checked={c.is_shared}
                onCheckedChange={async (v) => {
                  await db.from("connectors").update({ is_shared: v }).eq("id", c.id);
                  refresh();
                  toast.success(
                    v ? "Définition partagée avec les membres." : "Définition redevenue privée.",
                  );
                }}
              />
              <span>
                <span className="flex items-center gap-1.5 font-medium">
                  <Share2 className="size-3.5" /> Partager la définition réutilisable
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {data?.sharing
                    ? "Les autres membres verront le nom, l'adresse, la description et les actions, puis saisiront leurs propres identifiants. Votre secret n'est jamais partagé."
                    : "Le partage est désactivé par l'administrateur."}
                </span>
              </span>
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  downloadBlob(
                    `${c.name.replace(/[^\w.-]+/g, "-")}.connector.json`,
                    new Blob([JSON.stringify(currentDef(), null, 2)], { type: "application/json" }),
                  )
                }
              >
                Exporter la définition (sans secret)
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                onClick={async () => {
                  const r = await del({ data: { id: c.id } });
                  if (r.ok) {
                    toast.success("Connecteur supprimé.");
                    void qc.invalidateQueries({ queryKey: ["connectors"] });
                    void navigate({ to: "/connectors" });
                  } else toast.error(r.error);
                }}
              >
                <Trash2 /> Supprimer le connecteur
              </Button>
            </div>
          </Section>
        </div>
      </div>

      <div className="mt-4">
        <Section
          title={isMcp ? "Outils du serveur MCP" : "Actions"}
          hint={
            isMcp
              ? "Les outils sont découverts auprès du serveur à chaque mission. Utilisez « Tester la connexion » pour les lister."
              : "Chaque action décrit une opération : méthode, chemin, paramètres, sortie, erreurs et besoin de confirmation. L'agent ne peut rien appeler d'autre."
          }
          actions={
            !isMcp ? (
              <Button
                size="sm"
                onClick={() =>
                  setDraft({
                    name: "",
                    description: "",
                    method: "GET",
                    path: "/",
                    schema: EMPTY_SCHEMA,
                    output_note: "",
                    error_note: "",
                    requires_confirmation: false,
                  })
                }
              >
                <Plus /> Ajouter une action
              </Button>
            ) : undefined
          }
        >
          {isMcp ? null : !data?.actions.length ? (
            <p className="text-sm text-muted-foreground">
              Aucune action. Ajoutez-en une pour que vos agents puissent utiliser ce connecteur.
            </p>
          ) : (
            <ul className="space-y-2">
              {data.actions.map((a) => (
                <li
                  key={a.id}
                  className="grid gap-2 rounded-xl border border-border bg-surface/60 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                >
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      <span className="font-mono">{a.name}</span>
                      <Pill tone={a.method === "GET" ? "info" : "warn"}>{a.method}</Pill>
                      {(a.requires_confirmation || a.method !== "GET") && (
                        <Pill tone="warn">
                          <ShieldAlert className="size-3" /> Confirmation
                        </Pill>
                      )}
                    </p>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">{a.path}</p>
                    {a.description && (
                      <p className="mt-1 text-xs text-muted-foreground">{a.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Switch
                      checked={a.enabled}
                      aria-label={`Activer ${a.name}`}
                      onCheckedChange={async (v) => {
                        await db.from("connector_actions").update({ enabled: v }).eq("id", a.id);
                        refresh();
                      }}
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setTesting({ action: a, args: "{}" })}
                    >
                      <FlaskConical /> Tester
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Modifier ${a.name}`}
                      onClick={() =>
                        setDraft({
                          id: a.id,
                          name: a.name,
                          description: a.description,
                          method: a.method,
                          path: a.path,
                          schema: JSON.stringify(a.params_schema, null, 2),
                          output_note: a.output_note,
                          error_note: a.error_note,
                          requires_confirmation: a.requires_confirmation,
                        })
                      }
                    >
                      <Pencil />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      aria-label={`Supprimer ${a.name}`}
                      onClick={async () => {
                        await db.from("connector_actions").delete().eq("id", a.id);
                        refresh();
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Modifier l'action" : "Nouvelle action"}</DialogTitle>
            <DialogDescription>
              Les paramètres entre accolades dans le chemin, par exemple{" "}
              <code>/items/{"{id}"}</code>, sont remplacés par l'agent ; les autres sont envoyés
              dans l'URL (GET, DELETE) ou en JSON.
            </DialogDescription>
          </DialogHeader>
          {draft && (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void saveAction(draft);
              }}
            >
              <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                <div className="space-y-1.5">
                  <Label htmlFor="an">Nom technique</Label>
                  <Input
                    id="an"
                    required
                    className="font-mono"
                    placeholder="list_items"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Méthode</Label>
                  <Select
                    value={draft.method}
                    onValueChange={(v) => setDraft({ ...draft, method: v })}
                  >
                    <SelectTrigger className="w-28">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
                        <SelectItem key={m} value={m}>
                          {m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ap">Chemin</Label>
                <Input
                  id="ap"
                  required
                  className="font-mono"
                  value={draft.path}
                  onChange={(e) => setDraft({ ...draft, path: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ad">Description (lue par l'agent)</Label>
                <Input
                  id="ad"
                  maxLength={500}
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="as">Schéma des paramètres (JSON Schema)</Label>
                <Textarea
                  id="as"
                  rows={8}
                  className="font-mono text-xs"
                  value={draft.schema}
                  onChange={(e) => setDraft({ ...draft, schema: e.target.value })}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ao">Format de sortie</Label>
                  <Input
                    id="ao"
                    maxLength={500}
                    placeholder="JSON : liste d'objets {id, name}"
                    value={draft.output_note}
                    onChange={(e) => setDraft({ ...draft, output_note: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ae">Erreurs possibles</Label>
                  <Input
                    id="ae"
                    maxLength={500}
                    placeholder="404 si introuvable, 429 si limite"
                    value={draft.error_note}
                    onChange={(e) => setDraft({ ...draft, error_note: e.target.value })}
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={draft.requires_confirmation}
                  onCheckedChange={(v) => setDraft({ ...draft, requires_confirmation: v })}
                />{" "}
                Toujours demander confirmation avant cette action
              </label>
              <p className="text-xs text-muted-foreground">
                Les actions d'écriture (POST, PUT, PATCH, DELETE) demandent déjà confirmation tant
                que l'agent a « Confirmer les actions sensibles » activé.
              </p>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
                  Annuler
                </Button>
                <Button type="submit" className="bg-brand border-0 text-primary-foreground">
                  Enregistrer
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!testing} onOpenChange={(o) => !o && setTesting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {testing?.action ? `Tester « ${testing.action.name} »` : "Tester la connexion"}
            </DialogTitle>
            <DialogDescription>
              {testing?.action
                ? testing.action.method === "GET"
                  ? "La requête réelle est envoyée au service avec votre secret."
                  : "Attention : cette action modifie réellement des données chez le service."
                : isMcp
                  ? "Interroge le serveur MCP et liste ses outils."
                  : "Vérifie que l'adresse est joignable et autorisée."}
            </DialogDescription>
          </DialogHeader>
          {testing?.action && (
            <div className="space-y-1.5">
              <Label htmlFor="ta">Arguments (JSON)</Label>
              <Textarea
                id="ta"
                rows={6}
                className="font-mono text-xs"
                value={testing.args}
                onChange={(e) => setTesting({ ...testing, args: e.target.value })}
              />
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setTesting(null)}>
              Annuler
            </Button>
            <Button
              disabled={busy}
              onClick={() => void runTest()}
              className="bg-brand border-0 text-primary-foreground"
            >
              {busy && <Loader2 className="animate-spin" />}Lancer le test
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={json !== null} onOpenChange={(o) => !o && setJson(null)}>
        <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Éditeur avancé</DialogTitle>
            <DialogDescription>
              Définition complète du connecteur. L'appliquer remplace les informations et toutes les
              actions. Le secret n'en fait pas partie.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={20}
            className="font-mono text-xs"
            value={json ?? ""}
            onChange={(e) => setJson(e.target.value)}
            aria-label="Définition JSON"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setJson(null)}>
              Annuler
            </Button>
            <Button
              className="bg-brand border-0 text-primary-foreground"
              onClick={() => void applyJson()}
            >
              Valider et appliquer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
