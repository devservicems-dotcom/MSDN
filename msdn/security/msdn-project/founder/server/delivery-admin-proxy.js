// Proxy sécurisé vers le Worker Membres : l'API livraison valide elle-même le jeton Firebase et l'UID Fondateur.
export default async function handler(request, env) {
  if (!env.MEMBER || typeof env.MEMBER.fetch !== 'function') {
    return new Response(JSON.stringify({ ok: false, message: 'Le service Membres n’est pas lié au Worker Fondateur.' }), {
      status: 503, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
  const url = new URL(request.url);
  url.pathname = '/fn/delivery';
  url.search = '';
  const forwarded = new Request(url.toString(), request);
  return env.MEMBER.fetch(forwarded);
}
