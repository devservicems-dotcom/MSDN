import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const root = new URL("../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const [ui, html, scheduler, pushSend, counts, notifications, worker, delivery, shop, memberRules, founderRules, wrangler] = await Promise.all([
  read("public/fondateur/assets/js/app.js"), read("public/fondateur/index.html"),
  read("server/push-scheduler.js"), read("server/push-send.js"), read("server/pending-counts.js"), read("server/founder-notifications.js"),
  read("src/worker.js"), read("../delivery/src/index.js"),
  read("../../../shop/MS_DIGITAL_SHOP/src/components/shop/ShopApp.tsx"),
  read("../member/database.rules.json"), read("database.rules.json"), read("wrangler.toml")
]);
assert.match(ui, /function routeBadgeCount\(route\)[\s\S]*?if \(route === 'notifications-msdn'\) return 0;/);
assert.match(ui, /pendingRouteCounts = \{\};[\s\S]*?\[data-nav-badge\]/);
assert.match(ui, /push-schedule-form[\s\S]*?name=\\?"url\\?"/);
assert.match(ui, /api\('push-scheduler', \{ method: 'POST', body: \{ action: 'draft', topic, platform \}, timeoutMs: 45000 \}\)/);
assert.match(ui, /Les boutons s’activent uniquement pour l’application réellement configurée/);
assert.match(ui, /<button class="btn btn-primary" type="submit" disabled>Envoyer aux appareils abonnés/);
assert.match(ui, /<button class="btn btn-primary" type="submit" disabled>Programmer les notifications/);
assert.match(ui, /url: String\(formData\.get\('url'\) \|\| ''\)\.trim\(\)/);
assert.match(ui, /timeoutMs:25000/);
assert.match(ui, /function isPushPlatformReady\(state, platform\)/);
assert.match(ui, /syncPushTargetActions\(\)/);
assert.match(ui, /test:true,uid:currentUser\.uid/);
assert.match(pushSend, /body\.test === true && \(String\(body\.uid \|\| ''\) !== user\.uid/);

assert.match(scheduler, /MSDN_MEMBER_URL \|\| "https:\/\/msdn-membres\.msdigitalnetwork\.workers\.dev"/);
assert.match(scheduler, /AbortSignal\.timeout\(35000\)/);
assert.match(scheduler, /orderByChild\("status"\)\.equalTo\("pending"\)/);
assert.match(scheduler, /app\.subscriptions/);
assert.match(scheduler, /app\.notifications/);
assert.match(scheduler, /app\.announcements/);
assert.match(counts, /staffNotifications\/\$\{user\.uid\}/);
assert.match(counts, /notifications-msdn/);
assert.match(counts, /String\(row\?\.uid \|\| uid\) !== user\.uid/);
assert.match(notifications, /deleted !== true && v\.hidden !== true && v\.visible !== false/);
assert.match(worker, /event\.cron === "\*\/5 \* \* \* \*"[\s\S]*?runDueScheduledNotifications/);
assert.match(delivery, /path === "\/livreur" \|\| path === "\/livreur\/"/);
assert.match(delivery, /env\.SHOP\.fetch/);
assert.match(delivery, /env\.MEMBER\.fetch/);
assert.match(shop, /href="\/livreur\/"/);
assert.match(shop, /aria-label="Ouvrir MSDN DELIVERY, espace livreur partenaire"/);
assert.match(shop, /<span>Espace livreur<\/span>/);
for (const source of [memberRules, founderRules]) {
  const rules = JSON.parse(source);
  assert.deepEqual(rules.rules.msdn.v3.scheduledNotifications[".indexOn"], ["status", "runAt"]);
}
assert.match(wrangler, /MSDN_MEMBER_URL = "https:\/\/msdn-membres\.msdigitalnetwork\.workers\.dev"/);
assert.match(html, /notification-center-v123\.css/);
assert.match(html, /app\.js\?v=20261226-web-builder/);
console.log("v123 notification center, AI scheduler, RTDB index, isolated Delivery routes, badge consistency and self-approval exclusion: OK");
