// Coffre des secrets : table illisible depuis le navigateur, contenu chiffré, accès filtré par propriétaire.
import { decryptSecret, encryptSecret, getKeyMaterial } from "./core/crypto.server";

export type SecretKind = "provider" | "connector" | "runner";

export async function putSecret(
  userId: string,
  kind: SecretKind,
  refId: string,
  plain: string,
): Promise<void> {
  const { getD1Admin } = await import("@/integrations/cloudflare/client.server");
  const dbAdmin = getD1Admin(userId);
  const ciphertext = await encryptSecret(plain, getKeyMaterial());
  const { error } = await dbAdmin
    .from("secrets_vault")
    .upsert(
      { user_id: userId, kind, ref_id: refId, ciphertext, updated_at: new Date().toISOString() },
      { onConflict: "kind,ref_id" },
    );
  if (error) throw new Error("Impossible d'enregistrer le secret.");
}

export async function getSecret(
  userId: string,
  kind: SecretKind,
  refId: string,
): Promise<string | null> {
  const { getD1Admin } = await import("@/integrations/cloudflare/client.server");
  const dbAdmin = getD1Admin(userId);
  const { data, error } = await dbAdmin
    .from("secrets_vault")
    .select("ciphertext")
    .eq("user_id", userId)
    .eq("kind", kind)
    .eq("ref_id", refId)
    .maybeSingle();
  if (error) throw new Error("Impossible de lire le secret.");
  return data ? decryptSecret(data.ciphertext, getKeyMaterial()) : null;
}

export async function deleteSecret(userId: string, kind: SecretKind, refId: string): Promise<void> {
  const { getD1Admin } = await import("@/integrations/cloudflare/client.server");
  const dbAdmin = getD1Admin(userId);
  await dbAdmin
    .from("secrets_vault")
    .delete()
    .eq("user_id", userId)
    .eq("kind", kind)
    .eq("ref_id", refId);
}
