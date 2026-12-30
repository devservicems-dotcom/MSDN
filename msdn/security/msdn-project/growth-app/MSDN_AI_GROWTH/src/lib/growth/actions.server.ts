// Toutes les actions de l'application, appelées par /api/app après contrôle de l'accès Fondateur.
import { BRAND_SYSTEM, aiJson, aiModelLabel, aiProvider, aiText } from "./ai.server";
import { cloudinaryConfigured, storageDelete } from "./cloudinary.server";
import {
  AppError,
  deleteDoc,
  firebaseAdminConfigured,
  getDoc,
  listDocs,
  logActivity,
  newId,
  setDoc,
  updateDoc,
  getGrowthAiPoolPublic,
  mutateGrowthAiPool,
} from "./fire.server";
import type { Doc, Json } from "./fire.server";
import { publishPost, runDuePosts } from "./publisher.server";
import { createAutomationPlan, deleteAutomationPlan, listAutomationPlans, runDueAutomationPlans, setAutomationPlanStatus } from "./automation.server";
import { enqueueGrowthJob } from "./tasks.server";
import { schedulerSnapshot } from "./d1.server";
import { deleteGrowthR2Object } from "./r2.server";
import { generateGeminiSpeech } from "./gemini-tts.server";
import { aiUsage } from "./usage.server";
import { normalizeTelegramChatInput } from "./chat-input";
import {
  botTokenInfo,
  checkChat,
  createInviteLink,
  discoverBotChats,
  encryptionConfigured,
  getMe,
  memberCount,
  saveBotToken,
  tg,
  sendAudioToChannel,
} from "./telegram.server";
import { FREQUENCY_HOURS, POST_STATUSES } from "./types";
import type {
  ActivityLog,
  AppStatus,
  Asset,
  Campaign,
  Channel,
  Course,
  CourseModule,
  FounderSettings,
  Frequency,
  Generation,
  InlineButton,
  Lesson,
  Post,
  PostKind,
  PostStatus,
} from "./types";

type Payload = { [key: string]: unknown };

function str(payload: Payload, key: string, max = 500): string {
  const value = payload[key];
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function num(payload: Payload, key: string): number | null {
  const value = payload[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function strings(payload: Payload, key: string, max = 50): Array<string> {
  const value = payload[key];
  return Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === "string" && item.trim() !== "")
        .slice(0, max)
    : [];
}
function required(value: string, label: string): string {
  if (value === "") throw new AppError(`${label} est obligatoire.`, 400);
  return value;
}
const asDoc = (value: object): Doc => value as unknown as Doc;

const DEFAULT_SETTINGS: FounderSettings = {
  defaultChannelId: "",
  humanValidation: true,
  timezone: "Africa/Niamey",
  signature: "MS DIGITAL NETWORK",
};

async function settings(): Promise<FounderSettings> {
  const stored = await getDoc<Partial<FounderSettings>>("founder_settings", "main");
  return { ...DEFAULT_SETTINGS, ...(stored ?? {}) };
}

export async function appStatus(): Promise<AppStatus> {
  const token = await botTokenInfo();
  const scheduler = await schedulerSnapshot().catch(() => null);
  return {
    firebaseAdmin: firebaseAdminConfigured(),
    telegramToken: token.source !== "none",
    telegramTokenSource: token.source,
    encryptionKey: encryptionConfigured(),
    aiProvider: aiProvider(),
    aiModel: aiModelLabel(),
    cloudinary: cloudinaryConfigured(),
    taskQueueConfigured: scheduler !== null,
    taskQueueLastRunAt: scheduler?.lastRunAt ?? null,
    schedulerPending: scheduler?.pending ?? 0,
    schedulerFailed: scheduler?.failed ?? 0,
  };
}

async function saveGeneration(kind: string, title: string, output: string): Promise<string> {
  const id = newId();
  await setDoc("ai_generations", id, {
    kind,
    title: title.slice(0, 160),
    output: output.slice(0, 60_000),
    provider: aiModelLabel(),
    createdAt: Date.now(),
  });
  return id;
}

async function sourceText(assetIds: Array<string>, limit = 50_000): Promise<string> {
  let text = "";
  for (const id of assetIds.slice(0, 12)) {
    const row = await getDoc<{ text?: string; name?: string }>("training_asset_texts", id);
    if (row?.text) text += `\n\n##### Document : ${row.name ?? id}\n${row.text}`;
    if (text.length > limit) break;
  }
  return text.slice(0, limit).trim();
}

function courseBrief(course: Course): string {
  return [
    `Formation : ${course.title}`,
    `Sujet : ${course.subject}`,
    course.description ? `Description : ${course.description}` : "",
    course.objective ? `Objectif : ${course.objective}` : "",
    course.audience ? `Public cible : ${course.audience}` : "",
    course.ideas ? `Idées et angles à intégrer : ${course.ideas}` : "",
    `Niveau : ${course.level}`,
    `Langue : ${course.language}`,
  ]
    .filter((line) => line !== "")
    .join("\n");
}

function sourcesBlock(text: string): string {
  return text === ""
    ? "Aucun document n'est fourni : appuie-toi sur des connaissances générales fiables, sans chiffres inventés."
    : `Documents fournis par le Fondateur (seule source pour les faits précis ; n'invente rien qui n'y figure pas) :\n"""\n${text}\n"""`;
}

// Supprime uniquement les documents correspondant au prédicat. La précédente
// version supprimait au contraire tous les documents NON correspondants, ce qui
// pouvait effacer les contenus des autres formations lors d'une simple relance.
async function deleteMatching<T extends { id: string }>(
  collection: string,
  matches: (row: T) => boolean,
): Promise<void> {
  const rows = await listDocs<T>(collection, 500);
  for (const row of rows) if (matches(row)) await deleteDoc(collection, row.id);
}

interface Outline {
  presentation?: string;
  objectives?: Array<string>;
  modules?: Array<{ title?: string; summary?: string; lessons?: Array<string> }>;
  closingMessage?: string;
}

async function generateOutline(
  courseId: string,
  replaceExisting = false,
): Promise<{ modules: number; added: number; resumed: boolean }> {
  const course = await getDoc<Course>("training_courses", courseId);
  if (!course) throw new AppError("Formation introuvable.", 404);

  const targetCount = Math.max(1, Math.min(20, Math.floor(Number(course.modulesCount) || 1)));
  let existing = (await listDocs<CourseModule>("training_modules", 500))
    .filter((row) => row.courseId === courseId)
    .sort((a, b) => a.order - b.order);

  // Le remplacement complet est explicite. Il ne touche jamais aux autres cours.
  if (replaceExisting) {
    await deleteMatching<CourseModule>("training_modules", (row) => row.courseId === courseId);
    await deleteMatching<Lesson>("training_lessons", (row) => row.courseId === courseId);
    existing = [];
  }

  const remaining = Math.max(0, targetCount - existing.length);
  if (remaining === 0) {
    const allGenerated = existing.length > 0 && existing.every((module) => module.generated);
    const now = Date.now();
    await updateDoc("training_courses", courseId, {
      status: allGenerated ? "generated" : "outlined",
      outlineGenerationStatus: "complete",
      outlineGenerationError: "",
      updatedAt: now,
    });
    return { modules: existing.length, added: 0, resumed: !replaceExisting };
  }

  const sources = await sourceText(course.assetIds);
  const existingTitles = existing.map((module) => `${module.order}. ${module.title}`).join("\n");
  const outline: Outline = await (async () => {
    try {
      return await aiJson<Outline>({
        maxTokens: Math.min(9000, 2500 + remaining * 1400),
        prompt: `${courseBrief(course)}

${sourcesBlock(sources)}

${existing.length ? `Modules déjà enregistrés (à conserver, ne pas les réécrire) :\n${existingTitles}\n` : ""}Construis ${remaining} nouveaux modules pédagogiques pour compléter le programme de cette formation, en visant ${targetCount} modules au total. Progression du simple vers le plus avancé, sans répétitions et sans reprendre les titres déjà présents. Ajoute des idées d’application liées au sujet et au public cible. Aucun quiz, QCM ou examen.
Format JSON attendu :
{"presentation":"présentation générale (600 caractères max)","objectives":["objectif pédagogique", "..."],"modules":[{"title":"titre","summary":"ce que l'apprenant saura faire","lessons":["titre de leçon","..."]}],"closingMessage":"message de clôture"}
Chaque module contient 2 à 4 leçons. Les titres décrivent une compétence ou une réalisation concrète. Retourne au maximum ${remaining} nouveaux modules.`,
      });
    } catch (error) {
      await updateDoc("training_courses", courseId, {
        outlineGenerationStatus: "paused",
        outlineGenerationError: (error instanceof Error ? error.message : "Erreur IA").slice(0, 500),
        updatedAt: Date.now(),
      }).catch(() => undefined);
      throw error;
    }
  })();

  const existingNames = new Set(existing.map((module) => module.title.trim().toLocaleLowerCase()));
  const modules = (outline.modules ?? [])
    .filter((module) => (module.title ?? "").trim() !== "")
    .filter((module) => !existingNames.has((module.title ?? "").trim().toLocaleLowerCase()))
    .slice(0, remaining);
  if (modules.length === 0) {
    await updateDoc("training_courses", courseId, {
      outlineGenerationStatus: "paused",
      outlineGenerationError: "L’IA n’a proposé aucun nouveau module distinct. Relance la génération.",
      updatedAt: Date.now(),
    });
    throw new AppError("L’IA n’a proposé aucun nouveau module distinct. Relance la génération.", 502);
  }

  const now = Date.now();
  const nextOrder = existing.reduce((max, module) => Math.max(max, Number(module.order) || 0), 0) + 1;
  await updateDoc("training_courses", courseId, {
    ...(typeof outline.presentation === "string" && outline.presentation.trim()
      ? { presentation: outline.presentation.slice(0, 2000) }
      : {}),
    ...(Array.isArray(outline.objectives) && outline.objectives.length
      ? { objectives: outline.objectives.map((item) => String(item).slice(0, 300)).slice(0, 12) }
      : {}),
    ...(typeof outline.closingMessage === "string" && outline.closingMessage.trim()
      ? { closingMessage: outline.closingMessage.slice(0, 2000) }
      : {}),
    status: "outlined",
    outlineGenerationStatus: modules.length === remaining ? "complete" : "paused",
    outlineGenerationError: modules.length === remaining ? "" : "Programme partiel : relance pour ajouter les modules manquants.",
    updatedAt: now,
  });
  for (let i = 0; i < modules.length; i += 1) {
    const module = modules[i];
    if (!module) continue;
    await setDoc("training_modules", newId(), {
      courseId,
      order: nextOrder + i,
      title: (module.title ?? "").slice(0, 200),
      summary: (module.summary ?? "").slice(0, 800),
      lessonTitles: (module.lessons ?? [])
        .map((lesson) => String(lesson).slice(0, 200))
        .slice(0, 6),
      generated: false,
      generationStatus: "pending",
      generationError: "",
      createdAt: now - i,
    });
  }
  await saveGeneration("programme", course.title, JSON.stringify(outline));
  await logActivity(
    "Programme généré",
    `« ${course.title} » : ${existing.length + modules.length} modules (${modules.length} ajouté${modules.length > 1 ? "s" : ""})`,
    "success",
  );
  return { modules: existing.length + modules.length, added: modules.length, resumed: existing.length > 0 };
}

interface GeneratedLessons {
  lessons?: Array<{ title?: string; content?: string }>;
}

async function generateModule(moduleId: string): Promise<{ lessons: number; resumed: boolean }> {
  const module = await getDoc<CourseModule>("training_modules", moduleId);
  if (!module) throw new AppError("Module introuvable.", 404);
  const course = await getDoc<Course>("training_courses", module.courseId);
  if (!course) throw new AppError("Formation introuvable.", 404);

  const savedLessons = (await listDocs<Lesson>("training_lessons", 500))
    .filter((row) => row.moduleId === moduleId && row.kind === "lesson");
  if (module.generated && savedLessons.length > 0) {
    return { lessons: savedLessons.length, resumed: true };
  }

  let lessons = Array.isArray(module.generationDraft) ? module.generationDraft : [];
  if (lessons.length === 0) {
    await updateDoc("training_modules", moduleId, {
      generationStatus: "generating",
      generationError: "",
      generationStartedAt: Date.now(),
    });
    const sources = await sourceText(course.assetIds, 40_000);
    try {
      const result = await aiJson<GeneratedLessons>({
        maxTokens: 9000,
        prompt: `${courseBrief(course)}

Module ${module.order} : ${module.title}
Résumé : ${module.summary}
Leçons prévues : ${module.lessonTitles.join(" | ")}

${sourcesBlock(sources)}

Rédige chaque leçon de ce module comme un guide détaillé, prêt à publier sur Telegram (1 500 à 3 500 caractères par leçon).
Chaque leçon contient dans l’ordre : un titre simple, l’objectif, les prérequis utiles, le matériel ou les outils nécessaires, une explication claire, une procédure numérotée étape par étape, un exemple concret adapté au contexte africain, une idée supplémentaire à essayer, une mise en pratique guidée, les erreurs fréquentes à éviter et un résumé. Ajoute 1 ou 2 émojis pertinents comme repères visuels. Aucun quiz, aucune question à choix multiples, aucune correction de quiz, aucun astérisque ni formatage Markdown.
Format JSON attendu : {"lessons":[{"title":"titre","content":"texte complet de la leçon"}]}`,
      });
      lessons = (result.lessons ?? [])
        .filter((lesson) => (lesson.content ?? "").trim() !== "")
        .slice(0, 8)
        .map((lesson) => ({
          title: String(lesson.title ?? "").slice(0, 200),
          content: String(lesson.content ?? "").slice(0, 12_000),
        }));
      if (lessons.length === 0) throw new AppError("L’IA n’a rédigé aucune leçon. Relance ce module.", 502);
      // Sauvegarder la réponse IA avant de créer les leçons : si une écriture DB
      // échoue au milieu, la relance réutilise ce brouillon sans repayer l'appel IA.
      await updateDoc("training_modules", moduleId, {
        generationDraft: lessons,
        generationStatus: "saving",
        generationError: "",
      });
    } catch (error) {
      await updateDoc("training_modules", moduleId, {
        generated: false,
        generationStatus: "paused",
        generationError: (error instanceof Error ? error.message : "Erreur IA").slice(0, 500),
        generationFailedAt: Date.now(),
      }).catch(() => undefined);
      throw error;
    }
  }

  try {
    // Ne remplacer que les leçons de CE module. Les leçons des autres modules
    // et les autres formations restent intactes.
    await deleteMatching<Lesson>("training_lessons", (row) => row.moduleId === moduleId && row.kind === "lesson");
    const now = Date.now();
    for (let i = 0; i < lessons.length; i += 1) {
      const lesson = lessons[i];
      if (!lesson) continue;
      await setDoc("training_lessons", `${moduleId}__lesson_${i + 1}`, {
        courseId: course.id,
        moduleId,
        order: module.order * 100 + i + 1,
        kind: "lesson",
        title: String(lesson.title || `Leçon ${i + 1}`).slice(0, 200),
        content: String(lesson.content || "").slice(0, 12_000),
        createdAt: now - i,
        updatedAt: now,
      });
    }
    await updateDoc("training_modules", moduleId, {
      generated: true,
      generationStatus: "complete",
      generationError: "",
      generationDraft: null,
      generatedAt: now,
    });
  } catch (error) {
    await updateDoc("training_modules", moduleId, {
      generated: false,
      generationStatus: "paused",
      generationError: (error instanceof Error ? error.message : "Erreur de sauvegarde").slice(0, 500),
      generationFailedAt: Date.now(),
    }).catch(() => undefined);
    throw error;
  }

  await logActivity(
    "Module rédigé",
    `« ${course.title} » · module ${module.order} : ${lessons.length} leçons`,
    "success",
  );
  return { lessons: lessons.length, resumed: false };
}

async function finalizeCourse(courseId: string): Promise<{ ok: true }> {
  const course = await getDoc<Course>("training_courses", courseId);
  if (!course) throw new AppError("Formation introuvable.", 404);
  const modules = (await listDocs<CourseModule>("training_modules", 500))
    .filter((row) => row.courseId === courseId)
    .sort((a, b) => a.order - b.order);
  const finalProject = await aiText({
    maxTokens: 4500,
    prompt: `${courseBrief(course)}
Modules : ${modules.map((module) => `${module.order}. ${module.title}`).join(" | ")}

Prépare un projet final guidé qui permet à l’apprenant d’utiliser réellement les compétences de tous les modules. Présente le résultat concret à obtenir, les outils nécessaires, les étapes numérotées en détail, une idée de variante, une liste de vérification pratique et un plan d’action sur 7 jours. N’écris aucune question de quiz, aucun QCM et aucun examen. Utilise du texte brut, sans astérisques, avec 1 ou 2 émojis utiles.`,
  });
  await deleteMatching<Lesson>(
    "training_lessons",
    (row) => row.courseId === courseId && row.kind !== "lesson",
  );
  const now = Date.now();
  const extra: Array<{ kind: Lesson["kind"]; order: number; title: string; content: string }> = [
    {
      kind: "presentation",
      order: 1,
      title: `Présentation · ${course.title}`,
      content: `${course.title}\n\n${course.presentation}\n\nObjectifs\n${course.objectives.map((item) => `• ${item}`).join("\n")}\n\nProgramme\n${modules.map((module) => `${module.order}. ${module.title}`).join("\n")}`,
    },
    { kind: "project", order: 99_000, title: "Projet final guidé", content: finalProject },
    {
      kind: "closing",
      order: 99_100,
      title: "Message de clôture",
      content:
        course.closingMessage ||
        `🎉 Félicitations !\n\nTu as terminé le guide « ${course.title} ». Continue à appliquer les étapes dans tes projets.`,
    },
  ];
  for (const item of extra) {
    await setDoc("training_lessons", newId(), {
      courseId,
      moduleId: "",
      order: item.order,
      kind: item.kind,
      title: item.title,
      content: item.content.slice(0, 12_000),
      createdAt: now,
      updatedAt: now,
    });
  }
  await updateDoc("training_courses", courseId, { status: "generated", updatedAt: now });
  await logActivity("Formation complète", `« ${course.title} » est prête à être relue`, "success");
  return { ok: true };
}

async function preparePosts(courseId: string): Promise<{ posts: number }> {
  const course = await getDoc<Course>("training_courses", courseId);
  if (!course) throw new AppError("Formation introuvable.", 404);
  if (!course.channelId)
    throw new AppError("Choisis d’abord la chaîne Telegram de cette formation.", 400);
  const lessons = (await listDocs<Lesson>("training_lessons", 500))
    .filter((row) => row.courseId === courseId)
    .sort((a, b) => a.order - b.order);
  if (lessons.length === 0) throw new AppError("Cette formation n’a pas encore de leçons.", 400);
  const existing = (await listDocs<Post>("telegram_posts", 500)).filter(
    (row) => row.courseId === courseId,
  );
  const kept = new Set(
    existing
      .filter((row) => ["PUBLISHED", "PUBLISHING"].includes(row.status))
      .map((row) => row.lessonId),
  );
  for (const row of existing) {
    if (!["PUBLISHED", "PUBLISHING"].includes(row.status))
      await deleteDoc("telegram_posts", row.id);
  }
  const now = Date.now();
  let created = 0;
  for (let i = 0; i < lessons.length; i += 1) {
    const lesson = lessons[i];
    if (!lesson || kept.has(lesson.id)) continue;
    await setDoc(
      "telegram_posts",
      newId(),
      asDoc(
        blankPost({
          courseId,
          lessonId: lesson.id,
          channelId: course.channelId,
          title: lesson.title,
          text: lesson.content,
          status: "REVIEW",
          order: i + 1,
          createdAt: now - i,
        }),
      ),
    );
    created += 1;
  }
  await logActivity(
    "Publications préparées",
    `« ${course.title} » : ${created} publications à relire`,
  );
  return { posts: created };
}

function blankPost(partial: Partial<Post>): Omit<Post, "id"> {
  const now = Date.now();
  return {
    courseId: "",
    lessonId: "",
    campaignId: "",
    channelId: "",
    title: "",
    kind: "text",
    text: "",
    mediaAssetIds: [],
    mediaUrls: [],
    buttons: [],
    status: "DRAFT",
    scheduledAt: null,
    publishedAt: null,
    telegramMessageIds: [],
    error: "",
    attempts: 0,
    order: 0,
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

/** Dates de diffusion : première publication à `startAt`, puis une toutes les `hours` heures. */
export function scheduleDates(startAt: number, count: number, frequency: Frequency): Array<number> {
  const step = FREQUENCY_HOURS[frequency] * 3600 * 1000;
  return Array.from({ length: count }, (_, index) => startAt + index * step);
}

async function scheduleCourse(
  courseId: string,
  startAt: number,
  frequency: Frequency,
): Promise<{ scheduled: number }> {
  if (startAt < Date.now() - 60_000)
    throw new AppError("La date de début doit être dans le futur.", 400);
  const course = await getDoc<Course>("training_courses", courseId);
  if (!course) throw new AppError("Formation introuvable.", 404);
  const posts = (await listDocs<Post>("telegram_posts", 500))
    .filter((row) => row.courseId === courseId && ["APPROVED", "SCHEDULED"].includes(row.status))
    .sort((a, b) => a.order - b.order);
  if (posts.length === 0) {
    throw new AppError(
      "Aucune publication approuvée. Relis et approuve les publications avant de programmer.",
      400,
    );
  }
  const dates = scheduleDates(startAt, posts.length, frequency);
  for (let i = 0; i < posts.length; i += 1) {
    const post = posts[i];
    const date = dates[i];
    if (!post || date === undefined) continue;
    await updateDoc("telegram_posts", post.id, {
      status: "SCHEDULED",
      scheduledAt: date,
      error: "",
      updatedAt: Date.now(),
    });
    await enqueueGrowthJob("post", post.id, date);
  }
  await updateDoc("training_courses", courseId, {
    status: "scheduled",
    startAt,
    frequency,
    paused: false,
    updatedAt: Date.now(),
  });
  await logActivity(
    "Diffusion programmée",
    `« ${course.title} » : ${posts.length} publications`,
    "success",
  );
  return { scheduled: posts.length };
}

const CONTENT_TYPES: Record<string, string> = {
  publication: "une publication professionnelle",
  annonce: "une annonce",
  bienvenue: "un message de bienvenue pour les nouveaux abonnés",
  presentation: "la présentation d'une formation",
  motivation: "un message de motivation",
  conseil: "un conseil entrepreneurial concret",
  educatif: "une publication éducative",
  resume: "le résumé d'une formation",
  quiz: "un quiz avec la bonne réponse à la fin",
  cta: "un appel à l'action",
  lancement: "un message de lancement",
  rappel: "un message de rappel",
};

const TRANSITIONS: Record<PostStatus, Array<PostStatus>> = {
  DRAFT: ["REVIEW", "APPROVED", "CANCELLED"],
  REVIEW: ["DRAFT", "APPROVED", "CANCELLED"],
  APPROVED: ["DRAFT", "REVIEW", "CANCELLED"],
  SCHEDULED: ["APPROVED", "CANCELLED"],
  PUBLISHING: [],
  PUBLISHED: [],
  FAILED: ["DRAFT", "APPROVED", "CANCELLED"],
  CANCELLED: ["DRAFT"],
};

function buttons(payload: Payload): Array<InlineButton> {
  const value = payload["buttons"];
  if (!Array.isArray(value)) return [];
  const result: Array<InlineButton> = [];
  for (const item of value.slice(0, 8)) {
    if (item && typeof item === "object") {
      const text = String((item as Payload)["text"] ?? "")
        .trim()
        .slice(0, 60);
      const url = String((item as Payload)["url"] ?? "")
        .trim()
        .slice(0, 500);
      if (text !== "" && /^https:\/\//i.test(url)) result.push({ text, url });
    }
  }
  return result;
}

function postKind(value: string): PostKind {
  return (
    (["text", "photo", "album", "document", "video"] as const).find((kind) => kind === value) ??
    "text"
  );
}

export async function handleAction(action: string, payload: Payload): Promise<Json | object> {
  switch (action) {
    case "ai.usage":
      return aiUsage(aiModelLabel());
    case "status":
      return appStatus();

    case "overview": {
      const [channels, courses, modules, posts, campaigns, logs] = await Promise.all([
        listDocs<Channel>("telegram_channels", 100),
        listDocs<Course>("training_courses", 200),
        listDocs<CourseModule>("training_modules", 500),
        listDocs<Post>("telegram_posts", 500),
        listDocs<Campaign>("marketing_campaigns", 100),
        listDocs<ActivityLog>("activity_logs", 12),
      ]);
      return {
        channels,
        courses,
        modulesCount: modules.length,
        posts: posts.map((post) => ({
          ...post,
          text: typeof post.text === "string" ? post.text.slice(0, 160) : "",
        })),
        campaigns,
        logs,
      };
    }

    // ----- Telegram -----
    case "telegram.info": {
      const token = await botTokenInfo();
      if (token.source === "none") return { token, bot: null };
      const bot = await getMe();
      return { token, bot: { id: bot.id, name: bot.first_name, username: bot.username ?? "" } };
    }
    case "telegram.saveToken": {
      await saveBotToken(str(payload, "token", 120));
      const bot = await getMe();
      await logActivity("Bot Telegram enregistré", `@${bot.username ?? bot.first_name}`, "success");
      return { ok: true, username: bot.username ?? "" };
    }
    case "channels.list":
      return listDocs<Channel>("telegram_channels", 100);
    case "channels.discover":
      return discoverBotChats();
    case "channels.add": {
      const chat = required(str(payload, "chat", 120), "L’identifiant de la chaîne");
      const normalized = normalizeTelegramChatInput(chat);
      if (!normalized.ok) throw new AppError(normalized.message, 400);
      const check = await checkChat(normalized.chatRef);
      const existing = (await listDocs<Channel>("telegram_channels", 100)).find(
        (row) => row.chatId === check.chatId,
      );
      const id = existing?.id ?? newId();
      await setDoc("telegram_channels", id, {
        ...check,
        kind: check.type === "channel" ? "channel" : "group",
        checkedAt: Date.now(),
        createdAt: existing?.createdAt ?? Date.now(),
      });
      await logActivity("Chaîne ajoutée", check.title, "success");
      return { id, ...check };
    }
    case "channels.check": {
      const channel = await getDoc<Channel>("telegram_channels", str(payload, "id"));
      if (!channel) throw new AppError("Chaîne introuvable.", 404);
      const check = await checkChat(channel.chatId);
      let members: number | null = null;
      try {
        members = await memberCount(channel.chatId);
      } catch {
        members = null;
      }
      await updateDoc("telegram_channels", channel.id, {
        title: check.title,
        username: check.username,
        botIsAdmin: check.botIsAdmin,
        canPost: check.canPost,
        checkedAt: Date.now(),
      });
      return { ...check, members };
    }
    case "channels.test": {
      const channel = await getDoc<Channel>("telegram_channels", str(payload, "id"));
      if (!channel) throw new AppError("Chaîne introuvable.", 404);
      const message = await tg<{ message_id: number }>("sendMessage", {
        chat_id: Number(channel.chatId),
        text: "✅ Test de connexion MSDN AI GROWTH · MS DIGITAL NETWORK",
      });
      await logActivity("Test d’envoi réussi", channel.title, "success");
      return { messageId: message.message_id };
    }
    case "channels.remove":
      await deleteDoc("telegram_channels", str(payload, "id"));
      return { ok: true };
    case "channels.inviteLink": {
      const channel = await getDoc<Channel>("telegram_channels", str(payload, "id"));
      if (!channel) throw new AppError("Chaîne introuvable.", 404);
      return { link: await createInviteLink(channel.chatId, str(payload, "name", 32) || "MSDN") };
    }

    // ----- Formations -----
    case "courses.list":
      return listDocs<Course>("training_courses", 200);
    case "courses.get": {
      const id = str(payload, "id");
      const course = await getDoc<Course>("training_courses", id);
      if (!course) throw new AppError("Formation introuvable.", 404);
      const [modules, lessons, posts] = await Promise.all([
        listDocs<CourseModule>("training_modules", 500),
        listDocs<Lesson>("training_lessons", 500),
        listDocs<Post>("telegram_posts", 500),
      ]);
      return {
        course,
        modules: modules.filter((row) => row.courseId === id).sort((a, b) => a.order - b.order),
        lessons: lessons.filter((row) => row.courseId === id).sort((a, b) => a.order - b.order),
        posts: posts.filter((row) => row.courseId === id).sort((a, b) => a.order - b.order),
      };
    }
    case "courses.create": {
      const title = required(str(payload, "title", 160), "Le nom de la formation");
      const level = str(payload, "level", 20);
      const id = newId();
      const now = Date.now();
      const course: Omit<Course, "id"> = {
        title,
        subject: str(payload, "subject", 300) || title,
        description: str(payload, "description", 2000),
        objective: str(payload, "objective", 600),
        audience: str(payload, "audience", 400),
        ideas: str(payload, "ideas", 1500),
        level: level === "intermédiaire" || level === "avancé" ? level : "débutant",
        language: str(payload, "language", 40) || "Français",
        channelId: str(payload, "channelId", 60),
        modulesCount: Math.max(2, Math.min(12, Math.round(num(payload, "modulesCount") ?? 5))),
        frequency:
          (Object.keys(FREQUENCY_HOURS) as Array<Frequency>).find(
            (key) => key === str(payload, "frequency"),
          ) ?? "daily",
        startAt: num(payload, "startAt"),
        assetIds: strings(payload, "assetIds", 12),
        presentation: "",
        objectives: [],
        closingMessage: "",
        status: "draft",
        paused: false,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc("training_courses", id, asDoc(course));
      await logActivity("Formation créée", title);
      return { id };
    }
    case "courses.update": {
      const id = str(payload, "id");
      const patch: Doc = { updatedAt: Date.now() };
      for (const key of [
        "title",
        "subject",
        "description",
        "objective",
        "audience",
        "ideas",
        "language",
        "channelId",
        "presentation",
        "closingMessage",
      ]) {
        if (typeof payload[key] === "string") patch[key] = str(payload, key, 2000);
      }
      if (Array.isArray(payload["assetIds"])) patch["assetIds"] = strings(payload, "assetIds", 12);
      if (typeof payload["paused"] === "boolean") patch["paused"] = payload["paused"];
      await updateDoc("training_courses", id, patch);
      if (typeof payload["paused"] === "boolean") {
        await logActivity(payload["paused"] ? "Diffusion suspendue" : "Diffusion reprise", id);
        if (payload["paused"] === false) {
          const scheduled = (await listDocs<Post>("telegram_posts", 500)).filter(
            (post) => post.courseId === id && post.status === "SCHEDULED" && typeof post.scheduledAt === "number",
          );
          for (const post of scheduled) await enqueueGrowthJob("post", post.id, post.scheduledAt as number);
        }
      }
      return { ok: true };
    }
    case "courses.delete": {
      const id = str(payload, "id");
      await deleteMatching<CourseModule>("training_modules", (row) => row.courseId === id);
      await deleteMatching<Lesson>("training_lessons", (row) => row.courseId === id);
      await deleteMatching<Post>(
        "telegram_posts",
        (row) => row.courseId === id && row.status !== "PUBLISHED",
      );
      await deleteDoc("training_courses", id);
      return { ok: true };
    }
    case "courses.outline":
      return generateOutline(str(payload, "id"), payload["replaceExisting"] === true);
    case "courses.generateModule":
      return generateModule(str(payload, "moduleId"));
    case "courses.finalize":
      return finalizeCourse(str(payload, "id"));
    case "courses.preparePosts":
      return preparePosts(str(payload, "id"));
    case "courses.approveAll": {
      const id = str(payload, "id");
      const posts = (await listDocs<Post>("telegram_posts", 500)).filter(
        (row) => row.courseId === id && ["DRAFT", "REVIEW"].includes(row.status),
      );
      for (const post of posts)
        await updateDoc("telegram_posts", post.id, { status: "APPROVED", updatedAt: Date.now() });
      return { approved: posts.length };
    }
    case "courses.schedule": {
      const frequency =
        (Object.keys(FREQUENCY_HOURS) as Array<Frequency>).find(
          (key) => key === str(payload, "frequency"),
        ) ?? "daily";
      const startAt = num(payload, "startAt");
      if (startAt === null) throw new AppError("Choisis la date et l’heure de début.", 400);
      return scheduleCourse(str(payload, "id"), startAt, frequency);
    }
    case "lessons.update": {
      const id = str(payload, "id");
      await updateDoc("training_lessons", id, {
        title: required(str(payload, "title", 200), "Le titre"),
        content: required(str(payload, "content", 12_000), "Le contenu"),
        updatedAt: Date.now(),
      });
      return { ok: true };
    }
    case "lessons.generateVoice": {
      const id = required(str(payload, "id", 128), "La leçon");
      const lesson = await getDoc<Lesson>("training_lessons", id);
      if (!lesson) throw new AppError("Leçon introuvable.", 404);
      const course = await getDoc<Course>("training_courses", lesson.courseId);
      if (!course) throw new AppError("Formation introuvable.", 404);
      const channel = await getDoc<Channel>("telegram_channels", course.channelId);
      if (!channel || !channel.botIsAdmin || !channel.canPost) {
        throw new AppError("Choisis une chaîne Telegram accessible et vérifie que le bot peut publier.", 409);
      }
      const voiceName = str(payload, "voiceName", 32) || "Kore";
      const audio = await generateGeminiSpeech(`${lesson.title}.\n\n${lesson.content}`, voiceName);
      const safeName = lesson.title.normalize("NFKD").replaceAll(/[\u0300-\u036f]/gu, "").replaceAll(/[^A-Za-z0-9_-]+/gu, "-").slice(0, 50) || "lecon";
      const messageId = await sendAudioToChannel(audio, `${safeName}.wav`, `🎧 ${lesson.title}\nFormation : ${course.title}`, channel.chatId);
      await updateDoc("training_lessons", id, {
        audioGeneratedAt: Date.now(), audioVoice: voiceName, audioModel: process.env["GEMINI_TTS_MODEL"] ?? "gemini-2.5-flash-preview-tts",
        audioTelegramMessageId: messageId, updatedAt: Date.now(),
      });
      await logActivity("Audio Gemini publié", `${lesson.title} · ${channel.title} · message ${messageId}`);
      return { ok: true, messageId, channel: channel.title, voiceName };
    }

    // ----- Publications -----
    case "posts.list":
      return listDocs<Post>("telegram_posts", 500);
    case "posts.save": {
      const id = str(payload, "id") || newId();
      const existing = str(payload, "id") ? await getDoc<Post>("telegram_posts", id) : null;
      if (existing && ["PUBLISHED", "PUBLISHING"].includes(existing.status)) {
        throw new AppError("Une publication déjà envoyée ne peut plus être modifiée.", 409);
      }
      const base = existing ?? { ...blankPost({ status: "DRAFT" }), id };
      const post = {
        ...base,
        channelId: str(payload, "channelId", 60) || base.channelId,
        title: required(str(payload, "title", 200) || str(payload, "text", 60), "Le titre"),
        kind: postKind(str(payload, "kind", 20) || base.kind),
        text: str(payload, "text", 12_000),
        mediaAssetIds: Array.isArray(payload["mediaAssetIds"])
          ? strings(payload, "mediaAssetIds", 10)
          : base.mediaAssetIds,
        mediaUrls: Array.isArray(payload["mediaUrls"])
          ? strings(payload, "mediaUrls", 10).filter((url) => /^https:\/\//i.test(url))
          : base.mediaUrls,
        buttons: Array.isArray(payload["buttons"]) ? buttons(payload) : base.buttons,
        campaignId: str(payload, "campaignId", 60) || base.campaignId,
        updatedAt: Date.now(),
      };
      await setDoc("telegram_posts", id, asDoc(post));
      return { id };
    }
    case "posts.setStatus": {
      const post = await getDoc<Post>("telegram_posts", str(payload, "id"));
      if (!post) throw new AppError("Publication introuvable.", 404);
      const next = POST_STATUSES.find((status) => status === str(payload, "status"));
      if (!next || !TRANSITIONS[post.status].includes(next)) {
        throw new AppError("Ce changement d’état n’est pas possible.", 409);
      }
      await updateDoc("telegram_posts", post.id, {
        status: next,
        ...(next !== "SCHEDULED" ? { scheduledAt: null } : {}),
        ...(next === "DRAFT" || next === "APPROVED" ? { error: "", attempts: 0 } : {}),
        updatedAt: Date.now(),
      });
      return { ok: true };
    }
    case "posts.schedule": {
      const post = await getDoc<Post>("telegram_posts", str(payload, "id"));
      if (!post) throw new AppError("Publication introuvable.", 404);
      const at = num(payload, "scheduledAt");
      if (at === null || at < Date.now() - 60_000)
        throw new AppError("Choisis une date future.", 400);
      // Validation humaine : seule une publication approuvée (ou déjà programmée) peut être programmée.
      if (!["APPROVED", "SCHEDULED"].includes(post.status)) {
        throw new AppError("Approuve d’abord cette publication avant de la programmer.", 409);
      }
      if (!post.channelId) throw new AppError("Choisis la chaîne de destination.", 400);
      await updateDoc("telegram_posts", post.id, {
        status: "SCHEDULED",
        scheduledAt: at,
        error: "",
        updatedAt: Date.now(),
      });
      await enqueueGrowthJob("post", post.id, at);
      return { ok: true };
    }
    case "posts.publishNow": {
      // Le Fondateur déclenche lui-même l'envoi : c'est sa validation.
      return publishPost(str(payload, "id"), ["DRAFT", "REVIEW", "APPROVED", "SCHEDULED"], false);
    }
    case "posts.retry":
      return publishPost(str(payload, "id"), ["FAILED"], false);
    case "posts.delete": {
      const post = await getDoc<Post>("telegram_posts", str(payload, "id"));
      if (post?.status === "PUBLISHING")
        throw new AppError("Envoi en cours : réessaie dans un instant.", 409);
      await deleteDoc("telegram_posts", str(payload, "id"));
      return { ok: true };
    }
    case "plans.list":
      return listAutomationPlans();
    case "plans.create":
      return createAutomationPlan({
        title: payload["title"],
        brief: payload["brief"],
        channelId: payload["channelId"],
        frequency: payload["frequency"],
        nextRunAt: payload["nextRunAt"],
        autoPublish: payload["autoPublish"],
      });
    case "plans.setStatus":
      return setAutomationPlanStatus(str(payload, "id", 80), payload["status"]);
    case "plans.delete":
      return deleteAutomationPlan(str(payload, "id", 80));
    case "tasks.runDueNow": {
      const posts = await runDuePosts();
      const plans = await runDueAutomationPlans();
      return {
        due: posts.due + plans.due,
        published: posts.published + plans.published,
        failed: posts.failed + plans.failed,
        plansPublished: plans.published,
        plansFailed: plans.failed,
      };
    }

    // ----- Contenus, marketing, motion design -----
    case "content.generate": {
      const type =
        CONTENT_TYPES[str(payload, "type", 30)] ??
        CONTENT_TYPES["publication"] ??
        "une publication";
      const topic = required(str(payload, "topic", 1200), "Le sujet");
      const details = str(payload, "details", 4000);
      const config = await settings();
      const text = await aiText({
        maxTokens: 3000,
        prompt: `Rédige ${type} pour une chaîne Telegram de MS DIGITAL NETWORK.

SUJET PRINCIPAL :
${topic}

ÉLÉMENTS À INCLURE RÉELLEMENT :
${details || "Développe le sujet avec des informations utiles, des étapes concrètes et un exemple prudent, sans inventer de faits."}

${str(payload, "tone", 80) ? `TON SOUHAITÉ : ${str(payload, "tone", 80)}` : ""}

Consignes : respecte les éléments demandés et leur ordre ; distingue les faits des suggestions ; n'invente aucun chiffre, tarif, témoignage, partenariat, lien ou fonctionnalité. Structure avec une accroche claire, des paragraphes courts, les détails demandés et un appel à l’action utile. 2 000 caractères au plus. Signature : ${config.signature}. Utilise 1 à 3 émojis pertinents. Texte brut, sans astérisques ni formatage Markdown. Donne uniquement le texte final à publier.`,
      });
      await saveGeneration("contenu", topic.slice(0, 120), text);
      return { text };
    }
    case "campaigns.list":
      return listDocs<Campaign>("marketing_campaigns", 100);
    case "campaigns.create": {
      const name = required(str(payload, "name", 160), "Le nom de la campagne");
      const goal = required(str(payload, "goal", 600), "L’objectif");
      const audience = str(payload, "audience", 400);
      const strategy = await aiText({
        maxTokens: 4000,
        prompt: `Prépare une campagne de promotion organique sur Telegram pour MS DIGITAL NETWORK.
Campagne : ${name}
Objectif : ${goal}
Public visé : ${audience || "à préciser par toi à partir de l'objectif"}

Donne un plan clair avec des titres en texte simple :
1. Les publics pertinents et où les trouver légitimement (chaînes et groupes où la promotion est autorisée).
2. Trois annonces prêtes à publier.
3. Un message de proposition de partenariat à envoyer uniquement à des administrateurs qui acceptent d'être contactés.
4. Des idées de collaborations (échanges de visibilité, lives, contenus communs).
5. Un calendrier de 14 jours.
6. Les indicateurs à suivre (abonnés, vues), sans promettre de résultats.
Respecte les règles Telegram : aucun message privé non sollicité, aucun ajout de personnes sans accord, aucun spam.`,
      });
      const id = newId();
      await setDoc("marketing_campaigns", id, {
        name,
        goal,
        audience,
        channelId: str(payload, "channelId", 60),
        strategy,
        status: "active",
        createdAt: Date.now(),
      });
      await saveGeneration("campagne", name, strategy);
      await logActivity("Campagne créée", name, "success");
      return { id };
    }
    case "campaigns.setStatus": {
      const status = str(payload, "status");
      if (!["active", "paused", "done"].includes(status)) throw new AppError("État invalide.", 400);
      await updateDoc("marketing_campaigns", str(payload, "id"), { status });
      return { ok: true };
    }
    case "campaigns.delete":
      await deleteDoc("marketing_campaigns", str(payload, "id"));
      return { ok: true };
    case "motion.generate": {
      const title = required(str(payload, "title", 160), "Le titre");
      const brief = required(str(payload, "brief", 2500), "Le brief");
      const format = str(payload, "format", 40) || "telegram-9-16";
      const duration = Math.max(6, Math.min(90, Math.round(num(payload, "duration") ?? 20)));
      const sources = await sourceText(strings(payload, "assetIds", 6), 20_000);
      const assets: Array<string> = [];
      for (const id of strings(payload, "assetIds", 12)) {
        const asset = await getDoc<Asset>("training_assets", id);
        if (asset) assets.push(`${asset.name} (${asset.category})`);
      }
      const output = await aiText({
        system: `${BRAND_SYSTEM}\nTu es aussi directeur artistique motion design. Identité MSDN : bleu nuit #071426, bleu électrique #1677FF, bleu clair #48B6FF, blanc. Tu prépares un dossier de production : tu ne génères pas la vidéo et tu ne prétends jamais l'avoir générée.`,
        maxTokens: 6000,
        prompt: `Prépare le dossier de motion design professionnel suivant.
Titre : ${title}
Brief : ${brief}
Format : ${format} · Durée : ${duration} secondes
Ressources disponibles (noms de fichiers ; leur contenu visuel n'a pas été analysé) : ${assets.join(", ") || "aucune"}
${sources ? `Textes extraits des documents fournis :\n"""\n${sources}\n"""` : ""}

Rends avec des titres simples, sans astérisques ni Markdown :
**1. Concept visuel** — idée directrice en 3 phrases.
**2. Direction artistique** — couleurs (codes), typographies, style d'animation, rythme.
**3. Storyboard** — séquences numérotées avec minutage (ex. 0–3 s), ce qu'on voit, texte affiché à l'écran, animation, transition vers la séquence suivante.
**4. Script de voix off** — texte complet minuté.
**5. Musique et sound design** — ambiance, moments clés.
**6. Prompt de génération vidéo** — un prompt détaillé en anglais, prêt à coller dans un moteur vidéo.
**7. Liste de livraison** — fichiers à produire et formats d'export.`,
      });
      const id = await saveGeneration("motion", title, output);
      await logActivity("Dossier motion design", title, "success");
      return { id, output };
    }
    case "generations.list": {
      const kind = str(payload, "kind", 30);
      const rows = await listDocs<Generation>("ai_generations", 80);
      return kind ? rows.filter((row) => row.kind === kind) : rows;
    }
    case "generations.delete":
      await deleteDoc("ai_generations", str(payload, "id"));
      return { ok: true };

    // ----- Bibliothèque, journal, paramètres -----
    case "assets.list":
      return listDocs<Asset>("training_assets", 300);
    case "assets.delete": {
      const asset = await getDoc<Asset>("training_assets", str(payload, "id"));
      if (asset?.stored) {
        if (asset.storageType === "r2") await deleteGrowthR2Object(asset.storagePath);
        else await storageDelete({ publicId: asset.storagePath, resourceType: asset.storageType ?? "raw" });
      }
      await deleteDoc("training_asset_texts", str(payload, "id"));
      await deleteDoc("training_assets", str(payload, "id"));
      return { ok: true };
    }
    case "logs.list":
      return listDocs<ActivityLog>("activity_logs", 200);
    case "settings.get":
      return settings();
    case "ai.pool.get":
      return getGrowthAiPoolPublic();
    case "ai.pool.mutate":
      return mutateGrowthAiPool(payload);
    case "settings.save": {
      const current = await settings();
      const next: FounderSettings = {
        defaultChannelId:
          typeof payload["defaultChannelId"] === "string"
            ? str(payload, "defaultChannelId", 60)
            : current.defaultChannelId,
        humanValidation: true,
        timezone: str(payload, "timezone", 60) || current.timezone,
        signature: str(payload, "signature", 120) || current.signature,
      };
      await setDoc("founder_settings", "main", asDoc(next));
      return next;
    }
    default:
      throw new AppError("Action inconnue.", 404);
  }
}
