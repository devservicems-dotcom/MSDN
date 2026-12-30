// Modèles de connecteurs et format d'échange d'une définition (jamais de secret dans une définition).
import { z } from "zod";

export const CONNECTOR_TYPES: Record<string, string> = {
  rest: "API REST / HTTP",
  webhook: "Webhook sortant",
  mcp: "Serveur MCP",
  github: "GitHub",
  cloudflare: "Cloudflare",
  custom: "Personnalisé",
};
export const AUTH_TYPES: Record<string, string> = {
  none: "Aucune",
  bearer: "Jeton « Bearer »",
  header: "Clé dans un en-tête",
  query: "Clé dans l'URL (paramètre)",
  basic: "Identifiant + mot de passe (Basic)",
};

const nameRe = /^[a-z][a-z0-9_]{1,47}$/;
export const actionSchema = z.object({
  name: z.string().regex(nameRe, "Nom d'action : minuscules, chiffres et _ (2 à 48 caractères)"),
  description: z.string().max(500).default(""),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  path: z.string().startsWith("/", "Le chemin commence par /").max(300),
  params_schema: z.object({
    type: z.literal("object"),
    properties: z.record(z.string(), z.record(z.string(), z.unknown())),
    required: z.array(z.string()).optional(),
  }),
  output_note: z.string().max(500).default(""),
  error_note: z.string().max(500).default(""),
  requires_confirmation: z.boolean().default(false),
});
export const definitionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500).default(""),
  icon: z.string().max(40).default("plug"),
  type: z.enum(["rest", "webhook", "mcp", "github", "cloudflare", "custom"]),
  base_url: z
    .string()
    .url()
    .startsWith("https://", "L'adresse doit commencer par https://")
    .max(300),
  auth_type: z.enum(["none", "bearer", "header", "query", "basic"]),
  auth_config: z.record(z.string(), z.string().max(100)).default({}),
  allowed_domains: z.array(z.string().max(120)).max(10).default([]),
  limits: z.record(z.string(), z.unknown()).default({}),
  actions: z.array(actionSchema).max(40).default([]),
});
export type ConnectorDefinition = z.infer<typeof definitionSchema>;
export type ActionDefinition = z.infer<typeof actionSchema>;

const obj = (properties: Record<string, Record<string, unknown>>, required: string[] = []) => ({
  type: "object" as const,
  properties,
  required,
});
const A = (
  a: Partial<ActionDefinition> & Pick<ActionDefinition, "name" | "method" | "path" | "description">,
): ActionDefinition => ({
  params_schema: obj({}),
  output_note: "",
  error_note: "",
  requires_confirmation: false,
  ...a,
});

export interface ConnectorTemplate {
  id: string;
  label: string;
  hint: string;
  definition: ConnectorDefinition;
  secretLabel: string;
}
export const TEMPLATES: ConnectorTemplate[] = [
  {
    id: "rest",
    label: "API REST",
    hint: "Toute API HTTPS : vous décrivez chaque action.",
    secretLabel: "Clé ou jeton de l'API",
    definition: {
      name: "",
      description: "",
      icon: "globe",
      type: "rest",
      base_url: "https://",
      auth_type: "bearer",
      auth_config: {},
      allowed_domains: [],
      limits: {},
      actions: [],
    },
  },
  {
    id: "github",
    label: "GitHub",
    hint: "Dépôts, tickets et profil avec votre jeton personnel.",
    secretLabel: "Jeton d'accès personnel GitHub",
    definition: {
      name: "GitHub",
      description: "API GitHub avec mon jeton personnel.",
      icon: "github",
      type: "github",
      base_url: "https://api.github.com",
      auth_type: "bearer",
      auth_config: {},
      allowed_domains: [],
      limits: {},
      actions: [
        A({
          name: "get_user",
          method: "GET",
          path: "/user",
          description: "Profil du compte connecté.",
        }),
        A({
          name: "list_repos",
          method: "GET",
          path: "/user/repos",
          description: "Liste mes dépôts.",
          params_schema: obj({
            per_page: { type: "integer", description: "1 à 100" },
            sort: { type: "string", description: "created, updated, pushed, full_name" },
          }),
        }),
        A({
          name: "get_repo",
          method: "GET",
          path: "/repos/{owner}/{repo}",
          description: "Détails d'un dépôt.",
          params_schema: obj({ owner: { type: "string" }, repo: { type: "string" } }, [
            "owner",
            "repo",
          ]),
        }),
        A({
          name: "get_file",
          method: "GET",
          path: "/repos/{owner}/{repo}/contents/{path}",
          description: "Contenu d'un fichier (base64).",
          params_schema: obj(
            {
              owner: { type: "string" },
              repo: { type: "string" },
              path: { type: "string" },
              ref: { type: "string" },
            },
            ["owner", "repo", "path"],
          ),
        }),
        A({
          name: "list_issues",
          method: "GET",
          path: "/repos/{owner}/{repo}/issues",
          description: "Tickets d'un dépôt.",
          params_schema: obj(
            { owner: { type: "string" }, repo: { type: "string" }, state: { type: "string" } },
            ["owner", "repo"],
          ),
        }),
        A({
          name: "create_issue",
          method: "POST",
          path: "/repos/{owner}/{repo}/issues",
          description: "Crée un ticket (publication externe).",
          requires_confirmation: true,
          params_schema: obj(
            {
              owner: { type: "string" },
              repo: { type: "string" },
              title: { type: "string" },
              body: { type: "string" },
            },
            ["owner", "repo", "title"],
          ),
        }),
      ],
    },
  },
  {
    id: "cloudflare",
    label: "Cloudflare",
    hint: "Zones, Workers et vérification de jeton.",
    secretLabel: "Jeton d'API Cloudflare",
    definition: {
      name: "Cloudflare",
      description: "API Cloudflare avec mon jeton.",
      icon: "cloud",
      type: "cloudflare",
      base_url: "https://api.cloudflare.com/client/v4",
      auth_type: "bearer",
      auth_config: {},
      allowed_domains: [],
      limits: {},
      actions: [
        A({
          name: "verify_token",
          method: "GET",
          path: "/user/tokens/verify",
          description: "Vérifie que le jeton est actif.",
        }),
        A({
          name: "list_zones",
          method: "GET",
          path: "/zones",
          description: "Liste les zones (domaines).",
        }),
        A({
          name: "list_workers",
          method: "GET",
          path: "/accounts/{account_id}/workers/scripts",
          description: "Liste les Workers d'un compte.",
          params_schema: obj({ account_id: { type: "string" } }, ["account_id"]),
        }),
        A({
          name: "list_r2_buckets",
          method: "GET",
          path: "/accounts/{account_id}/r2/buckets",
          description: "Liste les buckets R2.",
          params_schema: obj({ account_id: { type: "string" } }, ["account_id"]),
        }),
        A({
          name: "list_d1_databases",
          method: "GET",
          path: "/accounts/{account_id}/d1/database",
          description: "Liste les bases D1.",
          params_schema: obj({ account_id: { type: "string" } }, ["account_id"]),
        }),
      ],
    },
  },
  {
    id: "webhook",
    label: "Webhook sortant",
    hint: "Envoie un message JSON vers une URL (Make, Zapier, n8n, Slack…).",
    secretLabel: "Secret du webhook (facultatif)",
    definition: {
      name: "Webhook",
      description: "Envoi d'un événement vers mon automatisation.",
      icon: "webhook",
      type: "webhook",
      base_url: "https://",
      auth_type: "none",
      auth_config: {},
      allowed_domains: [],
      limits: {},
      actions: [
        A({
          name: "send",
          method: "POST",
          path: "/",
          description: "Envoie un message au webhook (envoi externe).",
          requires_confirmation: true,
          params_schema: obj({ text: { type: "string" }, data: { type: "object" } }),
        }),
      ],
    },
  },
  {
    id: "mcp",
    label: "Serveur MCP",
    hint: "Model Context Protocol en HTTP : les outils sont découverts automatiquement.",
    secretLabel: "Jeton du serveur MCP (si requis)",
    definition: {
      name: "",
      description: "",
      icon: "boxes",
      type: "mcp",
      base_url: "https://",
      auth_type: "bearer",
      auth_config: {},
      allowed_domains: [],
      limits: { confirm_all: true },
      actions: [],
    },
  },
];
