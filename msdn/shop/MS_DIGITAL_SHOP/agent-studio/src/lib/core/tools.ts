// Outils intégrés qu'un propriétaire peut autoriser pour un agent.
export interface BuiltinTool {
  id: string;
  label: string;
  description: string;
  requires: "none" | "project" | "runner" | "runner_browser";
}
export const BUILTIN_TOOLS: BuiltinTool[] = [
  {
    id: "files",
    label: "Fichiers du projet",
    description:
      "Lister, lire, chercher, créer, modifier et supprimer les fichiers du projet associé. La suppression demande confirmation.",
    requires: "project",
  },
  {
    id: "web_fetch",
    label: "Lecture de pages web",
    description:
      "Lire une page ou une API publique en HTTPS (lecture seule, adresses internes refusées).",
    requires: "none",
  },
  {
    id: "media",
    label: "Génération d'images et de vidéos",
    description:
      "Créer une image ou une vidéo avec un modèle de génération de vos fournisseurs (format compatible OpenAI) et l'enregistrer dans le projet.",
    requires: "project",
  },
  {
    id: "studio",
    label: "Gestion du studio",
    description:
      "Créer et configurer des agents, Skills, projets et réglages par la discussion (réservé à l'Assistant MS).",
    requires: "none",
  },
  {
    id: "terminal",
    label: "Terminal",
    description:
      "Exécuter des commandes, scripts, tests, builds et rendus (FFmpeg si présent) dans votre environnement d'exécution distant.",
    requires: "runner",
  },
  {
    id: "browser",
    label: "Navigateur et captures",
    description:
      "Ouvrir une page dans le navigateur de votre environnement d'exécution et en prendre une capture.",
    requires: "runner_browser",
  },
];
const STUDIO_TOOL_LABELS_DEF: Record<string, string> = {
  studio_overview: "État du studio",
  list_agent_templates: "Modèles d'agents",
  list_agents: "Liste des agents",
  get_agent: "Détail d'un agent",
  create_agent: "Création d'un agent",
  update_agent: "Modification d'un agent",
  duplicate_agent: "Copie d'un agent",
  archive_agent: "Archivage d'un agent",
  delete_agent: "Suppression d'un agent",
  start_conversation: "Nouvelle discussion",
  list_skills: "Liste des Skills",
  create_skill: "Création d'un Skill",
  delete_skill: "Suppression d'un Skill",
  list_models: "Catalogue des modèles",
  list_connections: "Connexions IA",
  list_runners: "Environnements d'exécution",
  list_connectors: "Connecteurs",
  list_projects: "Projets",
  create_project: "Création d'un projet",
  get_settings: "Réglages de dépense",
  update_settings: "Modification des réglages",
  usage_summary: "Consommation du mois",
};

export const TOOL_LABELS: Record<string, string> = {
  update_plan: "Mise à jour du plan",
  list_files: "Liste des fichiers",
  read_file: "Lecture d'un fichier",
  write_file: "Écriture d'un fichier",
  delete_file: "Suppression d'un fichier",
  search_files: "Recherche dans les fichiers",
  web_fetch: "Lecture d'une page web",
  save_memory: "Mémoire de l'agent",
  terminal_exec: "Commande terminal",
  terminal_job: "Tâche en arrière-plan",
  runner_push_files: "Envoi des fichiers vers le terminal",
  runner_pull_file: "Récupération d'un fichier produit",
  browser_screenshot: "Capture d'écran",
  browser_act: "Navigation interactive",
  generate_media: "Génération d'image ou de vidéo",
  deliver_zip: "Livraison du projet en ZIP",
  ...STUDIO_TOOL_LABELS_DEF,
};
