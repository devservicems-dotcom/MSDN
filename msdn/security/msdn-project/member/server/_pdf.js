// Générateur PDF minimal (police Helvetica, encodage WinAnsi) avec image PNG optionnelle. Aucune dépendance externe.
// Le PNG est décodé (non entrelacé, 8 bits, RGB/RGBA/niveaux de gris), posé sur fond blanc, puis compressé en Flate.
const enc = (s) => { const out = new Uint8Array(String(s).length); for (let i = 0; i < out.length; i++) out[i] = String(s).charCodeAt(i) & 0xff; return out; };
const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const latin1 = (s) => String(s).replace(/[\u2013\u2014\u2212\u00b7\u2022]/g, "-").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u00a0/g, " ").replace(/[\u0100-\uffff]/g, "?");

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
function readU32(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }

// Décode un PNG 8 bits non entrelacé vers RGB (fond blanc pour la transparence). Retourne null si non pris en charge.
export async function decodePngToRgb(bytes) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!sig.every((v, i) => bytes[i] === v)) return null;
  let o = 8, w = 0, h = 0, depth = 0, ctype = 0, interlace = 0;
  const idat = [];
  while (o + 8 <= bytes.length) {
    const len = readU32(bytes, o), type = String.fromCharCode(...bytes.slice(o + 4, o + 8));
    const data = bytes.subarray(o + 8, o + 8 + len);
    if (type === "IHDR") { w = readU32(data, 0); h = readU32(data, 4); depth = data[8]; ctype = data[9]; interlace = data[12]; }
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    o += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[ctype];
  if (!channels || depth !== 8 || interlace !== 0 || !w || !h) return null;
  const raw = await inflate(Uint8Array.from(idat.flatMap((d) => [...d])));
  const stride = w * channels;
  const rows = new Uint8Array(h * stride);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = rows.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? cur[x - channels] : 0;
      const up = prev[x], upLeft = x >= channels ? prev[x - channels] : 0;
      let v = line[x];
      if (filter === 1) v += left;
      else if (filter === 2) v += up;
      else if (filter === 3) v += (left + up) >> 1;
      else if (filter === 4) { const p = left + up - upLeft, pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft); v += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft; }
      cur[x] = v & 0xff;
    }
    prev = cur;
  }
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0, j = 0; i < w * h; i++) {
    const s = i * channels;
    if (channels >= 3) {
      const a = channels === 4 ? rows[s + 3] / 255 : 1;
      for (let c = 0; c < 3; c++) rgb[j++] = Math.round(rows[s + c] * a + 255 * (1 - a));
    } else {
      const a = channels === 2 ? rows[s + 1] / 255 : 1;
      const g = Math.round(rows[s] * a + 255 * (1 - a));
      rgb[j++] = g; rgb[j++] = g; rgb[j++] = g;
    }
  }
  return { width: w, height: h, rgb };
}

// lines : [{ text, size?, bold?, gap?, rule? }]. image (optionnel) : { width, height, rgb } dessinée en haut à gauche (56 pt).
export async function buildPdf(lines, opts = {}) {
  const image = opts.image || null;
  const imgSize = 56;
  // Le titre commence toujours sous l'en-tête de marque, même lorsque le logo PNG
  // est absent ou impossible à décoder. Cela évite le chevauchement visible sur mobile.
  let y = opts.brand ? 724 : (image ? 728 : 790);
  const parts = [];
  const left = 50, right = 545, maxWidth = right - left;
  for (const ln of (Array.isArray(lines) ? lines : [])) {
    const size = Math.max(7, Math.min(24, Number(ln?.size) || 11));
    if (ln?.gap) y -= Math.max(0, Math.min(80, Number(ln.gap) || 0));
    if (ln?.rule) {
      parts.push(`0.75 w 0.24 0.43 0.68 RG ${left} ${y} m ${right} ${y} l S`);
      y -= 12;
      continue;
    }
    const raw = latin1(ln?.text || '');
    if (!raw) { y -= size + 5; continue; }
    const maxChars = Math.max(24, Math.floor(maxWidth / (size * 0.52)));
    const wrapped = [];
    for (const paragraph of raw.split(/\r?\n/)) {
      let rest = paragraph.trim();
      if (!rest) { wrapped.push(''); continue; }
      while (rest.length > maxChars) {
        let cut = rest.lastIndexOf(' ', maxChars);
        if (cut < Math.floor(maxChars * 0.55)) cut = maxChars;
        wrapped.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
      }
      if (rest) wrapped.push(rest);
    }
    for (const line of wrapped) {
      if (line) parts.push(`BT ${ln?.bold ? '0.08 0.22 0.42 rg' : '0.13 0.19 0.27 rg'} /${ln?.bold ? 'F2' : 'F1'} ${size} Tf ${left} ${y} Td (${esc(line)}) Tj ET`);
      y -= size + 5;
    }
  }
  const header = [];
  if (opts.brand || opts.sub) {
    header.push('0.035 0.14 0.29 rg 0 748 595 94 re f');
    header.push('0.15 0.55 0.91 rg 0 744 595 4 re f');
  }
  if (image) header.push(`q ${imgSize} 0 0 ${imgSize} 48 768 cm /Im1 Do Q`);
  if (opts.brand) header.push(`BT 1 1 1 rg /F2 16 Tf ${image ? 120 : 50} 800 Td (${esc(latin1(opts.brand))}) Tj ET`);
  if (opts.sub) header.push(`BT 0.78 0.86 0.96 rg /F1 10 Tf ${image ? 120 : 50} 780 Td (${esc(latin1(opts.sub))}) Tj ET`);
  parts.unshift(...header);
  const content = enc(parts.join('\n'));
  const pageRes = `<< /Font << /F1 5 0 R /F2 6 0 R >>${image ? ' /XObject << /Im1 7 0 R >>' : ''} >>`;

  const objects = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources ${pageRes} >>`],
    [`<< /Length ${content.length} >>\nstream\n`, content, '\nendstream'],
    ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'],
    ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'],
  ];
  if (image) {
    const packed = await deflate(image.rgb);
    objects.push([`<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`, packed, '\nendstream']);
  }

  const chunks = []; let offset = 0;
  const push = (x) => { const b = typeof x === 'string' ? enc(x) : x; chunks.push(b); offset += b.length; };
  push('%PDF-1.4\n');
  const offsets = [];
  objects.forEach((partsForObject, i) => {
    offsets.push(offset);
    push(`${i + 1} 0 obj\n`);
    for (const part of partsForObject) push(part);
    push('\nendobj\n');
  });
  const xref = offset;
  let table = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) table += `${String(off).padStart(10, '0')} 00000 n \n`;
  table += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  push(table);
  const out = new Uint8Array(offset);
  let pos = 0;
  for (const chunk of chunks) { out.set(chunk, pos); pos += chunk.length; }
  return out;
}

// Logo intégré (PNG 192 px) décodé une seule fois par instance.
let logoCache = null;
export async function receiptLogo() {
  if (logoCache !== null) return logoCache;
  try {
    const { LOGO_PNG_B64 } = await import("./_logo-data.js");
    const bytes = Uint8Array.from(atob(LOGO_PNG_B64), (c) => c.charCodeAt(0));
    logoCache = await decodePngToRgb(bytes);
  } catch { logoCache = null; }
  return logoCache;
}
