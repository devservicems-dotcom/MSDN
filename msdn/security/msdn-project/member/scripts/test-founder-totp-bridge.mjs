import assert from "node:assert/strict";
import totpHandler from "../server/totp.js";
import { FOUNDER_UID, enforceTotp } from "../server/_totp.js";

const now = 1_800_000_000_000;
function fakeDb(until) {
  return {
    ref(path) {
      assert.equal(path, `msdn/v3/security/totpSessions/${FOUNDER_UID}/until`);
      return { get: async () => ({ val: () => until }) };
    }
  };
}

const locked = await enforceTotp(fakeDb(0), FOUNDER_UID, now);
assert.ok(locked instanceof Response);
assert.equal(locked.status, 403);
assert.equal((await locked.json()).code, "TOTP_REQUIRED");

const open = await enforceTotp(fakeDb(now + 60_000), FOUNDER_UID, now);
assert.equal(open, null, "Une session Fondateur active doit autoriser l'action sensible.");

const member = await enforceTotp({ ref() { throw new Error("Aucune lecture TOTP pour un membre normal."); } }, "member-uid-123", now);
assert.equal(member, null, "Les membres ordinaires ne doivent pas être soumis au TOTP du Fondateur.");

// Le relais propriétaire passe par Firebase Admin avant d'atteindre le Worker Fondateur.
// Sans secrets de test, il est impossible de fabriquer un jeton Firebase vérifiable ici.
// Les contrôles de sécurité du relais restent vérifiés statiquement ci-dessous.
if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON || !process.env.FIREBASE_DATABASE_URL) {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../server/totp.js', import.meta.url), 'utf8');
  assert.match(source, /verifyIdToken\(authorization\.slice\(7\),true\)/);
  assert.match(source, /user\.uid===FOUNDER_UID/);
  assert.match(source, /redirect:'manual'/);
  console.log('Member TOTP bridge tests passed: local Firebase secrets absent; owner relay security checks verified statically.');
  process.exit(0);
}

const originalFetch = globalThis.fetch;
try {
  let forwarded = null;
  globalThis.fetch = async (url, init) => {
    forwarded = { url: String(url), init };
    return Response.json({ ok: true, enabled: true, verified: true });
  };
  const request = new Request("https://member.test/fn/totp", {
    method: "POST",
    headers: { authorization: "Bearer firebase-owner-token", "content-type": "application/json" },
    body: JSON.stringify({ action: "verify", code: "123456" })
  });
  const response = await totpHandler(request);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, enabled: true, verified: true });
  assert.equal(forwarded.url, "https://msdn-fondateur.msdigitalnetwork.workers.dev/fn/totp");
  assert.equal(forwarded.init.headers.authorization, "Bearer firebase-owner-token");
  assert.deepEqual(JSON.parse(forwarded.init.body), { action: "verify", code: "123456" });

  forwarded = null;
  const unauthenticated = await totpHandler(new Request("https://member.test/fn/totp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "status" })
  }));
  assert.equal(unauthenticated.status, 401);
  assert.equal(forwarded, null, "Aucun appel au Worker Fondateur sans jeton.");

  const invalidAction = await totpHandler(new Request("https://member.test/fn/totp", {
    method: "POST",
    headers: { authorization: "Bearer token", "content-type": "application/json" },
    body: JSON.stringify({ action: "not-valid" })
  }));
  assert.equal(invalidAction.status, 400);
  assert.equal(forwarded, null, "Les actions non autorisées ne doivent pas être relayées.");
} finally {
  globalThis.fetch = originalFetch;
}

console.log("Member TOTP bridge tests passed: fail-closed gate, shared session, owner proxy, auth and action validation.");
