import { z } from "zod";

import { AFRICAN_COUNTRIES, countryFromSlug, countrySlug, flagOf, type AfricanCountry } from "./africa";
import { firebaseConfig, SHOP_ROOT } from "./firebase";
import { textOr } from "./shop-logic";
import { listedProductSchema } from "./shop-records";
import { firstText } from "./shop-state";

// Public, crawlable catalogue: plain HTML rendered on the server so search engines and AI
// assistants read real titles, descriptions and prices instead of an empty app shell.
// It reads only the world-readable Shop products and Member Marketplace listings.
const ORIGIN = "https://msdigitalnetwork.site";
const CACHE_MS = 10 * 60 * 1000;
const MAX_ITEMS = 120;

export interface PublicProduct {
  id: string;
  title: string;
  description: string;
  store: string;
  price: number;
  image: string;
  type: string;
}

let cache: { items: Array<PublicProduct>; at: number } | null = null;

const productsNodeSchema = z.record(z.string(), z.unknown());
export type ProductsNode = z.infer<typeof productsNodeSchema>;

export function publicProducts(all: ProductsNode): Array<PublicProduct> {
  const items: Array<PublicProduct> = [];
  for (const [id, value] of Object.entries(all)) {
    const parsed = listedProductSchema.safeParse(value);
    if (!parsed.success) {
      continue;
    }
    const x = parsed.data;
    const status = textOr(x.moderationStatus, x.status === "blocked" ? "blocked" : "approved");
    const visible =
      x.active !== false &&
      x.status !== "draft" &&
      x.status !== "removed" &&
      status === "approved" &&
      x.destinations?.shop !== false;
    const promo = x.promoPrice ?? 0;
    const normal = Number(firstText(x.price));
    const price = promo > 0 && promo < normal ? promo : normal;
    const title = firstText(x.title, x.name).trim();
    const type = textOr(x.type, "").toLowerCase();
    if (!visible || title === "" || !Number.isFinite(price) || price < 0 || (price === 0 && type !== "ebook")) {
      continue;
    }
    const image = textOr(x.image, "");
    items.push({
      id,
      title: title.slice(0, 140),
      description: firstText(x.description).replaceAll(/\s+/gu, " ").trim().slice(0, 260),
      store: textOr(firstText(x.storeName, x.sellerName), "Boutique MSDN").slice(0, 80),
      price,
      image: image.startsWith("https://") ? image : "",
      type,
    });
  }
  return items.slice(0, MAX_ITEMS);
}

function publicMarketplaceProducts(all: ProductsNode): Array<PublicProduct> {
  const items: Array<PublicProduct> = [];
  for (const [id, value] of Object.entries(all)) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) continue;
    const row = value as Record<string, unknown>;
    const status = String(row.status ?? "").toLowerCase();
    if (row.active === false || row.published === false || ["draft", "removed", "archived", "paused", "blocked"].includes(status)) continue;
    const title = String(row.title ?? row.name ?? "").trim();
    const seller = String(row.storeName ?? row.sellerName ?? "Boutique MSDN").trim();
    const price = Number(row.promoPrice) > 0 && Number(row.promoPrice) < Number(row.price) ? Number(row.promoPrice) : Number(row.price);
    const type = String(row.type ?? row.productType ?? "").toLowerCase();
    const image = String(row.image ?? "");
    if (!title || !Number.isFinite(price) || price < 0 || (price === 0 && type !== "ebook")) continue;
    items.push({
      id,
      title: title.slice(0, 140),
      description: String(row.description ?? "").replaceAll(/\s+/gu, " ").trim().slice(0, 260),
      store: seller.slice(0, 80) || "Boutique MSDN",
      price,
      image: image.startsWith("https://") ? image : "",
      type: type || "ebook",
    });
  }
  return items;
}

function publicMemberEbooks(all: ProductsNode): Array<PublicProduct> {
  const items: Array<PublicProduct> = [];
  for (const [id, value] of Object.entries(all)) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) continue;
    const row = value as Record<string, unknown>;
    if (row.active !== true || row.published !== true || String(row.status ?? "").toLowerCase() !== "published" || String(row.accessLevel ?? "public").toLowerCase() !== "public") continue;
    const title = String(row.title ?? row.name ?? "").trim();
    const price = Number(row.price);
    if (!title || !Number.isSafeInteger(price) || price < 0) continue;
    const image = String(row.image ?? "");
    items.push({
      id,
      title: title.slice(0, 140),
      description: String(row.description ?? "").replaceAll(/\s+/gu, " ").trim().slice(0, 260),
      store: String(row.storeName ?? row.sellerName ?? "E-books MSDN").trim().slice(0, 80),
      price,
      image: image.startsWith("https://") ? image : "",
      type: "ebook",
    });
  }
  return items;
}

async function loadProducts(): Promise<Array<PublicProduct>> {
  if (cache !== null && Date.now() - cache.at < CACHE_MS) {
    return cache.items;
  }
  try {
    const [shopResponse, marketplaceResponse, ebookNode] = await Promise.all([
      fetch(`${firebaseConfig.databaseURL}/${SHOP_ROOT}/products.json`, { redirect: "manual", signal: AbortSignal.timeout(4000) }).catch(() => null),
      fetch(`${firebaseConfig.databaseURL}/msdn/v3/publicMarketplace.json`, { redirect: "manual", signal: AbortSignal.timeout(4000) }).catch(() => null),
      (async () => {
        try {
          const { firebaseAdmin } = await import("@/lib/firebase-admin.server");
          const admin = await firebaseAdmin();
          return await admin.read("msdn/v3/publicEbooks", productsNodeSchema);
        } catch {
          return null;
        }
      })(),
    ]);
    const shopNode = shopResponse?.ok ? productsNodeSchema.safeParse(await shopResponse.json()) : null;
    const marketplaceNode = marketplaceResponse?.ok ? productsNodeSchema.safeParse(await marketplaceResponse.json()) : null;
    const merged = new Map<string, PublicProduct>();
    if (marketplaceNode?.success) {
      for (const item of publicMarketplaceProducts(marketplaceNode.data)) merged.set(item.id, item);
    }
    if (ebookNode !== null) {
      for (const item of publicMemberEbooks(ebookNode)) merged.set(item.id, item);
    }
    if (shopNode?.success) {
      for (const item of publicProducts(shopNode.data)) merged.set(item.id, item);
    }
    cache = { items: [...merged.values()].slice(0, MAX_ITEMS), at: Date.now() };
    return cache.items;
  } catch {
    return cache?.items ?? [];
  }
}

function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function fcfa(value: number): string {
  return `${Math.round(value).toLocaleString("fr-FR").replaceAll(/\s/gu, " ")} FCFA`;
}

export function filterProducts(items: Array<PublicProduct>, query: string): Array<PublicProduct> {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    return items;
  }
  return items.filter((item) =>
    `${item.title} ${item.description} ${item.store}`.toLowerCase().includes(needle),
  );
}

// ---------------------------------------------------------------------------------------------
// Public pages: catalogue, product, department (« rayon »), country and Africa hub.
// One shared layout so every page a search engine reads has the same MS CHOP look.
// ---------------------------------------------------------------------------------------------

export interface Department {
  slug: string;
  type: string;
  label: string;
  title: string;
  intro: string;
  keywords: string;
}

export const DEPARTMENTS: ReadonlyArray<Department> = [
  {
    slug: "ebooks",
    type: "ebook",
    label: "E-books",
    title: "E-books et guides PDF en français",
    intro:
      "Guides pratiques, livres numériques et méthodes pas à pas écrits par des entrepreneurs africains : vente sur WhatsApp, business en ligne, gestion d’argent, marketing. Vous payez par Mobile Money et recevez votre e-book par e-mail juste après la confirmation du paiement.",
    keywords: "acheter ebook Afrique, ebook business en ligne, guide PDF WhatsApp, livre numérique FCFA",
  },
  {
    slug: "formations",
    type: "formation",
    label: "Formations",
    title: "Formations en ligne payables par Mobile Money",
    intro:
      "Apprenez un métier du digital, lancez votre commerce ou développez vos ventes avec des formations créées par les membres MS Digital Network. Accès après paiement confirmé, à votre rythme, depuis votre téléphone.",
    keywords: "formation en ligne Afrique, formation marketing digital, formation business Mobile Money, apprendre en ligne Niger",
  },
  {
    slug: "numerique",
    type: "fichier",
    label: "Produits numériques",
    title: "Fichiers, modèles et produits numériques",
    intro:
      "Modèles prêts à l’emploi, visuels, documents et outils à télécharger. Le fichier reste disponible dans « Mes achats » après le paiement.",
    keywords: "produit numérique Afrique, modèle à télécharger, fichier numérique FCFA, vendre produit numérique",
  },
  {
    slug: "services",
    type: "service",
    label: "Services",
    title: "Services et prestations sur mesure",
    intro:
      "Design, rédaction, création de site, gestion de pages, accompagnement : commandez une prestation à un vendeur vérifié. Le vendeur n’est payé qu’après votre confirmation.",
    keywords: "prestataire digital Afrique, freelance Niger, service design logo, création site web Afrique",
  },
  {
    slug: "produits",
    type: "physique",
    label: "Produits livrés",
    title: "Produits livrés chez vous, suivis étape par étape",
    intro:
      "Vêtements, accessoires, téléphones et articles du quotidien vendus par des boutiques africaines. Livraison suivie avec un livreur partenaire et paiement protégé jusqu’à la réception.",
    keywords: "boutique en ligne Afrique, achat en ligne livraison, vente en ligne Niger, marketplace produits Afrique",
  },
];

const CSS = `*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;font:16px/1.65 "Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#16233b;background:#f3f6fc}a{color:#155eef}img,video{max-width:100%;display:block}.wrap{max-width:1120px;margin:0 auto;padding:0 18px}.top{position:sticky;top:0;z-index:5;background:rgba(11,18,46,.94);backdrop-filter:blur(10px);color:#fff}.top .wrap{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:60px}.brand{display:flex;align-items:center;gap:10px;color:#fff;text-decoration:none;font-weight:800;letter-spacing:-.01em}.brand img{width:36px;height:36px;border-radius:10px}.brand small{display:block;font-weight:600;font-size:11px;color:#9fb6e6;letter-spacing:.02em}@media(max-width:520px){.brand small{display:none}}.nav{display:flex;gap:6px;overflow-x:auto;padding:8px 0 12px;scrollbar-width:none}.nav::-webkit-scrollbar{display:none}.nav a{flex:none;padding:7px 13px;border-radius:999px;background:#fff;border:1px solid #d6e2f5;color:#0b1f44;font-size:13.5px;font-weight:700;text-decoration:none}.nav a[aria-current]{background:#0b1f44;color:#fff;border-color:#0b1f44}.hero{background:radial-gradient(900px 380px at 85% -10%,#2b6bff55,transparent 60%),linear-gradient(160deg,#0b122e,#12245a 60%,#155eef);color:#fff;padding:34px 0 38px}.hero h1{font-family:Sora,"Plus Jakarta Sans",system-ui,sans-serif;font-size:clamp(27px,6vw,46px);line-height:1.08;letter-spacing:-.025em;margin:10px 0 12px;max-width:820px}.hero p{max-width:720px;margin:0;color:#d5e1fb;font-size:clamp(15px,2.4vw,18px)}.tag{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.22);font-size:12.5px;font-weight:700;color:#ffd666}.crumbs{font-size:13px;color:#b9cbf2;margin-bottom:6px}.crumbs a{color:#dbe6ff}.search{display:flex;gap:8px;margin-top:20px;max-width:640px}.search input{flex:1;min-width:0;height:50px;padding:0 16px;border:0;border-radius:14px;font:inherit;color:#16233b}.btn{white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:48px;padding:10px 18px;border-radius:14px;background:#ffb703;color:#0b122e;font:inherit;font-weight:800;text-decoration:none;border:0;cursor:pointer}.btn.blue{background:#155eef;color:#fff}.btn.ghost{background:#fff;color:#0b1f44;border:1px solid #cfdcf3}.btn.small{min-height:42px;padding:8px 14px;border-radius:12px;font-size:14px}main{padding:26px 0 40px}h2{font-family:Sora,"Plus Jakarta Sans",system-ui,sans-serif;font-size:clamp(21px,3.6vw,28px);line-height:1.2;letter-spacing:-.015em;color:#0b1f44;margin:34px 0 12px}.lead{color:#51627d;margin:0 0 16px;max-width:760px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}@media(min-width:700px){.grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}}@media(min-width:1000px){.grid{grid-template-columns:repeat(4,minmax(0,1fr))}}.card{display:flex;flex-direction:column;background:#fff;border:1px solid #dde7f6;border-radius:18px;overflow:hidden;transition:transform .25s ease,box-shadow .25s ease}.card:hover{transform:translateY(-4px);box-shadow:0 20px 36px -20px rgba(21,94,239,.55)}.card .pic{aspect-ratio:1/1;background:linear-gradient(135deg,#e6eeff,#f7f9ff);display:grid;place-items:center;color:#8aa2cf;font-weight:800;font-size:13px}.card .pic img{width:100%;height:100%;object-fit:cover}.card .in{display:flex;flex-direction:column;gap:4px;padding:11px 12px 13px;flex:1}.card h3{font-size:14.5px;line-height:1.3;margin:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.card h3 a{color:#0b1f44;text-decoration:none}.store{font-size:12.5px;color:#6b7c97;margin:0}.price{font-size:17px;font-weight:800;color:#e4572e;margin:auto 0 6px;padding-top:6px}.card .btn{width:100%}.chips{display:flex;flex-wrap:wrap;gap:8px}.chips a{display:inline-flex;align-items:center;gap:6px;padding:8px 13px;border-radius:999px;background:#fff;border:1px solid #d6e2f5;color:#0b1f44;font-size:14px;font-weight:600;text-decoration:none}.chips a:hover{border-color:#155eef;color:#155eef}.steps{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));padding:0;margin:0;list-style:none}.steps li{background:#fff;border:1px solid #dde7f6;border-radius:18px;padding:16px}.steps b{display:block;color:#0b1f44;font-size:16px;margin-bottom:4px}.steps span{color:#51627d;font-size:14.5px}.pay{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 0;padding:0;list-style:none}.pay{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr))}.pay li{display:grid;gap:5px;justify-items:center;padding:8px;border-radius:14px;background:#fff;border:1px solid #dbe5f5;color:#16233b;font-size:11.5px;font-weight:700;text-align:center;line-height:1.25}.pay img{width:100%;max-width:120px;height:44px;object-fit:contain}.faq details{background:#fff;border:1px solid #dde7f6;border-radius:14px;padding:13px 16px;margin-bottom:8px}.faq summary{font-weight:700;color:#0b1f44;cursor:pointer}.faq p{margin:8px 0 0;color:#51627d}.product{display:grid;gap:22px}@media(min-width:820px){.product{grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start}}.product .shot{border-radius:22px;overflow:hidden;background:#fff;border:1px solid #dde7f6;aspect-ratio:1/1;display:grid;place-items:center;color:#8aa2cf;font-weight:800}.product .shot img{width:100%;height:100%;object-fit:cover}.product .big{font-size:30px;font-weight:800;color:#e4572e;margin:6px 0 12px}.box{background:#fff;border:1px solid #dde7f6;border-radius:18px;padding:18px}.film{border-radius:22px;overflow:hidden;box-shadow:0 30px 60px -30px rgba(11,18,46,.6);margin-top:22px;max-width:760px;aspect-ratio:16/9;background:#0b122e}.film video{width:100%;height:100%;object-fit:cover}footer{background:#0b122e;color:#b6c4e4;font-size:13.5px;padding:26px 0 34px}footer a{color:#fff}footer .cols{display:flex;flex-wrap:wrap;gap:8px 18px;margin-bottom:12px}@media(prefers-reduced-motion:reduce){.card{transition:none}.card:hover{transform:none}}`;

const PAY_BRANDS: Array<[string, string]> = [
  ["mtn-momo", "MTN MoMo"],
  ["moov-money", "Moov Money"],
  ["airtel-money", "Airtel Money"],
  ["orange-money", "Orange Money"],
  ["wave", "Wave"],
  ["mixx-by-yas", "Mixx by Yas (ex T-Money)"],
  ["mynita", "MyNITA (Niger)"],
  ["amanata", "AmanaTa (Niger)"],
];
// Official logos of the accepted means, with the name kept as text for readers and search engines.
const PAY_LIST = `<ul class="pay">${PAY_BRANDS.map(([file, label]) => `<li><img src="/shop/logos/payment/${file}.webp" alt="" width="320" height="128" loading="lazy" decoding="async"><span>${label}</span></li>`).join("")}</ul>`;

interface PageMeta {
  title: string;
  description: string;
  path: string;
  keywords?: string;
  index?: boolean;
  image?: string;
  jsonLd?: Array<unknown>;
  active?: string;
}

function ld(value: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(value).replaceAll("<", String.raw`\u003c`)}</script>`;
}

function breadcrumb(trail: Array<[string, string]>): unknown {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map(([name, path], index) => ({
      "@type": "ListItem",
      position: index + 1,
      name,
      item: `${ORIGIN}${path}`,
    })),
  };
}

function layout(meta: PageMeta, hero: string, body: string): string {
  const url = `${ORIGIN}${meta.path}`;
  const image = meta.image ?? `${ORIGIN}/og-image.png`;
  const robots = meta.index === false ? "noindex,follow" : "index,follow,max-image-preview:large,max-snippet:-1";
  const nav: Array<[string, string]> = [
    ["Catalogue", "/shop/catalogue"],
    ...DEPARTMENTS.map((d): [string, string] => [d.label, `/shop/rayon/${d.slug}`]),
    ["Afrique", "/shop/afrique"],
  ];
  const links = nav
    .map(([label, href]) => `<a href="${href}"${meta.active === href ? ' aria-current="page"' : ""}>${esc(label)}</a>`)
    .join("");
  const scripts = (meta.jsonLd ?? []).map(ld).join("");
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(meta.title)}</title><meta name="description" content="${esc(meta.description)}">${meta.keywords === undefined ? "" : `<meta name="keywords" content="${esc(meta.keywords)}">`}<meta name="robots" content="${robots}"><link rel="canonical" href="${esc(url)}"><meta property="og:type" content="website"><meta property="og:locale" content="fr_FR"><meta property="og:site_name" content="MS CHOP · MS Digital Network"><meta property="og:title" content="${esc(meta.title)}"><meta property="og:description" content="${esc(meta.description)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(meta.title)}"><meta name="twitter:description" content="${esc(meta.description)}"><meta name="twitter:image" content="${esc(image)}"><meta name="theme-color" content="#0b122e"><link rel="icon" href="/shop/favicon.png"><link rel="manifest" href="/shop/manifest.webmanifest"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&family=Sora:wght@700;800&display=swap">${scripts}<style>${CSS}</style></head><body><div class="top"><div class="wrap"><a class="brand" href="/shop/"><img src="/shop/icons/icon-192.png" alt="" width="36" height="36"><span>MS CHOP<small>Achetez malin. Vendez partout.</small></span></a><a class="btn small" href="/shop/">Ouvrir la boutique</a></div></div><header class="hero"><div class="wrap">${hero}</div></header><main><div class="wrap"><nav class="nav" aria-label="Rayons MS CHOP">${links}</nav>${body}</div></main><footer><div class="wrap"><div class="cols"><a href="/shop/">MS CHOP</a><a href="/shop/catalogue">Catalogue</a><a href="/shop/afrique">54 pays d’Afrique</a><a href="${ORIGIN}/utilisateur/">Espace Membres</a><a href="${ORIGIN}/conseils/">Conseils</a><a href="${ORIGIN}/applications/">Applications</a><a href="${ORIGIN}/about.html">À propos</a><a href="${ORIGIN}/help.html">Aide</a></div>© 2026 MS Digital Network · Fondateur : Abou Sofiane Mahamane Sani Sady · Domaine officiel unique : msdigitalnetwork.site · support@msdigitalnetwork.site</div></footer></body></html>`;
}

function productPath(id: string): string {
  return `/shop/produit/${encodeURIComponent(id)}`;
}

function productCard(item: PublicProduct): string {
  const page = `${ORIGIN}${productPath(item.id)}`;
  const buy = `${ORIGIN}/shop/?produit=${encodeURIComponent(item.id)}`;
  const picture =
    item.image === ""
      ? `<span>MS CHOP</span>`
      : `<img src="${esc(item.image)}" alt="${esc(item.title)}" loading="lazy" width="320" height="320">`;
  return `<article class="card"><a class="pic" href="${esc(page)}" aria-label="${esc(item.title)}">${picture}</a><div class="in"><h3><a href="${esc(page)}">${esc(item.title)}</a></h3><p class="store">${esc(item.store)}</p><p class="store">${esc(item.description)}</p><p class="price">${esc(fcfa(item.price))}</p><a class="btn blue small" href="${esc(buy)}">Voir dans MS CHOP →</a></div></article>`;
}

function grid(items: Array<PublicProduct>, empty: string): string {
  return items.length === 0 ? `<p class="lead">${empty}</p>` : `<div class="grid">${items.map(productCard).join("")}</div>`;
}

function itemList(name: string, items: Array<PublicProduct>): unknown {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    numberOfItems: items.length,
    itemListElement: items.slice(0, 60).map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      item: productSchema(item),
    })),
  };
}

function productSchema(item: PublicProduct): unknown {
  return {
    "@type": "Product",
    name: item.title,
    description: item.description === "" ? item.title : item.description,
    url: `${ORIGIN}${productPath(item.id)}`,
    image: item.image === "" ? `${ORIGIN}/og-image.png` : item.image,
    brand: { "@type": "Brand", name: item.store },
    offers: {
      "@type": "Offer",
      url: `${ORIGIN}${productPath(item.id)}`,
      price: Math.round(item.price),
      priceCurrency: "XOF",
      availability: "https://schema.org/InStock",
      seller: { "@type": "Organization", name: item.store },
    },
  };
}

const HOW = `<h2>Comment acheter sur MS CHOP</h2><ol class="steps"><li><b>1. Choisissez</b><span>Parcourez les rayons ou cherchez par mot, par la voix ou avec une photo.</span></li><li><b>2. Payez par Mobile Money</b><span>Le paiement est confirmé par nos soins avant toute activation.</span></li><li><b>3. Recevez</b><span>E-book par e-mail tout de suite, colis suivi étape par étape avec un livreur partenaire.</span></li><li><b>4. Confirmez</b><span>Le vendeur n’est payé qu’après la livraison ou votre confirmation.</span></li></ol><h2>Moyens de paiement acceptés</h2><p class="lead">Mobile Money dans toute l’Afrique. MyNITA et AmanaTa sont réservés aux numéros du Niger (+227).</p>${PAY_LIST}`;

function departmentChips(): string {
  return `<div class="chips">${DEPARTMENTS.map((d) => `<a href="/shop/rayon/${d.slug}">${esc(d.label)}</a>`).join("")}<a href="/shop/afrique">🌍 Par pays</a></div>`;
}

export function renderCatalogue(items: Array<PublicProduct>, query: string): string {
  const shown = filterProducts(items, query);
  const searching = query.trim() !== "";
  const title = searching
    ? `« ${query.trim().slice(0, 60)} » — recherche sur MS CHOP`
    : "Catalogue MS CHOP — e-books, formations, services et produits en Afrique";
  const description =
    "Catalogue public de MS CHOP, la marketplace de MS Digital Network : e-books, formations, services et produits, prix en FCFA, paiement protégé par Mobile Money, MyNITA et AmanaTa.";
  const hero = `<span class="tag">★ Marketplace de toute l’Afrique</span><h1>${searching ? esc(title) : "Catalogue MS CHOP : e-books, formations, services et produits"}</h1><p>Achetez malin. Vendez partout. Prix en FCFA, paiement protégé : le vendeur n’est payé qu’après la livraison ou votre confirmation.</p><form class="search" method="get" action="/shop/catalogue" role="search"><input type="search" name="q" value="${esc(query.trim().slice(0, 80))}" placeholder="Rechercher un e-book, une formation, un produit…" aria-label="Rechercher dans MS CHOP"><button class="btn" type="submit">Rechercher</button></form>`;
  const empty = searching
    ? "Aucun produit ne correspond à cette recherche pour le moment."
    : "Les produits publiés par les vendeurs apparaissent ici. Ouvrez MS CHOP pour découvrir les boutiques.";
  const body = `<h2>${String(shown.length)} produit${shown.length > 1 ? "s" : ""} affiché${shown.length > 1 ? "s" : ""}</h2>${grid(shown, empty)}<h2>Parcourir par rayon</h2>${departmentChips()}${HOW}`;
  return layout(
    {
      title,
      description,
      path: "/shop/catalogue",
      index: !searching,
      active: "/shop/catalogue",
      keywords:
        "MS CHOP, catalogue MS CHOP, marketplace Afrique, acheter ebook Afrique, formation en ligne Mobile Money, boutique en ligne Niger, vendre en ligne Afrique",
      jsonLd: [
        itemList("Catalogue MS CHOP", shown),
        breadcrumb([
          ["MS CHOP", "/shop/"],
          ["Catalogue", "/shop/catalogue"],
        ]),
      ],
    },
    hero,
    body,
  );
}

export function renderProduct(items: Array<PublicProduct>, id: string): string | null {
  const item = items.find((x) => x.id === id);
  if (item === undefined) {
    return null;
  }
  const department = DEPARTMENTS.find((d) => d.type === item.type);
  const buy = `${ORIGIN}/shop/?produit=${encodeURIComponent(item.id)}`;
  const others = items.filter((x) => x.id !== item.id && (x.type === item.type || x.store === item.store)).slice(0, 8);
  const trail: Array<[string, string]> = [
    ["MS CHOP", "/shop/"],
    ["Catalogue", "/shop/catalogue"],
    ...(department === undefined ? [] : [[department.label, `/shop/rayon/${department.slug}`] as [string, string]]),
    [item.title, productPath(item.id)],
  ];
  const crumbs = trail
    .slice(0, -1)
    .map(([name, path]) => `<a href="${path}">${esc(name)}</a>`)
    .join(" › ");
  const hero = `<p class="crumbs">${crumbs}</p><h1>${esc(item.title)}</h1><p>Vendu par ${esc(item.store)} sur MS CHOP · ${esc(fcfa(item.price))} · paiement protégé par Mobile Money.</p>`;
  const shot = item.image === "" ? "<span>MS CHOP</span>" : `<img src="${esc(item.image)}" alt="${esc(item.title)}" width="640" height="640">`;
  const body = `<div class="product"><div class="shot">${shot}</div><div class="box"><p class="store">${esc(item.store)}${department === undefined ? "" : ` · ${esc(department.label)}`}</p><p class="big">${esc(fcfa(item.price))}</p><p>${esc(item.description === "" ? item.title : item.description)}</p><p><a class="btn" href="${esc(buy)}">Acheter dans MS CHOP →</a></p>${PAY_LIST}<p class="store" style="margin-top:12px">Le vendeur n’est payé qu’après la livraison ou votre confirmation. Réclamation possible sous 14 jours.</p></div></div>${others.length === 0 ? "" : `<h2>Vous aimerez aussi</h2>${grid(others, "")}`}${HOW}`;
  return layout(
    {
      title: `${item.title} — ${fcfa(item.price)} | MS CHOP`,
      description: `${item.title}, vendu par ${item.store} sur MS CHOP à ${fcfa(item.price)}. ${item.description}`.slice(0, 300),
      path: productPath(item.id),
      image: item.image === "" ? `${ORIGIN}/og-image.png` : item.image,
      keywords: `${item.title}, ${item.store}, MS CHOP, acheter en ligne Afrique, Mobile Money`,
      jsonLd: [{ "@context": "https://schema.org", ...(productSchema(item) as object) }, breadcrumb(trail)],
    },
    hero,
    body,
  );
}

export function renderDepartment(items: Array<PublicProduct>, slug: string): string | null {
  const department = DEPARTMENTS.find((d) => d.slug === slug);
  if (department === undefined) {
    return null;
  }
  const shown = items.filter((x) => x.type === department.type);
  const path = `/shop/rayon/${department.slug}`;
  const hero = `<p class="crumbs"><a href="/shop/">MS CHOP</a> › <a href="/shop/catalogue">Catalogue</a></p><h1>${esc(department.title)}</h1><p>${esc(department.intro)}</p>`;
  const body = `<h2>${esc(department.label)} disponibles</h2>${grid(shown, "Les vendeurs publient de nouvelles offres chaque semaine. Ouvrez MS CHOP pour voir toutes les boutiques.")}<h2>Autres rayons</h2>${departmentChips()}${HOW}`;
  return layout(
    {
      title: `${department.title} | MS CHOP`,
      description: department.intro.slice(0, 300),
      path,
      active: path,
      keywords: `${department.keywords}, MS CHOP`,
      jsonLd: [
        itemList(`${department.label} — MS CHOP`, shown),
        breadcrumb([
          ["MS CHOP", "/shop/"],
          ["Catalogue", "/shop/catalogue"],
          [department.label, path],
        ]),
      ],
    },
    hero,
    body,
  );
}

function countryChips(): string {
  return `<div class="chips">${AFRICAN_COUNTRIES.map((c) => `<a href="/shop/pays/${countrySlug(c)}">${flagOf(c.code)} ${esc(c.name)}</a>`).join("")}</div>`;
}

function countryPayments(country: AfricanCountry): string {
  return country.code === "NE"
    ? "Mobile Money (Airtel Money, Moov Money, Orange Money), MyNITA et AmanaTa avec un numéro du Niger (+227)"
    : `Mobile Money avec un numéro ${country.dial} (selon les opérateurs disponibles dans le pays)`;
}

export function renderCountry(items: Array<PublicProduct>, slug: string): string | null {
  const country = countryFromSlug(slug);
  if (country === null) {
    return null;
  }
  const path = `/shop/pays/${countrySlug(country)}`;
  const name = country.name;
  const digital = items.filter((x) => x.type !== "physique").slice(0, 24);
  const hero = `<p class="crumbs"><a href="/shop/">MS CHOP</a> › <a href="/shop/afrique">Afrique</a></p><span class="tag">${flagOf(country.code)} ${esc(name)} · Afrique ${esc(country.region === "Australe" ? "australe" : `du ${country.region}`)}</span><h1>Acheter et vendre en ligne — ${esc(name)}</h1><p>MS CHOP est ouvert aux acheteurs et aux vendeurs : ${esc(name)} (${esc(country.dial)}). E-books, formations et services disponibles tout de suite ; produits livrés selon les zones desservies par les boutiques.</p>`;
  const faq: Array<[string, string]> = [
    [`Comment payer sur MS CHOP — ${name} ?`, `Par ${countryPayments(country)}. Rien n’est activé avant la confirmation du paiement.`],
    [`Puis-je ouvrir une boutique — ${name} ?`, "Oui. Créez votre compte MS Digital Network, ouvrez votre boutique, ajoutez vos produits et partagez votre lien. Vous êtes payé après la livraison ou la confirmation de l’acheteur."],
    ["Quand le vendeur reçoit-il l’argent ?", "Jamais avant la livraison : à la confirmation de réception, 7 jours après l’expédition d’un colis ou 3 jours après l’achat d’un fichier numérique."],
  ];
  const body = `<h2>Disponible tout de suite — ${esc(name)}</h2><p class="lead">Les produits numériques sont livrés par e-mail, partout, dès que le paiement est confirmé.</p>${grid(digital, "Les vendeurs publient de nouvelles offres chaque semaine. Ouvrez MS CHOP pour voir toutes les boutiques.")}<h2>Payer — ${esc(name)}</h2><p class="lead">${esc(countryPayments(country))}.</p><h2>Questions fréquentes</h2><div class="faq">${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div><h2>Rayons</h2>${departmentChips()}<h2>Autres pays d’Afrique</h2>${countryChips()}`;
  return layout(
    {
      title: `MS CHOP ${name} — acheter et vendre en ligne, paiement Mobile Money`,
      description: `Marketplace MS CHOP — ${name} : e-books, formations, services et produits en FCFA. Paiement protégé par ${countryPayments(country)}. Ouvrez votre boutique en ligne.`.slice(0, 300),
      path,
      active: "/shop/afrique",
      keywords: `marketplace ${name}, boutique en ligne ${name}, vendre en ligne ${name}, acheter ebook ${name}, Mobile Money ${name}, MS CHOP ${name}`,
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
        },
        breadcrumb([
          ["MS CHOP", "/shop/"],
          ["Afrique", "/shop/afrique"],
          [name, path],
        ]),
      ],
    },
    hero,
    body,
  );
}

export function renderAfrica(items: Array<PublicProduct>): string {
  const regions: Array<[AfricanCountry["region"], string]> = [
    ["Ouest", "Afrique de l’Ouest"],
    ["Centre", "Afrique centrale"],
    ["Est", "Afrique de l’Est"],
    ["Nord", "Afrique du Nord"],
    ["Australe", "Afrique australe"],
  ];
  const hero = `<span class="tag">🌍 54 pays</span><h1>MS CHOP, la marketplace de toute l’Afrique</h1><p>Une seule boutique pour acheter et vendre e-books, formations, services et produits, du Niger à l’Afrique du Sud. Paiement protégé par Mobile Money.</p><div class="film"><video src="/shop/media/shop.mp4" poster="/shop/media/shop-poster.jpg" autoplay muted loop playsinline preload="metadata" aria-label="Une vendeuse prépare une commande MS CHOP"></video></div>`;
  const blocks = regions
    .map(([region, label]) => `<h2>${label}</h2><div class="chips">${AFRICAN_COUNTRIES.filter((c) => c.region === region).map((c) => `<a href="/shop/pays/${countrySlug(c)}">${flagOf(c.code)} ${esc(c.name)}</a>`).join("")}</div>`)
    .join("");
  const body = `${blocks}<h2>Les meilleures offres du moment</h2>${grid(items.slice(0, 12), "Ouvrez MS CHOP pour découvrir les boutiques.")}${HOW}`;
  return layout(
    {
      title: "MS CHOP Afrique — la marketplace des 54 pays | MS Digital Network",
      description:
        "Achetez et vendez dans les 54 pays d’Afrique avec MS CHOP : e-books, formations, services et produits, paiement protégé par Mobile Money, MyNITA et AmanaTa (Niger).",
      path: "/shop/afrique",
      active: "/shop/afrique",
      keywords: "marketplace Afrique, e-commerce Afrique, vendre en ligne Afrique, boutique en ligne Afrique francophone, Mobile Money Afrique, MS CHOP",
      jsonLd: [
        breadcrumb([
          ["MS CHOP", "/shop/"],
          ["Afrique", "/shop/afrique"],
        ]),
      ],
    },
    hero,
    body,
  );
}

export function renderSitemap(items: Array<PublicProduct>, today: string): string {
  const urls: Array<[string, string, string]> = [
    ["/shop/", "daily", "1.0"],
    ["/shop/catalogue", "daily", "0.9"],
    ["/shop/afrique", "weekly", "0.8"],
    ...DEPARTMENTS.map((d): [string, string, string] => [`/shop/rayon/${d.slug}`, "daily", "0.8"]),
    ...AFRICAN_COUNTRIES.map((c): [string, string, string] => [`/shop/pays/${countrySlug(c)}`, "weekly", "0.6"]),
    ...items.map((item): [string, string, string] => [productPath(item.id), "weekly", "0.7"]),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls
    .map(([path, freq, priority]) => `<url><loc>${esc(`${ORIGIN}${path}`)}</loc><lastmod>${today}</lastmod><changefreq>${freq}</changefreq><priority>${priority}</priority></url>`)
    .join("")}</urlset>`;
}

function html(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": status === 200 ? "public, max-age=300" : "no-store" },
  });
}

export async function catalogueResponse(query: string): Promise<Response> {
  return html(renderCatalogue(await loadProducts(), query));
}

/** Server-rendered public pages under /shop/. Returns null when the path is not one of them. */
export async function publicPageResponse(pathname: string): Promise<Response | null> {
  const path = pathname.replace(/\/+$/u, "");
  if (path === "/shop/sitemap.xml") {
    const xml = renderSitemap(await loadProducts(), new Date().toISOString().slice(0, 10));
    return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=1800" } });
  }
  if (path === "/shop/afrique") {
    return html(renderAfrica(await loadProducts()));
  }
  const match = /^\/shop\/(produit|rayon|pays)\/([^/]{1,200})$/u.exec(path);
  if (match === null) {
    return null;
  }
  let key = "";
  try {
    key = decodeURIComponent(match[2] ?? "");
  } catch {
    return null;
  }
  const items = await loadProducts();
  const page =
    match[1] === "produit" ? renderProduct(items, key) : match[1] === "rayon" ? renderDepartment(items, key) : renderCountry(items, key);
  if (page !== null) {
    return html(page);
  }
  // Unknown product, department or country: a real 404 that still leads somewhere useful.
  return html(
    layout(
      { title: "Page introuvable | MS CHOP", description: "Cette page MS CHOP n’existe pas ou n’est plus disponible.", path: "/shop/catalogue", index: false },
      `<h1>Cette page n’est plus disponible</h1><p>Le produit a peut-être été retiré par son vendeur. Le catalogue complet reste ouvert.</p>`,
      `<p><a class="btn blue" href="/shop/catalogue">Voir le catalogue</a></p>${departmentChips()}`,
    ),
    404,
  );
}
