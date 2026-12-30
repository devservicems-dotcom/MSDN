import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";

/** Writes the buyer identity at the bottom of every page. */
export async function stampPdf(source: Uint8Array, label: string): Promise<Uint8Array> {
  const document = await PDFDocument.load(source);
  const font = await document.embedFont(StandardFonts.Helvetica);
  // Standard PDF fonts only cover Latin-1.
  const text = label.normalize("NFC").replaceAll(/[^\x20-\x7E\xA0-\xFF]/gu, "?");
  for (const page of document.getPages()) {
    const box = page.getCropBox();
    const angle = ((page.getRotation().angle % 360) + 360) % 360;
    const visibleWidth = angle % 180 === 0 ? box.width : box.height;
    const size = Math.min(10, (visibleWidth - 24) / font.widthOfTextAtSize(text, 1));
    const along = (visibleWidth - font.widthOfTextAtSize(text, size)) / 2;
    const margin = 14;
    const position =
      angle === 90
        ? { x: box.x + box.width - margin, y: box.y + along }
        : angle === 180
          ? { x: box.x + box.width - along, y: box.y + box.height - margin }
          : angle === 270
            ? { x: box.x + margin, y: box.y + box.height - along }
            : { x: box.x + along, y: box.y + margin };
    page.drawText(text, { ...position, size, font, color: rgb(0.33, 0.33, 0.33), opacity: 0.65, rotate: degrees(angle) });
  }
  return document.save();
}
