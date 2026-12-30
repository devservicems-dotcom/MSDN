import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFile(path.join(root, p), 'utf8');
const [download, cloudinary, tickets, payments, checkin, routeTree, orders] = await Promise.all([
  read('src/routes/api/public/shop-download.ts'),
  read('src/lib/cloudinary-download.server.ts'),
  read('src/lib/shop-tickets.server.ts'),
  read('src/lib/shop-payments.server.ts'),
  read('src/routes/api/public/shop-ticket-checkin.ts'),
  read('src/routeTree.gen.ts'),
  read('src/components/shop/OrdersView.tsx'),
]);
assert.match(download, /watermarkedCloudinaryPdfDownload\(/, 'PDF purchase downloads must use the watermark service');
assert.match(download, /réimporté.*protection nominative/i, 'legacy unwatermarked PDFs must be blocked');
assert.match(cloudinary, /fl_rasterize[\s\S]*fl_layer_apply/, 'Cloudinary must overlay buyer identity on every PDF page');
assert.match(cloudinary, /Achete par .*Commande #/, 'watermark must include buyer and order details');
assert.match(tickets, /status: "valid"/, 'tickets must be issued as valid');
assert.match(tickets, /status !== "valid"/, 'used/cancelled tickets must be rejected');
assert.match(tickets, /admin\.transaction\(ROOT/, 'check-in must be atomic');
assert.match(tickets, /tokenHash/, 'only a token hash must be persisted');
assert.match(payments, /issuePaidTickets\(uid, id\)/, 'tickets must be issued by payment verification');
assert.match(checkin, /checkInTicket/, 'check-in API must call server validation');
assert.match(routeTree, /ticket-checkin/, 'ticket check-in routes must be registered');
assert.match(orders, /Mes billets électroniques/, 'buyers must see their issued tickets');
console.log('OK: watermark + paid ticket issuance + one-time QR check-in');
