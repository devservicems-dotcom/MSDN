import { deleteObjects, downloadObject, storageUrl, uploadObject } from "./storage.server";
import { getCloudflareEnv } from "./env.server";

export function createServerStorageFacade(userId: string) {
  return {
    from: (bucket: string) => ({
      upload: async (path: string, value: Blob | ArrayBuffer | Uint8Array, options: any = {}) => {
        try {
          const blob =
            value instanceof Blob
              ? value
              : value instanceof ArrayBuffer
                ? new Blob([value])
                : new Blob([new Uint8Array(value)]);
          const file = new File([blob], path.split("/").pop() || "upload.bin", {
            type: options.contentType || blob.type || "application/octet-stream",
          });
          await uploadObject(userId, bucket, path, file);
          return { data: { path }, error: null };
        } catch (e) {
          return {
            data: null,
            error: { message: e instanceof Error ? e.message : "Échec du transfert." },
          };
        }
      },
      download: async (path: string) => {
        try {
          const response = await downloadObject(userId, bucket, path);
          if (!response.ok) return { data: null, error: { message: await response.text() } };
          return { data: await response.blob(), error: null };
        } catch (e) {
          return {
            data: null,
            error: { message: e instanceof Error ? e.message : "Fichier introuvable." },
          };
        }
      },
      remove: async (paths: string[]) => {
        try {
          await deleteObjects(userId, bucket, paths);
          return { data: paths.map((path) => ({ name: path })), error: null };
        } catch (e) {
          return {
            data: null,
            error: { message: e instanceof Error ? e.message : "Suppression impossible." },
          };
        }
      },
      createSignedUrl: async (path: string, expiresIn = 3600) => {
        try {
          const url = await storageUrl(
            userId,
            bucket,
            path,
            expiresIn,
            getCloudflareEnv().APP_ORIGIN,
          );
          return { data: { signedUrl: url }, error: null };
        } catch (e) {
          return {
            data: null,
            error: { message: e instanceof Error ? e.message : "Lien impossible." },
          };
        }
      },
      getPublicUrl: (path: string) => ({
        data: {
          publicUrl: `${(getCloudflareEnv().APP_ORIGIN || "").replace(/\/$/, "")}/api/storage/download?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(path)}`,
        },
      }),
    }),
  };
}
