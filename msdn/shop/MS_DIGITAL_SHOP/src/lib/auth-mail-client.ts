import { sendEmailVerification, type User } from "firebase/auth";
import { z } from "zod";

// E-mails de compte au format MS Digital Network : la boutique passe par le même service
// que l'espace membre (lien d'action Firebase officiel, gabarit MSDN, expéditeur MSDN).
// Vérification : comme l'espace membre, repli sur l'envoi Firebase si la messagerie MSDN échoue.
const AUTH_MAIL_URL = "https://msdigitalnetwork.site/fn/auth-email";

const replySchema = z.object({
  ok: z.boolean().optional(),
  message: z.string().optional(),
  alreadyVerified: z.boolean().optional(),
});

type MailOutcome = "sent" | "already_verified";

interface ServiceReply {
  status: number;
  ok: boolean;
  message: string;
  alreadyVerified: boolean;
}

type ServiceRequest =
  | { action: "verification"; name: string }
  | { action: "reset"; email: string };

async function callService(body: ServiceRequest, token?: string): Promise<ServiceReply | null> {
  try {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (token !== undefined) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    const response = await fetch(AUTH_MAIL_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...body, app: "shop" }),
    });
    const payload: unknown = await response.json().catch(() => null);
    const parsed = replySchema.safeParse(payload);
    const data = parsed.success ? parsed.data : {};
    return {
      status: response.status,
      ok: response.ok && data.ok === true,
      message: data.message ?? "",
      alreadyVerified: data.alreadyVerified === true,
    };
  } catch {
    return null;
  }
}

// Envoie l'e-mail de vérification. Lève une erreur si aucun envoi n'a été accepté.
export async function sendAccountVerification(user: User): Promise<MailOutcome> {
  const reply = await callService(
    { action: "verification", name: user.displayName ?? "" },
    await user.getIdToken(),
  );
  if (reply?.ok === true) {
    return reply.alreadyVerified ? "already_verified" : "sent";
  }
  if (reply?.status === 429) {
    throw new Error(
      reply.message === "" ? "Trop de demandes. Réessayez dans quelques minutes." : reply.message,
    );
  }
  // Messagerie MSDN indisponible : Firebase envoie lui-même le lien de vérification.
  try {
    await sendEmailVerification(user);
    return "sent";
  } catch {
    throw new Error(
      reply?.message || "Le service d’e-mail MS Digital Network est indisponible. Réessayez plus tard.",
    );
  }
}

// Envoie le lien de réinitialisation. Lève une erreur si aucun envoi n'a été accepté.
export async function sendAccountPasswordReset(email: string): Promise<void> {
  const reply = await callService({ action: "reset", email });
  if (reply?.ok === true) {
    return;
  }
  throw new Error(
    reply?.message || "Le service d’e-mail MS Digital Network est indisponible. Réessayez plus tard.",
  );
}
