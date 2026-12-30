import { z } from "zod";
import { auth } from "./firebase";
import { shopPath } from "./shop-api-client";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export type AiRequest =
  | { mode: "assistant"; messages: Array<ChatMessage> }
  | { mode: "store"; storeId: string; messages: Array<ChatMessage> }
  | { mode: "product_chat"; productId: string; messages: Array<ChatMessage> }
  | { mode: "product"; title: string; type: string; notes: string }
  | { mode: "draft"; explanation: string }
  | { mode: "photo"; image: string };

const draftSchema = z.object({
  title: z.string(),
  description: z.string(),
  type: z.enum(["ebook", "fichier", "formation", "service", "physique"]),
  category: z.string(),
  price: z.number(),
});
export type ProductDraft = z.infer<typeof draftSchema>;

const reply = z.object({
  text: z.string().optional(),
  message: z.string().optional(),
  draft: draftSchema.optional(),
});
type Reply = z.infer<typeof reply>;

const UNAVAILABLE = "L’assistant IA est indisponible pour le moment.";

async function post(body: AiRequest): Promise<{ ok: boolean; data: Reply }> {
  const user = auth().currentUser;
  if (user === null) {
    return { ok: false, data: { message: "Connectez-vous pour utiliser l’assistant." } };
  }
  try {
    const response = await fetch(shopPath("/api/public/shop-ai"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${await user.getIdToken()}`,
      },
      body: JSON.stringify(body),
    });
    const parsed = reply.safeParse(await response.json());
    return { ok: response.ok, data: parsed.success ? parsed.data : {} };
  } catch {
    return { ok: false, data: { message: "Connexion impossible. Réessayez." } };
  }
}

export async function askAi(body: AiRequest): Promise<{ ok: boolean; text: string }> {
  const { ok, data } = await post(body);
  if (ok && data.text !== undefined) {
    return { ok: true, text: data.text };
  }
  return { ok: false, text: data.message ?? UNAVAILABLE };
}

export async function draftProduct(
  explanation: string,
): Promise<{ ok: true; draft: ProductDraft } | { ok: false; message: string }> {
  const { ok, data } = await post({ mode: "draft", explanation });
  if (ok && data.draft !== undefined) {
    return { ok: true, draft: data.draft };
  }
  return { ok: false, message: data.message ?? UNAVAILABLE };
}

// Shrinks a photo in the browser so the search stays fast on a phone connection.
async function smallJpeg(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (ctx === null) {
    throw new Error("Photo illisible");
  }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.72);
}

/** Search words found on a photo of a product. */
export async function photoSearchWords(file: File): Promise<{ ok: boolean; text: string }> {
  let image = "";
  try {
    image = await smallJpeg(file);
  } catch {
    return { ok: false, text: "Cette photo n’a pas pu être lue. Essayez-en une autre." };
  }
  return askAi({ mode: "photo", image });
}
