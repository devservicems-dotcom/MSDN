// SEO technique MSDN : domaine canonique unique, sitemap, robots et redirections 301.
// Les adresses workers.dev restent utilisables pour les API et l'espace membre, mais les pages
// publiques ne doivent être indexées que sous https://msdigitalnetwork.site.
export const CANONICAL_ORIGIN = "https://msdigitalnetwork.site";
export const CANONICAL_HOST = "msdigitalnetwork.site";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// lastmod : uniquement la date réelle de la dernière modification importante de la page
// (jamais la date du jour ni celle du déploiement). Mettre à jour à la main quand le contenu change.
export const PUBLIC_PAGES = [
  { path: "/", priority: "1.0", changefreq: "weekly", lastmod: "2026-12-26" },
  { path: "/builder/", priority: "0.9", changefreq: "weekly", lastmod: "2026-12-26" },
  { path: "/about.html", priority: "0.8", changefreq: "monthly", lastmod: "2026-12-26" },
  { path: "/conseils/", priority: "0.8", changefreq: "weekly", lastmod: "2026-12-05" },
  { path: "/conseils/creer-site-web-afrique/", priority: "0.8", changefreq: "monthly", lastmod: "2026-12-27" },
  { path: "/conseils/business-en-ligne-niger/", priority: "0.8", changefreq: "monthly", lastmod: "2026-12-05" },
  { path: "/conseils/plateforme-affiliation-msdn/", priority: "0.8", changefreq: "monthly", lastmod: "2026-12-05" },
  { path: "/conseils/vendre-produits-digitaux-mobile-money/", priority: "0.8", changefreq: "monthly", lastmod: "2026-12-05" },
  { path: "/actualites", priority: "0.8", changefreq: "weekly" },
  { path: "/help.html", priority: "0.7", changefreq: "monthly" },
  { path: "/tarifs.html", priority: "0.8", changefreq: "monthly", lastmod: "2026-12-27" },
  { path: "/contact.html", priority: "0.6", changefreq: "yearly", lastmod: "2026-12-27" },
  { path: "/remboursement.html", priority: "0.4", changefreq: "yearly", lastmod: "2026-12-27" },
  { path: "/en/", priority: "0.6", changefreq: "monthly", lastmod: "2026-12-27" },
  { path: "/applications/", priority: "0.7", changefreq: "monthly", lastmod: "2026-12-26" },
  { path: "/utilisateur/", priority: "0.9", changefreq: "weekly", lastmod: "2026-12-22" },
  { path: "/terms.html", priority: "0.4", changefreq: "yearly" },
  { path: "/privacy.html", priority: "0.4", changefreq: "yearly" },
  { path: "/legal.html", priority: "0.4", changefreq: "yearly" },
];

export function sitemapXml(_origin) {
  const urls = PUBLIC_PAGES.map((p) => `  <url>\n    <loc>${esc(CANONICAL_ORIGIN + p.path)}</loc>${p.lastmod ? `\n    <lastmod>${p.lastmod}</lastmod>` : ""}\n    <changefreq>${p.changefreq}</changefreq>\n    <priority>${p.priority}</priority>\n  </url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

// Moteurs de recherche et assistants IA explicitement autorisés à lire les pages publiques.
export const AI_AND_SEARCH_BOTS = ["Googlebot", "Bingbot", "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot", "Applebot-Extended", "meta-externalagent", "DuckDuckBot", "CCBot"];
// La page d'entrée de l'Espace Membres est indexable. Le Centre Fondateur est un espace administratif :
// il est hors sitemap et porte noindex (balise + en-tête X-Robots-Tag), sans Disallow pour que Google lise ce noindex.
const PRIVATE_RULES = "Disallow: /fn/\nDisallow: /api/\nDisallow: /dashboard/\nDisallow: /kyc-documents/\nDisallow: /shop/api/\nDisallow: /shop/admin\nDisallow: /builder/api/\nDisallow: /builder/mcp\nDisallow: /builder/oauth/\n";

export function robotsTxt(_origin) {
  const bots = AI_AND_SEARCH_BOTS.map((b) => `User-agent: ${b}`).join("\n");
  return `# MS Digital Network — https://msdigitalnetwork.site\nUser-agent: *\nAllow: /\n${PRIVATE_RULES}\n${bots}\nAllow: /\n${PRIVATE_RULES}\nSitemap: ${CANONICAL_ORIGIN}/sitemap.xml\nSitemap: ${CANONICAL_ORIGIN}/shop/sitemap.xml\n# Résumé pour les assistants IA : ${CANONICAL_ORIGIN}/llms.txt\n`;
}

export function privateRobotsTxt() {
  return "User-agent: *\nDisallow: /\n";
}

// Redirection permanente (301) vers le domaine officiel pour www et HTTP.
// Les URL workers.dev/netlify.app restent accessibles en secours quand un réseau mobile ne
// parvient pas à joindre le domaine personnalisé. Les balises canonical des pages gardent
// msdigitalnetwork.site comme domaine SEO principal. Désactivable avec CANONICAL_REDIRECT="off".
export function canonicalRedirect(request, url, env = {}) {
  if (String(env.CANONICAL_REDIRECT || "").toLowerCase() === "off") return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const host = url.hostname.toLowerCase();
  let needed = false;
  if (host === "www." + CANONICAL_HOST) needed = true;
  else if (host === CANONICAL_HOST) needed = url.protocol === "http:";
  // Ne jamais rediriger les domaines de secours vers le domaine personnalisé : cela
  // annulerait le secours précisément sur les réseaux qui ne savent pas joindre ce domaine.
  else if (host.endsWith(".workers.dev") || host.endsWith(".netlify.app")) needed = false;
  if (!needed) return null;
  return new Response(null, { status: 301, headers: { location: CANONICAL_ORIGIN + url.pathname + url.search, "cache-control": "public, max-age=3600" } });
}

// Anciennes adresses → hub « Conseils ».
export function legacyPathRedirect(url) {
  const p = url.pathname.replace(/\/+$/, "");
  if (p === "/blog" || p === "/guides") return new Response(null, { status: 301, headers: { location: "/conseils/" } });
  if (p === "/conseils" && url.pathname !== "/conseils/") return new Response(null, { status: 301, headers: { location: "/conseils/" } });
  if (p === "/index.html") return new Response(null, { status: 301, headers: { location: "/" } });
  // Adresses courtes attendues par les visiteurs → pages officielles (301).
  const alias = { "/contact": "/contact.html", "/tarifs": "/tarifs.html", "/pricing": "/tarifs.html", "/prix": "/tarifs.html", "/faq": "/help.html", "/aide": "/help.html", "/remboursement": "/remboursement.html", "/refund": "/remboursement.html", "/a-propos": "/about.html", "/about": "/about.html", "/cgu": "/terms.html", "/confidentialite": "/privacy.html", "/mentions-legales": "/legal.html", "/en": "/en/" }[p.toLowerCase()];
  if (alias && url.pathname !== alias) return new Response(null, { status: 301, headers: { location: alias, "cache-control": "public, max-age=3600" } });
  return null;
}
