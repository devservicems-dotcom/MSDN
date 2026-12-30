// Les notifications personnelles restent visibles dans « Messagerie & notifications » ;
// les notifications de conversations sont exclues et les badges suivent la même liste.
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync("public/fondateur/assets/js/app.js", "utf8");
const api = fs.readFileSync("server/founder-notifications.js", "utf8");
const counts = fs.readFileSync("server/pending-counts.js", "utf8");
assert.match(app, /const sections = \[myNotificationsPanel\(\), supportInboxPanel\(\), receiptsFounderPanel\(\)\]/);
assert.match(app, /function myNotificationsPanel\(\)/);
assert.match(api, /staffNotifications\/\$\{user\.uid\}/);
assert.match(api, /support_message.*support_staff_reply/);
assert.match(counts, /staffNotifications\/\$\{user\.uid\}/);
assert.match(counts, /notifications-msdn/);
console.log("test-founder-notifications-hidden: visible panel and consistent counters OK");
