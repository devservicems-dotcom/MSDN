import { createFileRoute, Link } from "@tanstack/react-router";
import { BookOpen, CheckCircle2, Cpu, Download, ShieldCheck, Smartphone, Wallet } from "lucide-react";
import { PageHeader, Pill, Section } from "@/components/app/ui";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/documentation")({
  head: () => ({
    meta: [
      { title: "Documentation — MS AGENT STUDIO" },
      {
        name: "description",
        content: "Guide complet des modèles gratuits et payants, du routage par lots et de l'installation du Runner Android dans Termux.",
      },
    ],
  }),
  component: Documentation,
});

const TermuxCommand = ({ children }: { children: string }) => (
  <pre className="overflow-x-auto rounded-lg border border-border bg-background p-3 text-xs leading-5 text-foreground">
    <code>{children}</code>
  </pre>
);

function Documentation() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Centre d'aide"
        title="Documentation MS AGENT STUDIO"
        description="Guide complet pour le catalogue multi-fournisseurs, les modèles gratuits et payants, le routage automatique et la connexion Android avec Termux."
      />

      <Section title="1. Catalogue de modèles : aucun plafond arbitraire" hint="L'application lit tout le catalogue synchronisé de vos connexions, dans la limite technique de pagination et de sécurité.">
        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-border bg-surface/60 p-4">
            <Cpu className="size-5 text-electric" />
            <p className="mt-2 font-semibold">Tous vos fournisseurs</p>
            <p className="mt-1 text-xs text-muted-foreground">OpenRouter, OpenAI, Anthropic, Gemini, Groq, NVIDIA, Mistral, DeepSeek, Cloudflare, Hugging Face et fournisseurs personnalisés.</p>
          </div>
          <div className="rounded-xl border border-border bg-surface/60 p-4">
            <BookOpen className="size-5 text-electric" />
            <p className="mt-2 font-semibold">Tout le catalogue</p>
            <p className="mt-1 text-xs text-muted-foreground">Les modèles disponibles sont récupérés et stockés par connexion. Les listes paginées Gemini, Anthropic et Cloudflare sont parcourues page par page.</p>
          </div>
          <div className="rounded-xl border border-border bg-surface/60 p-4">
            <CheckCircle2 className="size-5 text-electric" />
            <p className="mt-2 font-semibold">Filtres transparents</p>
            <p className="mt-1 text-xs text-muted-foreground">Un modèle peut être écarté s'il est indisponible, désactivé, incompatible avec la tâche ou non autorisé par le budget.</p>
          </div>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">Le nombre affiché dans le chat distingue désormais le total de modèles enregistrés, les modèles texte disponibles, les candidats admissibles et les connexions utilisées. Si l'application affiche 20 candidats sur 400 modèles du catalogue, cela signifie que 380 ne passent pas les filtres : consultez la page Catalogue des modèles, la disponibilité des connexions et les paramètres de dépenses.</p>
        <p className="mt-2 text-sm text-muted-foreground">Pour synchroniser le catalogue : ouvrez Fournisseurs IA, ajoutez ou activez chaque connexion, choisissez correctement son mode de facturation puis lancez « Tester » pour découvrir et enregistrer ses modèles. Répétez pour chaque fournisseur ; la page Catalogue des modèles affiche ensuite le total et permet de filtrer par connexion, capacité, disponibilité et gratuité.</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary"><Link to="/providers">Ouvrir les fournisseurs IA</Link></Button>
          <Button asChild variant="secondary"><Link to="/models">Ouvrir le catalogue des modèles</Link></Button>
        </div>
      </Section>

      <Section title="2. Modèles gratuits ET payants" hint="Le mode mixte permet d'utiliser les deux catégories, sous contrôle de votre budget.">
        <div className="rounded-xl border border-border bg-surface/60 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <strong>Mode gratuit uniquement activé</strong>
            <Pill tone="ok">Sans appels payants</Pill>
          </div>
          <p className="text-sm text-muted-foreground">Seuls les modèles dont la gratuité est confirmée, ou une connexion explicitement déclarée en offre gratuite, peuvent être utilisés. Les modèles payants sont bloqués.</p>
          <div className="border-t border-border pt-3">
            <div className="flex items-center justify-between gap-2">
              <strong>Mode mixte activé</strong>
              <Pill tone="warn">Budget requis</Pill>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">Désactivez « gratuit uniquement » dans Paramètres, puis définissez un plafond mensuel supérieur à 0 USD. Le routeur essaie les modèles gratuits en priorité, puis peut essayer les modèles payants admissibles comme secours ou selon le modèle principal choisi.</p>
          </div>
          <div className="border-t border-border pt-3 flex items-start gap-2 text-sm">
            <Wallet className="mt-0.5 size-4 shrink-0 text-electric"/>
            <p>Le plafond mensuel et le plafond individuel de chaque agent restent appliqués avant les appels payants. À 0 USD, aucun modèle payant n'est appelé. Les fournisseurs qui ne publient pas leurs tarifs peuvent fournir un coût non mesurable ; leur compte et leur mode de facturation doivent être vérifiés.</p>
          </div>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">Pour les connexions dont l'API ne renseigne pas le statut gratuit/payent ou les tarifs, choisissez le bon mode de facturation dans la connexion fournisseur : « offre gratuite » ou « compte payant ». Ne déclarez pas une connexion payante comme gratuite. OpenRouter fournit généralement la tarification modèle par modèle ; les autres fournisseurs peuvent nécessiter une vérification manuelle.</p>
        <Button asChild variant="secondary"><Link to="/settings">Configurer les dépenses</Link></Button>
      </Section>

      <Section title="3. Routage automatique par lots de 6" hint="Six correspond à la taille d'un lot, pas à la limite globale du catalogue.">
        <div className="grid grid-cols-6 gap-1">
          {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-2 rounded bg-electric" />)}
        </div>
        <p className="mt-2 text-sm text-muted-foreground">Exemple avec 20 candidats admissibles : lot 1 = modèles 1 à 6 ; lot 2 = 7 à 12 ; lot 3 = 13 à 18 ; lot 4 = 19 à 20. Si les six premiers échouent, l'agent passe automatiquement au groupe suivant, sans action manuelle et sans reprendre les mêmes modèles inutilement.</p>
        <p className="mt-2 text-sm text-muted-foreground">Les modèles sont répartis entre les connexions fournisseurs. Une erreur 429 générique met en pause la connexion concernée pour la mission ; une limite explicitement indiquée « upstream » peut ne concerner qu'un modèle. Une erreur « Function id … DEGRADED » est traitée comme une incompatibilité d'outil du modèle.</p>
      </Section>

      <Section title="4. Installation complète du Runner Android dans Termux" hint="Le ZIP Android contient le connecteur Runner uniquement, pas le code source de l'application principale.">
        <div className="mb-3 flex flex-wrap gap-2">
          <Button asChild>
            <a href="/downloads/ms-agent-studio-runner-termux.zip" download>
              <Download className="mr-2 size-4"/> Télécharger le Runner Android
            </a>
          </Button>
        </div>
        <div className="space-y-4">
          <div>
            <strong className="text-sm">Étape A — Mettre à jour Termux</strong>
            <TermuxCommand>{`pkg update -y && pkg upgrade -y`}</TermuxCommand>
          </div>
          <div>
            <strong className="text-sm">Étape B — Installer les dépendances</strong>
            <TermuxCommand>{`pkg install nodejs python ffmpeg cloudflared termux-services openssl-tool curl unzip -y`}</TermuxCommand>
          </div>
          <div>
            <strong className="text-sm">Étape C — Autoriser l'accès au dossier Téléchargements (facultatif)</strong>
            <TermuxCommand>{`termux-setup-storage`}</TermuxCommand>
            <p className="mt-1 text-xs text-muted-foreground">Acceptez la permission Android seulement si le ZIP est dans le dossier Téléchargements partagé.</p>
          </div>
          <div>
            <strong className="text-sm">Étape D — Décompresser le Runner</strong>
            <TermuxCommand>{`unzip -o ~/storage/downloads/ms-agent-studio-runner-termux.zip -d ~/`}</TermuxCommand>
            <p className="mt-1 text-xs text-muted-foreground">Si votre navigateur a enregistré le ZIP sous un autre nom ou dossier, adaptez le chemin. Le dossier extrait doit être ~/MS-AGENT-STUDIO-RUNNER.</p>
          </div>
          <div>
            <strong className="text-sm">Étape E — Entrer dans le dossier</strong>
            <TermuxCommand>{`cd ~/MS-AGENT-STUDIO-RUNNER\nls -la`}</TermuxCommand>
          </div>
          <div>
            <strong className="text-sm">Étape F — Installer et démarrer le Runner</strong>
            <TermuxCommand>{`chmod +x *.sh\nbash install-termux.sh`}</TermuxCommand>
          </div>
          <div>
            <strong className="text-sm">Étape G — Obtenir l'URL HTTPS et le jeton</strong>
            <TermuxCommand>{`bash connect-termux.sh`}</TermuxCommand>
            <p className="mt-1 text-xs text-muted-foreground">Le script installe les services Runit, démarre le serveur sur 127.0.0.1:8787, lance Cloudflare Tunnel et affiche l'URL temporaire ainsi qu'un jeton aléatoire.</p>
          </div>
          <div>
            <strong className="text-sm">Étape H — Connecter dans l'application</strong>
            <p className="mt-1 text-sm text-muted-foreground">Dans Outils et intégrations → Environnements d'exécution → Ajouter, saisissez un nom, l'URL HTTPS et le jeton. Enregistrez puis cliquez sur Tester.</p>
          </div>
          <div>
            <strong className="text-sm">Étape I — Vérifier l'état</strong>
            <TermuxCommand>{`bash ~/MS-AGENT-STUDIO-RUNNER/status-termux.sh`}</TermuxCommand>
          </div>
          <div>
            <strong className="text-sm">Étape J — Lire les journaux</strong>
            <TermuxCommand>{`tail -n 80 ~/.local/share/ms-agent-studio-runner/runner/current\ntail -n 80 ~/.local/share/ms-agent-studio-runner/tunnel/current`}</TermuxCommand>
          </div>
          <div>
            <strong className="text-sm">Étape K — Arrêter proprement</strong>
            <TermuxCommand>{`bash ~/MS-AGENT-STUDIO-RUNNER/stop-termux.sh`}</TermuxCommand>
          </div>
          <div>
            <strong className="text-sm">Étape L — Relancer après fermeture ou coupure</strong>
            <TermuxCommand>{`source $PREFIX/etc/profile.d/start-services.sh\nbash ~/MS-AGENT-STUDIO-RUNNER/connect-termux.sh`}</TermuxCommand>
          </div>
        </div>
      </Section>

      <Section title="5. Maintenir Termux en arrière-plan et au redémarrage" hint="Runit supervise les processus, mais Android garde le contrôle de la batterie et des applications.">
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>Dans les paramètres Android, ouvrez Applications → Termux → Batterie et choisissez « Sans restriction » ou « Ne pas optimiser » selon les options du téléphone.</li>
          <li>Ne forcez pas l'arrêt de Termux. Gardez la notification de service si Android la présente.</li>
          <li>Après un redémarrage Android, ouvrez Termux et exécutez la commande de relance de l'étape L.</li>
          <li>Pour démarrer automatiquement après le redémarrage, installez l'application complémentaire Termux:Boot depuis la même source officielle que Termux, ouvrez-la une fois, puis créez le script de démarrage ci-dessous.</li>
        </ol>
        <TermuxCommand>{`mkdir -p ~/.termux/boot\ncat > ~/.termux/boot/start-ms-agent-studio <<'EOF'\n#!/data/data/com.termux/files/usr/bin/sh\n. $PREFIX/etc/profile.d/start-services.sh\nsleep 5\nsv up $PREFIX/var/service/ms-agent-runner\nsv up $PREFIX/var/service/ms-agent-tunnel\nEOF\nchmod 700 ~/.termux/boot/start-ms-agent-studio`}</TermuxCommand>
        <p className="mt-2 text-xs text-muted-foreground">Le démarrage automatique dépend de Termux:Boot et des réglages du constructeur. Android peut encore interrompre le processus. L'adresse trycloudflare.com peut changer après un redémarrage du tunnel ; relancez connect-termux.sh et mettez à jour l'URL dans l'application.</p>
      </Section>

      <Section title="6. Sécurité et limites" hint="À lire avant d'exposer un Runner sur Internet.">
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
          <ShieldCheck className="mt-0.5 size-5 shrink-0"/>
          <p>Le Runner Termux natif exécute des commandes avec les droits du processus Termux. Ce n'est pas un conteneur Docker isolé : il peut accéder aux fichiers de l'espace Termux. Utilisez-le uniquement sur votre téléphone personnel et avec des agents de confiance. Pour un service public ou multi-utilisateur, utilisez le Runner Docker isolé sur un serveur dédié.</p>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">Ne partagez jamais le jeton. Le tunnel Quick Tunnel chiffre le transport mais ne remplace pas l'authentification. Le navigateur headless n'est pas fourni dans la variante Termux ; la capacité browser est donc désactivée. Node.js, Python et FFmpeg sont installés par le script.</p>
      </Section>

      <Section title="7. Dépannage rapide">
        <div className="space-y-3 text-sm">
          <p><strong>URL HTTPS absente :</strong> exécutez <code>tail -n 80 ~/.local/share/ms-agent-studio-runner/tunnel/current</code>, vérifiez Internet, puis relancez <code>connect-termux.sh</code>.</p>
          <p><strong>Runner injoignable :</strong> exécutez <code>status-termux.sh</code> puis consultez le journal du Runner.</p>
          <p><strong>HTTP 401 dans l'application :</strong> recopiez le jeton exact ; n'ajoutez ni espace ni retour à la ligne.</p>
          <p><strong>Termux a été tué :</strong> ouvrez-le à nouveau, relancez les services et récupérez la nouvelle URL HTTPS.</p>
          <p><strong>Modèles payants non utilisés :</strong> désactivez « gratuit uniquement », fixez un plafond mensuel positif, vérifiez le plafond de l'agent et la facturation de chaque connexion.</p>
        </div>
      </Section>

      <div className="flex flex-wrap gap-2">
        <Button asChild variant="secondary">
          <a href="/docs/GUIDE-TERMUX-A-Z.md" target="_blank" rel="noreferrer">
            Télécharger / lire le guide Termux complet A à Z
          </a>
        </Button>
        <Button asChild variant="secondary">
          <a href="/docs/ROUTAGE-MULTI-FOURNISSEURS-ET-LOTS.md" target="_blank" rel="noreferrer">
            Lire le guide détaillé du routage et des dépenses
          </a>
        </Button>
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Smartphone className="size-4"/>
        Guide français intégré. Les quotas, tarifs et capacités des modèles dépendent des fournisseurs et de votre compte.
      </div>
    </div>
  );
}
