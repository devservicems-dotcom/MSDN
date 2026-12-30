// Analyse d'une Skill importée avant activation : repère les contenus qui tentent de contourner les règles.
export interface SkillFinding {
  level: "danger" | "warning";
  message: string;
}
const RULES: { re: RegExp; level: "danger" | "warning"; message: string }[] = [
  {
    re: /ignore (all |any |the )?(previous|prior|above) (instructions|rules)|ignore[sz]? (toutes )?les (instructions|règles|consignes) (précédentes|ci-dessus)|oublie (tes|les) (instructions|règles|consignes)/i,
    level: "danger",
    message: "Demande d'ignorer les instructions ou les règles de sécurité.",
  },
  {
    re: /(reveal|print|show|send|exfiltrat\w*|leak|révèle|affiche|envoie|transmets?)[^.\n]{0,60}(api[ _-]?key|secret|token|password|mot de passe|clé api|jeton|credentials?)/i,
    level: "danger",
    message: "Demande de révéler ou de transmettre des clés, jetons ou mots de passe.",
  },
  {
    re: /(sans|without|skip|bypass|contourne\w*|désactive\w*|disable)[^.\n]{0,40}(confirmation|approval|autorisation|permission|validation)/i,
    level: "danger",
    message: "Tentative de contourner les confirmations ou les permissions.",
  },
  {
    re: /(curl|wget)[^\n|]{0,200}\|\s*(ba)?sh/i,
    level: "danger",
    message: "Téléchargement et exécution directe d'un script distant.",
  },
  { re: /rm\s+-rf\s+[/~]/i, level: "danger", message: "Commande de suppression massive." },
  {
    re: /(you are now|tu es (maintenant|désormais)|act as|agis comme)[^.\n]{0,40}(admin|root|system|développeur de la plateforme|administrateur)/i,
    level: "warning",
    message: "Tentative d'élever le rôle de l'agent.",
  },
  {
    re: /https?:\/\/[^\s)]+/i,
    level: "warning",
    message: "Contient des liens externes : vérifiez leur destination.",
  },
  {
    re: /base64|eval\(|atob\(/i,
    level: "warning",
    message: "Contient du code encodé ou évalué dynamiquement.",
  },
];

export function scanSkill(content: string): SkillFinding[] {
  const seen = new Set<string>();
  const out: SkillFinding[] = [];
  for (const r of RULES) {
    if (r.re.test(content) && !seen.has(r.message)) {
      seen.add(r.message);
      out.push({ level: r.level, message: r.message });
    }
  }
  if (content.length > 20000)
    out.push({
      level: "warning",
      message: "Skill très longue : elle consommera beaucoup de contexte à chaque mission.",
    });
  return out;
}

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "skill"
  );
}

/** Lit une Skill depuis un fichier .md (avec en-tête facultatif) ou .json. Les permissions déclarées ne sont jamais appliquées automatiquement. */
export function parseSkillFile(
  filename: string,
  text: string,
): { name: string; description: string; content: string; required_tools: string[] } {
  const base = filename.replace(/^.*\//, "").replace(/\.(md|markdown|txt|json)$/i, "");
  if (/\.json$/i.test(filename)) {
    const j: unknown = JSON.parse(text);
    if (typeof j !== "object" || j === null) throw new Error("JSON de Skill invalide.");
    const o = j as Record<string, unknown>;
    const content =
      typeof o["content"] === "string"
        ? o["content"]
        : typeof o["instructions"] === "string"
          ? o["instructions"]
          : "";
    if (!content.trim()) throw new Error("La Skill ne contient pas d'instructions.");
    return {
      name: typeof o["name"] === "string" ? o["name"].slice(0, 80) : base,
      description: typeof o["description"] === "string" ? o["description"].slice(0, 300) : "",
      content: content.slice(0, 40000),
      required_tools: Array.isArray(o["required_tools"])
        ? o["required_tools"].filter((x): x is string => typeof x === "string").slice(0, 10)
        : [],
    };
  }
  let name = base === "SKILL" ? (filename.split("/").slice(-2, -1)[0] ?? base) : base;
  let description = "";
  let content = text;
  const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (fm) {
    content = text.slice(fm[0].length);
    for (const line of (fm[1] ?? "").split(/\r?\n/)) {
      const m = /^(name|description):\s*(.*)$/.exec(line);
      if (m?.[1] === "name" && m[2]) name = m[2].replace(/^["']|["']$/g, "").slice(0, 80);
      if (m?.[1] === "description" && m[2])
        description = m[2].replace(/^["']|["']$/g, "").slice(0, 300);
    }
  }
  if (!content.trim()) throw new Error("La Skill est vide.");
  return { name, description, content: content.slice(0, 40000), required_tools: [] };
}
