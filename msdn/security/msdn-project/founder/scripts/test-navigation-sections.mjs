// Vérifie que chaque rubrique du Founder Center est reliée à un serveur qui la connaît.
// Une rubrique absente de la liste du serveur (SECTIONS) affiche « Rubrique inconnue » : ce test l'empêche.
import fs from 'node:fs';
const js = fs.readFileSync('public/fondateur/assets/js/app.js', 'utf8');
const ops = fs.readFileSync('server/founder/msdn-operations.mjs', 'utf8');
const shared = fs.readFileSync('server/founder/_shared.mjs', 'utf8');
const failures = [];

// 1) Rubriques de services : chaque section envoyée au serveur doit exister dans SECTIONS.
const sectionsBlock = ops.match(/const SECTIONS = \{([\s\S]*?)\n\};/);
if (!sectionsBlock) failures.push('SECTIONS introuvable dans msdn-operations.mjs');
const serverSections = new Set([...(sectionsBlock ? sectionsBlock[1] : '').matchAll(/^\s*([a-z][a-z\-]*):/gm)].map((m) => m[1]));
const routesBlock = js.match(/const msdnServiceRoutes = \{([\s\S]*?)\n\};/);
const localSections = new Set(['member-tasks', 'settings']); // rendues localement, sans appel serveur
if (!routesBlock) failures.push('msdnServiceRoutes introuvable dans app.js');
// Une seule entrée de menu pilote la communauté, les partenariats et le VCF.
const menuStart = js.indexOf("label: 'APPLICATION UTILISATEUR MSDN'");
const menuEnd = js.indexOf("label: 'GESTION INTERNE'", menuStart);
const msdnMenu = menuStart >= 0 && menuEnd > menuStart ? js.slice(menuStart, menuEnd) : '';
if (!/\['community',\s*'Communauté, Partenaires & VCF'/.test(msdnMenu)) failures.push('entrée unique « Communauté, Partenaires & VCF » absente');
if (/\['partner-applications',\s*'Demandes de partenariat'/.test(msdnMenu)) failures.push('doublon « Demandes de partenariat » encore présent dans le menu');
if (!/quickCard\('Partenariats & VCF'.*?'community'\)/.test(js)) failures.push('raccourci Partenariats & VCF non relié à la rubrique unique');
if (!/['"]partner-applications['"]:\s*\['community'/.test(js)) failures.push('ancien lien « partner-applications » non conservé comme alias vers la communauté');
const routeEntries = [...(routesBlock ? routesBlock[1] : '').matchAll(/(?:'([a-z\-]+)'|([a-z][a-z\-]*)):\s*\['([a-z\-]+)'/g)].map((m) => [m[1] || m[2], m[3]]);
for (const [route, section] of routeEntries) {
  if (!localSections.has(section) && !serverSections.has(section)) failures.push(`rubrique « ${route} » → section « ${section} » inconnue du serveur`);
}
// Les rubriques locales ne doivent pas appeler msdn-operations.
if (!/localOnly\s*=\s*\[\s*'member-tasks',\s*'settings'\s*\]/.test(js)) failures.push('les rubriques locales ne sont plus exclues de l’appel msdn-operations');

// 2) Modules de l'espace de travail : chaque collection utilisée doit être déclarée côté serveur.
const collections = new Set([...shared.matchAll(/^\s*([a-z][a-z\-]*):\s*\{\s*read/gm)].map((m) => m[1]));
for (const m of js.matchAll(/api\('workspace',\s*\{\s*query:\s*`\?collection=\$\{encodeURIComponent\('([a-z\-]+)'\)\}`/g)) {
  if (!collections.has(m[1])) failures.push(`collection « ${m[1]} » absente du serveur`);
}

// 3) Chaque appel api('nom') du tableau de bord doit avoir une route : contrôlé par le test de routes du projet.
if (failures.length) {
  console.error('Test navigation Fondateur ÉCHOUÉ :\n - ' + failures.join('\n - '));
  process.exit(1);
}
console.log(`Test navigation Fondateur OK : ${routeEntries.length} rubriques de services vérifiées, sections reliées au serveur.`);
