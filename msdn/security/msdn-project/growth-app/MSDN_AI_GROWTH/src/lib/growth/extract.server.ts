// Lecture sécurisée des fichiers envoyés : le contenu est lu, jamais exécuté.
import { strFromU8, unzipSync } from "fflate";

import type { Asset } from "./types";

export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
export const MAX_EXTRACT_BYTES = 20 * 1024 * 1024;
const MAX_TEXT = 180_000;
const MAX_ZIP_ENTRIES = 200;
const MAX_ZIP_TOTAL = 60 * 1024 * 1024;
const DANGEROUS = /\.(exe|bat|cmd|com|msi|scr|ps1|sh|js|vbs|jar|apk|dll|bin|php|py|rb|pl|lnk|iso|dmg)$/i;

export interface Extraction {
  category: Asset["category"];
  text: string;
  entries: Array<string>;
  ignored: Array<string>;
}

export function categoryOf(name: string, mime: string): Asset["category"] {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf") || mime === "application/pdf") return "pdf";
  if (lower.endsWith(".zip") || /zip/.test(mime)) return "zip";
  if (lower.endsWith(".docx")) return "docx";
  if (/\.(txt|md|csv)$/.test(lower) || mime.startsWith("text/")) return "txt";
  if (/\.(png|jpe?g|webp|gif)$/.test(lower) || mime.startsWith("image/")) return "image";
  if (/\.(mp4|mov|webm)$/.test(lower) || mime.startsWith("video/")) return "video";
  return "other";
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes.slice());
  const { text } = await extractText(pdf, { mergePages: true });
  return typeof text === "string" ? text : (text as Array<string>).join("\n\n");
}

function docxText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: (file) => file.name === "word/document.xml" });
  const xml = files["word/document.xml"];
  if (!xml) return "";
  return strFromU8(xml)
    .replaceAll(/<\/w:p>/g, "\n")
    .replaceAll(/<w:tab\/>/g, "\t")
    .replaceAll(/<[^>]+>/g, "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'");
}

async function single(name: string, mime: string, bytes: Uint8Array): Promise<string> {
  const category = categoryOf(name, mime);
  try {
    if (category === "pdf") return await pdfText(bytes);
    if (category === "docx") return docxText(bytes);
    if (category === "txt") return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch (error) {
    console.error(`extraction ${name}:`, error instanceof Error ? error.message : error);
  }
  return "";
}

export async function extractFile(name: string, mime: string, bytes: Uint8Array): Promise<Extraction> {
  const category = categoryOf(name, mime);
  if (category !== "zip") {
    const text = (await single(name, mime, bytes)).replaceAll(/\u0000/g, "").trim();
    return { category, text: text.slice(0, MAX_TEXT), entries: [], ignored: [] };
  }
  const entries: Array<string> = [];
  const ignored: Array<string> = [];
  let total = 0;
  let count = 0;
  let files: Record<string, Uint8Array> = {};
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        count += 1;
        const safeName = !file.name.includes("..") && !file.name.startsWith("/");
        const supported = ["pdf", "docx", "txt"].includes(categoryOf(file.name, ""));
        const ok =
          safeName &&
          supported &&
          !DANGEROUS.test(file.name) &&
          count <= MAX_ZIP_ENTRIES &&
          file.originalSize <= MAX_EXTRACT_BYTES &&
          total + file.originalSize <= MAX_ZIP_TOTAL;
        if (ok) total += file.originalSize;
        else if (!file.name.endsWith("/")) ignored.push(file.name);
        return ok;
      },
    });
  } catch (error) {
    console.error("zip:", error instanceof Error ? error.message : error);
    return { category, text: "", entries: [], ignored: ["Archive illisible"] };
  }
  let text = "";
  for (const [fileName, content] of Object.entries(files)) {
    const part = (await single(fileName, "", content)).replaceAll(/\u0000/g, "").trim();
    if (part === "") {
      ignored.push(fileName);
      continue;
    }
    entries.push(fileName);
    if (text.length < MAX_TEXT) text += `\n\n===== ${fileName} =====\n${part}`;
  }
  return { category, text: text.trim().slice(0, MAX_TEXT), entries, ignored: ignored.slice(0, 100) };
}
