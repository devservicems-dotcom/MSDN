import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const root = new URL("../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const [ui, counts, notifications, delivery, shop, index, css] = await Promise.all([
  read("public/fondateur/assets/js/app.js"),
  read("server/pending-counts.js"),
  read("server/founder-notifications.js"),
  read("../member/server/delivery.js"),
  read("../../../shop/MS_DIGITAL_SHOP/src/components/shop/ShopApp.tsx"),
  read("public/fondateur/index.html"),
  read("public/fondateur/assets/css/notification-center-v123.css")
]);
assert.match(counts, /staffNotifications\/\$\{user\.uid\}/);
assert.doesNotMatch(counts, /db\.ref\(`\$\{ROOT\}\/notifications\/\$\{user\.uid\}`\)/);
assert.match(counts, /ticketMeta\[memberUid\]\?\.status.*closed/);
assert.match(counts, /routeCounts\.inbox = \(routeCounts\.inbox \|\| 0\) \+ notifications/);
assert.doesNotMatch(counts, /routeCounts\["notifications-msdn"\] = notifications/);
assert.match(notifications, /support_message", "support_staff_reply/);
assert.match(ui, /myNotificationsPanel\(\), supportInboxPanel\(\), receiptsFounderPanel\(\)/);
assert.match(ui, /currentRoute === 'notifications-msdn'.*hydratePushStatus\(\); hydratePushSchedules\(\)/s);
assert.match(ui, /Profil personnel · auto-validation désactivée/);
assert.match(delivery, /currentUid: String\(actorUid \|\| ""\)/);
assert.match(delivery, /targetUid === uid/);
assert.match(shop, /href=\"\/livreur\/\"/);
assert.match(shop, /aria-label="Ouvrir MSDN DELIVERY, espace livreur partenaire"/);
assert.match(shop, /<span>Espace livreur<\/span>/);
assert.match(shop, /drawer-row drawer-service/);
assert.match(index, /notification-center-v123\.css/);
assert.match(css, /msdn-notifications-page/);
console.log("Founder badge/inbox, notifications lifecycle, delivery self-protection and Shop courier navigation: OK");
