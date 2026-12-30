// Lovable AI Gateway : fournisseur principal de l'assistant quand LOVABLE_API_KEY est présent.
import { streamResponse } from "@lovable.dev/ai-gateway";
import type { AiMessage } from "./ai-providers.server";

export function gatewayConfigured(): boolean {
  return (process.env["LOVABLE_API_KEY"] ?? "").trim() !== "";
}

/** Words describing the object on a photo, used as a product search. */
export async function gatewayPhotoKeywords(imageDataUrl: string): Promise<string> {
  const stream = await streamResponse({
    model: "openai/gpt-6.1-sol",
    instructions:
      "Tu aides à chercher un produit dans une boutique en ligne africaine. Regarde la photo et réponds uniquement par 2 à 4 mots simples en français, séparés par des espaces, qui nomment l'objet principal (type d'objet, matière ou couleur). Aucune phrase, aucune ponctuation.",
    input: [
      {
        role: "user",
        content: [
          { type: "input_text", text: "Quel produit est sur cette photo ?" },
          { type: "input_image", image_url: imageDataUrl, detail: "low" },
        ],
      },
    ],
  });
  let text = "";
  for await (const event of stream) {
    if (event.type === "response.output_text.delta") {
      text += event.delta;
    }
  }
  return text.replace(/[^\p{L}\p{N} -]/gu, " ").replace(/\s+/gu, " ").trim().slice(0, 80);
}

export async function gatewayComplete(messages: Array<AiMessage>, json: boolean): Promise<string> {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const input = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
  if (json) {
    input.push({ role: "user", content: "Réponds uniquement en JSON valide." });
  }
  const stream = await streamResponse({
    model: "openai/gpt-6-astra",
    instructions: system,
    input,
    ...(json ? { text: { format: { type: "json_object" as const } } } : {}),
  });
  let text = "";
  for await (const event of stream) {
    if (event.type === "response.output_text.delta") {
      text += event.delta;
    }
  }
  return text.trim();
}
