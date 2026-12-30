import assert from 'node:assert/strict';

// Simule plusieurs clés du même fournisseur puis plusieurs fournisseurs dans l'ordre du routeur.
for (const name of ['GROQ_API_KEYS','GROQ_API_KEY','GEMINI_API_KEYS','GEMINI_API_KEY','OPENAI_API_KEYS','OPENAI_API_KEY','GROQ_MODEL','GEMINI_MODEL','GEMINI_FALLBACK_MODEL']) delete process.env[name];
process.env.GROQ_API_KEYS = 'GROQ_KEY_ONE\nGROQ_KEY_TWO';
process.env.GEMINI_API_KEYS = 'GEMINI_KEY_ONE\nGEMINI_KEY_TWO';
process.env.OPENAI_API_KEY = 'OPENAI_KEY_LAST';
const { generateGeminiText } = await import('../server/_gemini.js');
const originalFetch = globalThis.fetch;
try {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const headers = new Headers(init.headers);
    calls.push({ url: String(url), auth: headers.get('authorization'), googleKey: headers.get('x-goog-api-key') });
    if (String(url).includes('api.groq.com') || String(url).includes('generativelanguage.googleapis.com')) {
      return new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), { status: 429 });
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Réponse issue du fournisseur suivant.' } }] }), { status: 200 });
  };
  const result = await generateGeminiText({ contents: [{ role: 'user', content: 'Tester le secours multi-fournisseurs' }] });
  assert.equal(result.ok, true);
  assert.equal(result.provider, 'openai');
  assert.equal(result.text, 'Réponse issue du fournisseur suivant.');
  assert.equal(calls.length, 5);
  assert.match(calls[0].url, /api\.groq\.com/);
  assert.equal(calls[0].auth, 'Bearer GROQ_KEY_ONE');
  assert.equal(calls[1].auth, 'Bearer GROQ_KEY_TWO');
  assert.equal(calls[2].googleKey, 'GEMINI_KEY_ONE');
  assert.equal(calls[3].googleKey, 'GEMINI_KEY_TWO');
  assert.match(calls[4].url, /api\.openai\.com/);
} finally {
  globalThis.fetch = originalFetch;
}
console.log('test-ai-provider-pool: OK — deux clés Groq, deux clés Gemini puis OpenAI');
