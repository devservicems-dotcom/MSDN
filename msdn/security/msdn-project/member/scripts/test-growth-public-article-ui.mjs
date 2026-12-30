import assert from 'node:assert/strict';
import { growthPublic } from '../src/growth-public.js';

const article = {
  title: 'Comment gagner de l’argent en vendant des produits digitaux au Niger et en Afrique',
  slug: 'vendre-produits-digitaux',
  category: 'Entrepreneuriat',
  excerpt: 'Découvrez comment lancer et vendre des produits digitaux au Niger et en Afrique.',
  body: '1. **Identifier une niche adaptée**\r\nCommencez par analyser les besoins spécifiques de votre audience.\r\n\r\n2. **Créer un produit digital de qualité**\r\nStructurez votre contenu pour vos utilisateurs.',
  published_at: '2026-12-11T00:00:00.000Z',
};

const env = {
  GROWTH_DB: {
    prepare(query) {
      assert.match(query, /growth_articles/);
      return {
        bind(slug) {
          assert.equal(slug, article.slug);
          return { first: async () => article };
        },
      };
    },
  },
};

const response = await growthPublic(
  new Request(`https://msdigitalnetwork.site/actualites/${article.slug}`),
  env,
);
assert.equal(response.status, 200);
const html = await response.text();
assert.match(html, /<h2>Identifier une niche adaptée<\/h2>/);
assert.match(html, /<h2>Créer un produit digital de qualité<\/h2>/);
assert.equal((html.match(/class="article-step"/g) ?? []).length, 2);
assert.doesNotMatch(html, /\*\*/);
assert.match(html, /\/logo-msdn\.png\?v=20261211-article-blue/);
assert.match(html, /#155EEF/);
assert.match(html, /linear-gradient\(135deg,#0B1F44 0%,#113E85 58%,#155EEF 100%\)/);
assert.doesNotMatch(html, /#(?:B88945|C49A54|D4AF37|8B5A2B)/i);
console.log('Growth article: Markdown nettoyé, étapes structurées, thème bleu et logo clair OK.');
