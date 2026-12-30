import assert from 'node:assert/strict';
process.env.GEMINI_API_KEYS = 'KEY_ONE\nKEY_TWO';
process.env.GEMINI_API_KEY = '';
const { getGeminiApiKeys, fetchGeminiInteractions } = await import('../server/_gemini.js');
assert.deepEqual(getGeminiApiKeys(), ['KEY_ONE', 'KEY_TWO']);
const originalFetch = globalThis.fetch;
try {
  const used = [];
  globalThis.fetch = async (_url, init) => {
    used.push(init.headers['x-goog-api-key']);
    return used.length === 1
      ? new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), { status: 429 })
      : new Response(JSON.stringify({ id: 'ok', output_image: { data: 'aGVsbG8=', mime_type: 'image/png' } }), { status: 200 });
  };
  const response = await fetchGeminiInteractions({ model: 'gemini-test', input: 'test' }, { timeout: 1000 });
  assert.equal(response.status, 200, 'la seconde clé doit être essayée après un 429');
  assert.deepEqual(used, ['KEY_ONE', 'KEY_TWO']);

  const failedKeys = [];
  globalThis.fetch = async (_url, init) => {
    failedKeys.push(init.headers['x-goog-api-key']);
    return new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), { status: 429 });
  };
  const exhausted = await fetchGeminiInteractions({ model: 'gemini-test', input: 'test' }, { timeout: 1000 });
  assert.equal(exhausted.status, 429);
  assert.deepEqual(failedKeys, ['KEY_ONE', 'KEY_TWO'], 'toutes les clés sont essayées');
} finally {
  globalThis.fetch = originalFetch;
}
console.log('test-ai-studio-key-failover: OK');
