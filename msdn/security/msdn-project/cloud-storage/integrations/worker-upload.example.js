/**
 * Exemple côté serveur Worker. Ne jamais appeler ce module depuis le navigateur.
 * Adapte primaryUpload au code déjà présent dans l'application.
 */
import { savePrimaryWithR2Fallback, downloadFromR2 } from "../storage/storage-client.js";

export async function saveMemberFile(request, env, verifiedUser, file, primaryUpload) {
  // verifiedUser.uid doit provenir de la session déjà vérifiée par l'application.
  // idempotencyKey doit rester identique lors d'une nouvelle tentative du même upload.
  const result = await savePrimaryWithR2Fallback(env, file, {
    ownerUid: verifiedUser.uid,
    logicalPath: "members/profile-photo",
    idempotencyKey: request.headers.get("idempotency-key"),
    filename: file.name || "upload.bin",
    contentType: file.type || "application/octet-stream",
    primaryProvider: "existing-provider"
  }, primaryUpload);

  // En cas de provider=r2_fallback, enregistrer result.storageRef dans la base
  // existante de l'application avant de répondre. Ne pas remplacer l'original
  // si le fournisseur principal a réussi.
  return result;
}

export async function getMemberFile(env, objectId, verifiedUser) {
  return downloadFromR2(env, objectId, verifiedUser.uid);
}
