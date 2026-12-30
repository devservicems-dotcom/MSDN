import { webBuilderAdmin, withMenuLink } from "./web-builder-admin.js";
import { growthAdmin } from './growth-admin.js';
import { runGrowthCron } from './growth-cron.js';
// Point d'entrée Cloudflare Workers : fonctions /fn/<nom> et /api/v1/*, statiques depuis public/.
import h_activate_for_member from '../server/activate-for-member.js';
import h_my_chariow from '../server/my-chariow.js';
import h_chariow_sales_sync from '../server/chariow-sales-sync.js';
import h_withdrawal_receipt from '../server/withdrawal-receipt.js';
import h_reviews_admin from '../server/reviews-admin.js';
import h_settings_chariow from '../server/settings-chariow.js';
import h_members_directory from '../server/members-directory.js';
import h_settings_cloudinary from '../server/settings-cloudinary.js';
import h_settings_ai_providers from '../server/settings-ai-providers.js';
import h_pending_counts from '../server/pending-counts.js';
import h_ecosystem_stats from '../server/ecosystem-stats.js';
import h_member_tasks from '../server/member-tasks.js';
import h_ai_assistant from '../server/ai-assistant.js';
import h_ai_chat from '../server/ai-chat.js';
import h_chariow_checkout from '../server/chariow-checkout.js';
import h_chariow_products from '../server/chariow-products.js';
import h_cloud_delete from '../server/cloud-delete.js';
import h_cloud_sign from '../server/cloud-sign.js';
import h_cofounder_accounts from '../server/cofounder-accounts.js';
import h_finance_admin from '../server/finance-admin.js';
import h_health from '../server/health.js';
import h_leaderboard_sync from '../server/leaderboard-sync.js';
import h_live_gift from '../server/live-gift.js';
import h_live_token from '../server/live-token.js';
import h_ai_studio from '../server/ai-studio.js';
import h_member_code from '../server/member-code.js';
import h_payment_gateway from '../server/payment-gateway.js';
import h_payment_initiate from '../server/payment-initiate.js';
import h_payment_status from '../server/payment-status.js';
import h_photo from '../server/photo.js';
import h_public_stats from '../server/public-stats.js';
import h_public_applications from '../server/public-applications.js';
import h_push_config from '../server/push-config.js';
import h_push_send from '../server/push-send.js';
import h_push_status from '../server/push-status.js';
import h_push_scheduler, { runDueScheduledNotifications } from '../server/push-scheduler.js';
import h_push_subscribe from '../server/push-subscribe.js';
import h_totp from '../server/totp.js';
import h_team_admin from '../server/team-admin.js';
import h_task_submission from '../server/task-submission.js';
import h_task_review from '../server/task-review.js';
import h_opportunity_apply from '../server/opportunity-apply.js';
import h_opportunity_review from '../server/opportunity-review.js';
import h_business_campaign_submit from '../server/business-campaign-submit.js';
import h_withdrawal_action from '../server/withdrawal-action.js';
import h_my_earnings from '../server/my-earnings.js';
import h_work_earnings from '../server/work-earnings.js';
import h_founder_bootstrap from '../server/founder/bootstrap.mjs';
import h_founder_team from '../server/founder/team.mjs';
import h_founder_workspace from '../server/founder/workspace.mjs';
import h_founder_finance from '../server/founder/finance.mjs';
import h_founder_member_lookup from '../server/founder/member-lookup.mjs';
import h_founder_member_account_sync, { runAuthOrphanCleanupBatch } from '../server/founder/member-account-sync.mjs';
import h_founder_audit from '../server/founder/audit.mjs';
import h_founder_msdn_operations from '../server/founder/msdn-operations.mjs';
import h_founder_vcf_storage from '../server/founder/vcf-storage.mjs';
import h_msdn_autonomy, { runAutonomousReviewBatch } from '../server/autonomous-review.js';
import h_founder_ai from '../server/founder/ai-assistant-msdn.mjs';
import h_founder_app_logo from '../server/founder/app-logo-signature.mjs';
import h_founder_team_photo from '../server/founder/team-photo-signature.mjs';
import h_founder_mcp_auth from '../server/founder/mcp-auth.mjs';
import { runHourlyContentDraft } from '../server/founder/ai-content-scheduler.mjs';
import h_ai_content_proposals from '../server/founder/ai-content-proposals.mjs';
import h_ceo_automation, { runDailyBriefing } from '../server/founder/ceo-briefing.mjs';
import h_api_v1 from '../server/api-v1.js';
import h_founder_notifications from '../server/founder-notifications.js';
import h_admin_balance from '../server/admin-balance.js';
import h_admin_account from '../server/admin-account.js';
import h_support_inbox from '../server/support-inbox.js';
import h_send_withdrawal_email from '../server/send-withdrawal-email.js';
import h_gmail_mail from '../server/gmail-mail.js';
import h_mail_center from '../server/mail-center.js';
import h_auth_email from '../server/auth-email.mjs';
import h_delivery_admin from '../server/delivery-admin-proxy.js';
import h_storage_manager from '../server/storage-manager.js';
import { handleWhatsAppWebhook } from '../server/whatsapp-webhook.js';

const HANDLERS = { 'reviews-admin': h_reviews_admin, 'my-earnings': h_my_earnings, 'work-earnings': h_work_earnings, 'my-chariow': h_my_chariow, 'chariow-sales-sync': h_chariow_sales_sync, 'ecosystem-stats': h_ecosystem_stats, 'member-tasks': h_member_tasks, 'pending-counts': h_pending_counts, 'settings-cloudinary': h_settings_cloudinary, 'settings-ai-providers': h_settings_ai_providers, 'members-directory': h_members_directory, 'settings-chariow': h_settings_chariow, 'withdrawal-receipt': h_withdrawal_receipt, 'api-v1': h_api_v1, 'founder-notifications': h_founder_notifications, 'admin-balance': h_admin_balance, 'admin-account': h_admin_account, 'support-inbox': h_support_inbox, 'send-withdrawal-email': h_send_withdrawal_email, 'gmail-mail': h_gmail_mail, 'mail-center': h_mail_center, 'auth-email': h_auth_email, 'delivery-admin': h_delivery_admin, 'storage-manager': h_storage_manager,
  'activate-for-member': h_activate_for_member, 'ai-assistant': h_ai_assistant, 'ai-chat': h_ai_chat,
  'chariow-checkout': h_chariow_checkout, 'chariow-products': h_chariow_products, 'cloud-delete': h_cloud_delete,
  'cloud-sign': h_cloud_sign, 'cofounder-accounts': h_cofounder_accounts, 'finance-admin': h_finance_admin,
  health: h_health, 'leaderboard-sync': h_leaderboard_sync, 'live-gift': h_live_gift, 'live-token': h_live_token,
  'ai-studio': h_ai_studio, 'member-code': h_member_code, 'payment-gateway': h_payment_gateway,
  'payment-initiate': h_payment_initiate, 'payment-status': h_payment_status, photo: h_photo,
  'public-stats': h_public_stats, 'public-applications': h_public_applications, 'push-config': h_push_config, 'push-send': h_push_send, 'push-status': h_push_status,
  'push-subscribe': h_push_subscribe, 'push-scheduler': h_push_scheduler, totp: h_totp, 'team-admin': h_team_admin, 'task-submission': h_task_submission, 'task-review': h_task_review, 'opportunity-apply': h_opportunity_apply, 'opportunity-review': h_opportunity_review, 'business-campaign-submit': h_business_campaign_submit, 'withdrawal-action': h_withdrawal_action,
  bootstrap: h_founder_bootstrap, team: h_founder_team, workspace: h_founder_workspace, finance: h_founder_finance, 'member-lookup': h_founder_member_lookup, 'member-account-sync': h_founder_member_account_sync, audit: h_founder_audit, 'msdn-operations': h_founder_msdn_operations, 'vcf-storage': h_founder_vcf_storage, 'msdn-autonomy': h_msdn_autonomy, 'ai-assistant-msdn': h_founder_ai, 'app-logo-signature': h_founder_app_logo, 'team-photo-signature': h_founder_team_photo, 'mcp-auth': h_founder_mcp_auth, 'ai-content-proposals': h_ai_content_proposals, 'ceo-automation': h_ceo_automation
};

const json = (d, s) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const ASSET_TYPES = { '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff': 'font/woff', '.woff2': 'font/woff2' };
async function serveAsset(request, env) {
  return withMenuLink(await rawAsset(request, env));
}
async function rawAsset(request, env) {
  const raw = await env.ASSETS.fetch(request);
  // Espace administratif : aucune page servie par ce Worker ne doit être indexée.
  const response = new Response(raw.body, raw);
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  if (response.headers.get('content-type') || !response.ok) return response;
  const pathname = new URL(request.url).pathname.toLowerCase();
  const extension = Object.keys(ASSET_TYPES).find(suffix => pathname.endsWith(suffix));
  if (!extension) return response;
  const headers = new Headers(response.headers);
  headers.set('content-type', ASSET_TYPES[extension]);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  // Tâche planifiée (wrangler.toml [triggers]) : règle automatiquement le mois précédent, sans validation manuelle.
  async scheduled(event, env, ctx) {
    for (const [k, v] of Object.entries(env || {})) if (typeof v === "string" && process.env[k] === undefined) process.env[k] = v;
    if (event.cron === "*/5 * * * *") {
      ctx.waitUntil(runGrowthCron(env).then(r => console.log("Growth Telegram cron", JSON.stringify(r))).catch(e => console.error("Growth Telegram cron failed", String(e?.message || e).slice(0, 200))));
      ctx.waitUntil(runDueScheduledNotifications().then(r => console.log("MSDN scheduled notifications", JSON.stringify(r))).catch(e => console.error("MSDN scheduled notifications failed", String(e?.message || e).slice(0, 200))));
      ctx.waitUntil(runAutonomousReviewBatch().then(r => console.log("MS NEXUS AI autonomy", JSON.stringify(r).slice(0, 500))).catch(e => console.error("MS NEXUS AI autonomy failed", String(e?.message || e).slice(0, 200))));
    }
    if (event.cron === "0 * * * *") {
      ctx.waitUntil(runHourlyContentDraft().then(r => console.log("MSDN hourly AI content", JSON.stringify(r).slice(0, 400))).catch(e => console.error("MSDN hourly AI content failed", String(e?.message || e).slice(0, 200))));
    }
    // 07:00 UTC = 08 h à Niamey. Ne fait rien tant que le Fondateur n'a pas activé le briefing.
    if (event.cron === "0 7 * * *") {
      ctx.waitUntil(runDailyBriefing().then(r => console.log("CEO IA briefing", JSON.stringify(r).slice(0, 300))).catch(e => console.error("CEO IA briefing failed", String(e?.message || e).slice(0, 200))));
    }
    if (event.cron === "17 * * * *") {
      ctx.waitUntil(runAuthOrphanCleanupBatch().then(r => console.log("MSDN Auth/Realtime orphan cleanup", JSON.stringify(r))).catch(e => console.error("MSDN Auth/Realtime orphan cleanup failed", String(e?.message || e).slice(0, 240))));
    }
    if (event.cron === "0 3 * * *") {
      const { settleIfDue, workDb } = await import("../server/_work-credit.js");
      ctx.waitUntil(settleIfDue(workDb()).then(r => console.log("règlement gains", JSON.stringify(r).slice(0, 300))).catch(e => console.error("règlement gains échoué", String(e?.message || e).slice(0, 200))));
    }
  },
  async fetch(request, env, ctx) {
    // Les secrets et variables Cloudflare sont recopiés dans process.env (le code serveur les lit ainsi).
    for (const [k, v] of Object.entries(env || {})) if (typeof v === "string" && process.env[k] === undefined) process.env[k] = v;
    const url = new URL(request.url);
    const webBuilder = webBuilderAdmin(url.pathname);
    if (webBuilder) return webBuilder;
    if (url.pathname.replace(/\/+$/, "") === "/fondateur/whatsapp/webhook") {
      return handleWhatsAppWebhook(request, env, ctx);
    }
    if (url.pathname.replace(/\/+$/, "") === "/fondateur/croissance" || url.pathname.startsWith("/fondateur/api/growth/")) {
      const growthResponse = await growthAdmin(request, env, url);
      if (growthResponse) return growthResponse;
    }
    // API du portail Fondateur sous /fondateur sur le domaine partagé.
    const appPath = url.pathname.startsWith("/fondateur/") ? url.pathname.slice("/fondateur".length) : url.pathname;
    let name = null;
    if (appPath.startsWith("/api/v1/") || appPath === "/api/v1") name = "api-v1";
    else {
      const m = appPath.match(/^\/fn\/([a-z0-9-]+)\/?$/);
      if (m) name = m[1];
    }
    if (name) {
      const handler = Object.prototype.hasOwnProperty.call(HANDLERS, name) ? HANDLERS[name] : null;
      if (!handler) return json({ message: "Fonction introuvable." }, 404);
      try { return await handler(request, env); }
      catch (e) { console.error("fonction", name, e?.code || e?.name || "erreur", String(e?.message || "").slice(0, 240)); return json({ message: "Erreur serveur.", requestId: request.headers.get("cf-ray") || crypto.randomUUID() }, 500); }
    }
    if (url.pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /\n", { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
    if ((request.method === "GET" || request.method === "HEAD") && (url.pathname === "/applications" || url.pathname === "/applications/")) {
      return Response.redirect("https://msdn-membres.msdigitalnetwork.workers.dev/applications/", 302);
    }
    return serveAsset(request, env);
  }
};
