// Assistant du Fondateur : Groq (openai/gpt-oss-20b) avec des outils qui appellent les vraies fonctions
// de l'application. Il ne peut annoncer une action que si l'outil correspondant a réellement abouti.
import { handleAction } from "./actions.server";
import { BRAND_SYSTEM, aiFailure, cleanAiText, groqChat } from "./ai.server";
import type { GroqMessage, GroqTool } from "./ai.server";
import { AppError } from "./fire.server";
import { createAutomationPlan, deleteAutomationPlan, listAutomationPlans, setAutomationPlanStatus } from "./automation.server";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

type Emit = (event: { type: "text"; delta: string } | { type: "tool"; name: string; label: string; ok: boolean } | { type: "error"; message: string }) => void;

const TOOLS = [
  { name: "tableau_de_bord", description: "Lit les chiffres réels : chaînes, formations, publications par état, campagnes, activité récente.", input_schema: { type: "object" as const, properties: {} } },
  { name: "lister_chaines", description: "Liste les chaînes et groupes Telegram enregistrés avec leur état.", input_schema: { type: "object" as const, properties: {} } },
  { name: "lister_formations", description: "Liste les formations avec leur état.", input_schema: { type: "object" as const, properties: {} } },
  {
    name: "creer_formation",
    description: "Crée une nouvelle formation (brouillon). À utiliser quand le Fondateur demande de créer une formation.",
    input_schema: {
      type: "object" as const,
      properties: {
        title: { type: "string" },
        subject: { type: "string" },
        description: { type: "string" },
        objective: { type: "string" },
        audience: { type: "string" },
        ideas: { type: "string", description: "Idées, projets, exemples ou outils à intégrer au guide, sans quiz." },
        level: { type: "string", enum: ["débutant", "intermédiaire", "avancé"] },
        modulesCount: { type: "number" },
      },
      required: ["title"],
    },
  },
  {
    name: "generer_programme",
    description: "Génère avec l'IA le programme complet (modules et titres de leçons) d'une formation existante.",
    input_schema: { type: "object" as const, properties: { courseId: { type: "string" } }, required: ["courseId"] },
  },
  {
    name: "lister_publications",
    description: "Liste les publications Telegram, filtrables par état (DRAFT, REVIEW, APPROVED, SCHEDULED, PUBLISHED, FAILED, CANCELLED).",
    input_schema: { type: "object" as const, properties: { status: { type: "string" } } },
  },
  {
    name: "creer_brouillon_publication",
    description: "Enregistre un texte comme brouillon de publication Telegram, à relire par le Fondateur.",
    input_schema: {
      type: "object" as const,
      properties: { title: { type: "string" }, text: { type: "string" }, channelId: { type: "string" } },
      required: ["title", "text"],
    },
  },
  {
    name: "reessayer_publication",
    description: "Relance l'envoi d'une publication en échec.",
    input_schema: { type: "object" as const, properties: { postId: { type: "string" } }, required: ["postId"] },
  },
  {
    name: "lister_plans_automatiques",
    description: "Consulte les plans récurrents du planificateur IA, leur fréquence, la prochaine exécution et les erreurs.",
    input_schema: { type: "object" as const, properties: {} },
  },
  {
    name: "creer_plan_automatique",
    description: "Crée un plan récurrent de génération IA et de publication automatique sur Telegram. À appeler seulement après accord explicite du Fondateur pour publier sans validation à chaque envoi et lorsque le nom, les consignes, l'identifiant de chaîne, la fréquence et la date/heure de première exécution sont connus. nextRunAt est un timestamp Unix en millisecondes. Ne devine jamais les paramètres manquants.",
    input_schema: {
      type: "object" as const,
      properties: {
        title: { type: "string" }, brief: { type: "string" }, channelId: { type: "string" },
        frequency: { type: "string", enum: ["every_4_hours", "every_8_hours", "every_12_hours", "daily", "twice_weekly", "weekly"] },
        nextRunAt: { type: "number", description: "Timestamp Unix en millisecondes de la première publication." },
        autoPublish: { type: "boolean", description: "Doit être true uniquement après confirmation explicite du Fondateur." },
      },
      required: ["title", "brief", "channelId", "frequency", "nextRunAt", "autoPublish"],
    },
  },
  {
    name: "modifier_etat_plan",
    description: "Suspend ou reprend un plan automatique existant.",
    input_schema: { type: "object" as const, properties: { id: { type: "string" }, status: { type: "string", enum: ["ACTIVE", "PAUSED"] } }, required: ["id", "status"] },
  },
  {
    name: "supprimer_plan_automatique",
    description: "Supprime un plan automatique, après demande claire du Fondateur.",
    input_schema: { type: "object" as const, properties: { id: { type: "string" } }, required: ["id"] },
  },
];

const GROQ_TOOLS: Array<GroqTool> = TOOLS.map((tool) => ({
  type: "function" as const,
  function: { name: tool.name, description: tool.description, parameters: tool.input_schema },
}));

const LABELS: Record<string, string> = {
  tableau_de_bord: "Lecture du tableau de bord",
  lister_chaines: "Lecture des chaînes Telegram",
  lister_formations: "Lecture des formations",
  creer_formation: "Création de la formation",
  generer_programme: "Génération du programme",
  lister_publications: "Lecture des publications",
  creer_brouillon_publication: "Enregistrement du brouillon",
  reessayer_publication: "Nouvel envoi de la publication",
  lister_plans_automatiques: "Lecture des plans automatiques",
  creer_plan_automatique: "Création du plan automatique",
  modifier_etat_plan: "Mise à jour du plan",
  supprimer_plan_automatique: "Suppression du plan automatique",
};

async function runTool(name: string, input: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "tableau_de_bord": {
      const data = (await handleAction("overview", {})) as {
        channels: Array<unknown>;
        courses: Array<{ title: string; status: string }>;
        modulesCount: number;
        posts: Array<{ status: string }>;
        campaigns: Array<{ status: string }>;
        logs: Array<{ action: string; detail: string }>;
      };
      const byStatus: Record<string, number> = {};
      for (const post of data.posts) byStatus[post.status] = (byStatus[post.status] ?? 0) + 1;
      return {
        chaines: data.channels.length,
        formations: data.courses.length,
        modules: data.modulesCount,
        publicationsParEtat: byStatus,
        campagnesActives: data.campaigns.filter((campaign) => campaign.status === "active").length,
        activiteRecente: data.logs.slice(0, 6).map((log) => `${log.action} — ${log.detail}`),
      };
    }
    case "lister_chaines":
      return handleAction("channels.list", {});
    case "lister_formations": {
      const courses = (await handleAction("courses.list", {})) as Array<{ id: string; title: string; status: string; paused: boolean }>;
      return courses.map((course) => ({ id: course.id, titre: course.title, etat: course.status, suspendue: course.paused }));
    }
    case "creer_formation":
      return handleAction("courses.create", input);
    case "generer_programme":
      return handleAction("courses.outline", { id: input["courseId"] });
    case "lister_publications": {
      const posts = (await handleAction("posts.list", {})) as Array<{ id: string; title: string; status: string; error: string; scheduledAt: number | null }>;
      const status = typeof input["status"] === "string" ? input["status"] : "";
      return posts
        .filter((post) => status === "" || post.status === status)
        .slice(0, 40)
        .map((post) => ({ id: post.id, titre: post.title, etat: post.status, erreur: post.error, programmeeLe: post.scheduledAt ? new Date(post.scheduledAt).toISOString() : null }));
    }
    case "creer_brouillon_publication":
      return handleAction("posts.save", { title: input["title"], text: input["text"], channelId: input["channelId"] ?? "", kind: "text" });
    case "reessayer_publication":
      return handleAction("posts.retry", { id: input["postId"] });
    case "lister_plans_automatiques":
      return (await listAutomationPlans()).map((plan) => ({
        id: plan.id, titre: plan.title, frequence: plan.frequency, statut: plan.status,
        prochaineExecution: new Date(plan.nextRunAt).toISOString(), derniereErreur: plan.lastError,
      }));
    case "creer_plan_automatique":
      return createAutomationPlan({
        title: input["title"], brief: input["brief"], channelId: input["channelId"],
        frequency: input["frequency"], nextRunAt: input["nextRunAt"], autoPublish: input["autoPublish"],
      });
    case "modifier_etat_plan":
      return setAutomationPlanStatus(String(input["id"] ?? ""), input["status"]);
    case "supprimer_plan_automatique":
      return deleteAutomationPlan(String(input["id"] ?? ""));
    default:
      throw new AppError("Outil inconnu.", 400);
  }
}

const SYSTEM = `${BRAND_SYSTEM}

Tu es l'assistant personnel du Fondateur dans MSDN AI GROWTH. Tu disposes d'outils reliés aux vraies données de l'application.
- Pour toute question sur l'état réel (formations, publications, échecs, chaînes), appelle un outil avant de répondre.
- N'affirme jamais avoir fait une action si l'outil n'a pas renvoyé de succès. Si un outil échoue, dis-le et explique quoi faire.
- Tu peux consulter et gérer les plans depuis le Planificateur avec les outils dédiés. Pour créer un plan, demande d'abord le sujet, les consignes, la chaîne, la fréquence et la date/heure initiale. Consulte les chaînes avec l'outil avant de choisir un identifiant. N'appelle la création qu'après confirmation explicite du Fondateur pour la publication sans validation à chaque envoi. N’annonce une programmation ou une publication que si un outil a confirmé le résultat.
- Une formation est un guide détaillé, progressif et pratique : objectifs, prérequis, matériel, explications, étapes numérotées, exemple concret, idée supplémentaire, mise en pratique et résumé. Aucun quiz, QCM ou examen.
- Réponds en français simple, naturellement, en texte brut, sans astérisques ni titres Markdown. Utilise 1 à 3 émojis ou repères visuels de type sticker, sans enchaîner les symboles.`;

/** Raccourcit les textes les plus longs quand Groq signale que la demande dépasse sa limite par minute. */
function shorten(messages: Array<GroqMessage>): Array<GroqMessage> | null {
  let changed = false;
  const result = messages.map((message) => {
    if (message.role === "system" || typeof message.content !== "string" || message.content.length <= 1500) return message;
    changed = true;
    return { ...message, content: `${message.content.slice(0, 1500)} […]` };
  });
  return changed ? result : null;
}

export async function runAssistant(history: Array<ChatTurn>, emit: Emit): Promise<void> {
  const turns = history
    .filter((turn) => turn.content.trim() !== "")
    .slice(-16)
    .map((turn) => ({ role: turn.role, content: turn.content.slice(0, 6_000) }));
  if (turns.length === 0 || turns[turns.length - 1]?.role !== "user") {
    throw new AppError("Écris un message pour l’assistant.", 400);
  }
  let messages: Array<GroqMessage> = [{ role: "system", content: SYSTEM }, ...turns];
  for (let round = 0; round < 6; round += 1) {
    let reply;
    try {
      try {
        reply = await groqChat({
          messages,
          maxTokens: 1800,
          tools: GROQ_TOOLS,
          shrink: (_excess) => {
            const shorter = shorten(messages);
            if (shorter) messages = shorter;
            return shorter;
          },
        });
      } catch (error) {
        // gpt-oss formule parfois mal un appel d'outil : un second essai suffit presque toujours.
        if (error instanceof AppError && error.code === "AI_TOOL_FORMAT") {
          reply = await groqChat({ messages, maxTokens: 1800, tools: GROQ_TOOLS });
        } else {
          throw error;
        }
      }
    } catch (error) {
      throw aiFailure(error);
    }
    if (reply.content !== "") emit({ type: "text", delta: cleanAiText(reply.content) });
    if (reply.toolCalls.length === 0) {
      if (reply.content === "") emit({ type: "text", delta: "Je n’ai pas de réponse à te donner pour l’instant. Reformule ta demande." });
      return;
    }
    messages.push({ role: "assistant", content: reply.content === "" ? null : reply.content, tool_calls: reply.toolCalls });
    for (const call of reply.toolCalls) {
      const name = call.function.name;
      let input: Record<string, unknown> = {};
      try {
        input = call.function.arguments.trim() === "" ? {} : (JSON.parse(call.function.arguments) as Record<string, unknown>);
      } catch {
        input = {};
      }
      try {
        const output = await runTool(name, input);
        emit({ type: "tool", name, label: LABELS[name] ?? name, ok: true });
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(output).slice(0, 6_000) });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Échec";
        emit({ type: "tool", name, label: LABELS[name] ?? name, ok: false });
        messages.push({ role: "tool", tool_call_id: call.id, content: `Échec : ${message}` });
      }
    }
    emit({ type: "text", delta: "\n\n" });
  }
}
