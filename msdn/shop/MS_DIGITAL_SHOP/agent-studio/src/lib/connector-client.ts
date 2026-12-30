import { db } from "@/integrations/cloudflare/client";
import { audit } from "./client-actions";
import type { ConnectorDefinition } from "./core/connector-templates";
import type { Json } from "./db-types";

/** Crée le connecteur et ses actions à partir d'une définition validée. Aucun secret n'est copié. */
export async function createFromDefinition(
  def: ConnectorDefinition,
  installedFrom?: string,
): Promise<string> {
  const { actions, ...c } = def;
  const { data, error } = await db
    .from("connectors")
    .insert({
      ...c,
      limits: c.limits as Json,
      ...(installedFrom ? { installed_from: installedFrom } : {}),
    })
    .select("id")
    .single();
  if (error) throw error;
  if (actions.length) {
    const { error: aErr } = await db.from("connector_actions").insert(
      actions.map((a) => ({
        ...a,
        params_schema: a.params_schema as Json,
        connector_id: data.id,
      })),
    );
    if (aErr) throw aErr;
  }
  void audit("connector_created", data.id);
  return data.id;
}
