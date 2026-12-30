import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Cable, Download, FileJson, Lock, Plus, Share2 } from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { CONNECTOR_TYPES, definitionSchema, TEMPLATES } from "@/lib/core/connector-templates";
import { createFromDefinition } from "@/lib/connector-client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, errMsg, fmtDate, PageHeader, Pill } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/connectors/")({
  head: () => ({
    meta: [
      { title: "MS Connector Hub — MS AGENT STUDIO" },
      {
        name: "description",
        content: "Connectez vos API, serveurs MCP, GitHub, Cloudflare et webhooks à vos agents.",
      },
      { property: "og:title", content: "MS Connector Hub — MS AGENT STUDIO" },
      { property: "og:description", content: "Centre universel de connecteurs." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Connectors,
});

function Connectors() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [wizard, setWizard] = useState<{
    step: number;
    templateId: string;
    name: string;
    description: string;
    baseUrl: string;
  } | null>(null);
  const [advanced, setAdvanced] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ["connectors"],
    queryFn: async () => {
      const [{ data: rows }, { data: actions }] = await Promise.all([
        db.from("connectors").select("*").order("created_at"),
        db.from("connector_actions").select("*"),
      ]);
      return { rows: rows ?? [], actions: actions ?? [] };
    },
  });
  const mine = (data?.rows ?? []).filter((c) => c.user_id === user?.id);
  const shared = (data?.rows ?? []).filter((c) => c.is_shared && c.user_id !== user?.id);
  const tpl = TEMPLATES.find((t) => t.id === wizard?.templateId);

  async function finishWizard() {
    if (!wizard || !tpl) return;
    try {
      const def = definitionSchema.parse({
        ...tpl.definition,
        name: wizard.name || tpl.definition.name,
        description: wizard.description || tpl.definition.description,
        base_url: wizard.baseUrl || tpl.definition.base_url,
      });
      const id = await createFromDefinition(def);
      toast.success("Connecteur créé. Ajoutez maintenant votre secret et testez-le.");
      setWizard(null);
      void qc.invalidateQueries({ queryKey: ["connectors"] });
      void navigate({ to: "/connectors/$connectorId", params: { connectorId: id } });
    } catch (e) {
      toast.error(errMsg(e));
    }
  }
  async function applyAdvanced() {
    try {
      const def = definitionSchema.parse(JSON.parse(advanced ?? ""));
      const id = await createFromDefinition(def);
      setAdvanced(null);
      toast.success("Connecteur créé depuis la définition.");
      void qc.invalidateQueries({ queryKey: ["connectors"] });
      void navigate({ to: "/connectors/$connectorId", params: { connectorId: id } });
    } catch (e) {
      toast.error(e instanceof SyntaxError ? "JSON invalide." : errMsg(e));
    }
  }
  async function install(id: string) {
    const c = (data?.rows ?? []).find((x) => x.id === id);
    if (!c) return;
    try {
      const def = definitionSchema.parse({
        ...c,
        actions: (data?.actions ?? []).filter((a) => a.connector_id === id),
      });
      const newId = await createFromDefinition(def, id);
      toast.success("Définition installée. Configurez vos propres identifiants.");
      void qc.invalidateQueries({ queryKey: ["connectors"] });
      void navigate({ to: "/connectors/$connectorId", params: { connectorId: newId } });
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Capacités"
        title="MS Connector Hub"
        description="Branchez vos propres services à vos agents. Chaque action est décrite explicitement, validée, limitée à ses domaines, et vos secrets restent privés."
        actions={
          <>
            <Button
              className="bg-brand tap border-0 text-primary-foreground"
              onClick={() =>
                setWizard({ step: 0, templateId: "rest", name: "", description: "", baseUrl: "" })
              }
            >
              <Plus /> Créer un connecteur
            </Button>
            <Button
              variant="outline"
              onClick={() => setAdvanced(JSON.stringify(TEMPLATES[0]?.definition ?? {}, null, 2))}
            >
              <FileJson /> Éditeur avancé
            </Button>
          </>
        }
      />
      <Tabs defaultValue="mine">
        <TabsList>
          <TabsTrigger value="mine">Mes connecteurs ({mine.length})</TabsTrigger>
          <TabsTrigger value="shared">Définitions partagées ({shared.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="mine" className="mt-4">
          {isLoading ? (
            <div className="skeleton-shimmer h-32 rounded-2xl" />
          ) : !mine.length ? (
            <EmptyState
              icon={Cable}
              title="Aucun connecteur"
              text="Partez d'un modèle (GitHub, Cloudflare, webhook, MCP) ou décrivez votre propre API REST."
            />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {mine.map((c, i) => (
                <li key={c.id}>
                  <Link
                    to="/connectors/$connectorId"
                    params={{ connectorId: c.id }}
                    className="glass card-interactive animate-rise block rounded-2xl p-4"
                    style={{ animationDelay: `${i * 40}ms` }}
                  >
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                      <h3 className="truncate font-semibold">{c.name}</h3>
                      {c.enabled ? <Pill tone="ok">Actif</Pill> : <Pill>Désactivé</Pill>}
                    </div>
                    <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                      {c.base_url}
                    </p>
                    <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">
                      {c.description || "Sans description."}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <Pill tone="info">{CONNECTOR_TYPES[c.type] ?? c.type}</Pill>
                      <Pill>
                        {(data?.actions ?? []).filter((a) => a.connector_id === c.id).length}{" "}
                        action(s)
                      </Pill>
                      {c.auth_type !== "none" &&
                        (c.key_hint ? (
                          <Pill tone="ok">
                            <Lock className="size-3" /> Secret {c.key_hint}
                          </Pill>
                        ) : (
                          <Pill tone="warn">Secret manquant</Pill>
                        ))}
                      {c.is_shared && (
                        <Pill tone="info">
                          <Share2 className="size-3" /> Définition partagée
                        </Pill>
                      )}
                      {c.last_test_status === "error" && (
                        <Pill tone="error">Dernier test échoué</Pill>
                      )}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
        <TabsContent value="shared" className="mt-4">
          {!shared.length ? (
            <EmptyState
              icon={Share2}
              title="Aucune définition partagée"
              text="Quand un membre partage la définition d'un connecteur, elle apparaît ici. Seule la description des actions est partagée : jamais les clés, jetons ou comptes."
            />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {shared.map((c) => (
                <li key={c.id} className="glass rounded-2xl p-4">
                  <h3 className="truncate font-semibold">{c.name}</h3>
                  <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                    {c.base_url}
                  </p>
                  <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{c.description}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <Pill tone="info">{CONNECTOR_TYPES[c.type] ?? c.type}</Pill>
                    <Pill>
                      {(data?.actions ?? []).filter((a) => a.connector_id === c.id).length}{" "}
                      action(s)
                    </Pill>
                    <Pill>{fmtDate(c.created_at)}</Pill>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-3"
                    onClick={() => void install(c.id)}
                  >
                    <Download /> Installer avec mes identifiants
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
      </Tabs>

      <div className="mt-6 grid gap-3 md:grid-cols-2">
        <div className="rounded-2xl border border-border bg-surface/50 p-4 text-sm">
          <p className="flex items-center gap-2 font-medium">
            Connexion OAuth 2.0 automatique <Pill>Non disponible</Pill>
          </p>
          <p className="mt-1.5 text-muted-foreground">
            Chaque service exige l'enregistrement d'une application OAuth propre. En attendant,
            utilisez un jeton d'accès personnel du service, enregistré comme secret du connecteur.
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-surface/50 p-4 text-sm">
          <p className="flex items-center gap-2 font-medium">
            Webhooks entrants <Pill>Non disponible</Pill>
          </p>
          <p className="mt-1.5 text-muted-foreground">
            Déclencher un agent depuis un service externe n'est pas encore proposé. Les webhooks
            sortants fonctionnent.
          </p>
        </div>
      </div>

      <Dialog open={!!wizard} onOpenChange={(o) => !o && setWizard(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Assistant de création · étape {(wizard?.step ?? 0) + 1} / 2</DialogTitle>
            <DialogDescription>
              {wizard?.step === 0
                ? "Choisissez un point de départ."
                : "Nommez votre connecteur. Vous compléterez l'authentification et les actions sur la page suivante."}
            </DialogDescription>
          </DialogHeader>
          {wizard?.step === 0 && (
            <div className="grid gap-2">
              {TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setWizard({ ...wizard, templateId: t.id })}
                  className={`tap rounded-xl border p-3 text-left transition-colors ${wizard.templateId === t.id ? "border-electric bg-electric/10" : "border-border hover:border-electric/40"}`}
                >
                  <p className="text-sm font-semibold">{t.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {t.hint}
                    {t.definition.actions.length
                      ? ` · ${t.definition.actions.length} action(s) prêtes`
                      : ""}
                  </p>
                </button>
              ))}
            </div>
          )}
          {wizard?.step === 1 && tpl && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="wn">Nom</Label>
                <Input
                  id="wn"
                  maxLength={80}
                  placeholder={tpl.definition.name || "Mon API"}
                  value={wizard.name}
                  onChange={(e) => setWizard({ ...wizard, name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wd">Description</Label>
                <Input
                  id="wd"
                  maxLength={300}
                  value={wizard.description}
                  onChange={(e) => setWizard({ ...wizard, description: e.target.value })}
                />
              </div>
              {tpl.definition.base_url === "https://" && (
                <div className="space-y-1.5">
                  <Label htmlFor="wu">
                    {tpl.id === "mcp"
                      ? "Adresse du serveur MCP (https)"
                      : "Adresse de base (https)"}
                  </Label>
                  <Input
                    id="wu"
                    placeholder="https://api.exemple.com"
                    value={wizard.baseUrl}
                    onChange={(e) => setWizard({ ...wizard, baseUrl: e.target.value })}
                  />
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            {wizard?.step === 1 && (
              <Button variant="ghost" onClick={() => setWizard({ ...wizard, step: 0 })}>
                Retour
              </Button>
            )}
            {wizard?.step === 0 ? (
              <Button
                className="bg-brand border-0 text-primary-foreground"
                onClick={() => wizard && setWizard({ ...wizard, step: 1 })}
              >
                Continuer
              </Button>
            ) : (
              <Button
                className="bg-brand border-0 text-primary-foreground"
                onClick={() => void finishWizard()}
              >
                Créer le connecteur
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={advanced !== null} onOpenChange={(o) => !o && setAdvanced(null)}>
        <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Éditeur avancé</DialogTitle>
            <DialogDescription>
              Collez ou écrivez une définition complète en JSON. Elle est validée avant création ;
              aucun secret ne doit y figurer.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={18}
            className="font-mono text-xs"
            value={advanced ?? ""}
            onChange={(e) => setAdvanced(e.target.value)}
            aria-label="Définition JSON"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAdvanced(null)}>
              Annuler
            </Button>
            <Button
              className="bg-brand border-0 text-primary-foreground"
              onClick={() => void applyAdvanced()}
            >
              Valider et créer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
