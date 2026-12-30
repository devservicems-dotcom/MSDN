import assert from 'node:assert/strict';
process.env.GROQ_API_KEY = 'GROQ_TEST_KEY';
process.env.GROQ_MODEL = 'llama-test-model';
process.env.GEMINI_API_KEYS = 'GEMINI_KEY_ONE\nGEMINI_KEY_TWO';
process.env.GEMINI_API_KEY = '';
process.env.GEMINI_FALLBACK_MODEL = '';
const { generateGeminiText } = await import('../server/_gemini.js');
const originalFetch = globalThis.fetch;
try {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body || '{}')) });
    if (String(url).includes('api.groq.com')) {
      return new Response(JSON.stringify({ error: { message: 'rate limit exceeded' } }), { status: 429 });
    }
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'Réponse via Gemini 2.5' }] } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20 }
    }), { status: 200 });
  };
  const result = await generateGeminiText({
    model: 'gemini-3.8-flash',
    contents: [{ role: 'user', content: 'Créer une formation' }],
    maxOutputTokens: 1000
  });
  assert.equal(result.ok, true);
  assert.equal(result.provider, 'gemini');
  assert.equal(result.model, 'gemini-2.5-flash');
  assert.equal(result.text, 'Réponse via Gemini 2.5');
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /api\.groq\.com/);
  assert.match(calls[1].url, /models\/gemini-2\.5-flash:generateContent/);
  assert.equal(calls[1].headers.get('x-goog-api-key'), 'GEMINI_KEY_ONE');

  const primaryCalls = [];
  globalThis.fetch = async (url) => {
    primaryCalls.push(String(url));
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Réponse via Groq' } }] }), { status: 200 });
  };
  const primary = await generateGeminiText({ contents: [{ role: 'user', content: 'test' }] });
  assert.equal(primary.ok, true);
  assert.equal(primary.provider, 'groq');
  assert.equal(primary.text, 'Réponse via Groq');
  assert.equal(primaryCalls.length, 1, 'Gemini ne doit pas être appelé si Groq fonctionne');
} finally {
  globalThis.fetch = originalFetch;
  delete process.env.GROQ_API_KEY;
  delete process.env.GROQ_MODEL;
  delete process.env.GEMINI_API_KEYS;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_FALLBACK_MODEL;
}
console.log('test-ai-groq-gemini-fallback: OK');
