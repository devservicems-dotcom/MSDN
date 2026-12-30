// Point d'entrée Cloudflare Workers : fonctions /fn/<nom> et /api/v1/*, statiques depuis public/.
import h_activate_for_member from '../server/activate-for-member.js';
import h_my_chariow from '../server/my-chariow.js';
import h_chariow_sales_sync from '../server/chariow-sales-sync.js';
import h_content_submitted from '../server/content-submitted.js';
import { sitemapXml, robotsTxt, canonicalRedirect, legacyPathRedirect } from './seo.js';
import { growthPublic, growthSitemap } from './growth-public.js';
import h_withdrawal_receipt from '../server/withdrawal-receipt.js';
import h_ai_assistant from '../server/ai-assistant.js';
import h_ai_chat from '../server/ai-chat.js';
import h_status_delete from '../server/status-delete.js';
import h_chariow_checkout from '../server/chariow-checkout.js';
import h_chariow_status from '../server/chariow-status.js';
import h_chariow_products from '../server/chariow-products.js';
import h_cloud_delete from '../server/cloud-delete.js';
import h_cloud_sign from '../server/cloud-sign.js';
import h_health from '../server/health.js';
import h_notification_event from '../server/notification-event.js';
import h_notification_preferences from '../server/notification-preferences.js';
import h_reviews from '../server/reviews.js';
import h_leaderboard_sync from '../server/leaderboard-sync.js';
import h_live_gift from '../server/live-gift.js';
import h_live_token from '../server/live-token.js';
import h_ai_studio from '../server/ai-studio.js';
import h_ai_workshop from '../server/ai-workshop.js';
import h_drive_connect from '../server/drive-connect.js';
import h_telegram_connect from '../server/telegram-connect.js';
import h_telegram_webhook from '../server/telegram-webhook.js';
import h_automations from '../server/automations.js';
import h_member_code from '../server/member-code.js';
import h_payment_gateway from '../server/payment-gateway.js';
import h_payment_initiate from '../server/payment-initiate.js';
import h_payment_status from '../server/payment-status.js';
import h_payment_recover from '../server/payment-recover.js';
import h_moneyfusion_webhook from '../server/moneyfusion-webhook.js';
import h_photo from '../server/photo.js';
import h_delivery, { publicCourierHandler } from '../server/delivery.js';
import h_shop_short_link from '../server/shop-short-link.js';
import * as h_turnstile from '../server/turnstile.js';
import h_totp from '../server/totp.js';
import h_gmail_oauth from '../server/gmail-oauth.js';
import h_auth_email from '../server/auth-email.js';
import h_public_stats from '../server/public-stats.js';
import h_public_projects from '../server/public-projects.js';
import h_public_product from '../server/public-product.js';
import h_public_pass_plans from '../server/public-pass-plans.js';
import h_guest_checkout from '../server/guest-checkout.js';
import h_guest_status from '../server/guest-status.js';
import h_guest_download from '../server/guest-download.js';
import h_ebook_download from '../server/ebook-download.js';
import h_ai_dialogue from '../server/ai-dialogue.js';
import h_product_publish from '../server/product-publish.js';
import h_ebook_publish from '../server/ebook-publish.js';
import h_content_remove from '../server/content-remove.js';
import h_member_directory from '../server/member-directory.js';
import h_partner_badges from '../server/partner-badges.js';
import h_public_applications from '../server/public-applications.js';
import h_push_config from '../server/push-config.js';
import h_push_subscribe from '../server/push-subscribe.js';
import h_status_publish from '../server/status-publish.js';
import h_partner_apply from '../server/partner-apply.js';
import h_vcf_shared_download from '../server/vcf-shared-download.js';
import h_support_messages from '../server/support-messages.js';
import h_member_code_resolve from '../server/member-code-resolve.js';
import h_task_submission from '../server/task-submission.js';
import h_opportunity_apply from '../server/opportunity-apply.js';
import h_business_campaign_submit from '../server/business-campaign-submit.js';
import h_diffuseur_submit from '../server/diffuseur-submit.js';
import h_diffuseur_report from '../server/diffuseur-report.js';
import h_diffuseur_status_code from '../server/diffuseur-status-code.js';
import h_withdrawal_action from '../server/withdrawal-action.js';
import h_api_v1 from '../server/api-v1.js';
import { handleDeviceTrust } from '../server/_device-trust-api.js';
import { productionDeps } from '../server/_device-trust-deps.js';
import { memberCorsPolicy } from './cors-policy.js';

const HANDLERS = { 'my-chariow': h_my_chariow, 'chariow-sales-sync': h_chariow_sales_sync, 'content-submitted': h_content_submitted, 'withdrawal-receipt': h_withdrawal_receipt, 'member-code-resolve': h_member_code_resolve, 'support-messages': h_support_messages, 'api-v1': h_api_v1,
  'activate-for-member': h_activate_for_member, delivery: h_delivery, 'ai-assistant': h_ai_assistant, 'ai-chat': h_ai_chat, 'status-delete': h_status_delete,
  'chariow-checkout': h_chariow_checkout, 'chariow-status': h_chariow_status, 'chariow-products': h_chariow_products, 'cloud-delete': h_cloud_delete,
  'cloud-sign': h_cloud_sign,
  health: h_health, 'notification-event': h_notification_event, 'notification-preferences': h_notification_preferences, reviews: h_reviews, 'leaderboard-sync': h_leaderboard_sync, 'live-gift': h_live_gift, 'live-token': h_live_token,
  'ai-studio': h_ai_studio, 'ai-workshop': h_ai_workshop, 'drive-connect': h_drive_connect, 'telegram-connect': h_telegram_connect, 'telegram-webhook': h_telegram_webhook, automations: h_automations, 'member-code': h_member_code, 'payment-gateway': h_payment_gateway,
  'payment-initiate': h_payment_initiate, 'payment-status': h_payment_status, 'payment-recover': h_payment_recover, 'moneyfusion-webhook': h_moneyfusion_webhook, photo: h_photo, totp: h_totp, 'gmail-oauth': h_gmail_oauth, 'auth-email': h_auth_email, 'turnstile-config': h_turnstile.config, 'turnstile-verify': h_turnstile.verify,
  'public-stats': h_public_stats, 'public-projects': h_public_projects, 'public-pass-plans': h_public_pass_plans, 'public-product': h_public_product, 'guest-checkout': h_guest_checkout, 'guest-status': h_guest_status, 'guest-download': h_guest_download, 'ebook-download': h_ebook_download, 'ai-dialogue': h_ai_dialogue, 'product-publish': h_product_publish, 'ebook-publish': h_ebook_publish, 'content-remove': h_content_remove, 'member-directory': h_member_directory, 'partner-badges': h_partner_badges, 'public-applications': h_public_applications, 'push-config': h_push_config,
  'push-subscribe': h_push_subscribe, 'status-publish': h_status_publish, 'partner-apply': h_partner_apply, 'vcf-shared-download': h_vcf_shared_download, 'task-submission': h_task_submission, 'diffuseur-submit': h_diffuseur_submit, 'diffuseur-report': h_diffuseur_report, 'diffuseur-status-code': h_diffuseur_status_code, 'opportunity-apply': h_opportunity_apply, 'business-campaign-submit': h_business_campaign_submit, 'withdrawal-action': h_withdrawal_action,
  'device-trust': (request) => handleDeviceTrust(request, productionDeps()),
};

const json = (d, s) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const ASSET_TYPES = { '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff': 'font/woff', '.woff2': 'font/woff2' };
// Les URL officielles gardent leur « .html » (canonical, sitemap). Le service de fichiers Cloudflare
// redirige sinon /about.html vers /about (307) : on sert donc la page directement, sans redirection.
async function fetchAsset(request, env) {
  const url = new URL(request.url);
  if ((request.method === "GET" || request.method === "HEAD") && url.pathname.endsWith(".html") && !url.pathname.endsWith("/index.html")) {
    const clean = new URL(url.href);
    clean.pathname = url.pathname.slice(0, -5);
    const direct = await env.ASSETS.fetch(new Request(clean.href, { method: request.method, headers: request.headers }));
    if (direct.ok) return direct;
  }
  return env.ASSETS.fetch(request);
}
async function serveAsset(request, env) {
  const response = await fetchAsset(request, env);
  if (response.status === 404 && (request.method === "GET" || request.method === "HEAD")) {
    // Page introuvable : une vraie page HTML (statut 404, non indexée) au lieu d'une réponse vide que le navigateur télécharge.
    const reqUrl = new URL(request.url);
    const last = reqUrl.pathname.split("/").pop() || "";
    const wantsHtml = (request.headers.get("Accept") || "").includes("text/html") || !last.includes(".") || last.endsWith(".html");
    if (wantsHtml) {
      try {
        const page = await env.ASSETS.fetch(new Request(new URL("/404", reqUrl.origin).href, { method: "GET" }));
        const body = page.ok ? await page.text() : "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Page introuvable — MS Digital Network</title><h1>Page introuvable</h1><p><a href=\"/\">Retour à l’accueil</a></p></html>";
        return new Response(request.method === "HEAD" ? null : body, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "x-content-type-options": "nosniff" } });
      } catch {}
    }
  }
  if (!response.ok) return response;
  const pathname = new URL(request.url).pathname.toLowerCase();
  const extension = Object.keys(ASSET_TYPES).find(suffix => pathname.endsWith(suffix));
  if (!extension) return response;
  const headers = new Headers(response.headers);
  if (!headers.has('content-type')) headers.set('content-type', ASSET_TYPES[extension]);
  // Cache uniquement les fichiers statiques : jamais le HTML, les API ou les pages rendues.
  // Les URL versionnées peuvent être gardées un an; les autres sont revalidées fréquemment.
  if (extension !== '.html') {
    const url = new URL(request.url);
    const versioned = url.searchParams.has('v') || /-[a-z0-9_-]{8,}\.[a-z0-9]+$/i.test(pathname);
    const existingCache = headers.get('cache-control') || '';
    if (!/\b(?:no-store|private)\b/i.test(existingCache)) {
      if (versioned) headers.set('cache-control', 'public, max-age=31536000, immutable');
      else if (!existingCache || /\bno-cache\b|max-age=0/i.test(existingCache)) {
        headers.set('cache-control', 'public, max-age=3600, stale-while-revalidate=86400');
      }
    }
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
const htmlEscape = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function setMeta(html, key, value, property = false) {
  const attr = property ? "property" : "name";
  const escaped = htmlEscape(value);
  const re = new RegExp(`<meta\\s+${attr}=["']${key}["'][^>]*>`, "i");
  const tag = `<meta ${attr}="${key}" content="${escaped}">`;
  return re.test(html) ? html.replace(re, tag) : html.replace("</head>", `  ${tag}\n</head>`);
}
async function productSharePage(request, env) {
  const url = new URL(request.url), id = url.searchParams.get("id") || "";
  let title = "Boutique numérique · MS Digital Network";
  let description = "Découvre cet e-book et les ressources numériques sur MS Digital Network.";
  let imageUrl = new URL("/og-image.png", url.origin).href;
  let price = null;
  if (/^[A-Za-z0-9_-]{6,160}$/.test(id)) {
    try {
      const apiUrl = new URL("/fn/public-product?id=" + encodeURIComponent(id), url.origin);
      const apiResponse = await h_public_product(new Request(apiUrl, { method: "GET", headers: { accept: "application/json" } }));
      if (apiResponse.ok) {
        const product = await apiResponse.json();
        title = `${String(product.title || "E-book").slice(0, 120)} · MS Digital Network`;
        description = String(product.description || "Découvre cette ressource numérique sur MS Digital Network.").replace(/\s+/g, " ").slice(0, 220);
        if (product.image && /^https:\/\//i.test(product.image)) imageUrl = product.image;
        if (Number.isFinite(Number(product.price))) price = Number(product.price);
      }
    } catch (error) { console.warn("product share metadata", String(error?.message || error).slice(0, 100)); }
  }
  const assetUrl = new URL(url.href);
  if (assetUrl.pathname === "/produit") assetUrl.pathname = "/produit/";
  const asset = await env.ASSETS.fetch(new Request(assetUrl.href, { method: request.method, headers: request.headers }));
  if (!asset || !asset.ok || request.method === "HEAD") return asset;
  let html = await asset.text();
  html = html.replace(/<title>[^<]*<\/title>/i, `<title>${htmlEscape(title)}</title>`);
  html = setMeta(html, "description", description);
  html = setMeta(html, "og:type", "product", true);
  html = setMeta(html, "og:site_name", "MS Digital Network", true);
  html = setMeta(html, "og:title", title, true);
  html = setMeta(html, "og:description", description, true);
  html = setMeta(html, "og:url", url.href, true);
  html = setMeta(html, "og:image", imageUrl, true);
  html = setMeta(html, "og:image:alt", "Couverture du produit · MS Digital Network", true);
  html = setMeta(html, "twitter:card", "summary_large_image");
  html = setMeta(html, "twitter:title", title);
  html = setMeta(html, "twitter:description", description);
  html = setMeta(html, "twitter:image", imageUrl);
  if (price !== null) {
    html = setMeta(html, "product:price:amount", String(price), true);
    html = setMeta(html, "product:price:currency", "XOF", true);
  }
  const headers = new Headers(asset.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "public, max-age=60, s-maxage=300");
  return new Response(html, { status: asset.status, statusText: asset.statusText, headers });
}

export default {
  // Tâche planifiée (wrangler.toml [triggers]) : expire après 30 min toute commande non confirmée.
  async scheduled(event, env, ctx) {
    for (const [k, v] of Object.entries(env || {})) if (typeof v === "string" && process.env[k] === undefined) process.env[k] = v;
    const { refuseStalePayments } = await import("../server/payment-auto-verify.js");
    const { runAutomationBatch } = await import("../server/automation-runner.js");
    const { cleanupExpiredStatuses } = await import("../server/status-cleanup.js");
    const { closeExpiredSupportTickets } = await import("../server/support-ticket-expiry.js");
    const { runDeliveryMaintenance } = await import("../server/delivery.js");
    const { runShopAbandonedCartReminders } = await import("../server/shop-abandoned-cart-reminder.js");
    const { runNotificationEmailQueue } = await import("../server/_notify.js");
    ctx.waitUntil(Promise.all([
      refuseStalePayments().then(r => console.log("paiements refusés", JSON.stringify(r))).catch(e => console.error("vérification paiements", String(e?.message || e).slice(0, 200))),
      runAutomationBatch().then(r => console.log("rappels MSDN", JSON.stringify(r))).catch(e => console.error("rappels MSDN", String(e?.message || e).slice(0, 200))),
      cleanupExpiredStatuses().then(r => console.log("statuts expirés", JSON.stringify(r))).catch(e => console.error("statuts expirés", String(e?.message || e).slice(0, 200))),
      closeExpiredSupportTickets().then(r => console.log("tickets fermés 48 h", JSON.stringify(r))).catch(e => console.error("tickets 48 h", String(e?.message || e).slice(0, 200))),
      runDeliveryMaintenance().then(r => console.log("MSDN DELIVERY maintenance", JSON.stringify(r))).catch(e => console.error("MSDN DELIVERY maintenance", String(e?.message || e).slice(0, 200))),
      runShopAbandonedCartReminders().then(r => console.log("MS CHOP rappels panier", JSON.stringify(r))).catch(e => console.error("MS CHOP rappels panier", String(e?.message || e).slice(0, 200))),
      runNotificationEmailQueue(50).then(r => console.log("emails transactionnels MSDN", JSON.stringify(r))).catch(e => console.error("emails transactionnels", String(e?.message || e).slice(0, 200)))
    ]));
  },
  async fetch(request, env, ctx) {
    // Les secrets et variables Cloudflare sont recopiés dans process.env (le code serveur les lit ainsi).
    for (const [k, v] of Object.entries(env || {})) if (typeof v === "string" && process.env[k] === undefined) process.env[k] = v;
    const url = new URL(request.url);
    if (url.pathname === '/fn/delivery/public-courier' && (request.method === 'GET' || request.method === 'HEAD')) {
      const response = await publicCourierHandler(request, env);
      if (request.method === 'HEAD') return new Response(null, { status: response.status, headers: response.headers });
      return response;
    }
    const publicCourierMatch = url.pathname.match(/^\/livreurs\/([A-Za-z0-9_-]{5,128})\/?$/);
    if (publicCourierMatch && (request.method === 'GET' || request.method === 'HEAD')) {
      const uid = encodeURIComponent(publicCourierMatch[1]);
      const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="index,follow"><title>Livreur vérifié · MS DIGITAL NETWORK</title><meta name="description" content="Profil public et avis vérifiés d’un livreur partenaire MS Digital Network."><style>body{margin:0;background:#f3f6fc;color:#10264b;font:16px system-ui}main{max-width:760px;margin:32px auto;padding:20px}.card{background:white;border:1px solid #d9e3f3;border-radius:22px;padding:24px;box-shadow:0 12px 34px #10264b12}.head{display:flex;gap:16px;align-items:center}.avatar{width:76px;height:76px;border-radius:50%;object-fit:cover;background:#e7efff}.badge{color:#087b52;font-weight:700}.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:22px 0}.stat{background:#f2f6ff;border-radius:14px;padding:14px}.stat b{display:block;font-size:22px}.review{border-top:1px solid #e5eaf2;padding:14px 0}.muted{color:#64748b}a{color:#1455c0}@media(max-width:520px){main{margin:8px auto;padding:12px}.stats{grid-template-columns:1fr 1fr}.card{padding:18px}}</style></head><body><main><article class="card" id="profile"><p class="muted">MS DIGITAL NETWORK · LIVREUR PARTENAIRE</p><h1>Chargement du profil…</h1></article></main><script>fetch('/fn/delivery/public-courier?uid=${uid}',{cache:'no-store'}).then(r=>r.json()).then(d=>{const root=document.getElementById('profile');if(!d.ok){root.innerHTML='<h1>Profil indisponible</h1><p class="muted">Ce profil n’est pas public ou n’est pas encore vérifié.</p><a href="/">Accueil MSDN</a>';return}const p=d.profile,s=d.stats;const avg=Math.max(0,Math.min(5,Number(s.ratingAverage||0)));const stars='★'.repeat(Math.round(avg))+'☆'.repeat(5-Math.round(avg));const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));root.innerHTML='<div class="head">'+(p.avatarUrl?'<img class="avatar" src="'+esc(p.avatarUrl)+'" alt="">':'<div class="avatar"></div>')+'<div><h1>'+esc(p.name)+'</h1><div class="badge">Identité vérifiée MSDN</div><p class="muted">'+esc([p.zone,p.city,p.region,p.country].filter(Boolean).join(', '))+'</p></div></div><div class="stats"><div class="stat"><b>'+stars+'</b><span>'+avg.toFixed(1)+'/5 · '+Number(s.ratingCount||0)+' avis vérifiés</span></div><div class="stat"><b>'+Number(s.completedDeliveries||0)+'</b><span>Livraisons terminées</span></div><div class="stat"><b>'+Number(s.successRate||0)+'%</b><span>Taux de réussite</span></div></div><h2>Avis vérifiés</h2>'+(d.reviews.length?d.reviews.map(r=>'<div class="review"><b>'+('★'.repeat(Math.max(0,Math.min(5,Number(r.rating))))+ '☆'.repeat(5-Math.max(0,Math.min(5,Number(r.rating)))))+' · '+esc(r.reviewerRole)+'</b><p>'+esc(r.comment||'Aucun commentaire')+'</p><small class="muted">'+new Date(Number(r.createdAt)).toLocaleDateString('fr-FR')+'</small></div>').join(''):'<p class="muted">Aucun avis pour le moment.</p>')+'<p><a href="/">MS DIGITAL NETWORK</a></p>'}).catch(()=>{document.getElementById('profile').innerHTML='<h1>Profil momentanément indisponible</h1>'});</script></body></html>`;
      return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=120', 'x-content-type-options': 'nosniff' } });
    }
    // Domaine principal : www et HTTP → HTTPS sur msdigitalnetwork.site. Les hôtes workers.dev/netlify.app restent des accès de secours.
    const canonical = canonicalRedirect(request, url, env) || ((request.method === "GET" || request.method === "HEAD") ? legacyPathRedirect(url) : null);
    if (canonical) return canonical;
    let name = null;
    if (url.pathname.startsWith("/api/v1/") || url.pathname === "/api/v1") name = "api-v1";
    else if (/^\/fn\/gmail-oauth(?:\/(?:start|callback|revoke))?\/?$/.test(url.pathname)) name = "gmail-oauth";
    else if (/^\/fn\/device-trust(?:\/[a-z]+(?:\/[a-z]+)?)?\/?$/.test(url.pathname)) name = "device-trust";
    else {
      const m = url.pathname.match(/^\/fn\/([a-z0-9-]+)\/?$/);
      if (m) name = m[1];
    }
    if (name) {
      const cors = memberCorsPolicy(request, url, env);
      if (!cors.allowed) {
        return new Response(JSON.stringify({ message: "Origine non autorisée." }), {
          status: 403,
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...cors.headers },
        });
      }
      const corsHeaders = cors.headers;
      if (request.method === "OPTIONS") {
        if (!cors.origin) return new Response(null, { status: 403, headers: corsHeaders });
        return new Response(null, { status: 204, headers: corsHeaders });
      }
      const handler = Object.prototype.hasOwnProperty.call(HANDLERS, name) ? HANDLERS[name] : null;
      if (!handler) return new Response(JSON.stringify({ message: "Fonction introuvable." }), { status: 404, headers: { "content-type": "application/json; charset=utf-8", ...corsHeaders } });
      try {
        // Paiement : le traitement va jusqu'au bout même si le téléphone coupe la connexion,
        // pour que la référence et le lien OTP soient toujours enregistrés.
        const pending = name === 'delivery' ? handler(request, env, ctx) : handler(request, env, ctx);
        if ((name === "payment-initiate" || name === "guest-checkout") && ctx?.waitUntil) ctx.waitUntil(Promise.resolve(pending).catch(() => {}));
        const response = await pending;
        const headers = new Headers(response.headers); Object.entries(corsHeaders).forEach(([k,v]) => headers.set(k,v));
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
      } catch (e) {
        console.error("fonction", name, e?.code || e?.name || "erreur");
        return new Response(JSON.stringify({ message: "Erreur serveur." }), { status: 500, headers: { "content-type": "application/json; charset=utf-8", ...corsHeaders } });
      }
    }
    // Liens courts publics MS CHOP (/s/nom-boutique et /s/p-ID).
    if ((request.method === "GET" || request.method === "HEAD") && url.pathname.startsWith("/s/")) {
      return h_shop_short_link(request);
    }
    if (url.pathname.replace(/\/+$/, "") === "/sitemap.xml") {
      const body = await growthSitemap(url.origin, env, sitemapXml(url.origin));
      return new Response(request.method === "HEAD" ? null : body, { status: 200, headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" } });
    }
    if (url.pathname === "/actualites" || url.pathname === "/actualites/" || url.pathname.startsWith("/actualites/")) {
      const response = await growthPublic(request, env);
      if (response) return response;
    }
    if (url.pathname.replace(/\/+$/, "") === "/robots.txt") {
      const body = robotsTxt(url.origin);
      return new Response(request.method === "HEAD" ? null : body, { status: 200, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" } });
    }
    // Secours : si le Worker msdn-delivery n'est pas (encore) déployé, /livreur arrive ici.
    // On renvoie alors vers le portail livreur hébergé par MS CHOP au lieu d'une page introuvable.
    if ((url.pathname === "/livreur" || url.pathname.startsWith("/livreur/")) && (request.method === "GET" || request.method === "HEAD")) {
      const rest = url.pathname.slice("/livreur".length).replace(/^\/+$/, "");
      if (rest === "/sw.js") return new Response("// Service Worker livreur indisponible : Worker msdn-delivery non déployé.\n", { status: 404, headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" } });
      return Response.redirect(`${url.origin}/shop/livreur${rest}${url.search}`, 302);
    }
    if ((url.pathname === "/produit" || url.pathname === "/produit/") && (request.method === "GET" || request.method === "HEAD")) {
      return productSharePage(request, env);
    }
    // Growth Engine : une seule visite par navigateur identifié, sans IP ni empreinte appareil.
    // On ne mesure que les navigations HTML publiques, jamais les assets, APIs ou robots connus.
    let visitorCookie = null;
    const accept = request.headers.get("Accept") || "";
    const userAgent = (request.headers.get("User-Agent") || "").toLowerCase();
    const crawler = /bot|crawler|spider|headless|slurp|facebookexternalhit|bingpreview|curl|wget|python-requests|libwww/i.test(userAgent);
    const publicPage = env.GROWTH_DB && (request.method === "GET" || request.method === "HEAD") && accept.includes("text/html") && !crawler
      && !url.pathname.startsWith("/utilisateur/") && !url.pathname.startsWith("/fn/") && !url.pathname.startsWith("/api/");
    if (publicPage) {
      const cookies = request.headers.get("Cookie") || "";
      const found = cookies.match(/(?:^|;\s*)msdn_vid=([A-Za-z0-9-]{20,80})(?:;|$)/);
      const visitorId = found?.[1] || crypto.randomUUID();
      if (!found) visitorCookie = `msdn_vid=${visitorId}; Max-Age=31536000; Path=/; Secure; HttpOnly; SameSite=Lax`;
      const now = Date.now();
      const source = (request.headers.get("Referer") || "direct").slice(0,160);
      try {
        await env.GROWTH_DB.prepare("INSERT INTO growth_visitors(visitor_id,first_seen_at,last_seen_at,first_path,source) VALUES(?,?,?,?,?) ON CONFLICT(visitor_id) DO UPDATE SET last_seen_at=excluded.last_seen_at").bind(visitorId,now,now,url.pathname.slice(0,160),source).run();
      } catch {}
    }
    const assetResponse = await serveAsset(request, env);
    if (!visitorCookie) return assetResponse;
    const headers = new Headers(assetResponse.headers);
    headers.set("Set-Cookie", visitorCookie);
    return new Response(assetResponse.body, { status: assetResponse.status, statusText: assetResponse.statusText, headers });
  }
};
