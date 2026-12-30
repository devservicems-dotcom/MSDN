// Test d'exécution réel du planificateur (base en mémoire, aucun service externe) :
// envoi à l'heure, isolation par application, aucun doublon, reprise des envois interrompus,
// secours sans index Firebase, échec propre si Web Push n'est pas configuré.
import assert from "node:assert/strict";

function makeDb(initial, { failIndexedQuery = false } = {}) {
  const data = structuredClone(initial);
  let counter = 0;
  const parts = p => String(p || "").split("/").filter(Boolean);
  const getAt = p => parts(p).reduce((node, key) => (node && typeof node === "object" ? node[key] : undefined), data);
  const setAt = (p, value) => {
    const keys = parts(p); let node = data;
    keys.slice(0, -1).forEach(k => { if (!node[k] || typeof node[k] !== "object") node[k] = {}; node = node[k]; });
    if (value === null || value === undefined) delete node[keys.at(-1)]; else node[keys.at(-1)] = structuredClone(value);
  };
  const snap = value => ({ val: () => (value === undefined ? null : structuredClone(value)), exists: () => value !== undefined && value !== null });
  const ref = (path = "") => ({
    key: parts(path).at(-1),
    get: async () => snap(getAt(path)),
    limitToFirst: () => ({ get: async () => snap(getAt(path)) }),
    limitToLast: () => ({ get: async () => snap(getAt(path)) }),
    orderByChild: child => ({ equalTo: wanted => ({ limitToFirst: () => ({ get: async () => {
      if (failIndexedQuery) throw new Error("Index not defined, add \".indexOn\": \"status\"");
      return snap(Object.fromEntries(Object.entries(getAt(path) || {}).filter(([, row]) => row?.[child] === wanted)));
    } }) }) }),
    push: () => ref(`${path}/id${String(++counter).padStart(4, "0")}`),
    set: async value => setAt(path, value),
    remove: async () => setAt(path, null),
    update: async patch => { for (const [k, v] of Object.entries(patch)) setAt(path ? `${path}/${k}` : k, v); },
    transaction: async fn => {
      const next = fn(structuredClone(getAt(path) ?? null));
      if (next === undefined) return { committed: false, snapshot: snap(getAt(path)) };
      setAt(path, next); return { committed: true, snapshot: snap(next) };
    },
  });
  return { ref, data };
}

process.env.FIREBASE_DATABASE_URL ||= "https://exemple-test.firebaseio.com";
const { runDueScheduledNotifications } = await import("../server/push-scheduler.js");
const sub = n => ({ endpoint: `https://push.example/${n}`, keys: { p256dh: "k", auth: "a" } });
const base = () => ({ msdn: { v3: {
  scheduledNotifications: {
    dueShop: { platform: "shop", title: "Promo", message: "Nouvelle promo", url: "https://msdigitalnetwork.site/shop/?vue=promos", runAt: Date.now() - 1000, status: "pending" },
    future: { platform: "members", title: "Plus tard", message: "Demain", url: "/utilisateur/", runAt: Date.now() + 3_600_000, status: "pending" },
    cancelled: { platform: "shop", title: "Annulée", message: "x", url: "/shop/", runAt: Date.now() - 1000, status: "cancelled" },
    stuck: { platform: "shop", title: "Bloquée", message: "x", url: "/shop/", runAt: Date.now() - 3_600_000, status: "sending", startedAt: Date.now() - 3_600_000 },
  },
  pushSubscriptions: { memberUser1: { d1: sub("m1") } },
  shop: { pushSubscriptions: { shopUser01: { d1: sub("s1"), d2: sub("s2") }, shopUser02: { d1: sub("s3") } } },
} } });
const vapid = () => { process.env.VAPID_PUBLIC_KEY = "pub"; process.env.VAPID_PRIVATE_KEY = "priv"; process.env.VAPID_SUBJECT = "mailto:test@example.com"; };
const deps = sent => ({ vapidKeysMatch: async () => true, vapidFingerprint: async () => "fp", sendWebPush: async s => { sent.push(s.endpoint); } });

// 1) Envoi à l'heure, uniquement vers l'application choisie.
{
  vapid(); const db = makeDb(base()); const sent = [];
  const result = await runDueScheduledNotifications({ db, ...deps(sent) });
  const rows = db.data.msdn.v3.scheduledNotifications;
  assert.equal(result.sent, 1); assert.equal(result.failed, 0);
  assert.equal(rows.dueShop.status, "sent");
  assert.deepEqual(rows.dueShop.stats, { recipients: 2, pushed: 3, pushFailed: 0 });
  assert.deepEqual(sent.sort(), ["https://push.example/s1", "https://push.example/s2", "https://push.example/s3"], "Seuls les appareils Shop doivent être joints.");
  assert.equal(rows.future.status, "pending", "Une programmation future ne part pas en avance.");
  assert.equal(rows.cancelled.status, "cancelled", "Une programmation annulée n'est jamais envoyée.");
  assert.equal(rows.stuck.status, "failed", "Un envoi interrompu est clos en échec, sans renvoi.");
  assert.equal(result.recovered, 1);
  assert.ok(db.data.msdn.v3.shop.notifications.shopUser01, "Notification interne Shop créée.");
  const notice = Object.values(db.data.msdn.v3.shop.notifications.shopUser01)[0];
  assert.equal(notice.url, "https://msdigitalnetwork.site/shop/?vue=promos", "La notification doit ouvrir le lien interne choisi, pas la page par défaut.");
  assert.equal(db.data.msdn.v3.notifications, undefined, "Aucune notification ne doit apparaître dans Membres.");
  // 2) Second passage du Cron : aucun doublon.
  const again = await runDueScheduledNotifications({ db, ...deps(sent) });
  assert.equal(again.sent, 0); assert.equal(sent.length, 3, "Aucun envoi en double au passage suivant.");
}
// 3) Index Firebase absent : le planificateur fonctionne quand même.
{
  vapid(); const db = makeDb(base(), { failIndexedQuery: true }); const sent = [];
  const result = await runDueScheduledNotifications({ db, ...deps(sent) });
  assert.equal(result.sent, 1, "Le secours sans index doit envoyer la programmation due.");
}
// 4) Web Push non configuré : statut « failed » avec un message sans nom de variable technique.
{
  delete process.env.VAPID_PUBLIC_KEY; const db = makeDb(base()); const sent = [];
  const result = await runDueScheduledNotifications({ db, ...deps(sent) });
  const row = db.data.msdn.v3.scheduledNotifications.dueShop;
  assert.equal(result.failed, 1); assert.equal(row.status, "failed"); assert.equal(sent.length, 0);
  assert.doesNotMatch(row.failure, /VAPID|process\.env/u);
}
// 5) Deux Crons concurrents sur la même programmation : un seul envoi.
{
  vapid(); const db = makeDb(base()); const sent = [];
  const [a, b] = await Promise.all([runDueScheduledNotifications({ db, ...deps(sent) }), runDueScheduledNotifications({ db, ...deps(sent) })]);
  assert.equal(a.sent + b.sent, 1, "Une programmation ne part qu'une fois.");
  assert.equal(sent.length, 3);
}
console.log("Planificateur de notifications : exécution, isolation, anti-doublon, reprise et secours sans index : OK.");
