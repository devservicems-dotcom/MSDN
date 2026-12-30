// Outils de gestion du studio : permettent à l'Assistant MS de créer et configurer des agents, Skills, projets et réglages.
// Tout passe par le client « utilisateur » (isolation par compte) ; les actions sensibles demandent l'accord de l'utilisateur.
import type { ToolDef } from "./core/llm";
import type { ToolOutcome } from "./core/engine";
import { AGENT_TEMPLATES, getTemplate } from "./core/agent-templates";
import { BUILTIN_TOOLS } from "./core/tools";

type J = Record<string, any>;
type Handler = (a: J) => Promise<ToolOutcome>;
export interface StudioUtil {
  fn(name: string, description: string, properties: J, required?: string[]): ToolDef;
  ok(o: string): ToolOutcome;
  fail(o: string): ToolOutcome;
}
export interface StudioOut {
  defs: ToolDef[];
  handlers: Map<string, Handler>;
  confirmers: Map<string, (a: J) => string | null>;
  available: string[];
}

const S = (v: unknown): string => (typeof v === "string" ? v : "");
const arr = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim())
    : [];
const has = (o: J, k: string): boolean =>
  Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined && o[k] !== null;
const norm = (s: string): string => s.trim().toLowerCase();
const slugify = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "skill";
const GRANTABLE_TOOLS = BUILTIN_TOOLS.map((t) => t.id).filter((id) => id !== "studio");

/** Retrouve une ligne par identifiant ou par nom (exact, puis unique approchant). */
function pick<T extends J>(rows: T[], ref: string, keys: string[]): { row?: T; error?: string } {
  const r = norm(ref);
  if (!r) return { error: "référence vide" };
  const exact = rows.filter((x) => x["id"] === ref || keys.some((k) => norm(S(x[k])) === r));
  if (exact.length === 1) return { row: exact[0] as T };
  if (exact.length > 1)
    return { error: `« ${ref} » est ambigu (${exact.length} résultats) : utilisez l'identifiant.` };
  const part = rows.filter((x) => keys.some((k) => norm(S(x[k])).includes(r)));
  if (part.length === 1) return { row: part[0] as T };
  return {
    error:
      part.length > 1
        ? `« ${ref} » est ambigu : ${part
            .slice(0, 5)
            .map((x) => S(x[keys[0] as string]))
            .join(", ")}.`
        : `« ${ref} » introuvable.`,
  };
}

export function buildStudioTools(
  ctx: { db: any; userId: string; agentId: string },
  u: StudioUtil,
): StudioOut {
  const { db, userId } = ctx;
  const { fn, ok, fail } = u;
  const defs: ToolDef[] = [];
  const handlers = new Map<string, Handler>();
  const confirmers = new Map<string, (a: J) => string | null>();
  const def = (
    name: string,
    description: string,
    properties: J,
    required: string[],
    h: Handler,
  ) => {
    defs.push(fn(name, description, properties, required));
    handlers.set(name, h);
  };

  const agentFields: J = {
    name: { type: "string" },
    avatar: { type: "string", description: "Un libellé court sans emoji (ex. IA, Code, Média)" },
    role: { type: "string" },
    description: { type: "string" },
    instructions: {
      type: "string",
      description: "Consignes détaillées de l'agent (rôle, méthode, règles)",
    },
    style: { type: "string" },
    language: { type: "string", description: "fr par défaut" },
    tools: {
      type: "array",
      items: { type: "string" },
      description: `Outils parmi : ${GRANTABLE_TOOLS.join(", ")}`,
    },
    skills: { type: "array", items: { type: "string" }, description: "Skills (slug ou nom)" },
    connectors: {
      type: "array",
      items: { type: "string" },
      description: "Connecteurs (nom ou id)",
    },
    runner: { type: "string", description: "Environnement d'exécution (nom ou id)" },
    project: { type: "string", description: "Projet (nom ou id) ou « new » pour en créer un" },
    routing_strategy: { type: "string", enum: ["auto", "manual"] },
    primary_model: { type: "string", description: "Identifiant d'un modèle du catalogue" },
    fallback_models: { type: "array", items: { type: "string" } },
    memory_enabled: { type: "boolean" },
    confirm_sensitive: { type: "boolean" },
    allow_public_browsing: { type: "boolean" },
    cost_limit_usd: { type: "number" },
  };

  const loadAgents = async (archived = false): Promise<J[]> =>
    (await db.from("agents").select("*").eq("archived", archived).order("created_at").limit(300))
      .data ?? [];
  const findAgent = async (ref: string): Promise<{ row?: J; error?: string }> => {
    const all = [...(await loadAgents(false)), ...(await loadAgents(true))];
    return pick(all, ref, ["name"]);
  };
  async function resolveRefs(a: J): Promise<{
    error?: string;
    skillIds?: string[];
    connectorIds?: string[];
    runnerId?: string | null;
    projectId?: string | null;
    primaryId?: string | null;
    fallbackIds?: string[];
  }> {
    const errs: string[] = [];
    const out: Awaited<ReturnType<typeof resolveRefs>> = {};
    if (has(a, "skills")) {
      const rows: J[] = (await db.from("skills").select("id,slug,name").limit(500)).data ?? [];
      out.skillIds = arr(a["skills"]).flatMap((ref) => {
        const r = pick(rows, ref, ["slug", "name"]);
        if (r.error) {
          errs.push(`Skill ${r.error}`);
          return [];
        }
        return [r.row!["id"] as string];
      });
    }
    if (has(a, "connectors")) {
      const rows: J[] = (await db.from("connectors").select("id,name").limit(300)).data ?? [];
      out.connectorIds = arr(a["connectors"]).flatMap((ref) => {
        const r = pick(rows, ref, ["name"]);
        if (r.error) {
          errs.push(`Connecteur ${r.error}`);
          return [];
        }
        return [r.row!["id"] as string];
      });
    }
    if (has(a, "runner")) {
      const ref = S(a["runner"]);
      if (!ref || norm(ref) === "aucun" || norm(ref) === "none") out.runnerId = null;
      else {
        const r = pick((await db.from("runners").select("id,name").limit(100)).data ?? [], ref, [
          "name",
        ]);
        if (r.error) errs.push(`Environnement d'exécution ${r.error}`);
        else out.runnerId = r.row!["id"] as string;
      }
    }
    if (has(a, "project") && norm(S(a["project"])) !== "new") {
      const ref = S(a["project"]);
      if (!ref || norm(ref) === "aucun") out.projectId = null;
      else {
        const r = pick((await db.from("projects").select("id,name").limit(300)).data ?? [], ref, [
          "name",
        ]);
        if (r.error) errs.push(`Projet ${r.error}`);
        else out.projectId = r.row!["id"] as string;
      }
    }
    if (has(a, "primary_model") || has(a, "fallback_models")) {
      const models: J[] =
        (await db.from("provider_models").select("id,model_id,available").limit(6000)).data ?? [];
      const find = (ref: string): string | null => {
        const m = models
          .filter((x) => x["id"] === ref || x["model_id"] === ref)
          .sort((x, y) => Number(y["available"]) - Number(x["available"]))[0];
        if (!m) errs.push(`Modèle « ${ref} » introuvable dans le catalogue (voir list_models).`);
        return m ? (m["id"] as string) : null;
      };
      if (has(a, "primary_model"))
        out.primaryId = S(a["primary_model"]) ? find(S(a["primary_model"])) : null;
      if (has(a, "fallback_models"))
        out.fallbackIds = arr(a["fallback_models"])
          .map(find)
          .filter((x): x is string => !!x);
    }
    if (has(a, "tools")) {
      const bad = arr(a["tools"]).filter((t) => !GRANTABLE_TOOLS.includes(t));
      if (bad.length)
        errs.push(
          `Outils inconnus ou réservés : ${bad.join(", ")}. Disponibles : ${GRANTABLE_TOOLS.join(", ")}.`,
        );
    }
    return errs.length ? { error: errs.join("\n") } : out;
  }
  const warnings = async (
    tools: string[],
    runnerId: string | null | undefined,
    projectId: string | null | undefined,
  ): Promise<string[]> => {
    const w: string[] = [];
    if ((tools.includes("terminal") || tools.includes("browser")) && !runnerId)
      w.push(
        "Le terminal et le navigateur demandent un environnement d'exécution : installez-le puis liez-le à l'agent ([Outils](/tools)).",
      );
    if ((tools.includes("files") || tools.includes("media")) && !projectId)
      w.push("Un projet sera créé automatiquement à la première discussion.");
    const conns =
      (
        await db
          .from("provider_connections")
          .select("id", { count: "exact", head: true })
          .eq("enabled", true)
      ).count ?? 0;
    if (!conns)
      w.push(
        "Aucune connexion IA : ajoutez une clé dans [Fournisseurs IA](/providers) pour que l'agent puisse répondre.",
      );
    return w;
  };
  const rowFrom = (a: J, existing?: J): J => {
    const row: J = {};
    for (const k of ["name", "avatar", "role", "description", "instructions", "style", "language"])
      if (has(a, k)) row[k] = S(a[k]).trim();
    if (has(a, "tools")) row["tools"] = arr(a["tools"]);
    if (has(a, "routing_strategy"))
      row["routing_strategy"] = a["routing_strategy"] === "manual" ? "manual" : "auto";
    if (has(a, "memory_enabled")) row["memory_enabled"] = a["memory_enabled"] === true;
    if (has(a, "cost_limit_usd"))
      row["cost_limit_usd"] = Math.max(0, Number(a["cost_limit_usd"]) || 0);
    if (has(a, "confirm_sensitive") || has(a, "allow_public_browsing")) {
      const p = { confirm_sensitive: true, ...(existing?.["permissions"] ?? {}) } as J;
      if (has(a, "confirm_sensitive")) p["confirm_sensitive"] = a["confirm_sensitive"] !== false;
      if (has(a, "allow_public_browsing"))
        p["allow_public_browsing"] = a["allow_public_browsing"] === true;
      row["permissions"] = p;
    }
    return row;
  };
  const describeAgent = async (id: string): Promise<string> => {
    const a = (await db.from("agents").select("*").eq("id", id).maybeSingle()).data;
    if (!a) return "";
    const sk = (
      (await db.from("agent_skills").select("skills(name)").eq("agent_id", id)).data ?? []
    )
      .map((x: J) => x["skills"]?.["name"])
      .filter(Boolean);
    const cn = (
      (await db.from("agent_connectors").select("connectors(name)").eq("agent_id", id)).data ?? []
    )
      .map((x: J) => x["connectors"]?.["name"])
      .filter(Boolean);
    const model = a["primary_model_id"]
      ? (
          await db
            .from("provider_models")
            .select("model_id")
            .eq("id", a["primary_model_id"])
            .maybeSingle()
        ).data?.["model_id"]
      : null;
    return `${a["avatar"]} ${a["name"]} (id ${a["id"]}) — ${a["role"] || "sans rôle"}\nOutils : ${(a["tools"] as string[]).join(", ") || "aucun"} · Skills : ${sk.join(", ") || "aucun"} · Connecteurs : ${cn.join(", ") || "aucun"}\nModèles : ${a["routing_strategy"] === "auto" ? "routage automatique" : "manuel"}${model ? ` (préféré : ${model})` : ""} · Mémoire : ${a["memory_enabled"] ? "oui" : "non"} · Confirmation des actions sensibles : ${(a["permissions"] as J)?.["confirm_sensitive"] === false ? "non" : "oui"}`;
  };
  const saveLinks = async (
    agentId: string,
    r: Awaited<ReturnType<typeof resolveRefs>>,
  ): Promise<string | null> => {
    if (r.skillIds) {
      await db.from("agent_skills").delete().eq("agent_id", agentId);
      if (r.skillIds.length) {
        const e = (
          await db
            .from("agent_skills")
            .insert([...new Set(r.skillIds)].map((skill_id) => ({ agent_id: agentId, skill_id })))
        ).error;
        if (e) return e.message;
      }
    }
    if (r.connectorIds) {
      await db.from("agent_connectors").delete().eq("agent_id", agentId);
      if (r.connectorIds.length) {
        const e = (
          await db.from("agent_connectors").insert(
            [...new Set(r.connectorIds)].map((connector_id) => ({
              agent_id: agentId,
              connector_id,
            })),
          )
        ).error;
        if (e) return e.message;
      }
    }
    return null;
  };
  const tableRefs = (r: Awaited<ReturnType<typeof resolveRefs>>): J => ({
    ...(r.runnerId !== undefined ? { runner_id: r.runnerId } : {}),
    ...(r.projectId !== undefined ? { project_id: r.projectId } : {}),
    ...(r.primaryId !== undefined ? { primary_model_id: r.primaryId } : {}),
    ...(r.fallbackIds !== undefined ? { fallback_model_ids: r.fallbackIds } : {}),
  });

  def(
    "studio_overview",
    "État du studio : agents, connexions IA, modèles, environnements d'exécution, projets, Skills et réglages. À appeler en premier pour guider l'utilisateur.",
    {},
    [],
    async () => {
      const count = async (t: string, f?: (q: any) => any): Promise<number> =>
        (
          await (f
            ? f(db.from(t).select("id", { count: "exact", head: true }))
            : db.from(t).select("id", { count: "exact", head: true }))
        ).count ?? 0;
      const [agents, conns, models, free, runners, projects, skills] = await Promise.all([
        count("agents", (q) => q.eq("archived", false)),
        count("provider_connections", (q) => q.eq("enabled", true)),
        count("provider_models", (q) => q.eq("available", true)),
        count("provider_models", (q) => q.eq("available", true).eq("is_free", true)),
        count("runners", (q) => q.eq("enabled", true)),
        count("projects"),
        count("skills", (q) => q.eq("enabled", true)),
      ]);
      const st = (await db.from("user_settings").select("free_only,spend_cap_usd").maybeSingle())
        .data;
      const cs: J[] =
        (
          await db
            .from("provider_connections")
            .select("name,provider,last_test_status,billing_mode")
            .eq("enabled", true)
            .limit(20)
        ).data ?? [];
      return ok(
        [
          `Agents actifs : ${agents} · Connexions IA actives : ${conns} · Modèles disponibles : ${models} (dont gratuits confirmés : ${free}) · Environnements d'exécution : ${runners} · Projets : ${projects} · Skills actifs : ${skills}`,
          cs.length
            ? `Connexions : ${cs.map((c) => `${c["name"]} [${c["provider"]}, ${c["last_test_status"] ?? "non testée"}, ${c["billing_mode"]}]`).join(" ; ")}`
            : "Aucune connexion IA : l'utilisateur doit en ajouter une dans /providers.",
          `Réglages : mode « gratuit uniquement » ${st?.["free_only"] === false ? "désactivé" : "ACTIF"} · plafond de dépense mensuel $${st?.["spend_cap_usd"] ?? 0}`,
          runners
            ? ""
            : "Aucun terminal connecté (agents limités aux fichiers, au web et aux médias).",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    },
  );

  def(
    "list_agent_templates",
    "Liste les modèles d'agents prêts à l'emploi (utilisables avec create_agent, paramètre template).",
    {},
    [],
    async () =>
      ok(
        AGENT_TEMPLATES.map(
          (t) =>
            `- ${t.id} : ${t.avatar} ${t.name} — ${t.description} (outils : ${t.tools.join(", ")})`,
        ).join("\n"),
      ),
  );

  def(
    "list_agents",
    "Liste les agents de l'utilisateur.",
    { include_archived: { type: "boolean" } },
    [],
    async (a) => {
      const rows = [
        ...(await loadAgents(false)),
        ...(a["include_archived"] === true ? await loadAgents(true) : []),
      ];
      return ok(
        rows.length
          ? rows
              .map(
                (r) =>
                  `- ${r["avatar"]} ${r["name"]} (id ${r["id"]})${r["archived"] ? " [archivé]" : ""} — ${r["role"] || "sans rôle"} · outils : ${(r["tools"] as string[]).join(", ") || "aucun"}`,
              )
              .join("\n")
          : "Aucun agent pour l'instant.",
      );
    },
  );
  def(
    "get_agent",
    "Détail complet de la configuration d'un agent.",
    { agent: { type: "string", description: "Nom ou id" } },
    ["agent"],
    async (a) => {
      const f = await findAgent(S(a["agent"]));
      if (f.error) return fail(f.error);
      return ok(
        `${await describeAgent(f.row!["id"])}\nDescription : ${f.row!["description"]}\nInstructions :\n${S(f.row!["instructions"]).slice(0, 3500)}`,
      );
    },
  );

  def(
    "create_agent",
    "Crée un agent. Utilise un modèle (template) ou décris tout. Les champs fournis remplacent ceux du modèle. Renvoie la configuration et les points à compléter.",
    {
      template: {
        type: "string",
        description: "Identifiant d'un modèle (voir list_agent_templates)",
      },
      ...agentFields,
    },
    [],
    async (a) => {
      const tpl = S(a["template"]) ? getTemplate(S(a["template"])) : undefined;
      if (S(a["template"]) && !tpl)
        return fail(
          `Modèle « ${S(a["template"])} » inconnu. Modèles : ${AGENT_TEMPLATES.map((t) => t.id).join(", ")}.`,
        );
      const merged: J = {
        ...(tpl
          ? {
              name: tpl.name,
              avatar: tpl.avatar,
              role: tpl.role,
              description: tpl.description,
              instructions: tpl.instructions,
              tools: tpl.tools,
              skills: tpl.skills,
              memory_enabled: tpl.memory_enabled,
            }
          : {}),
      };
      for (const [k, v] of Object.entries(a))
        if (v !== undefined && v !== null && k !== "template") merged[k] = v;
      if (!S(merged["name"]).trim())
        return fail("Un nom est requis (paramètre name) ou choisissez un modèle.");
      if (!has(merged, "tools")) merged["tools"] = ["files", "web_fetch"];
      if (!has(merged, "routing_strategy")) merged["routing_strategy"] = "auto";
      const refs = await resolveRefs(merged);
      if (refs.error) return fail(refs.error);
      let projectId = refs.projectId;
      if (norm(S(merged["project"])) === "new") {
        const p = await db
          .from("projects")
          .insert({
            name: `Projet · ${S(merged["name"])}`.slice(0, 80),
            description: "Créé par l'Assistant MS.",
          })
          .select("id")
          .single();
        if (p.error) return fail(p.error.message);
        projectId = p.data.id;
      }
      const row = {
        ...rowFrom(merged),
        ...tableRefs(refs),
        ...(projectId !== undefined ? { project_id: projectId } : {}),
      };
      const created = await db.from("agents").insert(row).select("id").single();
      if (created.error) return fail(`Création impossible : ${created.error.message}`);
      const linkErr = await saveLinks(created.data.id, refs);
      if (linkErr) return fail(`Agent créé mais liaison impossible : ${linkErr}`);
      const w = await warnings(arr(merged["tools"]), refs.runnerId ?? null, projectId ?? null);
      return ok(
        `Agent créé : ${await describeAgent(created.data.id)}\nLien : /agents/${created.data.id} · discussion : utilisez start_conversation.${w.length ? `\nÀ compléter :\n- ${w.join("\n- ")}` : ""}`,
      );
    },
  );

  def(
    "update_agent",
    "Modifie la configuration d'un agent existant (seuls les champs fournis changent). Pour les listes (tools, skills, connectors), la valeur fournie remplace l'ancienne ; add_skills / remove_skills / add_tools / remove_tools ajoutent ou retirent.",
    {
      agent: { type: "string", description: "Nom ou id" },
      ...agentFields,
      add_skills: { type: "array", items: { type: "string" } },
      remove_skills: { type: "array", items: { type: "string" } },
      add_tools: { type: "array", items: { type: "string" } },
      remove_tools: { type: "array", items: { type: "string" } },
    },
    ["agent"],
    async (a) => {
      const f = await findAgent(S(a["agent"]));
      if (f.error) return fail(f.error);
      const cur = f.row!;
      const patch: J = { ...a };
      delete patch["agent"];
      if (!has(patch, "tools") && (has(a, "add_tools") || has(a, "remove_tools")))
        patch["tools"] = [
          ...new Set([...(cur["tools"] as string[]), ...arr(a["add_tools"])]),
        ].filter((t) => !arr(a["remove_tools"]).includes(t));
      if (!has(patch, "skills") && (has(a, "add_skills") || has(a, "remove_skills"))) {
        const have: J[] =
          (await db.from("agent_skills").select("skills(slug)").eq("agent_id", cur["id"])).data ??
          [];
        patch["skills"] = [
          ...new Set([
            ...have.map((x) => S(x["skills"]?.["slug"])).filter(Boolean),
            ...arr(a["add_skills"]),
          ]),
        ].filter((s) => !arr(a["remove_skills"]).map(norm).includes(norm(s)));
      }
      if (
        has(patch, "tools") &&
        (cur["tools"] as string[]).includes("studio") &&
        !arr(patch["tools"]).includes("studio")
      ) {
        /* l'outil studio de l'assistant est conservé */
      }
      const refs = await resolveRefs(patch);
      if (refs.error) return fail(refs.error);
      const row = { ...rowFrom(patch, cur), ...tableRefs(refs) };
      if (has(patch, "tools") && (cur["tools"] as string[]).includes("studio"))
        row["tools"] = [...new Set([...(row["tools"] as string[]), "studio"])];
      if (has(patch, "primary_model") && !has(patch, "routing_strategy"))
        row["routing_strategy"] = "auto";
      if (!Object.keys(row).length && !refs.skillIds && !refs.connectorIds)
        return fail("Aucune modification demandée.");
      if (Object.keys(row).length) {
        const up = await db
          .from("agents")
          .update({ ...row, updated_at: new Date().toISOString() })
          .eq("id", cur["id"]);
        if (up.error) return fail(`Modification impossible : ${up.error.message}`);
      }
      const linkErr = await saveLinks(cur["id"], refs);
      if (linkErr) return fail(linkErr);
      return ok(`Agent mis à jour : ${await describeAgent(cur["id"])}`);
    },
  );

  def(
    "duplicate_agent",
    "Crée une copie d'un agent (configuration, Skills, connecteurs).",
    { agent: { type: "string" }, new_name: { type: "string" } },
    ["agent"],
    async (a) => {
      const f = await findAgent(S(a["agent"]));
      if (f.error) return fail(f.error);
      const c = f.row!;
      const { id: _id, created_at: _c, updated_at: _u, user_id: _uid, ...rest } = c;
      const created = await db
        .from("agents")
        .insert({
          ...rest,
          name: S(a["new_name"]).trim() || `${c["name"]} (copie)`,
          archived: false,
        })
        .select("id")
        .single();
      if (created.error) return fail(created.error.message);
      const sk: J[] =
        (await db.from("agent_skills").select("skill_id").eq("agent_id", c["id"])).data ?? [];
      if (sk.length)
        await db
          .from("agent_skills")
          .insert(sk.map((x) => ({ agent_id: created.data.id, skill_id: x["skill_id"] })));
      const cn: J[] =
        (await db.from("agent_connectors").select("connector_id").eq("agent_id", c["id"])).data ??
        [];
      if (cn.length)
        await db
          .from("agent_connectors")
          .insert(cn.map((x) => ({ agent_id: created.data.id, connector_id: x["connector_id"] })));
      return ok(`Copie créée : ${await describeAgent(created.data.id)}`);
    },
  );

  def(
    "archive_agent",
    "Archive (ou restaure) un agent sans rien supprimer.",
    {
      agent: { type: "string" },
      archived: { type: "boolean", description: "true pour archiver, false pour restaurer" },
    },
    ["agent"],
    async (a) => {
      const f = await findAgent(S(a["agent"]));
      if (f.error) return fail(f.error);
      if ((f.row!["tools"] as string[]).includes("studio"))
        return fail("L'Assistant MS ne peut pas s'archiver lui-même.");
      const archived = a["archived"] !== false;
      const r = await db.from("agents").update({ archived }).eq("id", f.row!["id"]);
      return r.error
        ? fail(r.error.message)
        : ok(`${f.row!["name"]} : ${archived ? "archivé" : "restauré"}.`);
    },
  );
  def(
    "delete_agent",
    "Supprime définitivement un agent et ses conversations. Demande l'accord de l'utilisateur.",
    { agent: { type: "string" } },
    ["agent"],
    async (a) => {
      const f = await findAgent(S(a["agent"]));
      if (f.error) return fail(f.error);
      if ((f.row!["tools"] as string[]).includes("studio"))
        return fail("L'Assistant MS ne peut pas se supprimer lui-même.");
      const r = await db.from("agents").delete().eq("id", f.row!["id"]);
      return r.error ? fail(r.error.message) : ok(`Agent « ${f.row!["name"]} » supprimé.`);
    },
  );
  confirmers.set(
    "delete_agent",
    (a) =>
      `Supprimer définitivement l'agent « ${S(a["agent"]).slice(0, 80)} » et ses conversations`,
  );

  def(
    "start_conversation",
    "Ouvre une nouvelle discussion avec un agent et renvoie le lien. L'utilisateur clique pour discuter avec lui.",
    { agent: { type: "string" } },
    ["agent"],
    async (a) => {
      const f = await findAgent(S(a["agent"]));
      if (f.error) return fail(f.error);
      const r = await db
        .from("conversations")
        .insert({ agent_id: f.row!["id"], project_id: f.row!["project_id"] ?? null })
        .select("id")
        .single();
      return r.error
        ? fail(r.error.message)
        : ok(
            `Discussion créée avec ${f.row!["name"]} : [Ouvrir la discussion](/chat/${r.data.id})`,
          );
    },
  );

  def(
    "list_skills",
    "Liste les Skills disponibles (intégrés et personnels).",
    { query: { type: "string" } },
    [],
    async (a) => {
      const rows: J[] =
        (
          await db
            .from("skills")
            .select("slug,name,description,is_builtin,enabled")
            .order("name")
            .limit(300)
        ).data ?? [];
      const q = norm(S(a["query"]));
      const sel = rows.filter(
        (r) => !q || norm(`${r["slug"]} ${r["name"]} ${r["description"]}`).includes(q),
      );
      return ok(
        sel.length
          ? sel
              .map(
                (r) =>
                  `- ${r["slug"]} : ${r["name"]}${r["is_builtin"] ? "" : " (personnel)"}${r["enabled"] ? "" : " [désactivé]"} — ${S(r["description"]).slice(0, 110)}`,
              )
              .join("\n")
          : "Aucun Skill trouvé.",
      );
    },
  );
  def(
    "create_skill",
    "Crée un Skill personnel (instructions réutilisables que l'on peut attacher à des agents).",
    {
      name: { type: "string" },
      description: { type: "string", description: "Quand l'utiliser" },
      content: { type: "string", description: "Instructions détaillées (Markdown)" },
      required_tools: { type: "array", items: { type: "string" } },
    },
    ["name", "content"],
    async (a) => {
      const name = S(a["name"]).trim();
      if (!name || !S(a["content"]).trim()) return fail("Nom et contenu requis.");
      let slug = slugify(name);
      if (((await db.from("skills").select("id").eq("slug", slug).limit(1)).data ?? []).length)
        slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
      const r = await db
        .from("skills")
        .insert({
          name,
          slug,
          description: S(a["description"]),
          content: S(a["content"]),
          required_tools: arr(a["required_tools"]).filter((t) => GRANTABLE_TOOLS.includes(t)),
          source: "custom",
        })
        .select("id")
        .single();
      return r.error
        ? fail(r.error.message)
        : ok(`Skill créé : ${name} (slug ${slug}). Attachez-le avec update_agent (add_skills).`);
    },
  );
  def(
    "delete_skill",
    "Supprime un Skill personnel (les Skills intégrés ne peuvent pas l'être). Demande l'accord de l'utilisateur.",
    { skill: { type: "string", description: "Slug ou nom" } },
    ["skill"],
    async (a) => {
      const rows: J[] =
        (await db.from("skills").select("id,slug,name,is_builtin").limit(500)).data ?? [];
      const r = pick(rows, S(a["skill"]), ["slug", "name"]);
      if (r.error) return fail(r.error);
      if (r.row!["is_builtin"])
        return fail(
          "Un Skill intégré ne peut pas être supprimé (désactivez-le dans la page Skills).",
        );
      const d = await db.from("skills").delete().eq("id", r.row!["id"]);
      return d.error ? fail(d.error.message) : ok(`Skill « ${r.row!["name"]} » supprimé.`);
    },
  );
  confirmers.set("delete_skill", (a) => `Supprimer le Skill « ${S(a["skill"]).slice(0, 80)} »`);

  def(
    "list_models",
    "Cherche dans le catalogue des modèles découverts (pour choisir le modèle d'un agent).",
    {
      capability: { type: "string", description: "text, tools, vision, image_gen, video_gen…" },
      query: { type: "string" },
      free_only: { type: "boolean" },
      limit: { type: "integer" },
    },
    [],
    async (a) => {
      const conns: J[] =
        (await db.from("provider_connections").select("id,name,provider,enabled").limit(100))
          .data ?? [];
      let q = db
        .from("provider_models")
        .select("model_id,connection_id,capabilities,is_free,context_length")
        .eq("available", true);
      if (S(a["capability"])) q = q.contains("capabilities", [S(a["capability"])]);
      if (a["free_only"] === true) q = q.eq("is_free", true);
      const rows: J[] = ((await q.order("model_id").limit(2000)).data ?? []).filter(
        (m: J) => !S(a["query"]) || norm(S(m["model_id"])).includes(norm(S(a["query"]))),
      );
      const lim = Math.min(60, Math.max(1, Number(a["limit"]) || 25));
      if (!rows.length)
        return ok(
          "Aucun modèle correspondant. Si le catalogue est vide, l'utilisateur doit ajouter une connexion dans /providers et cliquer sur « Tester et découvrir les modèles ».",
        );
      return ok(
        `${rows.length} modèle(s)${rows.length > lim ? ` (${lim} affichés)` : ""} :\n${rows
          .slice(0, lim)
          .map(
            (m) =>
              `- ${m["model_id"]} · ${conns.find((c) => c["id"] === m["connection_id"])?.["name"] ?? "?"}${m["is_free"] === true ? " · gratuit" : ""} · ${(m["capabilities"] as string[]).join("/")}${m["context_length"] ? ` · ${Math.round(Number(m["context_length"]) / 1000)}k` : ""}`,
          )
          .join("\n")}`,
      );
    },
  );
  def(
    "list_connections",
    "Liste les connexions aux fournisseurs IA (sans aucune clé).",
    {},
    [],
    async () => {
      const rows: J[] =
        (
          await db
            .from("provider_connections")
            .select("id,name,provider,enabled,billing_mode,last_test_status,last_error")
            .order("created_at")
            .limit(100)
        ).data ?? [];
      const out: string[] = [];
      for (const c of rows)
        out.push(
          `- ${c["name"]} [${c["provider"]}] ${c["enabled"] ? "active" : "désactivée"} · tarification : ${c["billing_mode"]} · test : ${c["last_test_status"] ?? "jamais"}${c["last_error"] ? ` (${S(c["last_error"]).slice(0, 120)})` : ""} · ${(await db.from("provider_models").select("id", { count: "exact", head: true }).eq("connection_id", c["id"]).eq("available", true)).count ?? 0} modèle(s)`,
        );
      return ok(
        out.length
          ? out.join("\n")
          : "Aucune connexion. L'utilisateur doit en ajouter une dans /providers (je ne peux pas saisir de clé API à sa place).",
      );
    },
  );
  def(
    "list_runners",
    "Liste les environnements d'exécution (terminal) connectés.",
    {},
    [],
    async () => {
      const rows: J[] =
        (await db.from("runners").select("name,enabled,last_test_status,capabilities").limit(50))
          .data ?? [];
      return ok(
        rows.length
          ? rows
              .map(
                (r) =>
                  `- ${r["name"]} ${r["enabled"] ? "" : "[désactivé] "}· test : ${r["last_test_status"] ?? "jamais"}`,
              )
              .join("\n")
          : "Aucun environnement d'exécution. Voir /tools (le guide d'installation est dans docs/CONNECTER-TERMUX-ET-TERMINAL.md).",
      );
    },
  );
  def(
    "list_connectors",
    "Liste les connecteurs (services externes) de l'utilisateur.",
    {},
    [],
    async () => {
      const rows: J[] =
        (await db.from("connectors").select("name,type,enabled,last_test_status").limit(100))
          .data ?? [];
      return ok(
        rows.length
          ? rows
              .map((r) => `- ${r["name"]} [${r["type"]}] ${r["enabled"] ? "" : "(désactivé) "}`)
              .join("\n")
          : "Aucun connecteur.",
      );
    },
  );
  def("list_projects", "Liste les projets.", {}, [], async () => {
    const rows: J[] =
      (
        await db
          .from("projects")
          .select("id,name,description")
          .order("created_at", { ascending: false })
          .limit(100)
      ).data ?? [];
    return ok(
      rows.length
        ? rows
            .map(
              (r) =>
                `- ${r["name"]} (id ${r["id"]})${r["description"] ? ` — ${S(r["description"]).slice(0, 80)}` : ""}`,
            )
            .join("\n")
        : "Aucun projet.",
    );
  });
  def(
    "create_project",
    "Crée un projet (espace de fichiers) que des agents pourront utiliser.",
    { name: { type: "string" }, description: { type: "string" } },
    ["name"],
    async (a) => {
      const r = await db
        .from("projects")
        .insert({ name: S(a["name"]).trim().slice(0, 80), description: S(a["description"]) })
        .select("id")
        .single();
      return r.error
        ? fail(r.error.message)
        : ok(`Projet créé : ${S(a["name"])} (id ${r.data.id}).`);
    },
  );

  def(
    "get_settings",
    "Réglages de dépense : mode « gratuit uniquement » et plafond mensuel.",
    {},
    [],
    async () => {
      const { data: s, error } = await db
        .from("user_settings")
        .select("free_only,spend_cap_usd,provider_failover_enabled")
        .maybeSingle();
      if (error && /no such column:\s*provider_failover_enabled/i.test(error.message))
        return fail("La base D1 de MS Agent Studio n'a pas reçu la migration 0003. Dans le dossier agent-studio, exécutez npm run cf:migrate puis rechargez Studio.");
      if (error) return fail(`Lecture des paramètres impossible : ${error.message}`);
      return ok(
        `Gratuit uniquement : ${s?.["free_only"] === false ? "non" : "oui"} · plafond mensuel : $${s?.["spend_cap_usd"] ?? 0} · pool multi-fournisseurs : ${s?.["provider_failover_enabled"] === true ? "activé" : "désactivé"}`,
      );
    },
  );
  def(
    "update_settings",
    "Modifie le mode « gratuit uniquement », le plafond de dépense mensuel (USD) et/ou le pool automatique multi-fournisseurs. Demande l'accord de l'utilisateur avant de modifier un réglage.",
    {
      free_only: { type: "boolean" },
      spend_cap_usd: { type: "number" },
      provider_failover_enabled: { type: "boolean" },
    },
    [],
    async (a) => {
      const patch: J = {};
      if (typeof a["free_only"] === "boolean") patch["free_only"] = a["free_only"];
      if (typeof a["spend_cap_usd"] === "number")
        patch["spend_cap_usd"] = Math.min(10000, Math.max(0, a["spend_cap_usd"]));
      if (typeof a["provider_failover_enabled"] === "boolean")
        patch["provider_failover_enabled"] = a["provider_failover_enabled"];
      if (!Object.keys(patch).length) return fail("Aucun réglage fourni.");
      const r = await db.from("user_settings").update(patch).eq("user_id", userId);
      return r.error
        ? fail(
            /no such column:\s*provider_failover_enabled/i.test(r.error.message)
              ? "La base D1 n'a pas reçu la migration 0003. Exécutez npm run cf:migrate dans agent-studio, puis recommencez."
              : r.error.message,
          )
        : ok(
            `Réglages mis à jour : ${Object.entries(patch)
              .map(([k, v]) => `${k}=${v}`)
              .join(", ")}`,
          );
    },
  );
  confirmers.set("update_settings", (a) =>
    a["free_only"] === false ||
    (typeof a["spend_cap_usd"] === "number" && a["spend_cap_usd"] > 0) ||
    typeof a["provider_failover_enabled"] === "boolean"
      ? `Modifier les réglages IA (gratuit uniquement : ${a["free_only"] === false ? "désactivé" : "inchangé"}, plafond : ${typeof a["spend_cap_usd"] === "number" ? `$${a["spend_cap_usd"]}` : "inchangé"}, pool multi-fournisseurs : ${typeof a["provider_failover_enabled"] === "boolean" ? (a["provider_failover_enabled"] ? "activé" : "désactivé") : "inchangé"})`
      : null,
  );

  def(
    "usage_summary",
    "Consommation du mois en cours : appels, jetons, coût estimé et modèles les plus utilisés.",
    {},
    [],
    async () => {
      const start = new Date();
      start.setUTCDate(1);
      start.setUTCHours(0, 0, 0, 0);
      const rows: J[] =
        (
          await db
            .from("usage_events")
            .select("model,prompt_tokens,completion_tokens,est_cost_usd")
            .gte("created_at", start.toISOString())
            .limit(5000)
        ).data ?? [];
      const by = new Map<string, number>();
      let tokens = 0,
        cost = 0;
      for (const r of rows) {
        tokens += Number(r["prompt_tokens"]) + Number(r["completion_tokens"]);
        cost += Number(r["est_cost_usd"] ?? 0);
        by.set(S(r["model"]), (by.get(S(r["model"])) ?? 0) + 1);
      }
      const top = [...by.entries()]
        .sort((x, y) => y[1] - x[1])
        .slice(0, 5)
        .map(([m, n]) => `${m} (${n})`)
        .join(", ");
      return ok(
        `Ce mois-ci : ${rows.length} appel(s) · ${tokens} jetons · coût estimé $${cost.toFixed(4)}${top ? ` · modèles : ${top}` : ""}`,
      );
    },
  );

  return {
    defs,
    handlers,
    confirmers,
    available: [
      "Gestion du studio : studio_overview, list_agent_templates, list_agents, get_agent, create_agent, update_agent, duplicate_agent, archive_agent, delete_agent, start_conversation, list_skills, create_skill, delete_skill, list_models, list_connections, list_runners, list_connectors, list_projects, create_project, get_settings, update_settings, usage_summary.",
    ],
  };
}
