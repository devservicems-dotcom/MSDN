import { useState } from "react";
import { z } from "zod";
import type { ReactElement } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { auth } from "@/lib/firebase";
import { shopPath } from "@/lib/shop-api-client";

const keyReplySchema = z.object({ ok: z.literal(true), key: z.string().optional() }).strict();
const PERMISSION_CHOICES = [
  { id: "store.read", title: "Voir ma boutique", detail: "Consulter les informations de la boutique." },
  { id: "store.create", title: "Créer ma boutique", detail: "Première boutique gratuite pour tout membre inscrit ; deuxième boutique à 2 000 FCFA en paiement unique, VIP compris." },
  { id: "store.update", title: "Modifier ma boutique", detail: "Changer les textes, contacts, moyens activés et statut." },
  { id: "store.archive", title: "Archiver ma boutique", detail: "La mettre en pause après confirmation exacte; action réversible, commandes et historiques conservés." },
  { id: "store.delete", title: "Supprimer définitivement ma boutique", detail: "Supprimer la boutique et ses fiches produits après confirmation exacte. Les commandes payées et historiques financiers restent conservés." },
  { id: "products.read", title: "Voir mes produits", detail: "Lister les produits de ma boutique." },
  { id: "products.create", title: "Ajouter des produits", detail: "Créer les fiches produit, ou laisser Claude fabriquer et publier un e-book complet (PDF + couverture) en une demande. Cette seule autorisation suffit pour les e-books." },
  { id: "products.update", title: "Modifier mes produits", detail: "Changer les descriptions, prix, médias et options d’affiliation." },
  { id: "products.delete", title: "Retirer ou supprimer des produits", detail: "Retrait réversible, ou suppression définitive après confirmation exacte; les commandes passées gardent leur historique." },
  { id: "media.upload", title: "Gérer les images, les vidéos et les animations", detail: "Créer des SVG, changer l’avatar, importer des photos et vidéos, générer des motion designs par code, enregistrer les vidéos dans la boutique et joindre des fichiers numériques." },
  { id: "customers.read", title: "Suivre mes clients", detail: "Voir les commandes et statistiques client avec identifiants pseudonymisés; pas d’adresse, de téléphone ni de messages privés." },
  { id: "analytics.read", title: "Voir le trafic et obtenir des conseils", detail: "Consulter les vues et ventes, repérer les fiches à améliorer et demander à Claude des recommandations commerciales basées sur les données disponibles." },
  { id: "withdrawals.request", title: "Préparer une demande de retrait", detail: "Créer une demande en attente avec confirmation explicite, sur un moyen actif dans Fondateur; aucun paiement automatique." },
] as const;
type PermissionId = (typeof PERMISSION_CHOICES)[number]["id"];
const PERMISSION_PRESETS: ReadonlyArray<{ label: string; detail: string; ids: ReadonlyArray<PermissionId> }> = [
  { label: "Lecture seule", detail: "Claude regarde, ne modifie rien.", ids: ["store.read", "products.read"] },
  {
    label: "Produits et e-books",
    detail: "Ajouter et modifier des produits ou e-books, avec images et conseils.",
    ids: ["store.read", "products.read", "products.create", "products.update", "media.upload", "analytics.read"],
  },
  {
    label: "Vendeur complet",
    detail: "Boutique, produits, médias, clients et conseils. Sans suppression, archivage ni retrait d’argent.",
    ids: ["store.read", "store.update", "products.read", "products.create", "products.update", "media.upload", "customers.read", "analytics.read"],
  },
  {
    label: "Assistant créatif complet (recommandé)",
    detail: "Gérer la boutique et les produits, créer des e-books, médias et vidéos. Inclut l’archivage et la suppression définitive de la boutique après confirmation exacte. Aucun retrait d’argent.",
    ids: ["store.read", "store.create", "store.update", "store.archive", "store.delete", "products.read", "products.create", "products.update", "products.delete", "media.upload", "customers.read", "analytics.read"],
  },
  { label: "Tout autoriser", detail: "Toutes les autorisations, y compris suppression définitive de boutique et demande de retrait. Les actions destructives exigent toujours une confirmation exacte.", ids: PERMISSION_CHOICES.map((choice) => choice.id) },
];

export function ClaudeConnectorPanel({
  storeName,
  storeId,
}: {
  storeName: string;
  storeId: string;
}): ReactElement {
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState("");
  const [permissions, setPermissions] = useState<Array<PermissionId>>([...(PERMISSION_PRESETS[3]?.ids ?? [])]);
  const endpoint =
    typeof window === "undefined"
      ? shopPath(`/api/public/shop-mcp?store=${encodeURIComponent(storeId)}`)
      : `${window.location.origin}${shopPath(`/api/public/shop-mcp?store=${encodeURIComponent(storeId)}`)}`;

  async function manage(operation: "generate" | "revoke"): Promise<void> {
    setBusy(true);
    try {
      const user = auth().currentUser;
      if (user === null) {
        throw new Error("Reconnectez-vous à votre compte vendeur.");
      }
      const token = await user.getIdToken();
      const response = await fetch(shopPath("/api/public/shop-mcp?action=key"), {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(
          operation === "generate"
            ? permissions.length === PERMISSION_CHOICES.length
              ? { operation, preset: "full" }
              : { operation, permissions }
            : { operation },
        ),
        redirect: "manual",
      });
      const parsed = keyReplySchema.safeParse(await response.json());
      if (!response.ok || !parsed.success) {
        throw new Error("Opération refusée. Vérifiez votre session vendeur.");
      }
      if (operation === "generate" && parsed.data.key !== undefined) {
        setSecret(parsed.data.key);
        toast.success("Clé créée. Copiez-la maintenant : elle ne sera plus affichée.");
      } else {
        setSecret("");
        toast.success("Clé révoquée.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Connecteur indisponible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="max-w-3xl space-y-5 rounded-2xl border border-border bg-card p-5">
      <div className="space-y-2">
        <h2 className="text-lg font-semibold">Connecter Claude · {storeName}</h2>
        <p className="text-sm text-muted-foreground">
          Endpoint MCP distant en Streamable HTTP. Chaque opération est limitée à la boutique et aux
          produits de cette boutique, appartenant à votre compte vendeur. Les appels sont limités à 90 par minute et contrôlés côté serveur.
        </p>
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
          <strong>Connexion persistante :</strong> la clé API reste valable jusqu’à sa révocation ou sa
          rotation. MS CHOP ne redemande pas une nouvelle connexion vendeur pour chaque action.
          Claude peut toutefois afficher ses propres approbations d’outils selon l’application et
          les réglages du compte; MS CHOP ne peut pas les supprimer.
        </div>
      </div>
      <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3">
        <div>
          <h3 className="font-semibold">Autorisations accordées à Claude</h3>
          <p className="text-xs text-muted-foreground">Cochez uniquement les tâches que vous voulez déléguer. La nouvelle clé remplace et invalide immédiatement l’ancienne : après l’avoir générée, remettez-la dans le connecteur Claude, puis reconnectez-le (ou ouvrez une nouvelle conversation) pour que Claude voie les nouveaux outils.</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {PERMISSION_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="rounded-lg border border-primary/40 bg-primary/5 p-3 text-left text-sm hover:bg-primary/10"
              onClick={() => setPermissions([...preset.ids])}
            >
              <span className="block font-medium">{preset.label}</span>
              <span className="block text-xs text-muted-foreground">{preset.detail}</span>
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Choisissez un ensemble ci-dessus, puis ajustez au besoin. Archiver met la boutique en pause et reste réversible. Supprimer la boutique est définitif : ses fiches produits sont retirées, mais les commandes déjà payées, remboursements et historiques financiers sont conservés. Claude doit toujours fournir le nom exact de la boutique et la phrase « SUPPRIMER MA BOUTIQUE »; la coche seule ne déclenche jamais la suppression.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {PERMISSION_CHOICES.map((permission) => (
            <label key={permission.id} className="flex min-w-0 cursor-pointer items-start gap-3 rounded-lg border border-border bg-background p-3 text-sm">
              <Checkbox
                className="mt-0.5"
                checked={permissions.includes(permission.id)}
                onCheckedChange={(checked) => setPermissions((current) => checked === true ? [...current, permission.id] : current.filter((item) => item !== permission.id))}
                aria-label={permission.title}
              />
              <span className="min-w-0">
                <span className="block font-medium">{permission.title}</span>
                <span className="block text-xs text-muted-foreground">{permission.detail}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{permissions.length} autorisation(s) sélectionnée(s)</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => setPermissions(["store.read", "products.read"])}>Réinitialiser en lecture seule</Button>
        </div>
      </div>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">Endpoint MCP</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void navigator.clipboard
                .writeText(endpoint)
                .then(() => toast.success("Lien MCP copié"))
                .catch(() => toast.error("Copie impossible. Sélectionnez le lien pour le copier."));
            }}
          >
            Copier le lien
          </Button>
        </div>
        <code className="block break-all rounded-lg bg-muted p-3 text-xs">{endpoint}</code>
      </div>
      <div className="space-y-1">
        <p className="text-sm font-medium">Configuration dans Claude</p>
        <ol className="list-inside list-decimal space-y-1 text-sm text-muted-foreground">
          <li>
            Ajouter un Custom Connector distant et coller l’endpoint ci-dessus (transport Streamable
            HTTP).
          </li>
          <li>Choisir « No sign in » : la clé x-api-key authentifie le vendeur.</li>
          <li>
            Dans « Request headers », ajouter <code>x-api-key</code> avec la clé créée ci-dessous.
          </li>
        </ol>
        <p className="text-xs text-muted-foreground">
          Connecteur : {storeName}. Claude ne voit que les outils correspondant aux autorisations cochées. Le retrait ou la suppression définitive d’un produit, l’archivage boutique et les demandes de retrait nécessitent une phrase de confirmation exacte. La boutique ne peut être créée que si l’accès VIP ou l’achat est confirmé. Les produits retirés et les boutiques archivées restent récupérables; une suppression définitive de produit est irréversible, mais les commandes et historiques financiers ne sont jamais supprimés. Les demandes de retrait restent en attente de validation par l’équipe.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={busy || permissions.length === 0}
          onClick={() => {
            void manage("generate");
          }}
        >
          Générer / faire tourner la clé
        </Button>
        <Button
          disabled={busy}
          variant="outline"
          onClick={() => {
            void manage("revoke");
          }}
        >
          Révoquer la clé
        </Button>
      </div>
      {secret !== "" && (
        <div className="space-y-2 rounded-xl border border-primary/40 bg-primary/5 p-3">
          <p className="text-sm font-semibold">
            Copiez cette clé maintenant — affichée une seule fois.
          </p>
          <code className="block select-all break-all rounded-lg bg-background p-3 text-sm">
            {secret}
          </code>
          <Button
            variant="outline"
            onClick={() => {
              void navigator.clipboard
                .writeText(secret)
                .then(() => toast.success("Clé copiée"))
                .catch(() => toast.error("Copie impossible. Sélectionnez la clé pour la copier."));
            }}
          >
            Copier la clé
          </Button>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Firebase ne conserve que le SHA-256 de la clé. Une rotation invalide immédiatement
        l’ancienne clé. Ne partagez pas ce credential.
      </p>
    </section>
  );
}
