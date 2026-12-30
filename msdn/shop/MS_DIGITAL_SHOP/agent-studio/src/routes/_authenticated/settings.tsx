import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Link2, Wallet } from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { getMsdnConfig } from "@/lib/msdn.functions";
import { audit } from "@/lib/client-actions";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { fmtDate, PageHeader, Pill, Section } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Paramètres — MS AGENT STUDIO" },
      {
        name: "description",
        content: "Dépenses, affichage, profil et connexion MS DIGITAL NETWORK.",
      },
      { property: "og:title", content: "Paramètres — MS AGENT STUDIO" },
      { property: "og:description", content: "Paramètres du compte." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Settings,
});

function Settings() {
  const { user } = useAuth();
  const uid = user?.id ?? "";
  const qc = useQueryClient();
  const cfgFn = useServerFn(getMsdnConfig);
  const { data } = useQuery({
    queryKey: ["settings-page", uid],
    queryFn: async () => {
      const [{ data: baseSettings }, { data: poolSetting, error: poolError }, { data: p }, { data: link }, cfg] = await Promise.all([
        db.from("user_settings").select("user_id,free_only,spend_cap_usd,reduce_motion,language,updated_at").eq("user_id", uid).maybeSingle(),
        db.from("user_settings").select("provider_failover_enabled").eq("user_id", uid).maybeSingle(),
        db.from("profiles").select("display_name,email").eq("id", uid).maybeSingle(),
        db.from("msdn_links").select("email,linked_at").eq("user_id", uid).maybeSingle(),
        cfgFn(),
      ]);
      const s = baseSettings
        ? { ...baseSettings, provider_failover_enabled: poolSetting?.provider_failover_enabled === true }
        : null;
      const poolMigrationMissing = !!poolError && /no such column:\s*provider_failover_enabled/i.test(poolError.message);
      return { s, p, link, cfg, poolMigrationMissing };
    },
  });
  const [cap, setCap] = useState("0");
  const [name, setName] = useState("");
  const [report, setReport] = useState({ subject: "", message: "" });
  useEffect(() => {
    if (data?.s) setCap(String(data.s.spend_cap_usd));
    if (data?.p) setName(data.p.display_name ?? "");
  }, [data?.s, data?.p]);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["settings-page"] });
    void qc.invalidateQueries({ queryKey: ["user-settings"] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  const patch = async (values: {
    free_only?: boolean;
    provider_failover_enabled?: boolean;
    spend_cap_usd?: number;
    reduce_motion?: boolean;
  }) => {
    const { error } = await db
      .from("user_settings")
      .update({ ...values, updated_at: new Date().toISOString() })
      .eq("user_id", uid);
    if (error) {
      if (/no such column:\s*provider_failover_enabled/i.test(error.message)) {
        toast.error(
          "La base D1 de MS AGENT STUDIO n'a pas encore reçu la migration 0003. Dans le dossier agent-studio, exécutez « npm run cf:migrate », puis rechargez cette page.",
          { duration: 12000 },
        );
      } else {
        toast.error(error.message);
      }
      return false;
    }
    void audit("settings_updated", undefined, values);
    refresh();
    return true;
  };
  const freeOnly = data?.s?.free_only ?? true;
  return (
    <>
      <PageHeader eyebrow="Suivi" title="Paramètres" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section
          title="Dépenses chez vos fournisseurs"
          hint="La plateforme ne facture pas les modèles : ce réglage décide seulement quels appels vos agents ont le droit d'envoyer."
        >
          <label className="flex items-start gap-3 text-sm">
            <Switch checked={freeOnly} onCheckedChange={(v) => void patch({ free_only: v })} />
            <span>
              <span className="font-medium">Mode « gratuit uniquement »</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Activé : seuls les modèles gratuits confirmés (ou une connexion déclarée en offre
                gratuite) sont appelés. Désactivé : mode mixte, les modèles gratuits sont essayés
                en priorité, puis les modèles payants admissibles peuvent prendre le relais si le
                plafond mensuel est supérieur à 0.
              </span>
            </span>
          </label>
          <div className={`mt-3 rounded-lg border p-3 text-xs ${freeOnly ? "border-border bg-surface/50 text-muted-foreground" : "border-amber-500/30 bg-amber-500/5 text-foreground"}`}>
            {freeOnly ? (
              <>
                <strong>Mode gratuit uniquement actif.</strong> Les modèles payants ne seront jamais
                appelés. Pour autoriser un secours payant, désactivez ce mode puis définissez un
                plafond mensuel.
              </>
            ) : (
              <>
                <strong>Mode mixte actif.</strong> Le routeur privilégie les modèles gratuits, puis
                essaie les modèles payants autorisés si nécessaire. À 0 USD, aucun appel payant
                n'est autorisé. Les limites par agent restent également appliquées.
              </>
            )}
          </div>
          <form
            className="mt-4 space-y-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(cap);
              if (!Number.isFinite(n) || n < 0) return void toast.error("Montant invalide.");
              void patch({ spend_cap_usd: n }).then(() => toast.success("Plafond enregistré."));
            }}
          >
            <Label htmlFor="cap">Plafond de dépense mensuel estimé (USD)</Label>
            <div className="flex gap-2">
              <Input
                id="cap"
                type="number"
                min={0}
                step="0.01"
                disabled={freeOnly}
                className="max-w-40"
                value={cap}
                onChange={(e) => setCap(e.target.value)}
              />
              <Button type="submit" variant="secondary" disabled={freeOnly}>
                Enregistrer
              </Button>
            </div>
            <p className="flex gap-1.5 text-xs text-muted-foreground">
              <Wallet className="mt-0.5 size-3.5 shrink-0 text-electric" />
              {freeOnly
                ? "Désactivez le mode gratuit pour autoriser des dépenses. Le plafond vaut 0 par défaut."
                : "À 0, aucun appel payant n'est autorisé. Le suivi repose sur les tarifs publiés par l'API ; un modèle sans tarif connu n'est pas comptabilisé : surveillez votre compte fournisseur."}
            </p>
          </form>
        </Section>

        <Section
          title="Pool automatique multi-fournisseurs"
          hint="Optionnel : chaque membre peut décider si ses agents doivent passer à d'autres connexions API lorsqu'un fournisseur atteint une limite."
        >
          {data?.poolMigrationMissing ? (
            <div className="mb-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
              <strong>Migration D1 0003 requise.</strong> Le reste de Studio reste utilisable, mais le pool automatique ne peut pas être activé tant que cette colonne n'existe pas. Dans le dossier agent-studio, exécutez <code>npm run cf:migrate</code>, vérifiez avec <code>npm run cf:migrations:list</code>, puis rechargez cette page.
            </div>
          ) : null}
          <label className="flex items-start gap-3 text-sm">
            <Switch
              disabled={!!data?.poolMigrationMissing}
              checked={data?.s?.provider_failover_enabled ?? false}
              onCheckedChange={(v) =>
                void patch({ provider_failover_enabled: v }).then((saved) => {
                  if (saved)
                    toast.success(
                      v ? "Pool multi-fournisseurs activé." : "Pool multi-fournisseurs désactivé.",
                    );
                })
              }
            />
            <span>
              <span className="font-medium">Autoriser le secours entre toutes mes connexions</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Après le modèle principal et les secours déjà choisis dans un agent, Studio peut
                essayer séquentiellement les modèles compatibles de vos connexions actives : les
                clés du fournisseur principal sont tentées l'une après l'autre, puis les autres
                fournisseurs. Aucune clé n'est partagée avec un autre membre.
              </span>
            </span>
          </label>
          <div className="mt-3 rounded-lg border border-border bg-surface/50 p-3 text-xs text-muted-foreground">
            Le basculement ne se fait qu'en cas de quota, clé refusée, crédit insuffisant ou panne
            temporaire. Vos règles « gratuit uniquement », plafond mensuel et limite de coût par
            agent restent appliquées. Les agents en routage automatique conservent leur propre
            comportement, même lorsque cette option est désactivée.
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Ajoutez vos clés dans <strong>Mes connexions</strong>, puis testez-les pour découvrir
            leurs modèles. Désactivez cette option pour que les agents configurés en mode manuel
            restent strictement limités aux modèles que vous avez sélectionnés.
          </p>
        </Section>

        <Section title="Affichage">
          <label className="flex items-start gap-3 text-sm">
            <Switch
              checked={data?.s?.reduce_motion ?? false}
              onCheckedChange={(v) => void patch({ reduce_motion: v })}
            />
            <span>
              <span className="font-medium">Réduire les animations</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Recommandé sur les téléphones modestes. Le réglage « réduire les animations » de
                votre appareil est aussi respecté automatiquement.
              </span>
            </span>
          </label>
          <form
            className="mt-5 space-y-1.5"
            onSubmit={async (e) => {
              e.preventDefault();
              const { error } = await db
                .from("profiles")
                .update({ display_name: name.trim().slice(0, 80) })
                .eq("id", uid);
              if (error) toast.error(error.message);
              else toast.success("Profil enregistré.");
            }}
          >
            <Label htmlFor="dn">Nom affiché</Label>
            <div className="flex gap-2">
              <Input
                id="dn"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Button type="submit" variant="secondary">
                Enregistrer
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Compte : {user?.email}</p>
          </form>
        </Section>

        <Section
          title="Connexion MS DIGITAL NETWORK"
          hint="L'accès à MS AGENT STUDIO se fait uniquement avec votre compte MSDN vérifié."
        >
          {data?.link ? (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <Pill tone="ok">
                <Link2 className="size-3" /> Actif
              </Pill>
              {data.link.email} · depuis {fmtDate(data.link.linked_at)}
            </p>
          ) : !data?.cfg.enabled ? (
            <p className="text-sm text-muted-foreground">
              <Pill tone="warn">Nécessite configuration</Pill> La passerelle est prête mais la clé
              web publique du projet MSDN n'a pas encore été renseignée par l'administrateur.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Connectez-vous une fois avec votre compte MSDN vérifié; il sera automatiquement
              associé à votre profil existant si l'adresse e-mail correspond.
            </p>
          )}
        </Section>

        <Section
          title="Signaler un problème"
          hint="Votre message est transmis à l'administrateur de la plateforme."
        >
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const { error } = await db.from("reports").insert({
                subject: report.subject.trim().slice(0, 120),
                message: report.message.trim().slice(0, 2000),
              });
              if (error) toast.error(error.message);
              else {
                toast.success("Signalement envoyé.");
                setReport({ subject: "", message: "" });
              }
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="rs">Sujet</Label>
              <Input
                id="rs"
                required
                maxLength={120}
                value={report.subject}
                onChange={(e) => setReport({ ...report, subject: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rm">Message</Label>
              <Textarea
                id="rm"
                required
                rows={3}
                maxLength={2000}
                value={report.message}
                onChange={(e) => setReport({ ...report, message: e.target.value })}
              />
            </div>
            <Button type="submit" variant="secondary">
              Envoyer
            </Button>
          </form>
        </Section>
      </div>
    </>
  );
}
