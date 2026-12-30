// Catalogue des fournisseurs IA pris en charge. Aucune clé ici : chaque utilisateur apporte les siennes.
export type ProviderKind = "openai" | "anthropic" | "gemini" | "cloudflare";

export interface ProviderDef {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  site: string;
  keyUrl: string;
  description: string;
  /** Ce que l'on sait de la gratuité. Jamais une promesse : le compte de l'utilisateur fait foi. */
  billingNote: string;
  /** Le statut gratuit/payant de chaque modèle est-il lisible par l'API ? */
  pricingFromApi: boolean;
  needsAccountId?: boolean;
  needsBaseUrl?: boolean;
  monogram: string;
}

export const PROVIDERS: ProviderDef[] = [
  {
    id: "openrouter",
    name: "OpenRouter",
    kind: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    site: "https://openrouter.ai",
    keyUrl: "https://openrouter.ai/keys",
    description: "Un seul compte pour des centaines de modèles de nombreux éditeurs.",
    billingNote:
      "Certains modèles sont proposés gratuitement avec des limites quotidiennes. Le tarif de chaque modèle est lu directement dans l'API.",
    pricingFromApi: true,
    monogram: "OR",
  },
  {
    id: "anthropic",
    name: "Anthropic · Claude",
    kind: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    site: "https://www.anthropic.com",
    keyUrl: "https://platform.claude.com/settings/keys",
    description: "Modèles Claude, via l'API officielle Messages.",
    billingNote:
      "Facturé à l'usage sur votre compte Anthropic. L'API n'indique pas les tarifs : ces modèles sont traités comme payants.",
    pricingFromApi: false,
    monogram: "A",
  },
  {
    id: "openai",
    name: "OpenAI · GPT",
    kind: "openai",
    baseUrl: "https://api.openai.com/v1",
    site: "https://platform.openai.com",
    keyUrl: "https://platform.openai.com/api-keys",
    description: "Modèles GPT, embeddings, audio et images via l'API officielle.",
    billingNote:
      "Facturé à l'usage sur votre compte OpenAI. L'API n'indique pas les tarifs : ces modèles sont traités comme payants.",
    pricingFromApi: false,
    monogram: "O",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    kind: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    site: "https://ai.google.dev",
    keyUrl: "https://aistudio.google.com/apikey",
    description: "Modèles Gemini via Google AI Studio.",
    billingNote:
      "Google AI Studio propose un palier gratuit avec quotas pour certains modèles, selon votre compte et votre pays. Non lisible par l'API : à déclarer sur la connexion.",
    pricingFromApi: false,
    monogram: "G",
  },
  {
    id: "huggingface",
    name: "Hugging Face",
    kind: "openai",
    baseUrl: "https://router.huggingface.co/v1",
    site: "https://huggingface.co",
    keyUrl: "https://huggingface.co/settings/tokens",
    description: "Routeur d'inférence Hugging Face, compatible OpenAI.",
    billingNote:
      "Un petit crédit mensuel peut être inclus selon votre compte ; au-delà, l'usage est facturé. À vérifier sur votre compte.",
    pricingFromApi: false,
    monogram: "HF",
  },
  {
    id: "nvidia",
    name: "NVIDIA NIM",
    kind: "openai",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    site: "https://build.nvidia.com",
    keyUrl: "https://build.nvidia.com/settings/api-keys",
    description: "Catalogue de modèles hébergés par NVIDIA.",
    billingNote:
      "Accès d'essai avec limites de débit pour les comptes développeur. Les conditions dépendent de votre compte.",
    pricingFromApi: false,
    monogram: "NV",
  },
  {
    id: "groq",
    name: "Groq",
    kind: "openai",
    baseUrl: "https://api.groq.com/openai/v1",
    site: "https://groq.com",
    keyUrl: "https://console.groq.com/keys",
    description: "Inférence très rapide de modèles ouverts.",
    billingNote:
      "Palier gratuit avec limites de requêtes et de jetons par minute et par jour, selon votre compte. Non lisible par l'API : à déclarer sur la connexion.",
    pricingFromApi: false,
    monogram: "GQ",
  },
  {
    id: "mistral",
    name: "Mistral AI",
    kind: "openai",
    baseUrl: "https://api.mistral.ai/v1",
    site: "https://mistral.ai",
    keyUrl: "https://console.mistral.ai/api-keys",
    description: "Modèles Mistral via La Plateforme.",
    billingNote:
      "Une formule d'expérimentation gratuite et limitée existe selon votre compte. À vérifier et à déclarer sur la connexion.",
    pricingFromApi: false,
    monogram: "M",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    kind: "openai",
    baseUrl: "https://api.deepseek.com",
    site: "https://www.deepseek.com",
    keyUrl: "https://platform.deepseek.com/api_keys",
    description: "Modèles DeepSeek via l'API officielle.",
    billingNote:
      "Facturé à l'usage sur votre compte DeepSeek. Ces modèles sont traités comme payants.",
    pricingFromApi: false,
    monogram: "DS",
  },
  {
    id: "cloudflare",
    name: "Cloudflare Workers AI",
    kind: "cloudflare",
    baseUrl: "https://api.cloudflare.com/client/v4",
    site: "https://developers.cloudflare.com/workers-ai/",
    keyUrl: "https://dash.cloudflare.com/profile/api-tokens",
    description: "Modèles ouverts exécutés sur le réseau Cloudflare.",
    billingNote:
      "Une allocation quotidienne gratuite est incluse dans chaque compte ; au-delà, l'usage est facturé. À déclarer sur la connexion.",
    pricingFromApi: false,
    needsAccountId: true,
    monogram: "CF",
  },
  {
    id: "custom",
    name: "Compatible OpenAI / personnalisé",
    kind: "openai",
    baseUrl: "",
    site: "",
    keyUrl: "",
    description: "Tout service exposant /models et /chat/completions au format OpenAI.",
    billingNote: "Dépend entièrement du service que vous connectez.",
    pricingFromApi: false,
    needsBaseUrl: true,
    monogram: "＋",
  },
];

export function getProvider(id: string): ProviderDef | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

export const CAPABILITY_LABELS: Record<string, string> = {
  text: "Texte et raisonnement",
  reasoning: "Raisonnement étendu",
  tools: "Appels d'outils",
  vision: "Vision",
  documents: "Documents",
  embeddings: "Embeddings",
  audio_in: "Audio et transcription",
  tts: "Génération vocale",
  image_gen: "Génération d'images",
  video_gen: "Génération vidéo",
};

export const BILLING_MODES: Record<string, string> = {
  unknown: "Non précisé (traité comme payant)",
  free_tier: "J'utilise l'offre gratuite de ce fournisseur",
  paid: "Compte payant",
};
