import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../public/fondateur/assets/js/push.js', import.meta.url), 'utf8');
for (const text of ['adresse HTTPS sécurisée', 'clé publique VAPID est invalide', 'Session expirée', 'HTTP ${saveResponse.status}', 'Service worker indisponible', 'Activation impossible :']) {
  if (!source.includes(text)) throw new Error(`Diagnostic Push manquant : ${text}`);
}
if (source.includes("'error': 'Activation impossible pour le moment.'")) throw new Error('Le message Push générique historique est encore présent.');
console.log('Tests diagnostic du bouton Push OK : erreurs navigateur, serveur et configuration différenciées.');
