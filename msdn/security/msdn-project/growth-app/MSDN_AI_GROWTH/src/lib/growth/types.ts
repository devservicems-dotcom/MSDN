// Types partagés entre le navigateur et le serveur de MSDN AI GROWTH.

export const POST_STATUSES = [
  "DRAFT",
  "REVIEW",
  "APPROVED",
  "SCHEDULED",
  "PUBLISHING",
  "PUBLISHED",
  "FAILED",
  "CANCELLED",
] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

export const STATUS_LABELS: Record<PostStatus, string> = {
  DRAFT: "Brouillon",
  REVIEW: "À relire",
  APPROVED: "Approuvée",
  SCHEDULED: "Programmée",
  PUBLISHING: "En cours d’envoi",
  PUBLISHED: "Publiée",
  FAILED: "Échec",
  CANCELLED: "Annulée",
};

export type PostKind = "text" | "photo" | "album" | "document" | "video";
export const KIND_LABELS: Record<PostKind, string> = {
  text: "Texte",
  photo: "Image",
  album: "Album d’images",
  document: "Document",
  video: "Vidéo",
};

export interface InlineButton {
  text: string;
  url: string;
}

export interface Channel {
  id: string;
  chatId: string;
  title: string;
  username: string;
  type: string;
  kind: "channel" | "group";
  botIsAdmin: boolean;
  canPost: boolean;
  checkedAt: number;
  createdAt: number;
}

export interface Course {
  id: string;
  title: string;
  subject: string;
  description: string;
  objective: string;
  audience: string;
  ideas: string;
  level: "débutant" | "intermédiaire" | "avancé";
  language: string;
  channelId: string;
  modulesCount: number;
  frequency: Frequency;
  startAt: number | null;
  assetIds: Array<string>;
  presentation: string;
  objectives: Array<string>;
  closingMessage: string;
  status: "draft" | "outlined" | "generated" | "scheduled";
  paused: boolean;
  createdAt: number;
  updatedAt: number;
}

export type AutomationPlanStatus = "ACTIVE" | "RUNNING" | "PAUSED" | "ERROR";
export type AutomationPlanFrequency = "every_4_hours" | "every_8_hours" | "every_12_hours" | "daily" | "twice_weekly" | "weekly";
export interface AutomationPlan {
  id: string;
  title: string;
  brief: string;
  channelId: string;
  frequency: AutomationPlanFrequency;
  nextRunAt: number;
  lastRunAt: number | null;
  status: AutomationPlanStatus;
  lastError: string;
  consecutiveErrors: number;
  createdAt: number;
  updatedAt: number;
  pendingPostId?: string | null;
  autoPublishAuthorizedAt?: number;
}

export type Frequency = "twice_daily" | "daily" | "every_2_days" | "twice_weekly" | "weekly";
export const FREQUENCY_LABELS: Record<Frequency, string> = {
  twice_daily: "2 publications par jour",
  daily: "1 publication par jour",
  every_2_days: "1 publication tous les 2 jours",
  twice_weekly: "2 publications par semaine",
  weekly: "1 publication par semaine",
};
export const FREQUENCY_HOURS: Record<Frequency, number> = {
  twice_daily: 12,
  daily: 24,
  every_2_days: 48,
  twice_weekly: 84,
  weekly: 168,
};

export interface CourseModule {
  id: string;
  courseId: string;
  order: number;
  title: string;
  summary: string;
  lessonTitles: Array<string>;
  generated: boolean;
  createdAt: number;
  generationStatus?: "pending" | "generating" | "saving" | "paused" | "complete";
  generationError?: string;
  generationDraft?: Array<{ title: string; content: string }> | null;
  generationStartedAt?: number;
  generationFailedAt?: number;
  generatedAt?: number;
}

export interface Lesson {
  id: string;
  courseId: string;
  moduleId: string;
  order: number;
  kind: "lesson" | "project" | "evaluation" | "closing" | "presentation";
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
  audioGeneratedAt?: number;
  audioVoice?: string;
  audioModel?: string;
  audioTelegramMessageId?: number;
}

export interface Post {
  id: string;
  courseId: string;
  lessonId: string;
  campaignId: string;
  channelId: string;
  title: string;
  kind: PostKind;
  text: string;
  mediaAssetIds: Array<string>;
  mediaUrls: Array<string>;
  buttons: Array<InlineButton>;
  status: PostStatus;
  scheduledAt: number | null;
  publishedAt: number | null;
  telegramMessageIds: Array<number>;
  error: string;
  attempts: number;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export interface Asset {
  id: string;
  name: string;
  mime: string;
  size: number;
  category: "pdf" | "zip" | "docx" | "txt" | "image" | "video" | "other";
  /** Identifiant du fichier dans Cloudinary. */
  storagePath: string;
  /** Adresse de livraison Cloudinary (https://res.cloudinary.com/…). */
  storageUrl: string;
  storageType: "image" | "video" | "raw" | "r2";
  stored: boolean;
  textLength: number;
  textPreview: string;
  entries: Array<string>;
  ignored: Array<string>;
  createdAt: number;
}

export interface Campaign {
  id: string;
  name: string;
  goal: string;
  audience: string;
  channelId: string;
  strategy: string;
  status: "active" | "paused" | "done";
  createdAt: number;
}

export interface ActivityLog {
  id: string;
  action: string;
  detail: string;
  level: "info" | "success" | "error";
  createdAt: number;
}

export interface Generation {
  id: string;
  kind: string;
  title: string;
  output: string;
  provider: string;
  createdAt: number;
}

export interface FounderSettings {
  defaultChannelId: string;
  humanValidation: boolean;
  timezone: string;
  signature: string;
}

export interface AppStatus {
  firebaseAdmin: boolean;
  telegramToken: boolean;
  telegramTokenSource: "secret" | "saved" | "none";
  encryptionKey: boolean;
  aiProvider: "lovable" | "groq" | "gemini" | "none";
  aiModel: string;
  cloudinary: boolean;
  taskQueueConfigured: boolean;
  taskQueueLastRunAt: number | null;
  schedulerPending: number;
  schedulerFailed: number;
}

/** Modèle Lovable AI Gateway utilisé par défaut (LOVABLE_MODEL peut le remplacer côté serveur). */
export const DEFAULT_LOVABLE_MODEL = "claude-opus-5-5";
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b";

/** Consommation de l'IA ce mois-ci (appels et jetons des fournisseurs configurés). */
export interface AiUsage {
  month: string;
  model: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
}

export const MOTION_FORMATS = [
  { id: "telegram-9-16", label: "Telegram · vertical 9:16" },
  { id: "telegram-1-1", label: "Telegram · carré 1:1" },
  { id: "telegram-16-9", label: "Telegram · paysage 16:9" },
] as const;
