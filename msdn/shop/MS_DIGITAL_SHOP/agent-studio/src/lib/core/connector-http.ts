// Construction sûre d'une requête HTTP à partir d'une action de connecteur décrite par l'utilisateur.
export interface ConnectorDef {
  base_url: string;
  auth_type: string;
  auth_config: Record<string, unknown>;
  allowed_domains: string[];
}
export interface ActionDef {
  name: string;
  method: string;
  path: string;
  params_schema: Record<string, unknown>;
}
export class ActionError extends Error {}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const ALLOWED_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/** Validation minimale d'arguments contre le schéma déclaré : champs requis, types simples, aucun champ inconnu. */
export function validateArgs(schema: Json, args: Json): void {
  const props = isObj(schema["properties"]) ? schema["properties"] : {};
  const required = Array.isArray(schema["required"])
    ? schema["required"].filter((x): x is string => typeof x === "string")
    : [];
  for (const r of required) {
    if (args[r] === undefined || args[r] === null || args[r] === "")
      throw new ActionError(`Paramètre requis manquant : ${r}`);
  }
  for (const [k, v] of Object.entries(args)) {
    const spec = props[k];
    if (!isObj(spec)) throw new ActionError(`Paramètre non déclaré dans le schéma : ${k}`);
    const t = spec["type"];
    const actual = Array.isArray(v) ? "array" : v === null ? "null" : typeof v;
    const ok =
      t === undefined ||
      (t === "string" && actual === "string") ||
      ((t === "number" || t === "integer") && actual === "number") ||
      (t === "boolean" && actual === "boolean") ||
      (t === "object" && actual === "object") ||
      (t === "array" && actual === "array");
    if (!ok) throw new ActionError(`Type invalide pour ${k} : ${String(t)} attendu.`);
    if (t === "string" && typeof v === "string" && v.length > 20000)
      throw new ActionError(`Valeur trop longue pour ${k}.`);
  }
}

export function connectorHosts(c: ConnectorDef): string[] {
  let baseHost = "";
  try {
    baseHost = new URL(c.base_url).hostname;
  } catch {
    throw new ActionError("Adresse de base du connecteur invalide.");
  }
  return [baseHost, ...c.allowed_domains.filter((d) => d.trim())];
}

export function buildActionRequest(
  c: ConnectorDef,
  a: ActionDef,
  args: Json,
  secret: string | null,
): { url: string; init: RequestInit; allowedHosts: string[] } {
  const method = a.method.toUpperCase();
  if (!ALLOWED_METHODS.includes(method))
    throw new ActionError(`Méthode non autorisée : ${a.method}`);
  if (!a.path.startsWith("/"))
    throw new ActionError("Le chemin d'une action doit commencer par « / ».");
  validateArgs(a.params_schema, args);
  const rest: Json = { ...args };
  const path = a.path.replace(/\{([a-zA-Z0-9_]+)\}/g, (_m, name: string) => {
    const v = rest[name];
    if (v === undefined || v === null)
      throw new ActionError(`Paramètre de chemin manquant : ${name}`);
    delete rest[name];
    return encodeURIComponent(String(v));
  });
  const url = new URL(c.base_url.replace(/\/+$/, "") + path);
  const headers: Record<string, string> = { accept: "application/json" };
  const cfg = c.auth_config;
  if (c.auth_type !== "none" && !secret)
    throw new ActionError("Ce connecteur exige un secret qui n'a pas encore été enregistré.");
  if (c.auth_type === "bearer" && secret) headers["authorization"] = `Bearer ${secret}`;
  if (c.auth_type === "header" && secret) {
    const name = typeof cfg["header_name"] === "string" ? cfg["header_name"].trim() : "";
    if (
      !/^[A-Za-z0-9-]{1,64}$/.test(name) ||
      ["host", "content-length", "cookie"].includes(name.toLowerCase())
    )
      throw new ActionError("Nom d'en-tête d'authentification invalide.");
    headers[name.toLowerCase()] = secret;
  }
  if (c.auth_type === "basic" && secret) {
    const user = typeof cfg["username"] === "string" ? cfg["username"] : "";
    headers["authorization"] = `Basic ${btoa(`${user}:${secret}`)}`;
  }
  if (c.auth_type === "query" && secret) {
    const name = typeof cfg["param_name"] === "string" ? cfg["param_name"].trim() : "";
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name))
      throw new ActionError("Nom de paramètre d'authentification invalide.");
    url.searchParams.set(name, secret);
  }
  const init: RequestInit = { method, headers };
  if (method === "GET" || method === "DELETE") {
    for (const [k, v] of Object.entries(rest))
      url.searchParams.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  } else {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(rest);
  }
  return { url: url.toString(), init, allowedHosts: connectorHosts(c) };
}

export function toolNameFor(prefix: "c" | "m", connectorId: string, name: string): string {
  const clean =
    name
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || "action";
  return `${prefix}_${connectorId.replace(/-/g, "").slice(0, 8)}_${clean}`;
}
