import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const [ui, worker, counts, support, notifications, receipt, mailer, mailerShared, withdrawalAction, memberSupport, css] = await Promise.all([
  read('public/fondateur/assets/js/app.js'),
  read('src/worker.js'),
  read('server/pending-counts.js'),
  read('server/support-inbox.js'),
  read('server/founder-notifications.js'),
  read('server/withdrawal-receipt.js'),
  read('server/send-withdrawal-email.js'),
  read('server/founder/_withdrawal-receipt-email.mjs'),
  read('server/withdrawal-action.js'),
  read('../member/server/support-messages.js'),
  read('public/fondateur/assets/css/app.css')
]);
assert.match(ui, /\['inbox',\s*'Messagerie & notifications'/);
assert.match(ui, /data-nav-badge=/);
assert.match(ui, /Ouvrir la conversation/);
assert.match(ui, /send-withdrawal-email/);
assert.match(ui, /myNotificationsPanel\(\), supportInboxPanel\(\), receiptsFounderPanel\(\)/);
assert.match(ui, /currentRoute === 'notifications-msdn'.*hydratePushStatus/s);
assert.match(ui, /Profil personnel · auto-validation désactivée/);
assert.doesNotMatch(ui, /Envoyer par Gmail|mail\.google\.com/);
assert.match(worker, /'support-inbox': h_support_inbox/);
assert.match(worker, /'founder-notifications': h_founder_notifications/);
assert.match(worker, /'send-withdrawal-email': h_send_withdrawal_email/);
assert.match(counts, /founderCenter\/supportRead/);
assert.match(counts, /latestMemberAt/);
assert.match(counts, /staffNotifications\/\$\{user\.uid\}/);
assert.match(counts, /routeCounts\.inbox = \(routeCounts\.inbox \|\| 0\) \+ notifications/);
assert.doesNotMatch(counts, /routeCounts\["notifications-msdn"\] = notifications/);
assert.match(counts, /ticketMeta\[memberUid\]\?\.status.*closed/);
assert.match(counts, /routeCounts\[\"delivery-control\"\] = pendingCouriers \+ deliveryDisputes/);
assert.match(support, /requireAccess\(req, permission\)/);
assert.match(support, /messages: recentMessages/);
assert.match(support, /support_staff_reply/);
assert.match(support, /\["support_message", "support_staff_reply"\]/);
assert.match(notifications, /staffNotifications\/\$\{user\.uid\}/);
assert.match(notifications, /body\.action === "mark-all-read"/);
assert.match(notifications, /support_message", "support_staff_reply/);
assert.match(notifications, /Number\(v\.createdAt \|\| v\.at \|\| 0\)/);
assert.match(notifications, /\.filter\(\(\[, v\]\) =>/);
assert.match(receipt, /hasPermission\(access, "msdn\.withdrawals\.read"\)/);
assert.match(mailer, /sendWithdrawalReceiptEmail/);
assert.match(mailerShared, /attachments:/);
assert.match(mailerShared, /buildPdf/);
assert.match(mailerShared, /receiptEmailSentAt/);
assert.match(withdrawalAction, /sendWithdrawalReceiptEmail/);
assert.match(withdrawalAction, /if \(v\.to === "paid"\)/);
assert.match(memberSupport, /type: "support_message", threadUid: user\.uid/);
assert.match(memberSupport, /supportTicketMeta\/\$\{user\.uid\}/);
assert.match(memberSupport, /status: "open", updatedAt: at/);
assert.match(support, /supportTicketMeta\/\$\{uid\}.*status: "pending"/s);
assert.match(css, /\.nav-badge/);
assert.match(css, /\.support-history/);
assert.match(css, /\.table-wrap \.data-table\{min-width:820px!important/);
assert.match(css, /td:last-child \.small-btn\{display:inline-flex/);
console.log('Tests messagerie Founder Center OK : badges par rubrique, boîte personnelle, support délégué, marquage lu, reçus et e-mails intégrés.');
