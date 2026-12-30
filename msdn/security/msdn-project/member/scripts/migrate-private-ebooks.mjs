// Migration ponctuelle : retire les PDF payants/VIP des catalogues publics et les place dans privateEbooks.
// À exécuter après une sauvegarde Firebase, avec FIREBASE_SERVICE_ACCOUNT_JSON et FIREBASE_DATABASE_URL.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";

const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const databaseURL = process.env.FIREBASE_DATABASE_URL;
if (!raw || !databaseURL) throw new Error("Configure FIREBASE_SERVICE_ACCOUNT_JSON et FIREBASE_DATABASE_URL avant la migration.");
const app = getApps()[0] || initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
const db = getDatabase(app);
const root = "msdn/v3";
const apply = process.argv.includes("--apply");
const paths = [`${root}/publicEbooks`, `${root}/publicConfig/ebooks`];
const merged = new Map();

for (const path of paths) {
  const snap = await db.ref(path).get();
  const rows = snap.val() || {};
  for (const [id, value] of Object.entries(rows)) {
    if (!value || typeof value !== "object") continue;
    const previous = merged.get(id) || {};
    merged.set(id, { ...previous, ...value, _paths: [...(previous._paths || []), path] });
  }
}

let moved = 0, hidden = 0, skipped = 0;
for (const [id, record] of merged) {
  const price = Math.max(0, Number(record.price) || 0);
  const access = String(record.accessLevel || "public").toLowerCase();
  const provider = price <= 0 ? "free" : (String(record.paymentProvider || (record.chariowUrl ? "chariow" : "komipay")).toLowerCase() === "chariow" ? "chariow" : "komipay");
  if (price <= 0 && access !== "vip") { skipped++; continue; }
  const fileUrl = String(record.fileUrl || (provider === "chariow" ? "" : record.url) || "");
  if (fileUrl) {
    if (apply) await db.ref(`${root}/privateEbooks/${id}`).update({ id, fileUrl, ownerUid: String(record.ownerUid || record.sellerUid || ""), paymentProvider: provider, migratedAt: Date.now() });
    moved++;
  }
  const clean = { ...record, paymentProvider: provider };
  delete clean.fileUrl;
  if (provider === "chariow") clean.url = String(record.chariowUrl || "");
  else delete clean.url;
  for (const path of record._paths || []) {
    delete clean._paths;
    if (apply) await db.ref(`${path}/${id}`).set(clean);
    hidden++;
  }
}
console.log(JSON.stringify({ mode: apply ? "APPLY" : "DRY_RUN", scanned: merged.size, privateFilesToMove: moved, publicRecordsToClean: hidden, freePublicSkipped: skipped }, null, 2));
if (!apply) console.log("Aucune donnée modifiée. Relance avec --apply après sauvegarde Firebase pour appliquer la migration.");
await app.delete();
