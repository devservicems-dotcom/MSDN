// Accès Fondateur uniquement : le jeton Firebase est vérifié auprès de Google, puis l'autorisation
// Fondateur est contrôlée côté serveur (UID autorisé ou Custom Claim `founder`). Connaître
// l'adresse e-mail du Fondateur ne suffit jamais.
import { firebaseConfig } from "../firebase-config";
import { AppError } from "./fire.server";

// UID du compte Fondateur de MS DIGITAL NETWORK (le même que dans les règles Firebase des autres
// applications). FOUNDER_UID permet de le remplacer sans toucher au code.
const DEFAULT_FOUNDER_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";

export interface Founder {
  uid: string;
  email: string;
}

function founderUids(): Array<string> {
  const configured = (process.env["FOUNDER_UID"] ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => /^[A-Za-z0-9_-]{6,128}$/.test(value));
  return configured.length > 0 ? configured : [DEFAULT_FOUNDER_UID];
}

interface LookupUser {
  localId?: string;
  email?: string;
  disabled?: boolean;
  customAttributes?: string;
}

export async function requireFounder(request: Request): Promise<Founder> {
  const token = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  if (token === "") throw new AppError("Connecte-toi avec le compte Fondateur.", 401, "UNAUTHENTICATED");
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseConfig.apiKey}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: token }) },
  );
  if (!response.ok) throw new AppError("Ta session a expiré. Reconnecte-toi.", 401, "UNAUTHENTICATED");
  const body = (await response.json().catch(() => ({}))) as { users?: Array<LookupUser> };
  const user = body.users?.[0];
  if (!user?.localId || user.disabled === true) {
    throw new AppError("Compte indisponible.", 403, "FORBIDDEN");
  }
  let claims: { founder?: unknown; role?: unknown } = {};
  try {
    claims = user.customAttributes ? (JSON.parse(user.customAttributes) as typeof claims) : {};
  } catch {
    claims = {};
  }
  const allowed =
    founderUids().includes(user.localId) || claims.founder === true || claims.role === "founder";
  if (!allowed) {
    throw new AppError("Accès réservé au Fondateur de MS DIGITAL NETWORK.", 403, "NOT_FOUNDER");
  }
  return { uid: user.localId, email: user.email ?? "" };
}

export function errorResponse(error: unknown): Response {
  if (error instanceof AppError) {
    return Response.json(
      { ok: false, code: error.code, message: error.message },
      // Un réglage manquant (secret, Realtime Database…) est une réponse normale de l'application, pas une
      // panne du serveur : 409 au lieu de 503, pour que l'aperçu ne la prenne pas pour un plantage.
      { status: error.status === 503 ? 409 : error.status, headers: { "Cache-Control": "no-store" } },
    );
  }
  console.error(error);
  return Response.json(
    { ok: false, code: "SERVER_ERROR", message: "Une erreur est survenue. Réessaie dans un instant." },
    { status: 500, headers: { "Cache-Control": "no-store" } },
  );
}
