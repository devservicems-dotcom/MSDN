const TELEGRAM_URL = 'https://api.telegram.org/bot';

export async function runGrowthCron(env) {
  if (!env?.GROWTH_DB) return { ok: false, error: 'GROWTH_DB unavailable' };
  const now = Date.now();
  const { results = [] } = await env.GROWTH_DB.prepare(
    "SELECT id,title,link,posts_json FROM growth_social_campaigns WHERE status='scheduled' AND approved_at IS NOT NULL AND scheduled_at<=? ORDER BY scheduled_at LIMIT 10"
  ).bind(now).all();
  let sent = 0, failed = 0;
  for (const item of results) {
    // Claim atomically; only rows already explicitly approved and still due can be sent.
    const claim = await env.GROWTH_DB.prepare(
      "UPDATE growth_social_campaigns SET status='sending',updated_at=? WHERE id=? AND status='scheduled' AND approved_at IS NOT NULL AND scheduled_at<=?"
    ).bind(now, item.id, now).run();
    if (!claim.meta?.changes) continue;
    try {
      if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) throw new Error('Telegram non configuré : TELEGRAM_BOT_TOKEN et TELEGRAM_CHAT_ID requis.');
      const posts = JSON.parse(item.posts_json || '[]');
      const post = posts.find(p => p.platform === 'telegram');
      if (!post) throw new Error('Publication Telegram absente.');
      const text = [post.caption, post.hashtags, post.cta, item.link].filter(Boolean).join('\n\n').slice(0, 4096);
      const response = await fetch(`${TELEGRAM_URL}${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: false }),
        signal: AbortSignal.timeout(15000)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) throw new Error(`Telegram API erreur (${response.status}).`);
      await env.GROWTH_DB.prepare("UPDATE growth_social_campaigns SET status='sent',sent_at=?,telegram_message_id=?,last_error=NULL,updated_at=? WHERE id=? AND status='sending'")
        .bind(Date.now(), String(result.result?.message_id || ''), Date.now(), item.id).run();
      sent++;
    } catch (error) {
      await env.GROWTH_DB.prepare("UPDATE growth_social_campaigns SET status='send_failed',last_error=?,updated_at=? WHERE id=? AND status='sending'")
        .bind(String(error?.message || 'Erreur d’envoi').slice(0, 240), Date.now(), item.id).run();
      failed++;
    }
  }
  // Scheduled site articles are published only after the separate manual approval action.
  const articleResult = await env.GROWTH_DB.prepare(
    "UPDATE growth_articles SET status='published',published_at=?,last_error=NULL WHERE status='draft' AND approved_at IS NOT NULL AND scheduled_at IS NOT NULL AND scheduled_at<=?"
  ).bind(now, now).run();

  // Le Cron Fondateur déjà actif déclenche aussi le Worker Growth via un service binding.
  // Cela évite de consommer un Cron supplémentaire sur le compte Cloudflare.
  let growthEngine = { ok: false, error: 'Service binding Growth ou jeton interne non configuré.' };
  const internalToken = String(env.MSDN_WORKER_INTERNAL_TOKEN || '').trim();
  if (env.GROWTH && typeof env.GROWTH.fetch === 'function' && internalToken.length >= 32) {
    try {
      const response = await env.GROWTH.fetch(new Request('https://msdn-growth.internal/growth/api/internal/cron', {
        method: 'POST',
        headers: { authorization: `Bearer ${internalToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ source: 'msdn-fondateur-cron', at: now }),
      }));
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.ok !== true) throw new Error(String(payload.message || `Growth Worker HTTP ${response.status}`));
      growthEngine = { ok: true, ...(payload.data || {}) };
    } catch (error) {
      growthEngine = { ok: false, error: String(error?.message || 'Déclenchement Growth impossible').slice(0, 240) };
    }
  }
  return { ok: true, sent, failed, articlesPublished: articleResult.meta?.changes || 0, growthEngine };
}
