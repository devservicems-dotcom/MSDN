// Routeur de modèles : catalogue de secours automatique, bascule entre connexions, et blocage des dépenses non autorisées.
import { classifyFailure, type Failure } from "./failover";

export interface RouterModel {
  id: string;
  model_id: string;
  connection_id: string;
  capabilities: string[];
  capabilities_source: string;
  is_free: boolean | null;
  pricing: { prompt: number; completion: number } | null;
  available: boolean;
  context_length?: number | null;
}
export interface RouterConnection {
  id: string;
  provider: string;
  name: string;
  enabled: boolean;
  billing_mode: string;
}
export interface SpendPolicy {
  freeOnly: boolean;
  spendCapUsd: number;
  monthSpendUsd: number;
  /** Limite propre à l'agent (0 ou absent = aucune). */
  agentCapUsd?: number;
  agentSpendUsd?: number;
}
/** primary / fallback : choisi par le membre ; auto : ajouté par le routage automatique. */
export type CandidateOrigin = "primary" | "fallback" | "auto";
export interface Candidate {
  model: RouterModel;
  connection: RouterConnection;
  origin: CandidateOrigin;
}
export interface Rejection {
  label: string;
  reason: string;
  origin: CandidateOrigin;
}

export const labelOf = (c: { model: RouterModel; connection: RouterConnection }): string =>
  `${c.model.model_id} · ${c.connection.name}`;

/** Un appel peut-il générer des frais non autorisés ? Par défaut tout est bloqué sauf le gratuit avéré. */
export function spendGate(
  model: RouterModel,
  conn: RouterConnection,
  policy: SpendPolicy,
): { allowed: boolean; reason?: string } {
  const knownFree = model.is_free === true;
  const declaredFree = conn.billing_mode === "free_tier" && model.is_free !== false;
  if (knownFree || declaredFree) return { allowed: true };
  if (policy.freeOnly) {
    return {
      allowed: false,
      reason: "Mode « gratuit uniquement » actif : ce modèle peut être facturé par le fournisseur.",
    };
  }
  if (policy.spendCapUsd <= 0) {
    return {
      allowed: false,
      reason: "Plafond de dépense à 0 : aucun appel payant n'est autorisé.",
    };
  }
  if (policy.monthSpendUsd >= policy.spendCapUsd) {
    return {
      allowed: false,
      reason: `Plafond de dépense mensuel atteint (${policy.spendCapUsd} USD).`,
    };
  }
  const agentCap = policy.agentCapUsd ?? 0;
  if (agentCap > 0 && (policy.agentSpendUsd ?? 0) >= agentCap) {
    return { allowed: false, reason: `Limite de coût de cet agent atteinte (${agentCap} USD).` };
  }
  return { allowed: true };
}

/** true / false si l'information est connue, null si le fournisseur ne la donne pas. */
export function supports(model: RouterModel, cap: string): boolean | null {
  if (model.capabilities.includes(cap)) return true;
  if (model.capabilities_source === "api") return false;
  // Sans information du fournisseur, le nom du modèle suffit à écarter embeddings, transcription, images…
  if (cap === "text" && model.capabilities_source === "inferred") return false;
  return null;
}

/** Le coût d'un appel est-il connu ou assumé par le membre ? Sinon le routage automatique ne l'ajoute pas de lui-même. */
function costKnown(m: RouterModel, c: RouterConnection): boolean {
  return m.is_free === true || m.pricing !== null || c.billing_mode !== "unknown";
}

/** Six modèles constituent un lot d'essai ; ce n'est pas une limite du catalogue. */
export const ROUTING_BATCH_SIZE = 6;

export const ROUTING_LIMITS = {
  // Tous les modèles admissibles du catalogue sont conservés.
  maxCandidates: Number.POSITIVE_INFINITY,
  maxAutoPerConnection: Number.POSITIVE_INFINITY,
};

export interface CandidateInput {
  primaryId: string | null;
  fallbackIds: string[];
  /**
   * "auto" : complète avec tout le catalogue du membre ; "manual" : seulement les modèles choisis.
   * "pool" : même secours global que "auto", activé explicitement par le membre dans Paramètres,
   * y compris pour les agents configurés en mode manuel.
   */
  strategy: string;
  models: RouterModel[];
  connections: RouterConnection[];
  policy: SpendPolicy;
  /** Capacités obligatoires : un modèle qui ne les a pas est écarté. */
  needs: string[];
  maxCandidates?: number;
  maxAutoPerConnection?: number;
}

/** Ordre de préférence d'un modèle ajouté automatiquement (plus petit = meilleur). */
function autoRank(m: RouterModel, c: RouterConnection, needs: string[]): number[] {
  const unknownNeeds = needs.filter((n) => supports(m, n) === null).length;
  const price = m.pricing ? m.pricing.prompt + m.pricing.completion : 0;
  const cost = m.is_free === true ? 0 : c.billing_mode === "free_tier" ? 1 : m.pricing ? 2 : 3;
  // En mode mixte : essayer les modèles gratuits confirmés avant les modèles payants.
  // Les capacités sont toujours filtrées séparément ; les capacités inconnues restent testables.
  return [
    cost,
    unknownNeeds,
    price,
    supports(m, "tools") === true ? 0 : 1,
    -(m.context_length ?? 0),
  ];
}
function cmpRank(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function buildCandidates(input: CandidateInput): {
  candidates: Candidate[];
  rejected: Rejection[];
} {
  const conns = new Map(input.connections.map((c) => [c.id, c]));
  const byId = new Map(input.models.map((m) => [m.id, m]));
  const maxTotal = input.maxCandidates ?? ROUTING_LIMITS.maxCandidates;
  const maxPerConn = input.maxAutoPerConnection ?? ROUTING_LIMITS.maxAutoPerConnection;
  const candidates: Candidate[] = [];
  const rejected: Rejection[] = [];
  const seen = new Set<string>();

  const check = (m: RouterModel, origin: CandidateOrigin): Candidate | string => {
    const c = conns.get(m.connection_id);
    if (!c) return "La connexion API de ce modèle a été supprimée ou n’est plus accessible. Actualisez le catalogue et retirez ce modèle des choix de secours.";
    if (!c.enabled) return "Connexion désactivée.";
    if (!m.available) return "Modèle indisponible au dernier test.";
    if (supports(m, "text") === false) return "Ce modèle ne génère pas de texte.";
    const missing = input.needs.find((n) => supports(m, n) === false);
    if (missing) return `Capacité absente : ${missing}.`;
    const gate = spendGate(m, c, input.policy);
    if (!gate.allowed) return gate.reason ?? "Dépense non autorisée.";
    if (origin === "auto" && !costKnown(m, c))
      return "Tarif inconnu : non ajouté automatiquement (indiquez le mode de facturation de la connexion).";
    return { model: m, connection: c, origin };
  };
  const consider = (m: RouterModel | undefined, origin: CandidateOrigin): Candidate | null => {
    if (!m || seen.has(m.id)) return null;
    seen.add(m.id);
    const r = check(m, origin);
    if (typeof r === "string") {
      const c = conns.get(m.connection_id);
      rejected.push({ label: `${m.model_id}${c ? ` · ${c.name}` : ""}`, reason: r, origin });
      return null;
    }
    return r;
  };

  // 1. Les choix explicites du membre, dans son ordre.
  const first = input.primaryId ? consider(byId.get(input.primaryId), "primary") : null;
  if (first) candidates.push(first);
  for (const id of input.fallbackIds) {
    const c = consider(byId.get(id), "fallback");
    if (c) candidates.push(c);
  }
  const automaticPool = input.strategy === "auto" || input.strategy === "pool";
  if (!automaticPool) return { candidates, rejected };

  // En routage automatique individuel, Gemini 2.5 Flash est le secours prioritaire après Groq.
  // Le pool global utilise plutôt un ordre par fournisseur : toutes les connexions Groq
  // admissibles (clé par clé), puis Gemini, puis les autres fournisseurs.
  if (input.strategy === "auto" && first && first.connection.provider.toLowerCase() === "groq" && candidates.length < maxTotal) {
    const gemini25 = input.models.find((m) => {
      const connection = conns.get(m.connection_id);
      return (
        connection?.provider.toLowerCase() === "gemini" &&
        /(?:^|\/)gemini-2\.5-flash(?:$|-latest|-preview(?:-[a-z0-9-]+)?)$/i.test(m.model_id)
      );
    });
    const preferredFallback = consider(gemini25, "auto");
    if (preferredFallback) candidates.push(preferredFallback);
  }

  // 2. Routage automatique : tout le catalogue compatible, en alternant les connexions.
  const perConn = new Map<string, { cand: Candidate; rank: number[] }[]>();
  for (const m of input.models) {
    const c = consider(m, "auto");
    if (!c) continue;
    const list = perConn.get(c.connection.id) ?? [];
    list.push({ cand: c, rank: autoRank(c.model, c.connection, input.needs) });
    perConn.set(c.connection.id, list);
  }
  const queues = [...perConn.entries()].map(([connId, list]) => {
    list.sort(
      (a, b) =>
        cmpRank(a.rank, b.rank) || a.cand.model.model_id.localeCompare(b.cand.model.model_id),
    );
    return { connId, list: list.slice(0, maxPerConn) };
  });

  if (input.strategy === "pool") {
    // Pool demandé par le membre : traiter un fournisseur à la fois. Pour chaque
    // fournisseur, les connexions (donc les clés API séparées) sont parcourues
    // séquentiellement. Après un quota, RoutingSession écarte la connexion entière
    // et continue avec la clé suivante, puis passe au fournisseur suivant.
    const providerQueues = new Map<string, typeof queues>();
    for (const q of queues) {
      const providerName = (conns.get(q.connId)?.provider ?? "").toLowerCase();
      const list = providerQueues.get(providerName) ?? [];
      list.push(q);
      providerQueues.set(providerName, list);
    }
    for (const list of providerQueues.values()) {
      list.sort(
        (a, b) =>
          cmpRank(a.list[0]?.rank ?? [], b.list[0]?.rank ?? []) ||
          a.connId.localeCompare(b.connId),
      );
    }
    const primaryProvider = first?.connection.provider.toLowerCase() ?? null;
    const providerOrder = [...providerQueues.keys()].sort((a, b) => {
      const aRank = Math.min(...(providerQueues.get(a) ?? []).map((q) => q.list[0]?.rank[0] ?? 3));
      const bRank = Math.min(...(providerQueues.get(b) ?? []).map((q) => q.list[0]?.rank[0] ?? 3));
      return aRank - bRank || a.localeCompare(b);
    });
    if (primaryProvider && providerOrder.includes(primaryProvider)) {
      providerOrder.splice(providerOrder.indexOf(primaryProvider), 1);
      providerOrder.unshift(primaryProvider);
    }
    if (primaryProvider === "groq" && providerOrder.includes("gemini")) {
      providerOrder.splice(providerOrder.indexOf("gemini"), 1);
      providerOrder.splice(1, 0, "gemini");
    }
    for (const providerName of providerOrder) {
      const list = providerQueues.get(providerName) ?? [];
      for (const q of list) {
        const ordered = [...q.list].sort((a, b) => {
          if (primaryProvider === "groq" && providerName === "gemini") {
            const a25 = /(?:^|\/)gemini-2\.5-flash(?:$|-latest|-preview(?:-[a-z0-9-]+)?)$/i.test(a.cand.model.model_id);
            const b25 = /(?:^|\/)gemini-2\.5-flash(?:$|-latest|-preview(?:-[a-z0-9-]+)?)$/i.test(b.cand.model.model_id);
            if (a25 !== b25) return a25 ? -1 : 1;
          }
          return cmpRank(a.rank, b.rank) || a.cand.model.model_id.localeCompare(b.cand.model.model_id);
        });
        for (const item of ordered) {
          if (candidates.length < maxTotal) candidates.push(item.cand);
        }
      }
      if (candidates.length >= maxTotal) break;
    }
  } else {
    // Routage automatique individuel : priorité aux modèles gratuits, avec alternance
    // des connexions à chaque niveau tarifaire.
    const costTiers = [...new Set(queues.flatMap((q) => q.list.map((item) => item.rank[0] ?? 3)))]
      .sort((a, b) => a - b);
    for (const tier of costTiers) {
      const tierQueues = queues
        .map((q) => ({
          connId: q.connId,
          list: q.list.filter((item) => (item.rank[0] ?? 3) === tier),
        }))
        .filter((q) => q.list.length > 0);
      const lastConn = candidates[candidates.length - 1]?.connection.id ?? null;
      tierQueues.sort(
        (a, b) =>
          Number(a.connId === lastConn) - Number(b.connId === lastConn) ||
          cmpRank(a.list[0]?.rank ?? [], b.list[0]?.rank ?? []) ||
          a.connId.localeCompare(b.connId),
      );
      const rounds = Math.max(0, ...tierQueues.map((q) => q.list.length));
      for (let round = 0; round < rounds && candidates.length < maxTotal; round++) {
        for (const q of tierQueues) {
          const item = q.list[round];
          if (item && candidates.length < maxTotal) candidates.push(item.cand);
        }
        if (candidates.length >= maxTotal) break;
      }
      if (candidates.length >= maxTotal) break;
    }
  }
  return { candidates, rejected };
}

/** Résumé lisible des modèles écartés : les choix du membre un par un, le catalogue automatique regroupé par motif. */
export function summarizeRejections(rejected: Rejection[], maxLines = 8): string[] {
  const lines = rejected
    .filter((r) => r.origin !== "auto")
    .map((r) => `• ${r.label} — ${r.reason}`);
  const groups = new Map<string, number>();
  for (const r of rejected)
    if (r.origin === "auto") groups.set(r.reason, (groups.get(r.reason) ?? 0) + 1);
  for (const [reason, n] of [...groups.entries()].sort((a, b) => b[1] - a[1]))
    lines.push(`• ${n} modèle(s) de votre catalogue — ${reason}`);
  return lines.slice(0, maxLines);
}

/** Coût estimé en USD, uniquement quand le tarif provient de l'API du fournisseur. */
export function estimateCost(
  model: RouterModel,
  promptTokens: number,
  completionTokens: number,
): number | null {
  if (model.is_free === true) return 0;
  if (!model.pricing) return null;
  return (promptTokens * model.pricing.prompt + completionTokens * model.pricing.completion) / 1e6;
}

// ---------------------------------------------------------------- Bascule automatique

interface ProviderFailure {
  status: number;
  message: string;
}
/** Reconnaît une erreur de fournisseur (LlmError) sans dépendre du module d'appel. */
export function asProviderFailure(e: unknown): ProviderFailure | null {
  if (!(e instanceof Error) || e.name !== "LlmError") return null;
  const status = (e as { status?: unknown }).status;
  return typeof status === "number" ? { status, message: e.message } : null;
}

export interface Attempt {
  label: string;
  failure: Failure;
  detail: string;
}
export interface Skip {
  label: string;
  reason: string;
}
export interface SwitchRecord {
  from: string;
  to: string;
  reason: string;
  category: Failure["category"];
}

/** Plus aucun modèle autorisé ne peut répondre : la mission est conservée et peut être reprise. */
export class AllModelsFailedError extends Error {
  constructor(
    readonly attempts: Attempt[],
    readonly skipped: Skip[],
  ) {
    super("Tous les modèles autorisés ont échoué.");
    this.name = "AllModelsFailedError";
  }
}
/** La requête elle-même est refusée : on ne la renvoie pas à tout le catalogue. */
export class InvalidRequestError extends Error {
  constructor(readonly attempts: Attempt[]) {
    super("Requête refusée par le fournisseur.");
    this.name = "InvalidRequestError";
  }
}

export interface RoutingHooks {
  /** Contrôle des dépenses, refait avant chaque appel avec la dépense à jour. */
  gate?(c: Candidate): { allowed: boolean; reason?: string };
  onSwitch?(from: Candidate, to: Candidate, failure: Failure, detail: string): void | Promise<void>;
  sleep?(ms: number): Promise<void>;
  isAborted?(): boolean;
  maxAttemptsPerCall?: number;
  /** Journalise automatiquement le passage au lot suivant de six modèles. */
  onBatch?(batchNumber: number, attemptedModels: number): void | Promise<void>;
}

/**
 * Une session de routage par mission. Les messages, consignes et outils sont ceux de l'appelant :
 * ils sont transmis tels quels à chaque modèle essayé, donc le contexte est conservé à chaque bascule.
 */
export class RoutingSession {
  private readonly deadModels = new Set<string>();
  private readonly deadConns = new Set<string>();
  private minContext = 0;
  readonly switches: SwitchRecord[] = [];
  /** Connexions refusées par leur fournisseur (clé, crédit) pendant cette mission. */
  readonly connectionFailures = new Map<string, Failure>();

  constructor(
    private readonly candidates: Candidate[],
    private readonly hooks: RoutingHooks = {},
  ) {}

  private pick(skipped: Skip[], avoidConn: string | null): Candidate | undefined {
    for (const c of this.candidates) {
      if (this.deadModels.has(c.model.id) || this.deadConns.has(c.connection.id)) continue;
      if (avoidConn !== null && c.connection.id === avoidConn) continue;
      const ctx = c.model.context_length ?? 0;
      if (this.minContext > 0 && ctx > 0 && ctx <= this.minContext) continue;
      const gate = this.hooks.gate?.(c);
      if (gate && !gate.allowed) {
        const label = labelOf(c);
        if (!skipped.some((s) => s.label === label))
          skipped.push({ label, reason: gate.reason ?? "Dépense non autorisée." });
        continue;
      }
      return c;
    }
    return undefined;
  }

  async run<T>(attempt: (c: Candidate) => Promise<T>): Promise<{ value: T; candidate: Candidate }> {
    const max = this.hooks.maxAttemptsPerCall ?? Number.MAX_SAFE_INTEGER;
    const sleep = this.hooks.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const attempts: Attempt[] = [];
    const skipped: Skip[] = [];
    const retried = new Set<string>();
    let invalid: Candidate | null = null;
    let last: { cand: Candidate; failure: Failure; detail: string } | null = null;
    const attemptedModelIds = new Set<string>();

    for (let n = 0; n < max; n++) {
      if (this.hooks.isAborted?.()) throw new Error("Tâche arrêtée.");
      const cand = this.pick(skipped, invalid ? invalid.connection.id : null);
      if (!cand) break;
      if (!attemptedModelIds.has(cand.model.id)) {
        const attemptedBefore = attemptedModelIds.size;
        if (attemptedBefore > 0 && attemptedBefore % ROUTING_BATCH_SIZE === 0) {
          await this.hooks.onBatch?.(
            Math.floor(attemptedBefore / ROUTING_BATCH_SIZE) + 1,
            attemptedBefore,
          );
        }
        attemptedModelIds.add(cand.model.id);
      }
      if (last && last.cand !== cand) {
        this.switches.push({
          from: labelOf(last.cand),
          to: labelOf(cand),
          reason: last.failure.reason,
          category: last.failure.category,
        });
        await this.hooks.onSwitch?.(last.cand, cand, last.failure, last.detail);
      }
      try {
        return { value: await attempt(cand), candidate: cand };
      } catch (e) {
        const pf = asProviderFailure(e);
        if (!pf || this.hooks.isAborted?.()) throw e;
        const failure = classifyFailure(pf.status, pf.message);
        attempts.push({ label: labelOf(cand), failure, detail: pf.message });
        last = { cand, failure, detail: pf.message };
        if (failure.retrySame && !retried.has(cand.model.id)) {
          retried.add(cand.model.id);
          await sleep(800);
          continue;
        }
        this.deadModels.add(cand.model.id);
        if (failure.scope === "request") {
          // Un second fournisseur confirme que la requête est invalide : on s'arrête, sans parcourir tout le catalogue.
          if (invalid) throw new InvalidRequestError(attempts);
          invalid = cand;
          continue;
        }
        if (failure.scope === "connection") {
          this.deadConns.add(cand.connection.id);
          this.connectionFailures.set(cand.connection.id, failure);
        }
        if (failure.kind === "context_length")
          this.minContext = Math.max(this.minContext, cand.model.context_length ?? 0);
      }
    }
    if (invalid) throw new InvalidRequestError(attempts);
    throw new AllModelsFailedError(attempts, skipped);
  }
}
