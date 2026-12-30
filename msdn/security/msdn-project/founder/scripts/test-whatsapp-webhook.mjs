import assert from "node:assert/strict";
import { handleWhatsAppWebhook, verifyMetaSignature, frenchReply } from "../server/whatsapp-webhook.js";

const APP_SECRET = "local-test-app-secret";
const VERIFY_TOKEN = "local-verify-token";
const ACCESS_TOKEN = "local-access-token";
const PHONE_ID = "1412767301918839";

function fakeD1() {
  const messages = new Map();
  return {
    messages,
    prepare(sql) {
      return {
        values: [],
        bind(...values) { this.values = values; return this; },
        async run() {
          if (sql.startsWith("INSERT OR IGNORE")) {
            const [id, receivedAt] = this.values;
            if (messages.has(id)) return { meta: { changes: 0 } };
            messages.set(id, { receivedAt, status: "received" });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("UPDATE")) {
            const [processedAt, status, id] = this.values;
            if (messages.has(id)) Object.assign(messages.get(id), { processedAt, status });
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        }
      };
    }
  };
}

const db = fakeD1();
const env = {
  WHATSAPP_VERIFY_TOKEN: VERIFY_TOKEN,
  WHATSAPP_APP_SECRET: APP_SECRET,
  WHATSAPP_ACCESS_TOKEN: ACCESS_TOKEN,
  WHATSAPP_PHONE_NUMBER_ID: PHONE_ID,
  GROWTH_DB: db
};

const verification = new Request(`https://example.test/fondateur/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=abc123`);
const verificationResponse = await handleWhatsAppWebhook(verification, env);
assert.equal(verificationResponse.status, 200);
assert.equal(await verificationResponse.text(), "abc123");

const invalidVerification = new Request("https://example.test/fondateur/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=abc123");
assert.equal((await handleWhatsAppWebhook(invalidVerification, env)).status, 403);

const payload = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [{ changes: [{ value: {
    metadata: { phone_number_id: PHONE_ID },
    messages: [{ id: "wamid.LOCAL-1", from: "+227 90000000", type: "text", text: { body: "bonjour" } }]
  }}] }]
});
const signature = `sha256=${await (async () => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(APP_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
})()}`;
assert.equal(await verifyMetaSignature(payload, signature, APP_SECRET), true);
assert.equal(await verifyMetaSignature(payload, "sha256=" + "0".repeat(64), APP_SECRET), false);
assert.match(frenchReply("bonjour"), /MS DIGITAL NETWORK/);

const originalFetch = globalThis.fetch;
const calls = [];
globalThis.fetch = async (url, options) => {
  calls.push({ url, options });
  return new Response(JSON.stringify({ messages: [{ id: "wamid.LOCAL-REPLY" }] }), { status: 200, headers: { "content-type": "application/json" } });
};
try {
  const waiting = [];
  const makePost = () => new Request("https://example.test/fondateur/whatsapp/webhook", {
    method: "POST",
    headers: { "x-hub-signature-256": signature, "content-type": "application/json" },
    body: payload
  });
  const postResponse = await handleWhatsAppWebhook(makePost(), env, { waitUntil: job => waiting.push(job) });
  assert.equal(postResponse.status, 200);
  assert.deepEqual(await postResponse.json(), { ok: true, received: true, claimed: 1, statuses: 0 });
  await Promise.all(waiting);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /graph\.facebook\.com\/v23\.0\/1412767301918839\/messages$/);
  assert.equal(calls[0].options.headers.authorization, `Bearer ${ACCESS_TOKEN}`);
  assert.equal(db.messages.get("wamid.LOCAL-1").status, "sent");

  const duplicate = await handleWhatsAppWebhook(makePost(), env);
  assert.deepEqual(await duplicate.json(), { ok: true, received: true, claimed: 0, statuses: 0 });
  assert.equal(calls.length, 1);

  const statusPayload = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: PHONE_ID }, statuses: [{ id: "wamid.STATUS-1", status: "delivered" }] } }] }] });
  const statusSignature = `sha256=${await (async () => {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(APP_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(statusPayload)));
    return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  })()}`;
  const statusResponse = await handleWhatsAppWebhook(new Request("https://example.test/fondateur/whatsapp/webhook", { method: "POST", headers: { "x-hub-signature-256": statusSignature }, body: statusPayload }), env);
  assert.deepEqual(await statusResponse.json(), { ok: true, received: true, statuses: 1 });
  assert.equal(calls.length, 1);
} finally {
  globalThis.fetch = originalFetch;
}

console.log("WhatsApp webhook local tests: OK (aucun appel Meta réel)");
