// Générateur PDF minimal, sans dépendance, compatible Cloudflare Workers.
// Sert au connecteur Claude : Claude envoie le titre et les chapitres, le serveur fabrique le PDF.
// Texte uniquement (Helvetica intégrée, encodage WinAnsi) : accents français, apostrophes et guillemets typographiques OK.

export interface PdfChapter {
  title: string;
  body: string;
}

export interface PdfInput {
  title: string;
  subtitle?: string | undefined;
  author?: string | undefined;
  /** Couleur d'accent #rrggbb (bandeau de couverture, titres). */
  accent?: string | undefined;
  chapters: PdfChapter[];
}

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 56;
const BODY_SIZE = 11;
const LEADING = 16;

// Largeurs Helvetica (1/1000 em) pour les caractères ASCII 32..126.
const HELV = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833,
  722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556,
  556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334,
  260, 334, 584,
];

const CP1252_EXTRA: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88,
  0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93,
  0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
  0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

/** Convertit un texte Unicode en "chaîne binaire" cp1252 (un caractère = un octet). */
function toCp1252(text: string): string {
  let out = "";
  for (const character of text.normalize("NFC")) {
    const code = character.codePointAt(0) ?? 63;
    if (code === 0x09) out += "    ";
    else if (code === 0x0a || code === 0x0d) out += "\n";
    else if (code === 0xa0 || code === 0x202f) out += " ";
    else if (code >= 0x20 && code <= 0x7e) out += character;
    else if (code >= 0xa1 && code <= 0xff) out += String.fromCharCode(code);
    else if (CP1252_EXTRA[code] !== undefined) out += String.fromCharCode(CP1252_EXTRA[code]);
    else if (code === 0x200b || code === 0xfe0f || code === 0x200d || code >= 0x1f000) out += "";
    else if (code >= 0x2190 && code <= 0x21ff) out += "->";
    else out += "?";
  }
  return out;
}

function charWidth(code: number, bold: boolean): number {
  let base = 556;
  if (code >= 32 && code <= 126) base = HELV[code - 32] ?? 556;
  else if (code >= 0xc0 && code <= 0xff) base = code >= 0xe0 ? 556 : 667;
  return bold ? base * 1.07 : base;
}

function textWidth(text: string, size: number, bold: boolean): number {
  let total = 0;
  for (let index = 0; index < text.length; index++) total += charWidth(text.charCodeAt(index), bold);
  return (total * size) / 1000;
}

function escapePdf(text: string): string {
  return text.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
}

function wrap(text: string, size: number, bold: boolean, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(" ").filter((word) => word !== "");
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const word of words) {
      const candidate = current === "" ? word : `${current} ${word}`;
      if (textWidth(candidate, size, bold) <= maxWidth) {
        current = candidate;
      } else {
        if (current !== "") lines.push(current);
        // mot plus long qu'une ligne : on le coupe
        let rest = word;
        while (textWidth(rest, size, bold) > maxWidth) {
          let cut = rest.length - 1;
          while (cut > 1 && textWidth(rest.slice(0, cut), size, bold) > maxWidth) cut -= 1;
          lines.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        current = rest;
      }
    }
    if (current !== "") lines.push(current);
  }
  return lines;
}

function rgb(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/iu.exec(hex ?? "");
  if (match === null) return fallback;
  return [parseInt(match[1] ?? "0", 16) / 255, parseInt(match[2] ?? "0", 16) / 255, parseInt(match[3] ?? "0", 16) / 255];
}

const fmt = (value: number): string => value.toFixed(3).replace(/\.?0+$/u, "");

class Page {
  readonly ops: string[] = [];
  text(x: number, y: number, value: string, size: number, bold: boolean, color: [number, number, number] = [0.1, 0.1, 0.1]): void {
    this.ops.push(
      `BT /${bold ? "F2" : "F1"} ${size} Tf ${fmt(color[0])} ${fmt(color[1])} ${fmt(color[2])} rg ${fmt(x)} ${fmt(y)} Td (${escapePdf(value)}) Tj ET`,
    );
  }
  rect(x: number, y: number, w: number, h: number, color: [number, number, number]): void {
    this.ops.push(`${fmt(color[0])} ${fmt(color[1])} ${fmt(color[2])} rg ${fmt(x)} ${fmt(y)} ${fmt(w)} ${fmt(h)} re f`);
  }
}

export function buildSimplePdf(input: PdfInput): Uint8Array {
  const accent = rgb(input.accent, [0.05, 0.12, 0.3]);
  const pages: Page[] = [];
  const maxWidth = PAGE_W - 2 * MARGIN;

  // Page de couverture
  const cover = new Page();
  cover.rect(0, PAGE_H - 330, PAGE_W, 330, accent);
  let y = PAGE_H - 150;
  for (const line of wrap(toCp1252(input.title), 30, true, maxWidth)) {
    cover.text(MARGIN, y, line, 30, true, [1, 1, 1]);
    y -= 38;
  }
  if (input.subtitle !== undefined && input.subtitle.trim() !== "") {
    y -= 6;
    for (const line of wrap(toCp1252(input.subtitle), 15, false, maxWidth)) {
      cover.text(MARGIN, y, line, 15, false, [0.9, 0.93, 1]);
      y -= 21;
    }
  }
  if (input.author !== undefined && input.author.trim() !== "") {
    cover.text(MARGIN, 110, toCp1252(input.author), 14, true, accent);
  }
  pages.push(cover);

  // Sommaire
  const toc = new Page();
  toc.text(MARGIN, PAGE_H - 90, "Sommaire", 22, true, accent);
  let tocY = PAGE_H - 130;
  input.chapters.forEach((chapter, index) => {
    if (tocY < MARGIN + 20) return;
    const label = `${index + 1}. ${toCp1252(chapter.title)}`;
    toc.text(MARGIN, tocY, wrap(label, 12, false, maxWidth)[0] ?? "", 12, false);
    tocY -= 22;
  });
  pages.push(toc);

  // Chapitres
  for (const [index, chapter] of input.chapters.entries()) {
    let page = new Page();
    pages.push(page);
    let cursor = PAGE_H - 90;
    const heading = wrap(`${index + 1}. ${toCp1252(chapter.title)}`, 20, true, maxWidth);
    for (const line of heading) {
      page.text(MARGIN, cursor, line, 20, true, accent);
      cursor -= 26;
    }
    cursor -= 8;
    for (const rawParagraph of toCp1252(chapter.body).split("\n")) {
      const trimmed = rawParagraph.trim();
      const isBullet = /^([-*•]|\d+[.)])\s+/u.test(trimmed) || trimmed.startsWith("\x95");
      const isSubheading = trimmed.startsWith("## ");
      const content = isSubheading ? trimmed.slice(3) : isBullet ? trimmed.replace(/^([-*]|\x95)\s+/u, "") : trimmed;
      const indent = isBullet ? 16 : 0;
      const size = isSubheading ? 14 : BODY_SIZE;
      const lines = trimmed === "" ? [""] : wrap(content, size, isSubheading, maxWidth - indent);
      if (isSubheading) cursor -= 6;
      for (const [lineIndex, line] of lines.entries()) {
        if (cursor < MARGIN + 20) {
          page = new Page();
          pages.push(page);
          cursor = PAGE_H - 70;
        }
        if (line !== "") {
          if (isBullet && lineIndex === 0) page.text(MARGIN + 2, cursor, "\x95", size, false, accent);
          page.text(MARGIN + indent, cursor, line, size, isSubheading, isSubheading ? accent : [0.1, 0.1, 0.1]);
        }
        cursor -= isSubheading ? 20 : LEADING;
      }
      if (!isBullet && trimmed !== "") cursor -= 4;
    }
  }

  // Numéros de page (hors couverture)
  pages.forEach((page, index) => {
    if (index === 0) return;
    const label = String(index + 1);
    page.text(PAGE_W / 2 - textWidth(label, 9, false) / 2, 30, label, 9, false, [0.45, 0.45, 0.45]);
  });

  // Assemblage des objets PDF
  const objects: string[] = [];
  const add = (body: string): number => objects.push(body);
  add("<< /Type /Catalog /Pages 2 0 R >>"); // 1
  add(""); // 2 (rempli ensuite)
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"); // 3
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"); // 4
  const pageIds: number[] = [];
  for (const page of pages) {
    const stream = page.ops.join("\n");
    const contentId = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  const infoId = add(`<< /Title (${escapePdf(toCp1252(input.title))}) /Producer (MS Digital Network) >>`);

  let output = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(output.length);
    output += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = output.length;
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) output += `${String(offset).padStart(10, "0")} 00000 n \n`;
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  const bytes = new Uint8Array(output.length);
  for (let index = 0; index < output.length; index++) bytes[index] = output.charCodeAt(index) & 0xff;
  return bytes;
}

/** Couverture SVG (modèle serveur) : Cloudinary la convertit en PNG à la livraison. */
export function buildCoverSvg(input: { title: string; subtitle?: string | undefined; tagline?: string | undefined; brand?: string | undefined; accent?: string | undefined; background?: string | undefined }): string {
  const esc = (value: string): string => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const color = (value: string | undefined, fallback: string): string => (/^#[0-9a-f]{6}$/iu.test(value ?? "") ? (value as string) : fallback);
  const accent = color(input.accent, "#FFC84A");
  const bg1 = color(input.background, "#0C1432");
  const lines = (text: string, max: number): string[] => {
    const out: string[] = [];
    let current = "";
    for (const word of text.split(/\s+/u).filter(Boolean)) {
      if (`${current} ${word}`.trim().length > max && current !== "") {
        out.push(current);
        current = word;
      } else current = `${current} ${word}`.trim();
    }
    if (current !== "") out.push(current);
    return out.slice(0, 5);
  };
  const titleLines = lines(input.title, 16);
  const titleSvg = titleLines
    .map((line, index) => `<text x="90" y="${760 + index * 118}" font-family="Helvetica, Arial, sans-serif" font-size="104" font-weight="700" fill="#FFFFFF">${esc(line)}</text>`)
    .join("");
  const subStart = 760 + titleLines.length * 118 + 30;
  const subSvg = lines(input.subtitle ?? "", 34)
    .slice(0, 3)
    .map((line, index) => `<text x="90" y="${subStart + index * 56}" font-family="Helvetica, Arial, sans-serif" font-size="42" fill="#DCE6F5">${esc(line)}</text>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600" viewBox="0 0 1200 1600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="#1B2D63"/></linearGradient></defs><rect width="1200" height="1600" fill="url(#g)"/><circle cx="1000" cy="240" r="320" fill="${accent}" fill-opacity="0.14"/><circle cx="1010" cy="250" r="170" fill="${accent}" fill-opacity="0.18"/><rect x="90" y="560" width="470" height="66" rx="33" fill="${accent}"/><text x="325" y="604" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="30" font-weight="700" fill="#0C1432">${esc((input.brand ?? "E-BOOK").toUpperCase())}</text>${titleSvg}<rect x="90" y="${subStart - 70}" width="240" height="8" fill="${accent}"/>${subSvg}<text x="90" y="1520" font-family="Helvetica, Arial, sans-serif" font-size="30" font-weight="700" fill="${accent}">${esc((input.tagline ?? "GUIDE PRATIQUE  |  E-BOOK PDF").toUpperCase())}</text></svg>`;
}
