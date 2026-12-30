import assert from "node:assert/strict";
import { aiProviders, runAssistant } from "../worker.js";

assert.deepEqual(aiProviders({ GROQ_API_KEY: "g", GEMINI_API_KEYS: "a\nb", AI: {} }), ["groq", "gemini", "cloudflare"]);
assert.deepEqual(aiProviders({ GEMINI_API_KEY: "g" }), ["gemini"]);

const calls = [];
const env = {
  FOUNDER: {
    async fetch(request) {
      calls.push(request);
      const url = new URL(request.url);
      assert.equal(url.pathname, "/fn/ai-assistant");
      assert.equal(request.method, "POST");
      assert.equal(request.headers.get("authorization"), "Bearer founder-test-token");
      const body = await request.json();
      assert.equal(body.prompt, "Bonjour");
      assert.equal(body.system, "Tu es un assistant.");
      return new Response(JSON.stringify({ answer: "Réponse Gemini 2.5", provider: "Gemini 2.5 Flash" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
  }
};
const result = await runAssistant(env, "Tu es un assistant.", "Bonjour", "founder-test-token");
assert.equal(result.content, "Réponse Gemini 2.5");
assert.equal(result.provider, "Gemini 2.5 Flash");
assert.equal(calls.length, 1);
console.log("MSDN AI Manager : délégation sécurisée vers Founder Center / pool IA : OK");
