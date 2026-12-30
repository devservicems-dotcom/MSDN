import { firebaseConfig } from '/fondateur/firebase-config.js';
import { loadMailCenterPage, bindMailCenter } from './mail-center.js?v=20261226-mailcenter-v2';
import { init as initPush } from './push.js?v=20261213-notifications-scope-v2';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-app.js';
import { getAuth, setPersistence, browserLocalPersistence, signInWithEmailAndPassword, createUserWithEmailAndPassword, signInWithCustomToken, signOut, onAuthStateChanged, reload, EmailAuthProvider, reauthenticateWithCredential } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
async function readFounderMailResponse(response, fallback) { const raw = await response.text().catch(() => ''); let data; try { data = JSON.parse(raw); } catch { throw new Error('Réponse de messagerie invalide. Réessaie plus tard.'); } if (!response.ok || data?.ok !== true) throw new Error(String(data?.message || fallback)); return data; }
async function sendPremiumAuthEmail(action, firebaseUser, extra = {}) { const token = await firebaseUser.getIdToken(true); const response = await fetch('/fondateur/fn/auth-email', { method:'POST', headers:{'content-type':'application/json', authorization:`Bearer ${token}`}, body:JSON.stringify({ action, ...extra }) }); return readFounderMailResponse(response, 'L’e-mail MSDN n’a pas pu être envoyé.'); }
async function sendPremiumReset(email) { const response = await fetch('/fondateur/fn/auth-email', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ action:'reset', email }) }); return readFounderMailResponse(response, 'La demande de réinitialisation est indisponible.'); }
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const safeHref = value => {
  try {
    const url = new URL(String(value || ''));
    return ['http:', 'https:'].includes(url.protocol) ? escapeHtml(url.href) : '#';
  } catch { return '#'; }
};
const defaultMemberAppUrl = value => { try { const url = new URL(String(value || '')); return url.protocol === 'https:' ? new URL('/utilisateur/', url.origin).href : ''; } catch { return ''; } };
const safeNumber = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const initials = value => String(value || 'MS').trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() || '').join('') || 'MS';
const dateText = value => value ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(new Date(value)) : '—';
const dateTimeText = value => value ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
const roleNames = { owner: 'Fondateur principal', founder: 'Fondateur', cofounder: 'Cofondateur', director: 'Directeur', finance: 'Responsable financier', manager: 'Responsable', technician: 'Technique', partner: 'Partenaire', auditor: 'Auditeur', collaborator: 'Collaborateur' };
// Modèle « Cofondateur » : seuls les droits nécessaires pour donner un travail (support, preuves, Marketplace, membres).
const COFOUNDER_PRESET = ['msdn.support.read', 'msdn.support.manage', 'msdn.tasks.review', 'msdn.marketplace.read', 'msdn.marketplace.manage', 'msdn.members.read'];
const PERMISSION_PROFILES = [
  { id: 'direction', label: 'Direction générale', permissions: ['dashboard.read','team.read','departments.read','projects.read','reports.read','msdn.members.read','msdn.support.read'] },
  { id: 'technique', label: 'Direction technique', permissions: ['apps.read','apps.manage','msdn.content.read','msdn.content.manage','msdn.trainings.read','msdn.trainings.manage','msdn.videos.read','msdn.videos.manage','msdn.ebooks.read','msdn.ebooks.manage'] },
  { id: 'finance', label: 'Direction financière', permissions: ['finance.read','reports.read','msdn.payments.read','msdn.withdrawals.read','msdn.wallet.read'] },
  { id: 'commerciale', label: 'Direction commerciale', permissions: ['msdn.marketplace.read','msdn.marketplace.manage','msdn.marketing.read','msdn.marketing.manage','msdn.passes.read','msdn.opportunities.read'] },
  { id: 'communautaire', label: 'Direction communautaire', permissions: ['msdn.support.read','msdn.support.manage','msdn.community.read','msdn.members.read','msdn.activity.read','msdn.messages.read'] },
  { id: 'projets', label: 'Gestionnaire de projets', permissions: ['projects.read','projects.manage','tasks.read','tasks.manage','documents.read','documents.manage'] },
  { id: 'missions-applications', label: 'Missions — applications', permissions: ['msdn.tasks.read','apps.read','apps.manage','msdn.content.read','msdn.content.manage'] },
  { id: 'missions-formations', label: 'Missions — formations', permissions: ['msdn.tasks.read','msdn.trainings.read','msdn.trainings.manage'] },
  { id: 'missions-tutoriels', label: 'Missions — tutoriels et vidéos', permissions: ['msdn.tasks.read','msdn.videos.read','msdn.videos.manage'] },
  { id: 'missions-ebooks', label: 'Missions — e-books', permissions: ['msdn.tasks.read','msdn.ebooks.read','msdn.ebooks.manage'] },
  { id: 'missions-marketplace', label: 'Missions — marketplace et livraison', permissions: ['msdn.tasks.read','msdn.marketplace.read','msdn.marketplace.manage'] },
  { id: 'missions-support', label: 'Missions — assistance et litiges', permissions: ['msdn.tasks.read','msdn.support.read','msdn.support.manage'] },
];
const permissionLabels = [
  ['dashboard.read', 'Tableau de bord', 'Consulter les indicateurs internes'],
  ['team.read', 'Voir l’équipe', 'Consulter les profils et invitations'],
  ['team.invite', 'Inviter des membres', 'Créer des invitations'],
  ['team.manage', 'Gérer l’équipe', 'Modifier les accès et statuts'],
  ['members.read', 'Voir les membres MSDN', 'Recherche exacte par UID'],
  ['departments.read', 'Voir les départements', 'Consulter les départements'],
  ['departments.manage', 'Gérer les départements', 'Créer et modifier les départements'],
  ['projects.read', 'Voir les projets', 'Consulter les projets'],
  ['projects.manage', 'Gérer les projets', 'Créer et modifier les projets'],
  ['tasks.read', 'Voir les tâches', 'Consulter les tâches'],
  ['tasks.manage', 'Gérer les tâches', 'Créer et modifier les tâches'],
  ['apps.read', 'Voir les applications', 'Consulter le catalogue MSDN'],
  ['apps.manage', 'Gérer les applications', 'Créer et modifier les fiches applications'],
  ['announcements.read', 'Voir les annonces', 'Consulter les annonces internes'],
  ['announcements.manage', 'Gérer les annonces', 'Créer et modifier les annonces'],
  ['meetings.read', 'Voir les réunions', 'Consulter les réunions'],
  ['meetings.manage', 'Gérer les réunions', 'Créer et modifier les réunions'],
  ['documents.read', 'Voir les documents', 'Consulter les références documentaires'],
  ['documents.manage', 'Gérer les documents', 'Ajouter des références de documents'],
  ['finance.read', 'Consulter les finances', 'Voir le journal interne'],
  ['finance.create_entry', 'Ajouter une note financière', 'Enregistrer une dépense à examiner ou une note'],
  ['reports.read', 'Voir les rapports', 'Consulter les rapports internes'],
    ['security.read', 'Voir la sécurité', 'Consulter les informations de sécurité'],
  ['settings.manage', 'Gérer les paramètres', 'Modifier les paramètres disponibles'],
  ['services.overview.read', 'Voir le tableau de bord MSDN', 'Consulter la synthèse des services de l’application utilisateur'],
  ['msdn.members.read', 'Consulter les membres MSDN', 'Consulter les comptes et leurs abonnements'],
  ['msdn.tasks.read', 'Voir les missions et preuves', 'Consulter les missions et les justificatifs déposés'],
  ['msdn.tasks.review', 'Valider les preuves des missions', 'Approuver ou refuser une preuve avec journal et crédit sécurisé'],
  ['msdn.payments.read', 'Voir les paiements', 'Consulter les demandes de paiement et dépôts'],
  ['msdn.subscriptions.read', 'Voir les abonnements', 'Consulter les offres Starter, VIP et statuts membres'],
  ['msdn.withdrawals.read', 'Voir les retraits', 'Consulter les demandes de retrait des membres'],
  ['msdn.media.read', 'Superviser Cloudinary', 'Voir les quotas, l’usage et les médias MSDN'],
  ['msdn.content.read', 'Accès global historique en lecture des contenus', 'Compatibilité avec les anciens rôles qui donnaient accès à tout le contenu'],
  ['msdn.content.manage', 'Accès global historique de gestion des contenus', 'Compatibilité avec les anciens rôles qui géraient tout le contenu'],
  ['msdn.trainings.read', 'Voir les formations', 'Consulter le catalogue des formations publiées'],
  ['msdn.trainings.manage', 'Gérer les formations', 'Ajouter, modifier, publier et retirer les formations'],
  ['msdn.videos.read', 'Voir les tutoriels', 'Consulter les tutoriels et leurs aperçus vidéo'],
  ['msdn.videos.manage', 'Gérer les tutoriels', 'Ajouter, modifier, publier et retirer les tutoriels'],
  ['msdn.ebooks.read', 'Voir les e-books', 'Consulter les e-books des fondateurs et des membres'],
  ['msdn.ebooks.manage', 'Gérer les e-books', 'Ajouter, modifier, publier et retirer les e-books'],
  ['msdn.marketplace.read', 'Voir Marketplace', 'Consulter produits, commandes et demandes'],
  ['msdn.marketplace.manage', 'Modérer les publications Marketplace', 'Modifier ou retirer les produits publiés par les membres'],
  ['msdn.marketing.read', 'Voir Marketing', 'Consulter campagnes et demandes marketing'],
  ['msdn.marketing.manage', 'Gérer les campagnes', 'Créer, publier et archiver les campagnes visibles par les membres'],
  ['msdn.opportunities.read', 'Voir Skill-to-Job et Business OS', 'Consulter les opportunités et candidatures'],
  ['msdn.opportunities.review', 'Traiter les candidatures Skill-to-Job', 'Faire évoluer le statut des candidatures avec consentement'],
  ['msdn.live.read', 'Voir MS Live', 'Consulter lives, cadeaux et classements'],
  ['msdn.community.read', 'Voir la communauté et VCF', 'Consulter profils professionnels, réseau et parrainages'],
  ['msdn.notifications.read', 'Voir les notifications', 'Consulter annonces, liens sociaux et état push'],
  ['msdn.apps.read', 'Voir le catalogue d’applications', 'Consulter les applications et demandes'],
  ['msdn.logs.read', 'Voir les journaux MSDN', 'Consulter le journal d’administration de l’application'],
  ['msdn.wallet.read', 'Voir le portefeuille et les commissions', 'Consulter les soldes et commissions sans débiter ni créditer'],
  ['msdn.support.read', 'Voir le support', 'Consulter les coordonnées et demandes de suppression'],
  ['msdn.marketplace.manage', 'Gérer la Marketplace', 'Ajouter et publier les produits et services de la Marketplace'],
  ['msdn.settings.read', 'Voir les paramètres MSDN', 'Consulter WhatsApp, support, message d’accueil et liens Chariow'],
  ['msdn.settings.manage', 'Modifier les paramètres MSDN', 'Changer WhatsApp, support, message d’accueil et liens Chariow de l’application membre'],
  ['msdn.live.manage', 'Modérer les lives', 'Terminer ou supprimer un live (sans cadeaux ni versements)'],
  ['msdn.passes.read', 'Voir les Pass et promotions', 'Consulter les offres Starter et VIP et leurs promotions'],
  ['msdn.passes.manage', 'Modifier les Pass et promotions', 'Changer prix, commission, promotion et publication des Pass (journalisé)'],
  ['msdn.withdrawals.manage', 'Traiter les retraits', 'Examiner, approuver, refuser et confirmer le versement des retraits'],
  ['msdn.support.manage', 'Répondre au support', 'Répondre aux messages des membres et gérer la disponibilité du support'],
  ['msdn.messages.read', 'Voir les statistiques de messagerie', 'Consulter les volumes de conversation sans lire les messages privés'],
  ['msdn.rewards.read', 'Voir les récompenses et le classement', 'Consulter les notifications de récompense et le classement membres'],
  ['msdn.activity.read', 'Voir le centre d’activité', 'Consulter les événements récents de l’application utilisateur'],
  ['msdn.ai.use', 'Utiliser le Studio IA', 'Discuter avec l’assistant, générer des textes, images et vidéos selon les quotas autorisés'],
  ['msdn.ai.read', 'Voir les intégrations IA', 'Voir l’état de configuration Gemini, notifications push et Agora']
];
const navGroups = [
  { label: 'MON ESPACE', items: [['my-earnings', 'Mes gains & retrait', '💰', 'self.earnings'], ['work-earnings', 'WORK & EARN', '◈', 'self.earnings'], ['work-settings', 'Barème des gains', '⚖', 'self.owner'], ['withdraw-methods', 'Moyens de retrait', '🏦', 'self.owner']] },
  { label: 'OFFRES MSDN', items: [['passes', 'Pass & promotions', '💎', 'msdn.passes.read'], ['products', 'Catalogue Marketplace', '🛍️', 'msdn.marketplace.read']] },
  { label: 'CONTENU MSDN', items: [['msdn-content', 'Catalogue central', '📚', 'msdn.content.read'], ['trainings', 'Formations', '📚', 'msdn.trainings.read'], ['videos', 'Tutoriels', '🎬', 'msdn.videos.read'], ['ebooks', 'E-books', '🧾', 'msdn.ebooks.read']] },
  { label: 'PILOTAGE', items: [['overview', 'Vue générale', '◫', 'dashboard.read']] },
  { label: 'GOUVERNANCE', items: [['team', 'Équipe fondatrice', '♙', 'team.read'], ['departments', 'Départements', '🛍️', 'departments.read'], ['members', 'Membres MSDN', '◎', 'members.read'], ['realtime-members', 'Profils Realtime Database', '▤', 'self.owner']] },
  { label: 'OPÉRATIONS INTERNES', items: [['projects', 'Projets internes', '◇', 'projects.read'], ['tasks', 'Tâches de l’équipe', '☷', 'tasks.read'],
    ['member-tasks', 'Tâches des membres', '☷', 'tasks.manage'], ['apps', 'Applications internes', '▣', 'apps.read'], ['announcements', 'Annonces internes', '◉', 'announcements.read'], ['meetings', 'Réunions', '◷', 'meetings.read'], ['documents', 'Documents', '📚', 'documents.read']] },
  { label: 'MESSAGERIE ET ALERTES', items: [['mail-center', 'MSDN MAIL CENTER', '📨', 'self.owner'], ['inbox', 'Messagerie & notifications', '✉', 'msdn.notifications.read'], ['help-center', 'Centre d’aide / FAQ', '❓', 'msdn.support.read'], ['disputes', 'Litiges', '⚖', 'msdn.support.read']] },
  { label: 'APPLICATION UTILISATEUR MSDN', items: [
    ['msdn-overview', 'Vue d’ensemble MSDN', '◫', 'services.overview.read'],
    ['members-msdn', 'Annuaire membres MSDN', '◎', 'msdn.members.read'],
    ['account-sync', 'Comptes & synchronisation', '♻', 'msdn.members.read'],
    ['blocked-users', 'Utilisateurs bloqués', '⊘', 'msdn.members.read'],
    ['tasks-review', 'Missions & approbations', '☑', 'msdn.tasks.read'],
    ['cloudinary', 'Cloudinary & médias', '▧', 'msdn.media.read'],
    ['msdn-payments', 'Paiements & dépôts', '💎', 'msdn.payments.read'],
    ['subscriptions', 'Abonnements Starter / VIP', '♢', 'msdn.subscriptions.read'],
    ['withdrawals', 'Demandes de retrait', '⇧', 'msdn.withdrawals.read'],
    ['marketplace', 'Modération & commandes', '▣', 'msdn.marketplace.read'],
    ['shop-management', 'Gestion MS CHOP', '🛍️', 'self.owner'],
    ['delivery-control', 'MSDN DELIVERY & SECURITY', '📦', 'self.owner'],
    ['marketing-msdn', 'Marketing & campagnes', '◉', 'msdn.marketing.read'],
    ['skill-to-job', 'Skill-to-Job & Business OS', '◇', 'msdn.opportunities.read'],
    ['ms-live', 'MS Live & classement', '◉', 'msdn.live.read'],
    ['community', 'Communauté, Partenaires & VCF', '◎', 'msdn.community.read'],
    ['wallet-msdn', 'Portefeuille & commissions', '💎', 'msdn.wallet.read'],
    ['activity-msdn', 'Activité de l’application', '☷', 'msdn.activity.read'],
    ['messages-msdn', 'Messagerie (statistiques)', '✉', 'msdn.messages.read'],
    ['rewards-msdn', 'Récompenses & classement', '🏆', 'msdn.rewards.read'],
    ['support-msdn', 'Support & assistance', '☏', 'msdn.support.read'],
    ['reviews-msdn', 'Avis & commentaires', '★', 'msdn.community.read'],
    ['web-builder', 'MSDN Web Builder', '🧱', 'self.owner'],
    ['landing-msdn', 'Écran d’accueil membres', '▧', 'msdn.support.manage'],
    ['ai-msdn', 'Assistant IA & intégrations', '✧', 'msdn.ai.read'],
    ['settings-founder', 'Paramètres', '⚙', 'msdn.ai.read'],
    ['notifications-msdn', 'Notifications & annonces', '✉', 'msdn.notifications.read'],
    ['applications-msdn', 'Catalogue d’applications', '▣', 'msdn.apps.read'],
    ['logs-msdn', 'Journal MSDN', '⌁', 'msdn.logs.read']
  ] },
  { label: 'GESTION INTERNE', items: [['finance', 'Comptabilité interne', '💎', 'finance.read'], ['reports', 'Rapports internes', '🧾', 'reports.read']] },
  { label: 'SYSTÈME', items: [['incidents', 'Incidents', '⚠', 'security.read'], ['service-monitoring', 'Journal de surveillance', '📡', 'security.read'], ['sites-platforms', 'Sites Web et Plateformes', '🌐', 'settings.manage'], ['backups', 'Journal des sauvegardes', '💾', 'settings.manage'], ['cloud-storage', 'MSDN CLOUD STORAGE MANAGER', '☁️', 'self.owner'], ['security', 'Sécurité', '⛨', 'security.read'], ['settings', 'Paramètres', '⚙', 'settings.manage']] }
];
const modules = {
  products: { title: 'Marketplace', eyebrow: 'OFFRES MSDN', desc: 'Gère les offres du fondateur et les publications membres dans les mêmes collections Firebase.', icon: '🛍️', permission: 'msdn.marketplace.manage', fields: [['title', 'Nom du produit ou service', 'text', true], ['category', 'Catégorie', 'text', true], ['description', 'Description', 'textarea'], ['price', 'Prix FCFA', 'number'], ['image', ''], ['seller', 'Vendeur', 'text'], ['whatsapp', 'WhatsApp du vendeur (avec indicatif)', 'text', true], ['audience', 'Qui peut voir', 'select', false, ['all', 'users', 'starter', 'vip']], ['status', 'Publication', 'select', false, ['published', 'draft']]] },
  trainings: { title: 'Formations', eyebrow: 'CONTENU MSDN', desc: 'Ajoute les formations visibles par les membres selon leur abonnement.', icon: '📚', permission: 'msdn.trainings.manage', fields: [['title', 'Titre', 'text', true], ['category', 'Catégorie', 'text', true], ['description', 'Description', 'textarea'], ['image', ''], ['videoUrl', 'Lien vidéo / cours', 'url'], ['telegramUrl', 'Lien Telegram', 'url'], ['requiredPass', 'Abonnement requis', 'select', false, ['starter', 'vip']], ['order', 'Ordre d’affichage', 'number'], ['status', 'Publication (manuelle)', 'select', false, ['draft', 'published']]] },
  videos: { title: 'Tutoriels', eyebrow: 'CONTENU MSDN', desc: 'Publie les tutoriels vidéo sur l’accueil de l’application membre.', icon: '🎬', permission: 'msdn.videos.manage', fields: [['title', 'Titre', 'text', true], ['url', 'Lien YouTube HTTPS (ou fichier vidéo ci-dessous)', 'url', false], ['description', 'Description', 'textarea'], ['image', ''], ['section', 'Emplacement', 'select', false, ['presentation', 'formations', 'tasks']], ['audience', 'Qui peut voir', 'select', false, ['all', 'users', 'starter', 'vip']], ['status', 'Publication', 'select', false, ['published', 'draft']]] },
  ebooks: { title: 'E-books', eyebrow: 'CONTENU MSDN', desc: 'Ajoute une couverture et le fichier PDF. Choisis le paiement KomiPay MSDN ou la boutique Chariow.', icon: '🧾', permission: 'msdn.ebooks.manage', fields: [['title', 'Titre de l’e-book', 'text', true], ['category', 'Catégorie', 'text'], ['price', 'Prix FCFA (0 = gratuit)', 'number'], ['paymentProvider', 'Mode de paiement', 'select', false, ['komipay', 'chariow']], ['chariowUrl', 'Lien de paiement Chariow', 'url'], ['description', 'Description', 'textarea'], ['author', 'Auteur', 'text'], ['audience', 'Qui peut voir', 'select', false, ['all', 'users', 'starter', 'vip']], ['status', 'Publication', 'select', false, ['published', 'draft']]] },
  'sites-platforms': { title: 'Sites Web et Plateformes', eyebrow: 'SYSTÈME', desc: 'Référence les sites, applications, domaines et plateformes MSDN avec leur statut et leurs liens officiels.', icon: '🌐', permission: 'settings.manage', fields: [['name', 'Nom', 'text', true], ['type', 'Type', 'select', true, ['Site web', 'Application', 'Plateforme', 'Service']], ['url', 'URL officielle', 'url'], ['domain', 'Domaine', 'text'], ['provider', 'Hébergeur', 'text'], ['status', 'Statut', 'select', true, ['En ligne', 'En préparation', 'Maintenance', 'Hors ligne']], ['notes', 'Notes', 'textarea']] },
  'help-center': { title: 'Centre d’aide / FAQ', eyebrow: 'ASSISTANCE', desc: 'Rédige les questions fréquentes affichées aux membres. Seules les réponses publiées sont visibles.', icon: '❓', permission: 'msdn.support.manage', fields: [['question', 'Question', 'text', true], ['answer', 'Réponse', 'textarea', true], ['category', 'Catégorie', 'select', false, ['Compte', 'Paiements', 'Retraits', 'Missions', 'Diffuseur', 'Autre']], ['status', 'Statut', 'select', true, ['Publiée', 'Brouillon']]] },
  'disputes': { title: 'Litiges', eyebrow: 'ASSISTANCE', desc: 'Suit les réclamations et litiges des membres jusqu’à leur résolution, avec le motif de décision.', icon: '⚖', permission: 'msdn.support.manage', fields: [['subject', 'Objet', 'text', true], ['memberUid', 'UID du membre', 'text'], ['description', 'Description', 'textarea'], ['status', 'Statut', 'select', true, ['Ouvert', 'En cours', 'Résolu', 'Clos']], ['resolution', 'Décision', 'textarea']] },
  'incidents': { title: 'Incidents', eyebrow: 'SURVEILLANCE', desc: 'Consigne les incidents techniques, leur gravité et leur résolution.', icon: '⚠', permission: 'settings.manage', fields: [['title', 'Titre de l’incident', 'text', true], ['severity', 'Gravité', 'select', true, ['Mineure', 'Majeure', 'Critique']], ['service', 'Service concerné', 'text'], ['description', 'Description', 'textarea'], ['status', 'Statut', 'select', true, ['Ouvert', 'En cours', 'Résolu']], ['resolvedAt', 'Date de résolution', 'date']] },
  'service-monitoring': { title: 'Journal de surveillance', eyebrow: 'SURVEILLANCE', desc: 'Note l’état des services (Workers, sites, intégrations) après vérification manuelle. Aucune vérification automatique n’est faite par cette page.', icon: '📡', permission: 'settings.manage', fields: [['service', 'Service', 'text', true], ['url', 'Adresse vérifiée', 'url'], ['lastCheckAt', 'Dernière vérification', 'date'], ['status', 'État', 'select', true, ['OK', 'Dégradé', 'Hors ligne']], ['notes', 'Notes', 'textarea']] },
  'backups': { title: 'Journal des sauvegardes', eyebrow: 'SYSTÈME', desc: 'Journal des sauvegardes effectuées manuellement (export, emplacement, statut). Cette page n’exécute aucune sauvegarde.', icon: '💾', permission: 'settings.manage', fields: [['name', 'Nom de la sauvegarde', 'text', true], ['type', 'Type', 'select', true, ['Export Firebase RTDB', 'Export Cloudflare', 'Autre']], ['date', 'Date', 'date'], ['location', 'Emplacement', 'text'], ['status', 'Statut', 'select', true, ['Réussie', 'En attente', 'Échouée']], ['notes', 'Notes', 'textarea']] },
  departments: { title: 'Départements', eyebrow: 'ORGANISATION', desc: 'Structure les équipes, les responsables et les missions de chaque département.', icon: '🛍️', permission: 'departments.manage', fields: [['name', 'Nom du département', 'text', true], ['description', 'Description et missions', 'textarea'], ['headName', 'Responsable', 'text'], ['status', 'Statut', 'select', true, ['Actif', 'En préparation', 'Archivé']]] },
  projects: { title: 'Projets', eyebrow: 'PORTFOLIO MSDN', desc: 'Centralise les initiatives, les objectifs, les responsables et les échéances.', icon: '◇', permission: 'projects.manage', fields: [['name', 'Nom du projet', 'text', true], ['description', 'Description', 'textarea'], ['ownerName', 'Responsable', 'text'], ['priority', 'Priorité', 'select', false, ['Basse', 'Normale', 'Haute', 'Critique']], ['startDate', 'Date de début', 'date'], ['dueDate', 'Date limite', 'date'], ['status', 'Statut', 'select', true, ['Actif', 'En cours', 'En attente', 'Terminé']]] },
  tasks: { title: 'Tâches', eyebrow: 'SUIVI DU TRAVAIL', desc: 'Assigne les missions et suis leur avancement au sein des équipes.', icon: '☷', permission: 'tasks.manage', fields: [['title', 'Intitulé de la tâche', 'text', true], ['description', 'Instructions', 'textarea'], ['assigneeName', 'Responsable', 'text'], ['assigneeUid', 'UID du responsable (facultatif)', 'text'], ['projectId', 'Identifiant du projet (facultatif)', 'text'], ['priority', 'Priorité', 'select', false, ['Basse', 'Normale', 'Haute', 'Critique']], ['dueDate', 'Date limite', 'date'], ['status', 'Statut', 'select', true, ['À faire', 'En cours', 'En attente', 'Terminé']]] },
  apps: { title: 'Applications', eyebrow: 'ÉCOSYSTÈME MSDN', desc: 'Référence les applications, leurs responsables, leurs versions et leurs liens officiels.', icon: '▣', permission: 'apps.manage', fields: [['name', 'Nom de l’application', 'text', true], ['description', 'Description', 'textarea'], ['url', 'URL officielle', 'url'], ['version', 'Version', 'text'], ['responsibleName', 'Responsable', 'text'], ['status', 'Statut', 'select', true, ['Active', 'En développement', 'Maintenance', 'Archivée']], ['downloadUrl', 'Lien de téléchargement (HTTPS)', 'url']] },
  announcements: { title: 'Annonces internes', eyebrow: 'COMMUNICATION', desc: 'Prépare et organise les communications officielles de l’équipe.', icon: '◉', permission: 'announcements.manage', fields: [['title', 'Titre', 'text', true], ['body', 'Message', 'textarea', true], ['audience', 'Destinataires', 'select', false, ['Tous les fondateurs', 'Cofondateurs', 'Direction', 'Départements']], ['status', 'Statut', 'select', true, ['Brouillon', 'À publier', 'Publié']]] },
  meetings: { title: 'Réunions', eyebrow: 'COORDINATION', desc: 'Planifie les réunions et conserve leur ordre du jour et leur suivi.', icon: '◷', permission: 'meetings.manage', fields: [['title', 'Titre de la réunion', 'text', true], ['description', 'Ordre du jour', 'textarea'], ['date', 'Date et heure', 'datetime-local'], ['location', 'Lieu ou lien de réunion', 'text'], ['participants', 'Participants (séparés par des virgules)', 'text'], ['status', 'Statut', 'select', true, ['Planifiée', 'Terminée', 'Reportée', 'Annulée']]] },
  documents: { title: 'Documents', eyebrow: 'ARCHIVES', desc: 'Référence les contrats, procès-verbaux, procédures et documents de l’organisation.', icon: '📚', permission: 'documents.manage', fields: [['title', 'Nom du document', 'text', true], ['description', 'Description', 'textarea'], ['category', 'Catégorie', 'select', false, ['Contrat', 'Procès-verbal', 'Procédure', 'Rapport', 'Autre']], ['externalUrl', 'Lien sécurisé du document', 'url'], ['status', 'Statut', 'select', true, ['Disponible', 'À valider', 'Archivé']]] }
};

let auth = null;
let currentUser = null;
let verificationCooldownUntil = 0;
let verificationCooldownTimer = null;
let currentAccess = null;
let currentRoute = 'overview';
let realtimeMembersSource = 'v3';
let realtimeMembersCursor = '';
let realtimeMembersNextCursor = null;
let cachedWorkspace = {};
let cachedMarketplaceItems = [];
let memberLookupResult = null;
let memberAccountSyncResult = null;
let memberAccountOrphans = [];
let modalSubmitBusy = false;
let registrationInProgress = false;
let pendingRouteCounts = {};

function hasPermission(permission) {
  if (currentAccess?.status !== 'active') return false;
  if (permission === 'self.earnings') return true;
  if (permission === 'self.owner') return currentAccess?.role === 'owner';
  if (currentAccess?.role === 'owner') return true;
  const permissions = new Set(currentAccess?.permissions || []);
  if (permissions.has('*') || permissions.has(permission)) return true;
  if (['msdn.trainings.read','msdn.videos.read','msdn.ebooks.read'].includes(permission)) return permissions.has('msdn.content.read') || permissions.has('msdn.content.manage');
  if (['msdn.trainings.manage','msdn.videos.manage','msdn.ebooks.manage'].includes(permission)) return permissions.has('msdn.content.manage');
  return false;
}
function canSeeRoute(route) {
  if (route === 'account-sync') return currentAccess?.role === 'owner';
  if (route === 'overview') return hasPermission('dashboard.read');
  if (route === 'inbox') return ['msdn.notifications.read','msdn.support.read','msdn.withdrawals.read'].some(hasPermission);
  if (route === 'msdn-content') return ['msdn.content.read','msdn.content.manage','msdn.trainings.read','msdn.videos.read','msdn.ebooks.read'].some(hasPermission);
  if (route === 'profile' || route === 'settings-founder') return true;
  const item = navGroups.flatMap(group => group.items).find(entry => entry[0] === route);
  return !!item && hasPermission(item[3]);
}
function initLottieAnimations() {
  if (!window.lottie || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelectorAll('[data-lottie]').forEach(node => {
    if (node.dataset.lottieReady === 'true') return;
    node.dataset.lottieReady = 'true';
    try { window.lottie.loadAnimation({ container: node, renderer: 'svg', loop: true, autoplay: true, path: node.dataset.lottie, rendererSettings: { preserveAspectRatio: 'xMidYMid meet' } }); }
    catch { node.classList.add('lottie-fallback'); }
  });
}
function showToast(message, type = '') {
  const root = $('#toast-root');
  const element = document.createElement('div');
  element.className = `toast ${type}`;
  element.textContent = message;
  root.append(element);
  setTimeout(() => element.remove(), 4300);
}
function showAuthMessage(message, type = 'error') {
  const node = $('#auth-message');
  node.className = `notice notice-${type}`;
  node.textContent = message;
}
function setBusy(button, busy, label = 'Chargement…') {
  if (!button) return;
  if (busy) {
    if (!button.dataset.originalText) button.dataset.originalText = button.innerHTML;
    button.disabled = true; button.textContent = label;
  } else {
    button.disabled = false;
    if (button.dataset.originalText) { button.innerHTML = button.dataset.originalText; delete button.dataset.originalText; }
  }
}
async function api(functionName, { method = 'GET', body = null, query = '', timeoutMs = 15000 } = {}, retried = false) {
  if (!currentUser) throw new Error('Session absente. Reconnecte-toi.');
  const token = await currentUser.getIdToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(5000, Math.min(60000, Number(timeoutMs) || 15000)));
  let response;
  try {
    response = await fetch(`/fondateur/fn/${functionName}${query}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      signal: controller.signal
    });
  } catch (error) {
    throw new Error(error?.name === 'AbortError' ? `Le serveur ne répond pas (${functionName}). Réessaie dans un instant.` : 'Connexion au serveur impossible. Vérifie ta connexion.');
  } finally {
    clearTimeout(timer);
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(response.ok
      ? `Réponse invalide du serveur (${functionName}). Réessaie dans un instant.`
      : `Erreur serveur (${response.status}) pendant ${functionName} : réponse non JSON.`);
  }
  if (data?.code === 'TOTP_REQUIRED' && !retried && functionName !== 'totp') {
    await verifyFounderTotp();
    return api(functionName, { method, body, query, timeoutMs }, true);
  }
  if (!response.ok || data?.ok === false) throw new Error(data.error || data.message || `Erreur serveur (${response.status}).`);
  return data;
}
async function verifyFounderTotp() {
  const code = String(window.prompt('Code de double authentification (6 chiffres) :') || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) throw new Error('Code de double authentification requis (6 chiffres).');
  await api('totp', { method: 'POST', body: { action: 'verify', code } }, true);
}
function showAuth() {
  $('#auth-screen').classList.remove('hidden');
  $('#workspace').classList.add('hidden');
  $('#user-dropdown').classList.add('hidden');
  $('#login-form')?.classList.remove('hidden');
  $('#signup-form')?.classList.add('hidden');
  $('#forgot-password')?.classList.remove('hidden');
  $('#create-account-button')?.classList.remove('hidden');
  $('#verification-panel')?.classList.add('hidden');
}
function showVerification(user, message = 'Un e-mail de vérification a été envoyé. Vérifie aussi tes courriers indésirables.') {
  $('#auth-screen').classList.remove('hidden');
  $('#workspace').classList.add('hidden');
  $('#login-form')?.classList.add('hidden');
  $('#signup-form')?.classList.add('hidden');
  $('#forgot-password')?.classList.add('hidden');
  $('#create-account-button')?.classList.add('hidden');
  const panel = $('#verification-panel');
  if (!panel) return;
  panel.classList.remove('hidden');
  $('#verification-email').textContent = user?.email || '';
  $('#verification-status').textContent = message;
  const resend = $('#verification-resend');
  clearInterval(verificationCooldownTimer);
  const tick = () => {
    const left = Math.max(0, verificationCooldownUntil - Date.now());
    if (resend) { resend.disabled = left > 0; resend.textContent = left > 0 ? `Renvoyer l’e-mail (${Math.ceil(left / 1000)} s)` : 'Renvoyer l’e-mail'; }
    if (!left) clearInterval(verificationCooldownTimer);
  };
  tick();
  if (verificationCooldownUntil > Date.now()) verificationCooldownTimer = setInterval(tick, 1000);
}
function showWorkspace() {
  $('#auth-screen').classList.add('hidden');
  $('#workspace').classList.remove('hidden');
  $('#user-name').textContent = currentAccess?.displayName || currentUser?.email || 'Compte connecté';
  $('#user-role').textContent = roleNames[currentAccess?.role] || currentAccess?.title || 'Membre autorisé';
  $('#workspace').dataset.role = currentAccess?.role || 'collaborator';
  const avatarNode = $('#user-avatar');
  if (currentAccess?.photoUrl && safeHref(currentAccess.photoUrl) !== '#') avatarNode.innerHTML = `<img src="${safeHref(currentAccess.photoUrl)}" alt="">`;
  else avatarNode.textContent = initials(currentAccess?.displayName || currentUser?.email);
  $('#topbar-date').textContent = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  buildNavigation();
  const roleLabel = roleNames[currentAccess?.role] || currentAccess?.title || 'Équipe';
  const workspaceLabel = $('#workspace-label');
  if (workspaceLabel) workspaceLabel.textContent = currentAccess?.role === 'cofounder' ? 'ESPACE COFONDATEUR' : currentAccess?.role === 'owner' ? 'ESPACE FONDATEUR PRINCIPAL' : `ESPACE ${String(roleLabel).toUpperCase()}`;
  const firstAllowed = navGroups.flatMap(group => group.items).find(entry => canSeeRoute(entry[0]));
  const askedRoute = decodeURIComponent(location.hash.replace(/^#/, ''));
  if (askedRoute && canSeeRoute(askedRoute)) { currentRoute = askedRoute; history.replaceState(null, '', location.pathname + location.search); }
  if (!canSeeRoute(currentRoute)) currentRoute = firstAllowed?.[0] || 'overview';
  renderPage();
  hydratePendingBadge();
}
const PM_LIST = [['bank_card','Visa / Mastercard'],['nita_transfert','MyNITA'],['amana_transfert','Amanata'],['moov_flooz','Moov Flooz'],['zamani_cash','Zamani Cash'],['moneyfusion','MoneyFusion']];
function withdrawMethodsPanelHtml(list, canManage) {
  const rows = (list || []).map(m => `<div style="display:flex;gap:10px;align-items:center;padding:8px 0;flex-wrap:wrap"><span style="flex:1;min-width:140px;display:flex;align-items:center;gap:10px">${m.image && /^(https:\/\/|data:image\/png;base64,)/.test(m.image) ? `<img src="${escapeHtml(m.image)}" alt="" style="width:34px;height:34px;flex:0 0 34px;object-fit:contain;padding:3px;box-sizing:border-box;border:1px solid #d6e4f8;border-radius:10px;background:#fff">` : ''}<span><b>${escapeHtml(m.name || 'Sans nom')}</b> <small class="muted">${m.active !== false ? 'Actif' : 'Désactivé'} · Pays : ${escapeHtml(Array.isArray(m.countries)&&m.countries.length?m.countries.join(', '):'NE (Niger uniquement)')}</small></span></span><label class="checkbox-line" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-wm-toggle="${escapeHtml(m.id)}" data-wm-name="${escapeHtml(m.name || '')}" data-wm-image="${escapeHtml(m.image || '')}" data-wm-countries="${escapeHtml(Array.isArray(m.countries)?m.countries.join(','):'NE')}" ${m.active !== false ? 'checked' : ''} ${canManage ? '' : 'disabled'}> Actif</label>${canManage ? `<button type="button" class="btn small" data-wm-delete="${escapeHtml(m.id)}">Supprimer</button>` : ''}</div>`).join('') || '<p class="muted">Aucun moyen de retrait configuré.</p>';
  const form = canManage ? `<form id="withdraw-method-form" class="modal-form" style="margin-top:12px"><div class="form-grid"><div class="field"><label>Nom du moyen</label><input name="name" required maxlength="40" placeholder="Ex. Orange Money"></div><div class="field"><label>Pays autorisés (codes ISO2 séparés par des virgules)</label><input name="countries" maxlength="220" value="NE" placeholder="NE,BJ,BF,CI"><small class="muted">Ne sélectionne que les pays où le versement et le fournisseur ont été testés.</small></div><div class="field"><label>Logo (image depuis ton téléphone ou lien HTTPS)</label><input id="wm-logo-file" type="file" accept="image/*"><input name="image" type="url" maxlength="500" placeholder="https://… (facultatif si tu choisis une image)"><img id="wm-logo-preview" alt="" hidden style="width:48px;height:48px;object-fit:contain;padding:4px;box-sizing:border-box;margin-top:6px;border:1px solid #d6e4f8;border-radius:12px;background:#fff"></div></div><button class="btn primary" type="submit">Ajouter le moyen de retrait</button><p id="withdraw-method-msg" class="muted small"></p></form>` : '';
  return `<section class="panel"><div class="panel-head"><div><h3>Moyens de retrait</h3><p>Ces moyens apparaissent dans le Portefeuille des membres. Un moyen désactivé est masqué immédiatement.</p></div></div><div class="panel-body">${rows}${form}</div></section>`;
}
document.addEventListener('change', async e => {
  const box = e.target.closest?.('[data-wm-toggle]');
  if (!box) return;
  box.disabled = true;
  try {
    const r = await api('msdn-operations', { method: 'POST', body: { action: 'withdraw-method-save', id: box.dataset.wmToggle, name: box.dataset.wmName, image: box.dataset.wmImage, countries: (box.dataset.wmCountries||'NE').split(','), active: box.checked } });
    if (!r || !r.ok) throw new Error(r?.message || 'Enregistrement impossible.');
    showToast(r.message || 'Enregistré.', 'success');
    await renderPage();
  } catch (error) { box.checked = !box.checked; showToast(error.message, 'error'); }
  finally { box.disabled = false; }
});
document.addEventListener('click', async e => {
  const btn = e.target.closest?.('[data-wm-delete]');
  if (!btn) return;
  btn.disabled = true;
  try {
    const r = await api('msdn-operations', { method: 'POST', body: { action: 'withdraw-method-delete', id: btn.dataset.wmDelete } });
    if (!r || !r.ok) throw new Error(r?.message || 'Suppression impossible.');
    showToast(r.message || 'Supprimé.', 'success');
    await renderPage();
  } catch (error) { btn.disabled = false; showToast(error.message, 'error'); }
});
document.addEventListener('change', async e => {
  if (!e.target || e.target.id !== 'wm-logo-file') return;
  const file = e.target.files && e.target.files[0];
  const form = document.getElementById('withdraw-method-form');
  if (!file || !form) return;
  try {
    const url = await new Promise((resolve, reject) => {
      const img = new Image(), reader = new FileReader();
      reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
      reader.onload = () => { img.onload = () => {
        const size = 128, c = document.createElement('canvas'); c.width = size; c.height = size;
        const ctx = c.getContext('2d'); const k = Math.min(size / img.width, size / img.height);
        const w = img.width * k, h = img.height * k; ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        resolve(c.toDataURL('image/png'));
      }; img.onerror = () => reject(new Error('Image non reconnue.')); img.src = reader.result; };
      reader.readAsDataURL(file);
    });
    form.dataset.logoData = url;
    const prev = document.getElementById('wm-logo-preview'); if (prev) { prev.src = url; prev.hidden = false; }
  } catch (error) { showToast(error.message, 'error'); e.target.value = ''; }
});
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!form || form.id !== 'withdraw-method-form') return;
  event.preventDefault();
  const msg = document.getElementById('withdraw-method-msg'), f = new FormData(form);
  try {
    const r = await api('msdn-operations', { method: 'POST', body: { action: 'withdraw-method-save', name: String(f.get('name') || ''), image: String(form.dataset.logoData || f.get('image') || ''), countries: String(f.get('countries') || 'NE').split(',').map(x=>x.trim().toUpperCase()).filter(Boolean), active: true } });
    if (!r || !r.ok) throw new Error(r?.message || 'Enregistrement impossible.');
    showToast(r.message || 'Moyen de retrait ajouté.', 'success');
    delete form.dataset.logoData;
    await renderPage();
  } catch (error) { if (msg) msg.textContent = error.message; showToast(error.message, 'error'); }
});
function paymentMethodsPanelHtml(list, canManage) {
  const active = Object.fromEntries((list || []).map(m => [m.methodCode || m.code || m.id, m.active !== false]));
  return `<section class="panel"><div class="panel-head"><div><h3>Moyens de paiement</h3><p>Désactive un moyen pour l’arrêter immédiatement dans l’application et côté serveur.</p></div></div><div class="panel-body">${PM_LIST.map(([c, l]) => `<label class="checkbox-line" style="display:flex;gap:10px;align-items:center;padding:8px 0"><input type="checkbox" data-pm-toggle="${c}" ${active[c] !== false ? 'checked' : ''} ${canManage ? '' : 'disabled'}> <span>${escapeHtml(l)}</span> <small class="muted">${active[c] !== false ? 'Actif' : 'Désactivé'}</small></label>`).join('')}</div></section>`;
}
document.addEventListener('change', async e => {
  const box = e.target.closest?.('[data-pm-toggle]');
  if (!box) return;
  const code = box.dataset.pmToggle;
  box.disabled = true;
  try {
    const r = await api('msdn-operations', { method: 'POST', body: { action: 'payment-method-set', code, active: box.checked } });
    if (!r || !r.ok) throw new Error(r?.message || 'Enregistrement impossible.');
    showToast(r.message || 'Enregistré.', 'success');
  } catch (error) { box.checked = !box.checked; showToast(error.message, 'error'); }
  finally { box.disabled = false; }
});
async function loadWorkEarnPage() {
  const d = await api('work-earnings');
  const money = v => `${new Intl.NumberFormat('fr-FR').format(Number(v)||0)} FCFA`;
  const cats = d.catalog || [], rows = d.submissions || [], owner = d.owner === true, reviewer = d.reviewer === true;
  const status = v => ({pending:'En attente',approved:'Validé — paiement à effectuer',rejected:'Refusé',paid:'Payé'}[v] || v);
  const personal=d.personalTotals||{}; const personalCards=`<div class="stat-grid">${statCard('Validé aujourd’hui',money(personal.todayValidated),'Travail approuvé ou payé','◈','tone-blue')}${statCard('Validé ce mois',money(personal.monthValidated),'Travail approuvé ou payé','₣','tone-green')}${statCard('En attente',String(personal.pending||0),'Soumissions en revue','…','tone-gold')}${statCard('Payé',money(personal.paid),'Paiements confirmés manuellement','✓','tone-purple')}</div>`;
  const cards = d.dashboard ? `<div class="stat-grid">${statCard('Revenus encaissés',money(d.dashboard.revenueReceived),'Données enregistrées et confirmées','↗','tone-green')}${statCard('Dépenses validées',money(d.dashboard.validatedExpenses),'Dépenses professionnelles','−','tone-gold')}${statCard('Revenus nets',money(d.dashboard.netRevenue),'Revenus encaissés moins dépenses validées','◇','tone-blue')}${statCard('Enveloppe 20 %',money(d.dashboard.remunerationBudget),'Calculée côté serveur','％','tone-purple')}${statCard('Engagé',money(d.dashboard.committed),'Travaux validés et non annulés','◈','tone-gold')}${statCard('Disponible',money(d.dashboard.remaining),'Plafond restant','✓','tone-green')}${statCard('Total payé',money(d.dashboard.paidTotal),'Paiements marqués comme effectués','₣','tone-blue')}${statCard('En attente',String(d.dashboard.counts.pending||0),'Soumissions à examiner','…','tone-purple')}</div>` : '';
  const catalogAdmin = owner ? `<section class="panel"><div class="panel-head"><div><h3>Catalogue des travaux et barème</h3><p>Les travaux sont désactivés et tarifés à 0 par défaut. Active-les seulement après décision du fondateur.</p></div></div><div class="panel-body"><form id="we-catalog-form" class="modal-form"><div class="form-grid"><div class="field"><label>Travail</label><select name="id" required>${cats.map(x=>`<option value="${escapeHtml(x.id)}">${escapeHtml(x.label)}</option>`).join('')}</select></div><div class="field"><label>Tarif par travail validé (FCFA)</label><input name="amount" type="number" min="0" max="100000000" step="1" value="0"></div><div class="field"><label>Ou pourcentage du montant traité (%)</label><input name="percent" type="number" min="0" max="100" step="0.1" value="0"><small class="field-hint">Laisse 0 pour un tarif fixe. Avec un pourcentage, le gain est calculé sur le montant déclaré puis vérifié à la validation.</small></div><div class="field"><label>Plafond journalier facultatif (0 = aucun)</label><input name="dailyLimit" type="number" min="0" max="10000" step="1" value="0"></div><div class="field"><label>État</label><select name="enabled"><option value="false">Désactivé</option><option value="true">Activé</option></select></div><div class="field full"><label>Conditions de validation</label><textarea name="conditions" maxlength="1000"></textarea></div></div><p class="field-hint" id="we-catalog-permissions"></p><button class="btn btn-primary" type="submit">Enregistrer ce travail</button><p class="field-hint" id="we-catalog-msg"></p></form></div></section>` : '';
  const financial = owner ? `<section class="panel"><div class="panel-head"><div><h3>Comptabiliser les données réelles</h3><p>Saisis uniquement un revenu effectivement encaissé ou une dépense professionnelle vérifiée. Ces écritures sont datées et journalisées.</p></div></div><div class="panel-body"><form id="we-finance-form" class="modal-form"><div class="form-grid"><div class="field"><label>Type d’écriture</label><select name="kind"><option value="revenue">Revenu réellement encaissé</option><option value="expense">Dépense professionnelle validée</option></select></div><div class="field"><label>Montant (FCFA)</label><input name="amount" type="number" min="1" step="1" required></div><div class="field"><label>Référence (facultatif)</label><input name="reference" maxlength="120"></div><div class="field full"><label>Libellé / justificatif de référence</label><input name="note" maxlength="500" required minlength="3"></div></div><button class="btn btn-primary" type="submit">Enregistrer l’écriture</button><p class="field-hint" id="we-finance-msg"></p></form></div></section>` : '';
  const allowedCats=cats.filter(x=>x.enabled===true);
  const workOptions = allowedCats.map(x=>`<option value="${escapeHtml(x.id)}">${escapeHtml(x.label)} — ${money(x.amount)}</option>`).join('');
  const memberRows=(d.memberTotals||[]).map(x=>`<tr><td>${escapeHtml(x.name)}</td><td>${money(x.validated)}</td><td>${money(x.paid)}</td><td>${escapeHtml(String(x.pending))}</td></tr>`).join('');
  const financeRows=(d.financeEntries||[]).map(x=>`<tr><td>${dateTimeText(x.recordedAt)}</td><td>${x.kind==='revenue'?'Revenu encaissé':'Dépense validée'}</td><td>${money(x.amount)}</td><td>${escapeHtml(x.note||'')}</td><td>${escapeHtml(x.reference||'—')}</td></tr>`).join('');
  const submit = allowedCats.length ? `<section class="panel"><div class="panel-head"><div><h3>Choisir mon travail</h3><p>Seuls les travaux autorisés pour ton compte apparaissent. Aucun gain n’est créé avant l’approbation.</p></div></div><div class="panel-body"><form id="we-submit-form" class="modal-form"><div class="form-grid"><div class="field"><label>Travail autorisé</label><select name="workId" required>${workOptions}</select><small class="field-hint" id="we-task-conditions"></small></div><div class="field"><label>Montant traité (FCFA), si ce travail est payé au pourcentage</label><input name="baseAmount" type="number" min="0" step="1" inputmode="numeric" placeholder="Ex. montant de la vente ou du litige"></div><div class="field full"><label>Description du travail réalisé</label><textarea name="description" minlength="10" maxlength="2000" required></textarea></div><div class="field"><label>Preuve (lien HTTPS facultatif)</label><input name="proofUrl" type="url" maxlength="2048" placeholder="https://…"></div><div class="field"><label>Preuve textuelle / référence</label><input name="proof" maxlength="2000" placeholder="Lien de document, livrable ou détail"></div></div><button class="btn btn-primary" type="submit">Soumettre pour validation</button><p class="field-hint" id="we-submit-msg"></p></form></div></section>` : `<section class="panel"><div class="panel-body"><p>Aucun travail actif n’est autorisé pour ton compte. Demande au fondateur principal de configurer le catalogue et tes permissions.</p></div></section>`;
  const reviewRows = reviewer ? rows.filter(x=>x.status==='pending').map(x=>`<tr><td>${escapeHtml(x.displayName||x.uid)}</td><td>${escapeHtml(x.label)}</td><td>${escapeHtml(x.description)}</td><td>${x.proofUrl?`<a href="${safeHref(x.proofUrl)}" target="_blank" rel="noopener noreferrer">Ouvrir</a>`:escapeHtml(x.proof||'—')}</td><td>${money(x.amount)}</td><td><button class="small-btn" data-we-review="approve" data-id="${escapeHtml(x.id)}">Valider</button> <button class="small-btn btn-reject" data-we-review="reject" data-id="${escapeHtml(x.id)}">Refuser</button></td></tr>`).join('') : '';
  const history = rows.map(x=>`<article class="service-record"><div class="service-record-head"><div><strong>${escapeHtml(x.label||'Travail')}</strong><small>${dateTimeText(x.createdAt)} · ${money(x.amount)}</small></div>${escapeHtml(status(x.status))}</div><p>${escapeHtml(x.description||'')}</p>${x.rejectionReason?`<p>Motif : ${escapeHtml(x.rejectionReason)}</p>`:''}${owner&&x.status==='approved'?`<button class="small-btn" data-we-review="pay" data-id="${escapeHtml(x.id)}">Confirmer le paiement effectué</button>`:''}</article>`).join('');
  setTimeout(()=>{const f=document.getElementById('we-catalog-form');if(f){const update=()=>{const c=cats.find(x=>x.id===f.elements.id.value)||{};f.elements.amount.value=Number(c.amount)||0;f.elements.dailyLimit.value=Number(c.dailyLimit)||0;f.elements.enabled.value=String(c.enabled===true);f.elements.conditions.value=c.conditions||'';const hint=document.getElementById('we-catalog-permissions');if(hint)hint.textContent=`Permissions requises : ${(c.requiredPermissions||[]).join(', ')||'—'}`};f.elements.id.addEventListener('change',update);update();}const sf=document.getElementById('we-submit-form');if(sf){const show=()=>{const c=allowedCats.find(x=>x.id===sf.elements.workId.value)||{};const box=document.getElementById('we-task-conditions');if(box)box.textContent=c.conditions||'Aucune condition particulière publiée. La validation reste manuelle.'};sf.elements.workId.addEventListener('change',show);show();}},0);
  return `${pageHeading('MSDN WORK & EARN','Travail et rémunération','Les rémunérations validées sont plafonnées à 20 % des revenus nets réellement enregistrés.')}${personalCards}${cards}${catalogAdmin}${financial}${submit}${owner?`<section class="panel"><div class="panel-head"><div><h3>Historique financier</h3><p>Écritures ajoutées par le fondateur principal.</p></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>DATE</th><th>TYPE</th><th>MONTANT</th><th>LIBELLÉ</th><th>RÉFÉRENCE</th></tr></thead><tbody>${financeRows||'<tr><td colspan="5">Aucune écriture</td></tr>'}</tbody></table></div></section><section class="panel"><div class="panel-head"><div><h3>Gains par membre</h3></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>MEMBRE</th><th>VALIDÉ</th><th>PAYÉ</th><th>EN ATTENTE</th></tr></thead><tbody>${memberRows||'<tr><td colspan="4">Aucun travail</td></tr>'}</tbody></table></div></section>`:''}${reviewRows?`<section class="panel"><div class="panel-head"><div><h3>Soumissions à examiner</h3></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>MEMBRE</th><th>TRAVAIL</th><th>DESCRIPTION</th><th>PREUVE</th><th>MONTANT</th><th>DÉCISION</th></tr></thead><tbody>${reviewRows}</tbody></table></div></section>`:''}<section class="panel"><div class="panel-head"><div><h3>${reviewer?'Historique des travaux':'Mon historique des travaux'}</h3><p>Les paiements ne sont marqués payés qu’après confirmation manuelle.</p></div></div><div class="panel-body">${history||'<p class="muted">Aucun travail enregistré.</p>'}</div></section>`;
}
document.addEventListener('submit', async event => {
  const form=event.target;if(!form?.id?.startsWith('we-'))return;event.preventDefault();
  const msg=form.querySelector('.field-hint:last-of-type'),button=form.querySelector('button[type="submit"]');if(button)button.disabled=true;
  try{const f=new FormData(form);let body;
    if(form.id==='we-submit-form')body={action:'submit',workId:f.get('workId'),baseAmount:Number(f.get('baseAmount')||0),description:f.get('description'),proof:f.get('proof'),proofUrl:f.get('proofUrl')};
    else if(form.id==='we-catalog-form')body={action:'catalog-save',id:f.get('id'),amount:Number(f.get('amount')||0),percent:Number(f.get('percent')||0),dailyLimit:Number(f.get('dailyLimit')),enabled:f.get('enabled')==='true',conditions:f.get('conditions')};
    else body={action:'finance-entry',kind:f.get('kind'),amount:Number(f.get('amount')),reference:f.get('reference'),note:f.get('note')};
    if(['we-submit-form','we-finance-form'].includes(form.id)){form.dataset.idempotencyKey ||= (crypto.randomUUID?crypto.randomUUID():`${Date.now()}_${Math.random().toString(36).slice(2)}`);body.idempotencyKey=form.dataset.idempotencyKey;}const r=await api('work-earnings',{method:'POST',body});if(!r?.ok)throw new Error(r?.message||'Enregistrement impossible.');showToast(r.message,'success');await renderPage();
  }catch(e){if(msg)msg.textContent=e.message;showToast(e.message,'error');if(button)button.disabled=false;}
});
document.addEventListener('click',async event=>{const b=event.target.closest?.('[data-we-review]');if(!b)return;const action=b.dataset.weReview;let reason='',reference='';if(action==='reject'){reason=prompt('Motif du refus (obligatoire) :')||'';if(reason.trim().length<3)return;}if(action==='pay'){if(!confirm('Confirmer que le paiement a réellement été effectué ?'))return;reference=prompt('Référence du paiement (facultatif) :')||'';}b.disabled=true;try{const r=await api('work-earnings',{method:'POST',body:{action,submissionId:b.dataset.id,reason,reference}});if(!r?.ok)throw new Error(r?.message||'Action impossible.');showToast(r.message,'success');await renderPage();}catch(e){showToast(e.message,'error');b.disabled=false;}});
async function loadWorkSettingsPage() {
  let d;
  try { d = await api('my-earnings'); } catch (error) { return emptyState('⚖', 'Barème des gains', error.message || 'Données indisponibles.'); }
  if (!d || !d.ok) return emptyState('⚖', 'Barème des gains', d?.message || 'Données indisponibles.');
  return `${pageHeading('MON ESPACE', 'Ancien barème suspendu', 'Les nouveaux travaux sont désormais administrés dans MSDN WORK & EARN.') }<section class="panel"><div class="panel-body"><div class="notice notice-warning"><strong>Les anciens crédits et historiques sont conservés.</strong><p>Aucun nouveau crédit automatique ne sera ajouté selon l’ancien barème. Les travaux doivent être soumis, validés manuellement et financés dans la limite de 20 % des revenus nets enregistrés.</p></div><button class="btn btn-primary" type="button" data-route="work-earnings">Ouvrir WORK & EARN</button></div></section>`;
}
document.addEventListener('submit', async event => {
  const form = event.target;
  if (form && form.id === 'affiliate-bonus-form') {
    event.preventDefault();
    const msg = document.getElementById('affiliate-bonus-msg'), f = new FormData(form);
    try {
      const r = await api('msdn-operations', { method: 'POST', body: { action: 'affiliate-bonus-save', pointsPerPurchase: Number(f.get('pointsPerPurchase')), cap: Number(f.get('cap')) } });
      if (!r || !r.ok) throw new Error(r?.message || 'Enregistrement impossible.');
      showToast(r.message || 'Affiliation enregistrée.', 'success');
      await renderPage();
    } catch (error) { if (msg) msg.textContent = error.message; showToast(error.message, 'error'); }
    return;
  }
  if (!form || form.id !== 'work-settings-form') return;
  event.preventDefault();
  const msg = document.getElementById('work-settings-msg');
  const btn = form.querySelector('button[type="submit"]');
  const f = new FormData(form);
  if (btn) btn.disabled = true;
  if (msg) msg.textContent = 'Enregistrement…';
  try {
    const num = k => Number(f.get(k));
    const r = await api('msdn-operations', { method: 'POST', body: { action: 'work-settings-save', enabled: f.get('enabled') !== 'false', dailyCap: num('dailyCap'), founderPoolPct: num('founderPoolPct'), rates: { support_reply: num('support_reply'), task_approval: num('task_approval'), marketplace_moderation: num('marketplace_moderation') } } });
    if (!r || !r.ok) throw new Error(r?.message || 'Enregistrement impossible.');
    showToast(r.message || 'Barème enregistré.', 'success');
    await renderPage();
  } catch (error) {
    if (msg) msg.textContent = error.message;
    showToast(error.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
});
function planAccessFormHtml(plans) {
  const options = Object.entries(plans).map(([id, p]) => `<option value="${escapeHtml(id)}">${escapeHtml(p?.name || id)}</option>`).join('');
  return `<section class="panel" id="plan-access-panel"><div class="panel-head"><div><h3>Donner ou retirer un accès</h3><p>Pour un membre sans paiement (cadeau, correction, essai). Chaque action est enregistrée dans le journal d’audit.</p></div></div><div class="panel-body"><form id="plan-access-form" class="modal-form"><div class="form-grid"><div class="field full"><label>Identifiant du membre (UID)</label><input name="uid" maxlength="128" required placeholder="Visible dans le tableau ci-dessous"></div><div class="field"><label>Offre</label><select name="planId">${options || '<option value="">Aucune offre configurée</option>'}</select></div></div><div class="modal-actions"><button type="button" class="btn btn-primary" data-plan-mode="grant">Donner l’accès</button> <button type="button" class="btn btn-reject" data-plan-mode="revoke">Retirer l’accès</button></div><p class="field-hint" id="plan-access-msg" aria-live="polite"></p></form></div></section>`;
}
document.addEventListener('click', async event => {
  const btn = event.target.closest?.('[data-plan-mode]');
  if (!btn) return;
  const form = document.getElementById('plan-access-form');
  const msg = document.getElementById('plan-access-msg');
  if (!form) return;
  const f = new FormData(form), mode = btn.dataset.planMode;
  if (mode === 'revoke' && !confirm('Retirer l’accès de ce membre ?')) return;
  btn.disabled = true;
  if (msg) msg.textContent = 'Enregistrement…';
  try {
    const r = await api('msdn-operations', { method: 'POST', body: { action: 'member-plan-set', mode, uid: String(f.get('uid') || '').trim(), planId: String(f.get('planId') || '') } });
    if (!r || !r.ok) throw new Error(r?.message || 'Action impossible.');
    showToast(r.message || 'Enregistré.', 'success');
    await renderPage();
  } catch (error) {
    if (msg) msg.textContent = error.message;
    showToast(error.message, 'error');
  } finally {
    btn.disabled = false;
  }
});
async function loadWithdrawMethodsPage() {
  let d;
  try { d = await api('my-earnings'); } catch (error) { return emptyState('🏦', 'Moyens de retrait', error.message || 'Données indisponibles.'); }
  if (!d || !d.ok) return emptyState('🏦', 'Moyens de retrait', d?.message || 'Données indisponibles.');
  const owner = currentAccess?.role === 'owner';
  const list = d.withdrawMethods || [];
  const preview = list.filter(x => x.active !== false && x.image).length ? `<p class="muted small">Les logos s’affichent dans le Portefeuille des membres et des cofondateurs.</p>` : '';
  return `${pageHeading('MON ESPACE', 'Moyens de retrait', 'Ajoute, active ou supprime les moyens de retrait. Ils apparaissent à l’identique dans l’espace membre et l’espace cofondateur.')}${preview}${withdrawMethodsPanelHtml(list, owner)}`;
}
async function loadMyEarningsPage() {
  let d;
  try { d = await api('my-earnings'); } catch (error) { return emptyState('💰', 'Mes gains', error.message || 'Données indisponibles.'); }
  if (!d || !d.ok) return emptyState('💰', 'Mes gains', d?.message || 'Données indisponibles.');
  const t = d.totals, w = d.work || {};
  const money = n => `${Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;
  const pct = (a, b) => Math.max(0, Math.min(100, b > 0 ? Math.round(a / b * 100) : 0));
  const p = w.projection || {}, m = w.month || {}, today = w.today || {};
  const bar = (value, max, tone) => `<div class="earn-bar"><span class="earn-bar-fill ${tone}" style="width:${pct(value, max)}%"></span></div>`;
  const note = w.flagged ? serviceInfo('Activité en vérification', `Des travaux ont été refusés par les contrôles anti-triche ce mois-ci (${escapeHtml(w.flagReason || 'contrôle automatique')}). Les versements de croissance de ce mois sont suspendus automatiquement.`, 'warning') : !d.hasProfile ? serviceInfo('Profil financier absent', 'Ton compte n’a pas encore de profil membre. Demande au fondateur principal de le créer pour activer les gains et les retraits.', 'warning')
    : !d.emailVerified ? serviceInfo('E-mail non vérifié', 'Vérifie ton adresse e-mail pour pouvoir demander un retrait.', 'warning') : '';
  const inProgressAmount = d.requests.filter(x => ['submitted','pending','pending_review','under_review','approved','processing','cancelling','rejecting'].includes(String(x.status||'').toLowerCase())).reduce((sum,x)=>sum+(Number(x.amount)||0),0);
  const hero = `<section class="earn-hero"><div class="earn-hero-main"><span class="earn-kicker">SOLDE RETIRABLE</span><strong class="earn-amount">${money(t.free)}</strong><span class="earn-sub">dont ${money(m.amount)} de travail ce mois · ${m.actions || 0} action(s) validée(s)</span></div><div class="earn-hero-side"><div><small>Déjà versé</small><b>${money(t.totalPaid)}</b></div><div><small>Retraits en cours</small><b>${money(inProgressAmount)}</b></div></div></section>`;
  const workCard = `<section class="earn-grid"><article class="earn-card"><div class="earn-card-head"><span>🧩</span><div><b>Gains de travail</b><small>${money(w.perAction)} par action validée</small></div></div><p class="earn-label">Aujourd’hui : ${money(today.amount)} / ${money(today.cap)}</p>${bar(today.amount, today.cap, 'is-blue')}<p class="earn-label">Actions ce mois : <strong>${m.actions || 0}</strong></p><p class="earn-label">En attente de versement : <strong>${money(m.amount)}</strong> (versé le 1er du mois suivant)</p></article>
  <article class="earn-card"><div class="earn-card-head"><span>🏦</span><div><b>Frais de retrait du mois</b><small>10 % de chaque retrait, répartis selon le travail</small></div></div><p class="earn-label">Pool des frais : <strong>${money(p.feePool)}</strong></p><p class="earn-label">Travail total des fondateurs : <strong>${money(p.totalWork)}</strong></p><p class="earn-label">Ma part estimée : <strong>${money(p.myShare)}</strong></p>${bar(p.myShare, p.feePool, 'is-gold')}<small class="earn-foot">Estimation du mois en cours. Versée le 1er du mois suivant.</small></article></section>`;
  const catalog = (w.catalog || []).map(c => `<tr><td>${escapeHtml(c.label)}</td><td><strong>${money(c.rate)}</strong></td><td>${money(c.cap)} / jour</td></tr>`).join('');
  const rules = `<section class="panel earn-rules"><div class="panel-head"><div><h3>Barème des travaux</h3><p>Tout est automatique : les gains sont crédités dès que le travail est validé par le système.</p></div></div><div class="panel-body"><table class="earn-table"><thead><tr><th>Travail</th><th>Gain</th><th>Plafond</th></tr></thead><tbody>${catalog}</tbody></table><ol class="earn-steps"><li><b>Crédit immédiat</b> : dans la limite de ${money(w.dailyCap)} par jour et de ${'20'} actions par heure.</li><li><b>Contrôles</b> : une réponse trop courte ou déjà envoyée ne rapporte rien ; un même travail n’est jamais compté deux fois.</li><li><b>Frais de retrait</b> : 15 % de chaque retrait forment un pool, réparti entre les fondateurs selon leur travail du mois.</li><li><b>Invitations</b> : 10 % du retrait de chaque personne invitée, payés par l’entreprise.</li><li><b>Paiements</b> : 2 FCFA par paiement validé du mois, pour chaque fondateur.</li><li><b>Versement</b> : ajouté à ton solde retirable le lendemain de la fin du mois.</li></ol></div></section>`;
  const cards = [
    ['Solde principal', money(t.balance), '🏦'], ['Gains de tâches', money(t.taskBalance), '🧩'], ['Parrainages', String(t.referrals), '🤝'],
    ['Actions ce mois', String(m.actions || 0), '⚡'], ['En attente (travail du mois)', money(m.amount), '⏳'], ['Part des frais estimée', money(p.myShare), '🏦'],
  ].map(([l, v, i]) => statCard(l, v, '', i, 'tone-blue')).join('');
  const payouts = (w.payouts || []).map(x => `<article class="service-record"><div class="service-record-head"><div><strong>${money(x.amount)}</strong><small>Mois ${escapeHtml(x.month)} · ${x.actions} action(s)</small></div>${serviceStatus('paid')}</div></article>`).join('');
  const can = d.hasProfile && d.emailVerified && t.free >= d.minAmount;
  const dis = can ? '' : 'disabled';
  const wmList = (d.withdrawMethods || []).filter(x => x && x.active !== false && String(x.name || '').trim());
  const wmOpts = wmList.length ? wmList.map((x, i) => `<label class="wd-method-f"><input type="radio" name="method" value="${escapeHtml(x.name)}" ${i === 0 ? 'checked' : ''} ${dis}>${x.image && /^(https:\/\/|data:image\/png;base64,)/.test(x.image) ? `<img src="${escapeHtml(x.image)}" alt="" style="width:34px;height:34px;flex:0 0 34px;object-fit:contain;padding:3px;box-sizing:border-box;border:1px solid #d6e4f8;border-radius:10px;background:#fff">` : ''}<span>${escapeHtml(x.name)}</span></label>`).join('') : '<p class="field-hint">Aucun moyen de retrait n’est disponible pour le moment.</p>';
  const form = d.hasProfile ? `<section class="panel"><div class="panel-head"><div><h3>Demander un retrait</h3><p>Minimum ${money(d.minAmount)} · frais ${d.feeRate} %. Le montant est débité dès l’envoi. Un refus ou une annulation le recrédite automatiquement ; l’approbation ne déclenche pas le virement.</p></div></div><div class="panel-body"><form id="my-withdraw-form" class="modal-form"><div class="form-grid"><div class="field"><label>Montant (FCFA)</label><input name="amount" type="number" min="${d.minAmount}" step="1" required ${dis}></div><div class="field full"><label>Moyen de retrait</label><div class="wd-methods-f">${wmOpts}</div></div><div class="field full"><small class="field-hint" id="my-wd-live">Saisis un montant pour voir les frais et le net.</small></div><div class="field full"><label>Numéro ou compte bénéficiaire</label><input name="recipient" maxlength="50" required ${dis}></div></div><button class="btn btn-primary" type="submit" ${dis}>Envoyer la demande</button><p class="field-hint" id="my-withdraw-msg" aria-live="polite"></p></form></div></section>` : '';
  const rows = d.requests.map(r => `<article class="service-record"><div class="service-record-head"><div><strong>${money(r.amount)}</strong><small>${escapeHtml(r.method || '—')} · ${dateTimeText(r.createdAt)}</small></div>${serviceStatus(r.status)}</div><p>Net : ${money(r.net)} · Frais : ${money(r.fee)}</p>${['submitted', 'pending', 'under_review'].includes(r.status) ? `<div class="service-actions"><button type="button" class="small-btn btn-reject" data-my-cancel="${escapeHtml(r.id)}">Annuler</button></div>` : ''}</article>`).join('');
  return `${pageHeading('MON ESPACE', 'Mes gains & retrait', 'Tes gains se calculent automatiquement à partir de ton travail et de la croissance de l’entreprise.')}${note}${hero}${workCard}<div class="stat-grid">${cards}</div>${rules}${form}<section class="panel"><div class="panel-head"><div><h3>Versements de la croissance</h3></div></div><div class="panel-body">${payouts || '<p class="muted">Aucun versement pour le moment.</p>'}</div></section><section class="panel"><div class="panel-head"><div><h3>Mes demandes de retrait</h3></div></div><div class="panel-body">${rows || '<p class="muted">Aucune demande pour le moment.</p>'}</div></section>`;
}
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!form || form.id !== 'my-withdraw-form') return;
  event.preventDefault();
  const msg = document.getElementById('my-withdraw-msg');
  const btn = form.querySelector('button[type="submit"]');
  const f = new FormData(form);
  if (btn) btn.disabled = true;
  if (msg) msg.textContent = 'Envoi…';
  try {
    const requestId = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
    const r = await api('withdrawal-action', { method: 'POST', body: { action: 'submit', requestId, amount: Number(f.get('amount')), method: String(f.get('method') || ''), recipient: String(f.get('recipient') || '').trim() } });
    if (!r || !r.ok) throw new Error(r?.message || 'Demande impossible.');
    showToast(r.message || 'Demande envoyée.', 'success');
    await renderPage();
  } catch (error) {
    if (msg) msg.textContent = error.message;
    showToast(error.message, 'error');
    if (btn) btn.disabled = false;
  }
});
document.addEventListener('click', async event => {
  const cancel = event.target.closest?.('[data-my-cancel]');
  if (!cancel) return;
  if (!confirm('Annuler cette demande de retrait ? Le montant débité sera recrédité automatiquement.')) return;
  try {
    const r = await api('withdrawal-action', { method: 'POST', body: { action: 'cancel', withdrawalId: cancel.dataset.myCancel } });
    if (!r || !r.ok) throw new Error(r?.message || 'Annulation impossible.');
    showToast(r.message || 'Demande annulée.', 'success');
    await renderPage();
  } catch (error) { showToast(error.message, 'error'); }
});
const routeHints = {
  'my-earnings':'Gains', 'work-earnings':'Travaux', 'work-settings':'Tarifs', 'withdraw-methods':'Retrait', passes:'Abonnements', products:'Produits',
  'msdn-content':'Contenu', trainings:'Formations', videos:'Tutoriels', ebooks:'E-books',
  overview:'Pilotage', team:'Équipe', departments:'Organisation', members:'Membres', 'realtime-members':'Profils Realtime',
  projects:'Projets', tasks:'Équipe', 'member-tasks':'Missions', apps:'Applications',
  announcements:'Annonces', meetings:'Réunions', documents:'Documents', inbox:'Messages',
  'help-center':'FAQ', disputes:'Réclamations', incidents:'Incidents', 'service-monitoring':'Services',
  'sites-platforms':'Plateformes', backups:'Archives',
  'msdn-overview':'Vue MSDN', 'members-msdn':'Annuaire', 'account-sync':'Comptes synchronisés', 'blocked-users':'Blocages',
  'tasks-review':'Validation', cloudinary:'Médias', 'msdn-payments':'Paiements',
  subscriptions:'Pass', withdrawals:'Retraits', marketplace:'Marketplace',
  'marketing-msdn':'Campagnes', 'skill-to-job':'Candidatures', 'ms-live':'Direct',
  community:'Réseau', 'wallet-msdn':'Commissions', 'activity-msdn':'Activité',
  'messages-msdn':'Statistiques', 'rewards-msdn':'Récompenses', 'support-msdn':'Assistance',
  'landing-msdn':'Accueil membres', 'ai-msdn':'Intelligence', 'settings-founder':'Réglages',
  'notifications-msdn':'Alertes', 'reviews-msdn':'Modération', 'web-builder':'Hébergement', 'applications-msdn':'Catalogue', 'logs-msdn':'Historique',
  'delivery-control':'Livraisons MSDN', 'shop-management':'Gestion boutique', 'cloud-storage':'Stockage R2', 'mail-center':'E-mails pro', finance:'Comptes', reports:'Analyses', security:'Protection', settings:'Préférences'
};

const ROUTE_EXTRA_COUNTS = { community: ['partner-applications'], inbox: ['inbox'] };
function routeBadgeCount(route) {
  // Cette page sert à publier des annonces, pas à traiter les messages personnels.
  // Les alertes internes sont comptées uniquement dans « Messagerie & notifications ».
  if (route === 'notifications-msdn') return 0;
  const keys = [route, ...(ROUTE_EXTRA_COUNTS[route] || [])];
  return [...new Set(keys)].reduce((n, k) => n + (Number(pendingRouteCounts[k]) || 0), 0);
}
function buildNavigation() {
  const nav = $('#main-nav');
  nav.innerHTML = navGroups.map(group => {
    const items = group.items.filter(entry => canSeeRoute(entry[0]));
    if (!items.length) return '';
    const links = items.map(([route, label, icon]) => {
      const hint = routeHints[route] || 'Espace';
      const active = currentRoute === route ? ' active' : '';
      const count = routeBadgeCount(route);
      const badge = count > 0 ? (count > 99 ? '99+' : String(count)) : '';
      return '<button class="nav-link' + active + '" data-route="' + escapeHtml(route) + '" title="' + escapeHtml(label + ' · ' + hint) + '">' +
        '<span class="nav-icon">' + icon + '</span>' +
        '<span class="nav-copy"><span class="nav-title">' + escapeHtml(label) + '</span><small class="nav-hint">' + escapeHtml(hint) + '</small></span>' +
        '<span class="nav-badge" data-nav-badge="' + escapeHtml(route) + '"' + (count > 0 ? '' : ' hidden') + '>' + badge + '</span></button>';
    }).join('');
    return '<div class="nav-group-label">' + escapeHtml(group.label) + '</div>' + links;
  }).join('');
}
function pageHeading(eyebrow, title, description, action = '') {
  const pageEntry = navGroups.flatMap(group => group.items).find(item => item[0] === currentRoute);
  const pageIcon = pageEntry?.[2] || '◈';
  const pageArtNames = {
    overview:'Pilotage du réseau',team:'Équipe fondatrice',members:'Communauté MSDN',passes:'Offres & abonnements','msdn-overview':'Vue d’ensemble MSDN',
    inbox:'Centre de communication','my-earnings':'Portefeuille & revenus','work-earnings':'Travail rémunéré','work-settings':'Tarification','withdraw-methods':'Moyens de retrait',
    finance:'Gestion financière',reports:'Analyse & rapports',security:'Protection du réseau',settings:'Configuration',profile:'Identité personnelle',
    community:'Partenaires & VCF',marketplace:'Marché numérique','msdn-content':'Bibliothèque de contenus',
    trainings:'Apprentissage',videos:'Tutoriels vidéo',ebooks:'Livres numériques',projects:'Gestion de projets',
    tasks:'Travail collaboratif','member-tasks':'Missions membres',apps:'Écosystème applicatif',
    announcements:'Actualités du réseau',meetings:'Coordination',documents:'Ressources documentaires',
    withdrawals:'Paiements & retraits','msdn-payments':'Transactions','wallet-msdn':'Commissions',
    'marketing-msdn':'Campagnes marketing','skill-to-job':'Talents & opportunités',
    'ms-live':'Événements en direct','support-msdn':'Assistance','ai-msdn':'Intelligence artificielle',
    'notifications-msdn':'Centre des alertes','applications-msdn':'Catalogue applicatif',
    'logs-msdn':'Traçabilité','reviews-msdn':'Avis des membres','web-builder':'Sites et applications','landing-msdn':'Accueil des membres','members-msdn':'Annuaire MSDN',
    'account-sync':'Synchronisation des comptes','blocked-users':'Sécurité des comptes','tasks-review':'Validation des missions',
    cloudinary:'Médiathèque','subscriptions':'Abonnements','activity-msdn':'Activité du réseau',
    'messages-msdn':'Indicateurs de communication','rewards-msdn':'Récompenses',
    'settings-founder':'Réglages fondateur','delivery-control':'MSDN DELIVERY & SECURITY','shop-management':'Gestion complète de MS CHOP',products:'Catalogue produits',departments:'Organisation interne',
    'help-center':'Questions fréquentes',disputes:'Suivi des litiges',incidents:'Suivi des incidents',
    'service-monitoring':'État des services', 'sites-platforms':'Sites et plateformes',backups:'Historique des sauvegardes','cloud-storage':'Gestion stockage'
  };
  const pageArtSymbols = {
    'mail-center':'📤',
    'cloud-storage':'🌩️',
    'my-earnings':'💸', 'work-earnings':'🛠️',
    'work-settings':'⚖️', 'withdraw-methods':'🏦',
    'passes':'🎟️',
    'products':'🛒',
    'msdn-content':'🗃️',
    'trainings':'🎓',
    'videos':'🎥',
    'ebooks':'📖',
    'overview':'📊',
    'team':'👥',
    'departments':'🏢',
    'members':'🧑‍🤝‍🧑', 'realtime-members':'🛰️',
    'projects':'🧩',
    'tasks':'✅',
    'member-tasks':'📋',
    'apps':'📱',
    'announcements':'📣',
    'meetings':'🗓️',
    'documents':'📄',
    'inbox':'📬',
    'msdn-overview':'🌐',
    'members-msdn':'🪪',
    'account-sync':'♻️',
    'blocked-users':'🚫',
    'tasks-review':'🔎',
    'cloudinary':'☁️',
    'msdn-payments':'💳',
    'subscriptions':'🔁',
    'withdrawals':'🏧',
    'marketplace':'🏬',
    'marketing-msdn':'🎯',
    'shop-management':'🛍️',
    'delivery-control':'📦',
    'skill-to-job':'💼',
    'ms-live':'🎙️',
    'community':'🌍',
    'wallet-msdn':'👛',
    'activity-msdn':'📈',
    'messages-msdn':'💬',
    'rewards-msdn':'🏅',
    'support-msdn':'🛟',
    'landing-msdn':'🏠',
    'ai-msdn':'IA',
    'settings-founder':'🔧',
    'notifications-msdn':'🔔',
    'applications-msdn':'🧰',
    'logs-msdn':'📜',
    'reviews-msdn':'⭐',
    'web-builder':'🧱',
    'finance':'🧮',
    'reports':'📑',
    'security':'🛡️',
    'settings':'⚙️',
    'help-center':'❓','disputes':'📝','incidents':'🚨','service-monitoring':'📡',
    'sites-platforms':'🗺️','backups':'🗄️'
  };
  const artLabel = pageArtNames[currentRoute] || title;
  const pageArtSymbol = pageArtSymbols[currentRoute] || pageIcon;
  return `<div class="page-heading"><div class="page-heading-main"><div class="page-heading-copy"><div class="page-eyebrow">${escapeHtml(eyebrow)}</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div></div>${action ? `<div class="heading-actions">${action}</div>` : ''}<div class="page-art" role="img" aria-label="Illustration : ${escapeHtml(artLabel)}"><span class="page-art-orbit page-art-orbit-one"></span><span class="page-art-orbit page-art-orbit-two"></span><span class="page-art-spark page-art-spark-one">✦</span><span class="page-art-spark page-art-spark-two">✧</span><span class="page-art-card page-art-card-back">${pageIcon}</span><span class="page-art-card page-art-card-front"><span class="page-art-symbol">${pageArtSymbol}</span><span class="page-art-lines"><i></i><i></i><i></i></span></span><span class="page-art-caption">${escapeHtml(artLabel)}</span></div></div>`;
}
function statCard(label, value, foot, icon, tone) {
  return `<div class="stat-card"><div class="stat-top"><span class="stat-label">${escapeHtml(label)}</span><span class="stat-icon ${tone}">${icon}</span></div><div class="stat-value">${escapeHtml(value)}</div><div class="stat-foot">${escapeHtml(foot)}</div></div>`;
}
function statusPill(status = '') {
  const normalized = String(status).toLowerCase().replace(/[ éè]/g, '_');
  return `<span class="status-pill status-${escapeHtml(normalized)}">${escapeHtml(status || 'Non défini')}</span>`;
}
function emptyState(icon, title, text, button = '') {
  return `<div class="empty-state"><div class="empty-icon">${icon}</div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(text)}</p>${button}</div>`;
}
async function safeApi(fn, options, fallback) {
  try { return await api(fn, options); }
  catch (error) { if (fallback !== undefined) return fallback; throw error; }
}
async function loadOverview() {
  const requests = [api('ecosystem-stats').then(d => ['ecosystem', d]).catch(() => ['ecosystem', null])];
  const permitted = ['team', 'projects', 'tasks', 'apps'];
  for (const collection of permitted) {
    const permission = collection === 'team' ? 'team.read' : `${collection}.read`;
    if (!hasPermission(permission)) continue;
    const promise = collection === 'team' ? api('team') : api('workspace', { query: `?collection=${collection}` });
    requests.push(promise.then(data => [collection, data]).catch(() => [collection, null]));
  }
  const results = await Promise.all(requests);
  const data = Object.fromEntries(results);
  const members = data.team?.members || [];
  const invites = data.team?.invitations || [];
  const teamReadable = !!data.team;
  const founders = members.filter(item => ['owner', 'founder', 'cofounder'].includes(item.role));
  const activeTeam = members.filter(item => item.status === 'active');
  const projects = data.projects?.records || [];
  const tasks = data.tasks?.records || [];
  const apps = data.apps?.records || [];
  const canReadMember = hasPermission('members.read');
  const roleIsCofounder = currentAccess?.role === 'cofounder';
  const granted = (currentAccess?.permissions || []).filter(permission => permissionLabels.some(([key]) => key === permission)).length;
  setTimeout(()=>{hydrateEcosystemTiles();if(currentAccess?.role==='owner'){bindBalanceForm();bindAccountForm();}},0);
  return `<div class="page-heading"><div><div class="page-eyebrow">${roleIsCofounder?'ESPACE PERSONNEL DU COFONDATEUR':'CENTRE DE COMMANDEMENT'}</div><h1>Bonjour, ${escapeHtml((currentAccess?.displayName || 'Direction').split(' ')[0])}.</h1><p>${roleIsCofounder?'Voici ton espace de travail MSDN. Les rubriques visibles dépendent des autorisations accordées par le fondateur principal.':'Voici l’état des espaces de travail enregistrés dans Founder Center.'}</p></div></div>
    <div class="info-banner"><span>ⓘ</span><div><strong>Vue de gouvernance indépendante</strong>Les chiffres ci-dessous proviennent des données enregistrées dans Founder Center. Les statistiques commerciales MSDN et les paiements ne sont pas encore synchronisés à cette base.</div></div>
    <div class="stat-grid">${statCard('Équipe autorisée', teamReadable ? String(activeTeam.length) : '—', teamReadable ? `${members.length} compte(s) enregistré(s)` : 'Permission équipe non attribuée', '♙', 'tone-gold')}${statCard('Fondateurs & cofondateurs', teamReadable ? String(founders.length) : '—', 'Profils de gouvernance', '♛', 'tone-blue')}${statCard('Invitations en attente', teamReadable ? String(invites.filter(item => item.status === 'pending').length) : '—', 'En attente de connexion vérifiée', '✉', 'tone-purple')}${statCard('Projets actifs', data.projects ? String(projects.filter(item => !['Terminé', 'archived'].includes(item.status)).length) : '—', data.projects ? `${projects.length} projet(s) enregistré(s)` : 'Permission projets non attribuée', '◇', 'tone-green')}</div>
    ${currentAccess?.role==='owner' ? `${balanceAdjustPanel()}${accountStatusPanel()}` : ''}<section class="panel"><div class="panel-head"><div><h3>Accès rapides</h3><p>Les actions disponibles selon tes autorisations.</p></div></div><div class="panel-body"><div class="quick-grid">${quickCard('Équipe fondatrice','Inviter et organiser','♙','team')}${quickCard('Créer un projet','Suivre une initiative','◇','projects')}${quickCard('Assigner une tâche','Organiser le travail','☷','tasks')}${quickCard('Membres MSDN','Recherche par UID','◎',canReadMember?'members':'')}${quickCard('Applications','Gérer le catalogue','▣','apps')}${quickCard('Finances','Journal interne','💎','finance')}</div></div></section>
    <div class="panel" style="margin-top:16px"><div class="panel-head"><div><h3>${roleIsCofounder?'Tes autorisations et l’écosystème MSDN':'Écosystème MSDN'}</h3><p>Indicateurs de travail disponibles dans ce centre.</p></div><span class="status-pill status-active">Données internes</span></div><div class="panel-body">${roleIsCofounder?`<div class="role-access-summary"><strong>${granted} autorisation(s) attribuée(s)</strong><span>Les accès sont contrôlés côté serveur. Une fonctionnalité masquée n’est pas disponible pour ton rôle.</span></div>`:''}<div class="stat-grid" style="margin:0">${statCard('Tâches enregistrées',data.tasks?String(tasks.length):'—',data.tasks?'Suivi opérationnel':'Permission tâches non attribuée','☷','tone-blue')}${statCard('Applications référencées',data.apps?String(apps.length):'—',data.apps?'Catalogue de suivi':'Permission applications non attribuée','▣','tone-purple')}${statCard('Membres MSDN', data.ecosystem ? String(data.ecosystem.members) : '—', data.ecosystem ? 'Comptes membres enregistrés' : 'Réservé au fondateur principal', '◎', 'tone-gold')}${statCard('Paiements MSDN', data.ecosystem ? `${data.ecosystem.payments?.paid ?? 0} payés · ${data.ecosystem.payments?.pending ?? 0} en attente` : '—', data.ecosystem ? `${Math.round(Number(data.ecosystem.payments?.paidAmount) || 0).toLocaleString('fr-FR')} FCFA encaissés` : 'Réservé au fondateur principal', '💎', 'tone-green')}</div></div></div>`;
}
function myNotificationsPanel() {
  if (!hasPermission('msdn.notifications.read')) return '';
  return `<section class="panel inbox-panel"><div class="panel-head"><div><h3>Mes notifications</h3><p>Alertes reçues dans ton espace personnel de cofondateur ou de fondateur.</p></div><div class="inbox-head-actions"><span class="inbox-count" id="notifications-unread-count" hidden></span><button class="btn btn-sec" type="button" id="notifications-mark-all">Tout marquer comme lu</button></div></div><div class="panel-body" id="my-notifs"><p class="field-hint">Chargement des notifications…</p></div></section>`;
}
async function hydrateMyNotifications() {
  const box = $('#my-notifs');
  if (!box) return;
  try {
    const data = await api('founder-notifications');
    const list = data.items || [];
    const countNode = $('#notifications-unread-count');
    if (countNode) { const unread = Number(data.unread) || 0; countNode.textContent = unread > 99 ? '99+' : String(unread); countNode.hidden = unread === 0; }
    const markAll = $('#notifications-mark-all');
    if (markAll) markAll.onclick = async () => {
      setBusy(markAll, true, 'Mise à jour…');
      try { await api('founder-notifications', { method: 'POST', body: { action: 'mark-all-read' } }); await hydrateMyNotifications(); await hydratePendingBadge(); showToast('Toutes les notifications sont marquées comme lues.', 'success'); }
      catch (error) { showToast(error.message, 'error'); }
      finally { setBusy(markAll, false); }
    };
    if (!list.length) { box.innerHTML = '<p class="field-hint">Aucune notification pour le moment.</p>'; return; }
    box.innerHTML = list.map(n => `<div class="notif-row ${n.read ? 'is-read' : 'is-unread'}" data-id="${escapeHtml(n.id)}"><div class="notif-copy"><div class="notif-title-line"><strong>${escapeHtml(n.title)}</strong>${n.read ? '<span class="notif-state">Lue</span>' : '<span class="notif-state is-new">Nouvelle</span>'}</div><p>${escapeHtml(n.message)}</p><small>${n.createdAt ? new Date(n.createdAt).toLocaleString('fr-FR') : ''}</small></div><div class="notif-actions">${!n.read ? `<button type="button" class="small-btn" data-notif-read="${escapeHtml(n.id)}">Marquer lue</button>` : ''}<button type="button" class="small-btn danger" data-notif-del="${escapeHtml(n.id)}">Supprimer</button></div></div>`).join('');
    box.querySelectorAll('[data-notif-del]').forEach(btn => btn.addEventListener('click', async () => {
      btn.disabled = true;
      try { await api('founder-notifications', { method: 'POST', body: { action: 'delete', id: btn.dataset.notifDel } }); await hydrateMyNotifications(); await hydratePendingBadge(); }
      catch (error) { btn.disabled = false; showToast(error.message, 'error'); }
    }));
    box.querySelectorAll('[data-notif-read]').forEach(btn => btn.addEventListener('click', async () => {
      btn.disabled = true;
      try { await api('founder-notifications', { method: 'POST', body: { action: 'mark-read', id: btn.dataset.notifRead } }); await hydrateMyNotifications(); await hydratePendingBadge(); }
      catch (error) { btn.disabled = false; showToast(error.message, 'error'); }
    }));
  } catch (error) {
    box.innerHTML = `<p class="field-hint">${escapeHtml(error.message || 'Notifications indisponibles.')}</p>`;
  }
}
async function loadMemberOptions(form) {
  const select = form && form.querySelector('select[name="uid"]');
  if (!select) return;
  try {
    const data = await api('members-directory');
    const members = data.members || [];
    select.innerHTML = '<option value="">Choisis un membre</option>' + members.map(m => `<option value="${escapeHtml(m.uid)}">${escapeHtml(m.name)}${m.banned ? ' (suspendu)' : ''}</option>`).join('');
    if (!members.length) select.innerHTML = '<option value="">Aucun membre trouvé</option>';
  } catch (error) {
    select.innerHTML = `<option value="">${escapeHtml(error.message || 'Membres indisponibles')}</option>`;
  }
}
function balanceAdjustPanel() {
  return `<section class="panel" style="margin-top:16px"><div class="panel-head"><div><h3>Ajuster un solde membre</h3><p>Réservé au fondateur principal. Chaque modification est journalisée avec son motif et le code de double authentification peut être demandé.</p></div></div><div class="panel-body"><form id="balance-adjust-form" class="modal-form"><div class="form-grid"><div class="field full"><label>Membre</label><select name="uid" required><option value="">Chargement des membres…</option></select></div><div class="field"><label>Solde à modifier</label><select name="field"><option value="balance">Solde principal</option><option value="taskBalance">Solde des tâches</option><option value="lockedBalance">Solde bloqué (non retirable)</option></select></div><div class="field"><label>Action</label><select name="mode"><option value="set">Définir la valeur exacte</option><option value="add">Ajouter ce montant</option></select></div><div class="field full"><label>Montant (FCFA)</label><input name="amount" type="number" min="0" step="1" required></div><div class="field full"><label>Motif (obligatoire)</label><input name="reason" required minlength="5" maxlength="200"></div></div><div class="modal-actions"><button type="submit" class="btn btn-pri">Enregistrer l’ajustement</button></div><p class="field-hint" id="balance-adjust-status"></p></form></div></section>`;
}
function bindBalanceForm() {
  const form = $('#balance-adjust-form');
  if (!form) return;
  loadMemberOptions(form);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const fd = new FormData(form);
    const status = $('#balance-adjust-status');
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      const data = await api('admin-balance', { method: 'POST', body: { uid: String(fd.get('uid')).trim(), field: fd.get('field'), mode: fd.get('mode'), amount: Number(fd.get('amount')), reason: String(fd.get('reason')).trim() } });
      status.textContent = `Solde mis à jour : ${Number(data.oldValue).toLocaleString('fr-FR')} → ${Number(data.newValue).toLocaleString('fr-FR')} FCFA.`;
      showToast('Ajustement enregistré.', 'success');
      form.reset();
    } catch (error) {
      status.textContent = error.message;
      showToast(error.message, 'error');
    } finally { submit.disabled = false; }
  });
}
function supportInboxPanel() {
  if (!hasPermission('msdn.support.read')) return '';
  return `<section class="panel inbox-panel"><div class="panel-head"><div><h3>Boîte de réception du support</h3><p>Messages des membres reçus par l’équipe support. Seuls les comptes autorisés peuvent consulter ou répondre.</p></div><span class="inbox-count" id="support-unread-count" hidden></span></div><div class="panel-body" id="support-inbox"><p class="field-hint">Chargement des messages…</p></div></section>`;
}
function availabilityRowHtml(data) {
  const available = data.available !== false;
  return `<div class="support-availability-row"><span>${available ? 'Le support humain est disponible.' : 'Le support humain est indisponible ; l’assistant peut répondre.'}</span>${hasPermission('msdn.support.manage') ? `<button type="button" class="btn btn-sec" id="support-availability">${available ? 'Passer indisponible' : 'Passer disponible'}</button>` : ''}</div>`;
}
function bindAvailability() {
  const btn = $('#support-availability');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      const data = await api('support-inbox');
      await api('support-inbox', { method: 'POST', body: { action: 'availability', available: data.available === false } });
      showToast('Disponibilité mise à jour.', 'success');
      hydrateSupportInbox();
    } catch (error) { showToast(error.message, 'error'); btn.disabled = false; }
  });
}
let supportTicketFilter = 'all';
let supportInboxPollTimer = null;
let supportInboxPollBusy = false;
function startSupportInboxPolling() {
  if (supportInboxPollTimer) return;
  supportInboxPollTimer = setInterval(async () => {
    if (currentRoute !== 'inbox' || document.hidden || !$('#support-inbox') || supportInboxPollBusy) return;
    supportInboxPollBusy = true;
    try { await hydrateSupportInbox(); await hydrateMyNotifications(); await hydratePendingBadge(); }
    catch {}
    finally { supportInboxPollBusy = false; }
  }, 12000);
}
function bindTicketControls(box) {
  box.querySelectorAll('[data-ticket-filter]').forEach(btn => btn.addEventListener('click', () => { supportTicketFilter = btn.dataset.ticketFilter; hydrateSupportInbox(); }));
  box.querySelectorAll('[data-ticket-status]').forEach(btn => btn.addEventListener('click', async () => {
    if (btn.dataset.ticketStatus === 'closed' && !confirm('Fermer ce ticket ? La conversation active sera supprimée pour le membre et retirée de la boîte support.')) return;
    btn.disabled = true;
    try { const r = await api('support-inbox', { method: 'POST', body: { action: 'ticket-status', uid: btn.dataset.ticketUid, status: btn.dataset.ticketStatus } }); showToast(r.message || 'Statut mis à jour.', 'success'); await hydrateSupportInbox(); }
    catch (error) { btn.disabled = false; showToast(error.message, 'error'); }
  }));
}
async function hydrateSupportInbox() {
  const box = $('#support-inbox');
  if (!box) return;
  try {
    const data = await api('support-inbox');
    const allThreads = data.threads || [];
    const threads = allThreads.filter(t => supportTicketFilter === 'all' || t.ticketStatus === supportTicketFilter);
    const counts = { open: 0, pending: 0, closed: 0 };
    allThreads.forEach(t => { counts[t.ticketStatus || 'open'] = (counts[t.ticketStatus || 'open'] || 0) + 1; });
    window.__supportMe = data.me || '';
    window.__supportOwner = data.owner === true;
    const unreadBadge = $('#support-unread-count');
    if (unreadBadge) { const unread = Number(data.unread) || 0; unreadBadge.textContent = unread > 99 ? '99+' : String(unread); unreadBadge.hidden = unread === 0; }
    const ticketBar = `<div class="support-ticket-bar" role="tablist">${[['all','Toutes les demandes',allThreads.length],['open','Ouvertes',counts.open],['pending','En attente',counts.pending]].map(([k,l,n]) => `<button type="button" class="small-btn ${supportTicketFilter === k ? 'is-active' : ''}" data-ticket-filter="${k}">${l} (${n})</button>`).join('')}</div>`;
    if (!threads.length) { box.innerHTML = availabilityRowHtml(data) + ticketBar + '<p class="field-hint">Aucun message dans cette liste.</p>'; bindAvailability(); bindTicketControls(box); return; }
    const avatarMarkup = (url, label, kind='member') => url && safeHref(url) !== '#' ? `<img class="support-avatar" src="${safeHref(url)}" alt="" loading="lazy">` : kind === 'staff' ? `<img class="support-avatar support-avatar-staff" src="/fondateur/assets/msdn-logo.webp" alt="MS Digital Network" loading="lazy">` : `<span class="support-avatar support-avatar-${kind}" aria-hidden="true">${kind === 'assistant' ? '✧' : escapeHtml(initials(label))}</span>`;
    box.innerHTML = availabilityRowHtml(data) + ticketBar + threads.map(t => { const claimByMe = t.claimedByUid === window.__supportMe; const locked = Boolean(t.claimedBy && !claimByMe && !window.__supportOwner); return `<article class="support-thread ${t.unread ? 'is-unread' : ''}"><div class="support-ticket-state"><span class="pill">${({open:'Ouvert',pending:'En attente',closed:'Fermé'})[t.ticketStatus || 'open']}</span></div><div class="support-thread-head">${avatarMarkup(t.avatarUrl,t.name)}<div class="support-thread-title"><strong>${escapeHtml(t.name)}</strong><small>${t.count} message${t.count > 1 ? 's' : ''} · ${dateTimeText(t.lastAt)}</small></div>${t.unread ? '<span class="notif-state is-new">Nouveau</span>' : '<span class="notif-state">Lu</span>'}</div><p class="support-preview"><strong>${t.lastFrom === 'support' ? 'Équipe MSDN' : t.lastFrom === 'assistant' ? 'Assistant IA' : 'Membre'} :</strong> ${escapeHtml(t.lastText)}</p><details class="support-history"><summary>Ouvrir la conversation (${t.count} message${t.count > 1 ? 's' : ''})</summary><div class="support-history-list">${(t.messages || []).map(m => { const kind=m.from==='assistant'?'assistant':m.from==='member'?'member':'staff'; return `<div class="support-message ${m.from === 'member' ? 'from-member' : 'from-staff'}"><div class="support-message-head">${avatarMarkup(m.fromAvatar,m.fromName || t.name,kind)}<strong>${escapeHtml(m.fromName || (m.from === 'member' ? t.name : m.from === 'assistant' ? 'Assistant MSDN' : 'Équipe MSDN'))}</strong><small>${dateTimeText(m.at)}</small></div><p>${escapeHtml(m.text || (m.attachment ? 'Pièce jointe' : ''))}</p>${m.attachment ? `<a href="${safeHref(m.attachment)}" target="_blank" rel="noopener noreferrer">Voir la pièce jointe</a>` : ''}</div>`; }).join('')}</div></details><div class="support-thread-actions">${[ ["pending","Mettre en attente"], ["closed","Fermer le ticket"] ].filter(([k]) => k !== (t.ticketStatus || "open")).map(([k,l]) => `<button type="button" class="small-btn" data-ticket-uid="${escapeHtml(t.uid)}" data-ticket-status="${k}">${l}</button>`).join("")}${t.unread ? `<button type="button" class="small-btn" data-support-read="${escapeHtml(t.uid)}">Marquer comme lu</button>` : ''}</div>${hasPermission('msdn.support.manage') ? (locked ? `<div class="support-claimed">🔒 Demande prise en charge par <b>${escapeHtml(t.claimedBy)}</b></div>` : !claimByMe ? `<div class="support-claim-row"><span class="field-hint">Cette demande n’est pas encore attribuée.</span><button type="button" class="btn btn-sec" data-support-claim="${escapeHtml(t.uid)}">Prendre en charge</button></div>` : `<div class="support-claimed">✓ Tu prends cette demande en charge.</div><form class="support-reply" data-uid="${escapeHtml(t.uid)}"><textarea name="text" maxlength="2000" rows="2" required placeholder="Écrire une réponse au membre…"></textarea><button type="submit" class="btn btn-pri">Envoyer la réponse</button></form>`) : '<p class="permission-readonly">Lecture seule : la permission de réponse n’est pas attribuée.</p>'}</article>`; }).join('');
    bindAvailability();
    bindTicketControls(box);
    box.querySelectorAll('[data-support-claim]').forEach(btn => btn.addEventListener('click', async () => {
      btn.disabled = true;
      try { const result = await api('support-inbox', { method: 'POST', body: { action: 'claim', uid: btn.dataset.supportClaim } }); showToast(result.message || 'Demande prise en charge.', 'success'); await hydrateSupportInbox(); }
      catch (error) { btn.disabled = false; showToast(error.message || 'Prise en charge impossible.', 'error'); }
    }));
    box.querySelectorAll('[data-support-read]').forEach(btn => btn.addEventListener('click', async () => {
      btn.disabled = true;
      try { await api('support-inbox', { method: 'POST', body: { action: 'mark-read', uid: btn.dataset.supportRead } }); await hydrateSupportInbox(); await hydratePendingBadge(); }
      catch (error) { btn.disabled = false; showToast(error.message, 'error'); }
    }));
    box.querySelectorAll('form.support-reply').forEach(form => form.addEventListener('submit', async event => {
      event.preventDefault();
      const text = String(new FormData(form).get('text') || '').trim();
      if (text.length < 2) return showToast('Réponse trop courte.', 'error');
      const submit = form.querySelector('button[type="submit"]');
      setBusy(submit, true, 'Envoi…');
      try {
        await api('support-inbox', { method: 'POST', body: { action: 'reply', uid: form.dataset.uid, text } });
        showToast('Réponse envoyée au membre.', 'success');
        await hydrateSupportInbox(); await hydratePendingBadge();
      } catch (error) { setBusy(submit, false); showToast(error.message, 'error'); }
    }));
  } catch (error) {
    box.innerHTML = `<p class="field-hint">${escapeHtml(error.message || 'Messages indisponibles.')}</p>`;
  }
}
function accountStatusPanel() {
  return `<section class="panel" style="margin-top:16px"><div class="panel-head"><div><h3>Suspendre ou réactiver un compte</h3><p>Réservé au fondateur principal. Une suspension bloque l’accès à l’espace Membres et aux retraits. Le motif est obligatoire et journalisé.</p></div></div><div class="panel-body"><form id="account-status-form" class="modal-form"><div class="form-grid"><div class="field full"><label>Membre</label><select name="uid" required><option value="">Chargement des membres…</option></select></div><div class="field"><label>Action</label><select name="action"><option value="suspend">Suspendre le compte</option><option value="reactivate">Réactiver le compte</option></select></div><div class="field full"><label>Motif (obligatoire)</label><input name="reason" required minlength="5" maxlength="200"></div></div><div class="modal-actions"><button type="submit" class="btn btn-pri">Appliquer</button></div><p class="field-hint" id="account-status-msg"></p></form></div></section>`;
}
function bindAccountForm() {
  const form = $('#account-status-form');
  if (!form) return;
  loadMemberOptions(form);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const fd = new FormData(form);
    const msg = $('#account-status-msg');
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      const data = await api('admin-account', { method: 'POST', body: { uid: String(fd.get('uid')).trim(), action: fd.get('action'), reason: String(fd.get('reason')).trim() } });
      msg.textContent = data.banned ? 'Compte suspendu. Le membre a été prévenu dans ses notifications.' : 'Compte réactivé. Le membre a été prévenu dans ses notifications.';
      showToast('Action enregistrée.', 'success');
      form.reset();
    } catch (error) {
      msg.textContent = error.message;
      showToast(error.message, 'error');
    } finally { submit.disabled = false; }
  });
}
function receiptsFounderPanel() {
  if (!hasPermission('msdn.withdrawals.read')) return '';
  return `<section class="panel inbox-panel"><div class="panel-head"><div><h3>Reçus et notifications de retrait</h3><p>Prépare et envoie le reçu PDF au membre directement depuis le Founder Center, sans ouvrir Gmail.</p></div></div><div class="panel-body" id="receipts-list"><p class="field-hint">Chargement des reçus…</p></div></section>`;
}
async function hydrateReceipts() {
  const box = $('#receipts-list');
  if (!box) return;
  try {
    const data = await api('withdrawal-receipt', { query: '?list=1' });
    const items = data.items || [];
    if (!items.length) { box.innerHTML = '<p class="field-hint">Aucun retrait approuvé pour le moment.</p>'; return; }
    box.innerHTML = items.map(it => `<article class="receipt-row"><div><strong>${escapeHtml(it.name)}</strong><div class="field-hint">${Math.round(it.net).toLocaleString('fr-FR')} FCFA net · ${it.status === 'paid' ? 'versement payé' : 'retrait approuvé · versement à effectuer'}</div><small>${escapeHtml(it.email || 'Adresse e-mail non renseignée')} · ${escapeHtml(it.id)}</small></div><div class="receipt-actions"><button type="button" class="btn btn-sec" data-receipt-uid="${escapeHtml(it.uid)}" data-receipt-id="${escapeHtml(it.id)}">Télécharger le PDF</button>${hasPermission('msdn.withdrawals.manage') ? `<button type="button" class="btn btn-pri" data-receipt-email="${escapeHtml(it.uid)}" data-receipt-id="${escapeHtml(it.id)}">Préparer l’e-mail</button>` : ''}${currentAccess?.role === 'owner' ? `<button type="button" class="btn btn-sec" data-receipt-hide="${escapeHtml(it.uid)}" data-receipt-id="${escapeHtml(it.id)}">Supprimer de la liste</button>` : ''}</div></article>`).join('');
    box.querySelectorAll('[data-receipt-uid]').forEach(btn => btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const token = await currentUser.getIdToken();
        const res = await fetch(`/fondateur/fn/withdrawal-receipt?uid=${encodeURIComponent(btn.dataset.receiptUid)}&id=${encodeURIComponent(btn.dataset.receiptId)}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
        if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.message || 'Reçu indisponible.'); }
        const blob = await res.blob();
        const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `recu-retrait-${btn.dataset.receiptId}.pdf`;
        document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 4000);
      } catch (error) { showToast(error.message, 'error'); }
      finally { btn.disabled = false; }
    }));
    box.querySelectorAll('[data-receipt-email]').forEach(btn => btn.addEventListener('click', () => openWithdrawalEmailComposer(btn.dataset.receiptEmail, btn.dataset.receiptId)));
    box.querySelectorAll('[data-receipt-hide]').forEach(btn => btn.addEventListener('click', async () => {
      if (currentAccess?.role !== 'owner') return showToast('Action réservée au Fondateur principal.', 'error');
      if (!confirm('Supprimer ce reçu de la liste Fondateur ? Le PDF ne sera plus affiché ici, mais le dossier comptable et la preuve du retrait seront conservés pour la traçabilité.')) return;
      btn.disabled = true;
      try { const result = await api('withdrawal-receipt', { method: 'POST', body: { action: 'hide', uid: btn.dataset.receiptHide, id: btn.dataset.receiptId } }); showToast(result.message || 'Reçu retiré de la liste.', 'success'); await hydrateReceipts(); }
      catch (error) { btn.disabled = false; showToast(error.message || 'Action impossible.', 'error'); }
    }));
  } catch (error) {
    box.innerHTML = `<p class="field-hint">${escapeHtml(error.message || 'Reçus indisponibles.')}</p>`;
  }
}
async function openWithdrawalEmailComposer(memberUid, withdrawalId) {
  if (!hasPermission('msdn.withdrawals.manage')) return showToast('La permission de gestion des retraits est nécessaire.', 'error');
  try {
    const data = await api('withdrawal-receipt', { query: '?list=1' });
    const item = (data.items || []).find(x => x.uid === memberUid && x.id === withdrawalId);
    if (!item || !item.email) return showToast('Adresse e-mail du membre introuvable. Vérifie son profil.', 'error');
    const paid = item.status === 'paid';
    const subject = paid ? `Confirmation de versement MSDN — ${withdrawalId}` : `Validation de retrait MSDN — ${withdrawalId}`;
    showModal('Envoyer le reçu depuis MSDN', `<form id="receipt-email-form" class="modal-form" data-uid="${escapeHtml(memberUid)}" data-id="${escapeHtml(withdrawalId)}"><div class="notice notice-info"><strong>Destinataire vérifié</strong>${escapeHtml(item.name)} · ${escapeHtml(item.email)}<br>Le reçu PDF officiel sera joint automatiquement. ${paid ? 'Le retrait est marqué payé.' : 'Le retrait est approuvé, mais le versement reste à effectuer.'}</div><div class="field"><label>Objet</label><input name="subjectPreview" value="${escapeHtml(subject)}" disabled></div><div class="field"><label>Message complémentaire (facultatif)</label><textarea name="message" rows="5" maxlength="1200" placeholder="Ajouter une précision au membre…"></textarea></div><p class="field-hint">L’envoi se fait dans l’application via l’adresse officielle MSDN. Aucun site Gmail ne sera ouvert.</p></form>`, 'Envoyer l’e-mail avec le PDF');
  } catch (error) { showToast(error.message || 'Impossible de préparer l’e-mail.', 'error'); }
}
function chariowSettingsPanel() {
  return `<section class="panel" style="margin-top:16px"><div class="panel-head"><div><h3>Paramètres · Boutique Chariow</h3><p>Colle ta clé API Chariow ici. Active les droits store.read, products.read et sales.read. Elle est testée auprès de Chariow, chiffrée, puis jamais réaffichée. Seuls les 4 derniers caractères sont visibles.</p></div></div><div class="panel-body"><p id="chariow-status" class="field-hint">Chargement…</p><form id="chariow-form" class="modal-form"><div class="form-grid"><div class="field full"><label>Clé API Chariow</label><input name="apiKey" type="password" autocomplete="off" required minlength="20" maxlength="200" placeholder="Colle la clé ici"></div></div><div class="modal-actions"><button type="submit" class="btn btn-pri">Enregistrer la clé</button> <button type="button" class="btn btn-sec" id="chariow-delete">Supprimer la clé</button></div><p class="field-hint" id="chariow-msg"></p></form></div></section>`;
}
async function hydrateChariowSettings() {
  const status = $('#chariow-status'), form = $('#chariow-form'), msg = $('#chariow-msg');
  if (!status || !form) return;
  const paint = async () => {
    try {
      const d = await api('settings-chariow');
      status.textContent = !d.storeReady ? 'Enregistrement temporairement indisponible. Vérifie les paramètres sécurisés du service.' : d.stored ? `Connectée · clé se terminant par ${d.last4}.` : (d.source === 'variable Cloudflare' ? 'Connectée depuis la configuration sécurisée.' : 'Non connectée.');
    } catch (error) { status.textContent = error.message; }
  };
  await paint();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      const apiKey = String(new FormData(form).get('apiKey') || '').trim();
      await api('settings-chariow', { method: 'POST', body: { action: 'save', apiKey } });
      form.reset();
      msg.textContent = 'Clé enregistrée et vérifiée.';
      showToast('Clé Chariow enregistrée.', 'success');
      await paint();
    } catch (error) { msg.textContent = error.message; showToast(error.message, 'error'); }
    finally { submit.disabled = false; }
  });
  $('#chariow-delete')?.addEventListener('click', async () => {
    if (!confirm('Supprimer la clé Chariow enregistrée ?')) return;
    try { await api('settings-chariow', { method: 'POST', body: { action: 'delete' } }); msg.textContent = 'Clé supprimée.'; showToast('Clé Chariow supprimée.', 'success'); await paint(); }
    catch (error) { msg.textContent = error.message; showToast(error.message, 'error'); }
  });
}

function aiProvidersSettingsPanel() {
  return `<section class="panel" style="margin-top:16px"><div class="panel-head"><div><h3>Paramètres · Fournisseurs IA & clés API</h3><p>Ajoute plusieurs clés pour un même fournisseur et plusieurs fournisseurs. Les clés sont chiffrées sur le serveur, masquées après l’enregistrement et utilisées dans l’ordre de priorité affiché : clé suivante du même fournisseur, puis fournisseur suivant.</p></div></div><div class="panel-body"><div class="notice notice-info" style="margin-bottom:12px">Cette configuration est partagée avec les services IA MSDN compatibles. Elle est réservée au fondateur principal. Une limite de quota, une clé refusée ou une panne temporaire déclenche la prochaine connexion activée.</div><p id="ai-providers-status" class="field-hint">Chargement des connexions…</p><div id="ai-providers-list" class="field-hint"></div><form id="ai-providers-form" class="modal-form" style="margin-top:14px"><div class="form-grid"><div class="field"><label>Fournisseur</label><select name="provider" required><option value="groq">Groq</option><option value="gemini">Google Gemini</option><option value="openrouter">OpenRouter</option><option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="xai">xAI / Grok</option><option value="mistral">Mistral AI</option><option value="deepseek">DeepSeek</option><option value="nvidia">NVIDIA NIM</option><option value="huggingface">Hugging Face</option><option value="lovable">Lovable AI Gateway</option></select></div><div class="field"><label>Nom de cette connexion</label><input name="name" required maxlength="80" placeholder="Ex. Gemini principal / Gemini 2"></div><div class="field full"><label>Clé API</label><input name="apiKey" type="password" required minlength="8" maxlength="4000" autocomplete="new-password" placeholder="Colle la clé API ici"></div><div class="field full"><label>Modèle (facultatif)</label><input name="model" maxlength="120" placeholder="Laisser vide pour le modèle par défaut"></div></div><div class="modal-actions"><button type="submit" class="btn btn-pri">Tester et ajouter la clé</button></div><p id="ai-providers-msg" class="field-hint">La clé n’est jamais réaffichée après son enregistrement. Ordre actuel conservé tant que tu ne le modifies pas.</p></form></div></section>`;
}
async function hydrateAiProvidersSettings() {
  const list = $('#ai-providers-list'), form = $('#ai-providers-form'), status = $('#ai-providers-status'), msg = $('#ai-providers-msg');
  if (!list || !form || !status) return;
  let entries = [];
  const paint = async () => {
    try {
      const d = await api('settings-ai-providers');
      entries = Array.isArray(d.entries) ? d.entries : [];
      status.textContent = !d.storeReady ? 'Stockage chiffré non activé : ajoute SETTINGS_ENCRYPTION_KEY ou SECRETS_ENCRYPTION_KEY dans les secrets Cloudflare (32 caractères minimum).' : `${entries.length} connexion(s) enregistrée(s) · ${entries.filter(x => x.enabled).length} active(s) · maximum 50.`;
      list.innerHTML = entries.length ? entries.map((item, i) => `<div class="ai-provider-row" style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid rgba(185,212,248,.22)"><div><strong>${escapeHtml(String(i+1)+'. '+item.providerLabel+' — '+item.name)}</strong><div class="field-hint">Clé …${escapeHtml(item.last4)} · Modèle : ${escapeHtml(item.model || 'défaut')} · ${item.enabled ? 'Active' : 'Désactivée'}</div></div><div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end"><button type="button" class="small-btn" data-ai-provider-up="${escapeHtml(item.id)}" ${i===0?'disabled':''} aria-label="Monter la priorité">↑</button><button type="button" class="small-btn" data-ai-provider-down="${escapeHtml(item.id)}" ${i===entries.length-1?'disabled':''} aria-label="Baisser la priorité">↓</button><button type="button" class="small-btn" data-ai-provider-test="${escapeHtml(item.id)}">Tester</button><button type="button" class="small-btn" data-ai-provider-toggle="${escapeHtml(item.id)}" data-enabled="${item.enabled?'1':'0'}">${item.enabled?'Désactiver':'Activer'}</button><button type="button" class="small-btn btn-reject" data-ai-provider-remove="${escapeHtml(item.id)}">Supprimer</button></div></div>`).join('') : '<p class="field-hint">Aucune clé API enregistrée. Ajoute une ou plusieurs connexions ci-dessous.</p>';
      list.querySelectorAll('[data-ai-provider-up],[data-ai-provider-down],[data-ai-provider-toggle],[data-ai-provider-remove],[data-ai-provider-test]').forEach(btn => btn.addEventListener('click', async () => {
        const id = btn.dataset.aiProviderUp || btn.dataset.aiProviderDown || btn.dataset.aiProviderToggle || btn.dataset.aiProviderRemove || btn.dataset.aiProviderTest;
        const current = entries.findIndex(x => x.id === id);
        try {
          btn.disabled = true;
          if (btn.dataset.aiProviderUp) await api('settings-ai-providers',{method:'POST',body:{action:'move',id,to:current-1}});
          else if (btn.dataset.aiProviderDown) await api('settings-ai-providers',{method:'POST',body:{action:'move',id,to:current+1}});
          else if (btn.dataset.aiProviderToggle) await api('settings-ai-providers',{method:'POST',body:{action:'toggle',id,enabled:btn.dataset.enabled!=='1'}});
          else if (btn.dataset.aiProviderRemove) { if (!confirm('Supprimer cette clé API ? Les demandes déjà terminées ne seront pas modifiées.')) { btn.disabled=false; return; } await api('settings-ai-providers',{method:'POST',body:{action:'remove',id}}); }
          else if (btn.dataset.aiProviderTest) { const result=await api('settings-ai-providers',{method:'POST',body:{action:'test',id}}); showToast(result.message || 'Test terminé.', result.ok?'success':'error'); }
          await paint();
        } catch (error) { showToast(error.message || 'Action impossible.', 'error'); btn.disabled=false; }
      }));
    } catch (error) { status.textContent = error.message || 'Impossible de charger les connexions IA.'; }
  };
  await paint();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const data = new FormData(form);
    if (button) button.disabled = true;
    try {
      const result = await api('settings-ai-providers',{method:'POST',body:{action:'add',provider:String(data.get('provider')||''),name:String(data.get('name')||''),apiKey:String(data.get('apiKey')||''),model:String(data.get('model')||'')}});
      form.reset();
      if (msg) msg.textContent = result.message || 'Clé testée et ajoutée. Elle sera essayée selon l’ordre configuré.';
      showToast('Connexion API ajoutée.', 'success');
      await paint();
    } catch (error) { if (msg) msg.textContent = error.message || 'Ajout impossible.'; showToast(error.message || 'Ajout impossible.', 'error'); }
    finally { if (button) button.disabled = false; }
  });
}

function cloudinarySettingsPanel() {
  return `<section class="panel" style="margin-top:16px"><div class="panel-head"><div><h3>Paramètres · Comptes Cloudinary</h3><p>Ajoute plusieurs comptes Cloudinary pour éviter les limites : si un compte est plein, l’envoi passe automatiquement au suivant. Chaque compte est testé, chiffré, et jamais réaffiché.</p></div></div><div class="panel-body"><div id="cloudinary-list" class="field-hint">Chargement…</div><form id="cloudinary-form" class="modal-form" style="margin-top:12px"><div class="form-grid"><div class="field full"><label>Nom du cloud</label><input name="cloudName" required maxlength="40" autocomplete="off" placeholder="mon-cloud"></div><div class="field full"><label>API Key (nombre)</label><input name="apiKey" required maxlength="20" inputmode="numeric" autocomplete="off"></div><div class="field full"><label>API Secret</label><input name="apiSecret" type="password" required maxlength="120" autocomplete="off"></div></div><div class="modal-actions"><button type="submit" class="btn btn-pri">Ajouter ce compte</button></div><p class="field-hint" id="cloudinary-msg"></p></form></div></section>`;
}
async function hydrateCloudinarySettings() {
  const list = $('#cloudinary-list'), form = $('#cloudinary-form'), msg = $('#cloudinary-msg');
  if (!list || !form) return;
  const paint = async () => {
    try {
      const d = await api('settings-cloudinary');
      if (!d.storeReady) msg.textContent = 'Ajout temporairement indisponible. Vérifie les paramètres sécurisés du service.';
      const accounts = d.accounts || [];
      list.innerHTML = accounts.length ? accounts.map((a, i) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid rgba(185,212,248,.25)"><span><strong>${escapeHtml(a.cloudName)}</strong> · clé …${escapeHtml(a.last4)} · ${a.source === 'cloudflare' ? 'variable Cloudflare' : 'paramètres'}</span>${a.source === 'paramètres' ? `<button type="button" class="btn btn-sec" data-cloud-remove="${i - (accounts.findIndex(x => x.source === 'paramètres'))}">Supprimer</button>` : ''}</div>`).join('') : '<p class="field-hint">Aucun compte Cloudinary pour le moment.</p>';
      list.querySelectorAll('[data-cloud-remove]').forEach(btn => btn.addEventListener('click', async () => {
        if (!confirm('Supprimer ce compte Cloudinary des paramètres ?')) return;
        try { await api('settings-cloudinary', { method: 'POST', body: { action: 'remove', index: Number(btn.dataset.cloudRemove) } }); msg.textContent = 'Compte supprimé.'; showToast('Compte Cloudinary supprimé.', 'success'); await paint(); }
        catch (error) { msg.textContent = error.message; showToast(error.message, 'error'); }
      }));
    } catch (error) { list.textContent = error.message; }
  };
  await paint();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      const fd = new FormData(form);
      await api('settings-cloudinary', { method: 'POST', body: { action: 'add', cloudName: String(fd.get('cloudName')).trim(), apiKey: String(fd.get('apiKey')).trim(), apiSecret: String(fd.get('apiSecret')).trim() } });
      form.reset();
      msg.textContent = 'Compte ajouté et vérifié.';
      showToast('Compte Cloudinary ajouté.', 'success');
      await paint();
    } catch (error) { msg.textContent = error.message; showToast(error.message, 'error'); }
    finally { submit.disabled = false; }
  });
}
const LANGS = [['fr','Français'],['en','English'],['es','Español'],['pt','Português'],['ar','العربية'],['de','Deutsch'],['it','Italiano'],['sw','Kiswahili'],['ha','Hausa'],['wo','Wolof']];
function languagePanel() {
  const current = (document.cookie.match(/googtrans=\/fr\/([a-zA-Z-]+)/) || [])[1] || 'fr';
  return `<section class="panel" style="margin-top:16px"><div class="panel-head"><div><h3>Langue de l’espace</h3><p>Choisis la langue, puis valide. La page se traduit automatiquement.</p></div></div><div class="panel-body"><form id="lang-form" class="modal-form"><div class="form-grid"><div class="field full"><label>Langue</label><select name="lang">${LANGS.map(([c, n]) => `<option value="${c}"${c === current ? ' selected' : ''}>${n}</option>`).join('')}</select></div></div><div class="modal-actions"><button type="submit" class="btn btn-pri">Valider la langue</button></div></form></div></section>`;
}
function bindLanguagePanel() {
  const form = $('#lang-form');
  if (!form || form.dataset.bound === '1') return;
  form.dataset.bound = '1';
  form.addEventListener('submit', event => {
    event.preventDefault();
    const code = String(new FormData(form).get('lang') || 'fr');
    try { localStorage.setItem('msdn_lang', code); } catch {}
    const cookie = `googtrans=/fr/${code}; path=/; SameSite=Lax`;
    document.cookie = code === 'fr' ? 'googtrans=; Max-Age=0; path=/' : cookie;
    if (location.hostname.includes('.')) document.cookie = code === 'fr' ? `googtrans=; Max-Age=0; path=/; domain=.${location.hostname}` : `${cookie}; domain=.${location.hostname}`;
    location.reload();
  });
}

let msdnFounderInstallPrompt = null;
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); msdnFounderInstallPrompt = event; document.querySelectorAll('[data-install-pwa]').forEach(button => { button.disabled = false; button.textContent = 'Installer Founder Center'; }); });
window.addEventListener('appinstalled', () => { msdnFounderInstallPrompt = null; showToast('Founder Center installé sur cet appareil.', 'success'); });
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-install-pwa]');
  if (!button) return;
  if (msdnFounderInstallPrompt) { msdnFounderInstallPrompt.prompt(); try { await msdnFounderInstallPrompt.userChoice; } catch {} msdnFounderInstallPrompt = null; return; }
  showToast(window.matchMedia('(display-mode: standalone)').matches ? 'Founder Center est déjà installé.' : 'Pour installer : ouvre le menu ⋮ de Chrome puis choisis « Installer l’application » ou « Ajouter à l’écran d’accueil ».', 'info');
});
document.addEventListener('submit', event => {
  const form = event.target.closest('#msdn-google-search');
  if (!form) return;
  event.preventDefault(); const q = String(new FormData(form).get('q') || '').trim();
  if (q) window.open('https://www.google.com/search?q=' + encodeURIComponent(q), '_blank', 'noopener,noreferrer');
});
async function hydratePendingBadge() {
  const badge = document.getElementById('pending-badge');
  if (!currentUser) return;
  try {
    const d = await api('pending-counts');
    pendingRouteCounts = d.routeCounts || {};
    document.querySelectorAll('[data-nav-badge]').forEach(node => {
      const count = routeBadgeCount(node.dataset.navBadge);
      node.textContent = count > 99 ? '99+' : String(count);
      const button = node.closest('[data-route]');
      const pageName = button?.querySelector('.nav-title')?.textContent?.trim() || 'Cette rubrique';
      node.title = count ? `${pageName} : ${count} élément(s) à traiter` : pageName;
      node.setAttribute('aria-label', count ? `${pageName}, ${count} élément(s) à traiter` : pageName);
      node.hidden = count === 0;
    });
    if (badge) {
      const n = Number(d.total) || 0;
      badge.textContent = n > 99 ? 'À traiter · 99+' : n ? `À traiter · ${n}` : '';
      badge.hidden = n === 0;
      const pendingLabels = [['Support', d.support], ['Notifications', d.notifications], ['Retraits', d.withdrawals], ['Preuves', d.tasks], ['Paiements', d.payments], ['Commandes', d.marketplace], ['Tâches', d.internalTasks], ['Avis', d.pendingReviews]].filter(([, value]) => Number(value) > 0).map(([label, value]) => `${label} : ${value}`).join(' · ');
      badge.title = `À traiter dans Fondateur : ${pendingLabels || 'aucune demande'}. ${d.notifications || 0} notification(s) informative(s) non lue(s).`;
      badge.setAttribute('aria-label', badge.title);
    }
  } catch (error) {
    // Ne conserve jamais d'anciens compteurs lorsqu'une actualisation échoue.
    pendingRouteCounts = {};
    document.querySelectorAll('[data-nav-badge]').forEach(node => { node.textContent = ''; node.hidden = true; });
    if (badge) { badge.textContent = ''; badge.hidden = true; }
  }
}
setInterval(() => { hydratePendingBadge(); }, 45000);
function memberTasksForm() {
  return `<section class="panel"><div class="panel-head"><div><h3>Nouvelle tâche membre</h3><p>Elle apparaît dans l’espace Membres et prévient tous les membres. Une preuve reçue arrive dans « Missions & approbations ».</p></div></div><div class="panel-body"><form id="mt-form" class="modal-form"><input type="hidden" name="id"><div class="form-grid"><div class="field full"><label>Titre</label><input name="title" required minlength="3" maxlength="120"></div><div class="field full"><label>Instructions pour le membre</label><textarea name="instructions" rows="4" maxlength="2000"></textarea></div><div class="field"><label>Récompense (FCFA)</label><input name="reward" type="number" min="0" step="1" required></div><div class="field"><label>Gain par vue (facultatif)</label><input name="perView" type="number" min="0" step="1"></div><div class="field"><label>Public</label><select name="audience"><option value="all">Tous les membres</option><option value="starter">Starter et plus</option><option value="vip">VIP uniquement</option></select></div><div class="field"><label>Canal (facultatif)</label><select name="channel"><option value="">Mission classique</option><option value="whatsapp">WhatsApp</option><option value="tiktok">TikTok</option></select></div><div class="field"><label>Catégorie</label><input name="category" maxlength="40"></div><div class="field"><label>Objectif (facultatif)</label><input name="goal" type="number" min="0" step="1"></div><div class="field"><label>Début (facultatif)</label><input name="startsAt" type="datetime-local"></div><div class="field"><label>Fin (facultatif)</label><input name="endsAt" type="datetime-local"></div><div class="field full"><label>Visuel de la tâche (facultatif · JPG, PNG ou WebP)</label><input id="mt-image-file" type="file" accept="image/jpeg,image/png,image/webp"><input type="hidden" name="mediaUrl"><div id="mt-image-preview" class="msdn-media-preview"><span>Aucun visuel sélectionné</span></div></div><div class="field"><label>Statut</label><select name="status"><option value="published">Publiée</option><option value="draft">Brouillon</option></select></div></div><div class="modal-actions"><button type="submit" class="btn btn-pri">Enregistrer la tâche</button> <button type="button" class="btn btn-sec" id="mt-reset">Nouvelle tâche</button></div><p class="field-hint" id="mt-msg"></p></form></div></section>`;
}
async function bindMemberTasks() {
  const form = $('#mt-form'), list = $('#mt-list'), msg = $('#mt-msg');
  if (!form || !list) return;
  const field = (n) => form.querySelector(`[name="${n}"]`);
  const resetForm = () => { form.reset(); field('id').value = ''; };
  const paint = async () => {
    try {
      const d = await api('member-tasks');
      const items = d.tasks || [];
      list.innerHTML = items.length ? items.map(t => `<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 0;border-bottom:1px solid rgba(185,212,248,.25)"><div style="min-width:0"><strong>${escapeHtml(t.title)}</strong><div class="field-hint">${Math.round(t.reward).toLocaleString('fr-FR')} FCFA · ${escapeHtml(t.audience)} · ${t.active ? 'publiée' : 'brouillon'}</div></div><div style="display:flex;gap:6px"><button type="button" class="btn btn-sec" data-mt-edit="${escapeHtml(t.id)}">Modifier</button><button type="button" class="btn btn-sec" data-mt-del="${escapeHtml(t.id)}">Supprimer</button></div></div>`).join('') : '<p class="field-hint">Aucune tâche membre pour le moment.</p>';
      list.querySelectorAll('[data-mt-del]').forEach(btn => btn.addEventListener('click', async () => {
        if (!confirm('Supprimer cette tâche pour tous les membres ?')) return;
        try { await api('member-tasks', { method: 'POST', body: { action: 'delete', id: btn.dataset.mtDel } }); showToast('Tâche supprimée.', 'success'); paint(); }
        catch (error) { showToast(error.message, 'error'); }
      }));
      list.querySelectorAll('[data-mt-edit]').forEach(btn => btn.addEventListener('click', () => {
        const t = items.find(x => x.id === btn.dataset.mtEdit);
        if (!t) return;
        field('id').value = t.id; field('title').value = t.title; field('reward').value = t.reward;
        field('audience').value = t.audience; field('status').value = t.active ? 'published' : 'draft';
        msg.textContent = 'Modification en cours : enregistre pour appliquer.';
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }));
    } catch (error) { list.innerHTML = `<p class="field-hint">${escapeHtml(error.message)}</p>`; }
  };
  await paint();
  $('#mt-reset')?.addEventListener('click', resetForm);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    const data = Object.fromEntries(new FormData(form).entries());
    const body = { action: 'save', id: data.id || undefined, title: data.title, instructions: data.instructions, reward: data.reward, perView: data.perView || 0, audience: data.audience, channel: data.channel, category: data.category, goal: data.goal || 0, startsAt: data.startsAt || '', endsAt: data.endsAt || '', mediaUrl: data.mediaUrl || '', status: data.status };
    try {
      const taskImage = $('#mt-image-file')?.files?.[0]; if (taskImage?.size) body.mediaUrl = await uploadAppLogo(taskImage, 'content', 'tasks');
      const d = await api('member-tasks', { method: 'POST', body });
      msg.textContent = `Tâche enregistrée. Membres prévenus : ${d.informed || 0}.`;
      showToast('Tâche enregistrée.', 'success');
      resetForm();
      paint();
    } catch (error) { msg.textContent = error.message; showToast(error.message, 'error'); }
    finally { submit.disabled = false; }
  });
}
async function hydrateEcosystemTiles() {
  let d;
  try { d = await api('ecosystem-stats'); } catch (error) { return; }
  const set = (label, value, foot) => {
    document.querySelectorAll('.stat-card').forEach(card => {
      const l = card.querySelector('.stat-label');
      if (!l || l.textContent.trim() !== label) return;
      const v = card.querySelector('.stat-value'), fe = card.querySelector('.stat-foot');
      if (v) v.textContent = value;
      if (fe) fe.textContent = foot;
    });
  };
  // Réponse partielle (droits limités ou service indisponible) : on affiche 0 au lieu de bloquer toute la page.
  d.payments = d.payments || { paid: 0, pending: 0, failed: 0, paidAmount: 0 };
  d.commissions = d.commissions || { total: 0, count: 0 };
  set('Membres MSDN', String(d.members ?? 0), 'Comptes membres enregistrés');
  set('Paiements MSDN', `${d.payments.paid} payés`, `${d.payments.pending} en attente · ${d.payments.failed} échoués`);
  set('Revenus MSDN', `${Math.round(d.payments.paidAmount).toLocaleString('fr-FR')} FCFA`, 'Somme des paiements confirmés');
  set('Commissions', `${Math.round(d.commissions.total).toLocaleString('fr-FR')} FCFA`, `${d.commissions.count} parrainage(s) confirmé(s)`);
}

function personalChariowBlock(){
  setTimeout(()=>loadPersonalChariow(),0);
  return `<section class="panel chariow-integration-panel" id="personalChariow" style="margin-top:14px">
    <div class="panel-head"><div><h3>Ma boutique Chariow</h3><p class="muted">Connecte TA clé API Chariow pour afficher tes produits et synchroniser tes ventes. Active les droits store.read, products.read et sales.read. La clé est chiffrée et jamais réaffichée.</p></div></div>
    <div class="panel-body">
      <p id="pcStatus" class="field-hint">Chargement…</p><div id="pcProducts"></div>
      <form id="pcForm" class="modal-form" style="margin-top:10px" hidden><div class="form-grid"><div class="field full"><label>Clé API Chariow</label><input name="apiKey" type="password" autocomplete="off" minlength="20" maxlength="200" required></div></div><div class="modal-actions"><button type="submit" class="btn primary">Enregistrer ma clé</button> <button type="button" class="btn outline" id="pcDelete" hidden>Supprimer ma clé</button></div><p class="field-hint" id="pcMsg"></p></form>
      <section class="panel chariow-sales-panel" style="margin-top:16px;background:#F1F5FC" aria-label="Synchronisation API Chariow">
        <div class="panel-head"><div><h3>Ventes Chariow — API REST</h3><p class="muted">Synchronisation sécurisée par API, sans Pulse ni webhook.</p></div></div>
        <div class="panel-body"><p id="pcApiStatus" class="field-hint">Les ventes sont récupérées à la demande depuis Chariow.</p><button type="button" class="btn primary" id="pcApiSync">Synchroniser les ventes</button><div id="pcApiSales" style="margin-top:12px"></div><p class="field-hint">La lecture des ventes ne crédite aucun portefeuille automatiquement. Vérifie les paiements et les règles de commission avant toute opération financière.</p></div>
      </section>
    </div>
  </section>`;
}
async function loadPersonalChariow(){
  const status=document.getElementById('pcStatus'), form=document.getElementById('pcForm'), list=document.getElementById('pcProducts'), msg=document.getElementById('pcMsg'), del=document.getElementById('pcDelete');
  const apiStatus=document.getElementById('pcApiStatus'),apiSync=document.getElementById('pcApiSync'),apiSales=document.getElementById('pcApiSales');
  if(!status||!form)return;
  const call=async(method,body)=>{const token=await currentUser.getIdToken();const r=await fetch('/fondateur/fn/my-chariow',{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:body?JSON.stringify(body):undefined,cache:'no-store'});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||'Boutique indisponible.');return d;};
  const money=(v,c)=>{const n=Number(v);return Number.isFinite(n)?n.toLocaleString('fr-FR',{maximumFractionDigits:2})+' '+String(c||''):'—'};
  const paint=async()=>{
    try{
      const d=await call('GET');
      if(d.mode==='variables'){status.textContent='La boutique centrale est gérée dans les variables Cloudflare (fondateur principal).';form.hidden=true;del.hidden=true;list.innerHTML='';}
      else if(!d.storeReady){status.textContent='Enregistrement désactivé : la configuration de sécurité du site est incomplète.';form.hidden=true;del.hidden=true;}
      else if(!d.stored){status.textContent='Aucune clé connectée. Ajoute ta clé pour afficher tes produits.';form.hidden=false;del.hidden=true;list.innerHTML='';}
      else{
        status.textContent='Connectée · clé se terminant par '+d.last4;form.hidden=true;del.hidden=false;
        const storeLink=safeHref(d.storeUrl);
        const storeButton=storeLink?'<p style="margin:8px 0"><a class="btn btn-sec" href="'+storeLink+'" target="_blank" rel="noopener noreferrer">Ouvrir ma boutique Chariow ↗</a></p>':'';
        const cards=(d.products||[]).map(p=>{const productLink=safeHref(p.url);const price=p.isFree?'Gratuit':(p.price===null||p.price===undefined?'Prix sur Chariow':escapeHtml(String(p.price))+' '+escapeHtml(p.currency||''));return '<article style="border:1px solid #F1F5FC;border-radius:14px;padding:10px;background:#FFFFFF">'+(p.image?'<img src="'+escapeHtml(p.image)+'" alt="" loading="lazy" style="width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:10px">':'<div style="aspect-ratio:4/3;display:grid;place-items:center;border-radius:10px;background:#F1F5FC">📦</div>')+'<b style="display:block;margin-top:6px">'+escapeHtml(p.title)+'</b><small class="muted">'+price+(p.published?'':' · non publié')+'</small>'+(productLink?'<p style="margin:8px 0 0"><a href="'+productLink+'" target="_blank" rel="noopener noreferrer">Voir sur Chariow ↗</a></p>':'')+'</article>'}).join('');
        list.innerHTML=storeButton+(d.error?'<p class="field-hint">'+escapeHtml(d.error)+'</p>':(cards?'<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-top:10px">'+cards+'</div>':'<p class="field-hint">Aucun produit trouvé dans ta boutique.</p>'));
      }
    }catch(e){status.textContent=e.message;if(apiStatus)apiStatus.textContent='Synchronisation API momentanément indisponible.';}
  };
  await paint();
  form.onsubmit=async e=>{e.preventDefault();const apiKey=String(new FormData(form).get('apiKey')||'').trim();const btn=form.querySelector('button[type="submit"]');btn.disabled=true;try{await call('POST',{action:'save',apiKey});form.reset();msg.textContent='Clé enregistrée et vérifiée.';await paint();}catch(err){msg.textContent=err.message}finally{btn.disabled=false}};
  if(del)del.onclick=async()=>{if(!confirm('Supprimer ta clé Chariow ?'))return;try{await call('POST',{action:'delete'});msg.textContent='Clé supprimée.';await paint();}catch(err){msg.textContent=err.message}};
  if(apiSync)apiSync.onclick=async()=>{apiSync.disabled=true;if(apiStatus)apiStatus.textContent='Connexion à l’API Chariow…';try{const token=await currentUser.getIdToken();const r=await fetch('/fondateur/fn/chariow-sales-sync',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store'});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||'Synchronisation impossible.');if(apiStatus)apiStatus.textContent=`Synchronisation terminée : ${d.archived||0} ventes archivées sur ${d.pages||0} page(s).`;const rows=(d.sales||[]).map(x=>'<article style="border:1px solid #F1F5FC;border-radius:12px;padding:10px;background:#FFFFFF;margin-bottom:8px"><b>'+escapeHtml(x.productName||'Vente Chariow')+'</b><div class="muted">'+escapeHtml(x.reference||x.id)+' · '+escapeHtml(x.status)+'</div><div>'+escapeHtml(x.amount===null?'Montant non fourni':String(x.amount)+' '+(x.currency||''))+'</div><small class="muted">'+escapeHtml(x.createdAt||'')+'</small></article>').join('');if(apiSales)apiSales.innerHTML=rows||'<p class="field-hint">Aucune vente renvoyée par Chariow.</p>';}catch(e){if(apiStatus)apiStatus.textContent=e.message;}finally{apiSync.disabled=false;}};
}

function quickCard(title, detail, icon, route) {
  if (!route || !canSeeRoute(route)) return `<div class="quick-card" style="opacity:.55;cursor:default"><span class="quick-icon">${icon}</span><span><strong>${escapeHtml(title)}</strong><small>Accès non attribué</small></span></div>`;
  return `<button class="quick-card" data-route="${route}"><span class="quick-icon">${icon}</span><span><strong>${escapeHtml(title)}</strong><small>${escapeHtml(detail)}</small></span></button>`;
}
async function loadTeamPage() {
  const data = await api('team');
  const members = data.members || [];
  const invitations = data.invitations || [];
  const canInvite = hasPermission('team.invite');
  const canManage = hasPermission('team.manage');
  const rows = [...members.map(member => ({ ...member, itemType: 'member' })), ...invitations.filter(invite => invite.status === 'pending').map(invite => ({ ...invite, itemType: 'invite' }))];
  const actions = canInvite ? '<button class="btn btn-primary" data-action="invite-team">＋ Inviter un cofondateur</button>' : '';
  return `${pageHeading('GOUVERNANCE & ORGANISATION','Équipe fondatrice','Un compte personnel par cofondateur, avec connexion Firebase par e-mail et autorisations individuelles.',actions)}
    <div class="stat-grid">${statCard('Membres enregistrés',String(members.length),'Comptes personnels','♙','tone-gold')}${statCard('Fondateurs / cofondateurs',String(members.filter(m=>['owner','founder','cofounder'].includes(m.role)).length),'Équipe de gouvernance','♛','tone-blue')}${statCard('Accès actifs',String(members.filter(m=>m.status==='active').length),'Autorisations en vigueur','✓','tone-green')}${statCard('Invitations en attente',String(invitations.filter(i=>i.status==='pending').length),'À réclamer après vérification e-mail','✉','tone-purple')}</div>
    <div class="info-banner"><span>ⓘ</span><div><strong>Connexion unique pour toute l’équipe</strong>Les comptes Firebase et les anciens identifiants cofondateurs utilisent le même écran de connexion. Les anciens accès actifs sont reconnus automatiquement ; les comptes suspendus restent bloqués. Aucune donnée ni aucun compte n’est supprimé.</div></div>
    <section class="panel"><div class="panel-head"><div><h3>Profils de l’équipe MSDN</h3><p>${rows.length} profil(s) et invitation(s) en attente</p></div><span class="status-pill status-active">Permissions serveur</span></div><div class="toolbar" style="padding:13px 16px 0"><div class="search-box"><span>⌕</span><input id="team-search" placeholder="Rechercher un nom, e-mail ou rôle…"></div><div class="toolbar-spacer"></div><span class="permission-readonly">Les actions dépendent de ton rôle</span></div><div class="team-card-grid">${rows.length?rows.map(item=>teamCard(item,canManage)).join(''):'<div class="empty-team">Aucun membre enregistré. Utilise « Inviter un cofondateur » pour envoyer la première invitation.</div>'}</div></section>`;
}
function teamCard(item, canManage) {
  const isInvite = item.itemType === 'invite';
  const label = item.displayName || item.email || 'Membre';
  const role = roleNames[item.role] || item.title || item.role || '—';
  const status = isInvite ? 'pending' : item.status;
  const uid = item.uid || '';
  const avatar = item.photoUrl && safeHref(item.photoUrl) !== '#' ? `<img src="${safeHref(item.photoUrl)}" alt="Photo de ${escapeHtml(label)}" loading="lazy">` : escapeHtml(initials(label));
  const actions = isInvite
    ? `<div class="team-card-actions invite-card-actions"><span class="permission-readonly">Compte en attente de rattachement</span>${hasPermission('team.invite')?`<button class="small-btn" data-invite-action="resend" data-key="${escapeHtml(item.key||'')}">Renvoyer l’e-mail</button>`:''}${canManage?`<button class="small-btn" data-invite-action="cancel" data-key="${escapeHtml(item.key||'')}">Annuler la demande</button>`:''}${currentAccess?.role==='owner'?`<button class="small-btn danger-outline" data-invite-action="delete" data-key="${escapeHtml(item.key||'')}">Supprimer</button><button class="small-btn" data-invite-action="attach" data-key="${escapeHtml(item.key||'')}">Associer compte Firebase existant</button>`:''}</div>`
    : !uid || uid === 'Invitation en attente' ? '<span class="permission-readonly">En attente de connexion vérifiée</span>'
    : item.role === 'owner' ? '<span class="permission-readonly">Propriétaire protégé</span>'
    : canManage ? `<div class="team-card-actions"><button class="small-btn" data-team-action="edit" data-uid="${escapeHtml(uid)}">Profil</button><button class="small-btn" data-team-action="permissions" data-uid="${escapeHtml(uid)}">Permissions</button><button class="small-btn" data-team-action="${status==='active'?'suspend':'activate'}" data-uid="${escapeHtml(uid)}">${status==='active'?'Suspendre':'Activer'}</button><button class="small-btn danger-outline" data-team-action="purge" data-uid="${escapeHtml(uid)}">Supprimer</button></div>`
    : '<span class="permission-readonly">Lecture seule</span>';
  return `<article class="team-member-card" data-team-search="${escapeHtml(`${label} ${item.email||''} ${role} ${item.department||''}`.toLowerCase())}"><div class="team-member-head"><div class="team-avatar">${avatar}</div><div class="team-card-copy"><strong>${escapeHtml(label)}</strong><small>${escapeHtml(item.email || 'E-mail à vérifier')}</small></div>${statusPill(status)}</div><div class="team-card-role"><span class="role-chip">${escapeHtml(role)}</span><span>${escapeHtml(item.department || 'Général')}</span></div>${item.bio?`<p class="team-bio">${escapeHtml(item.bio)}</p>`:''}<div class="team-card-id">UID : ${escapeHtml(uid ? `${uid.slice(0,12)}…` : 'Invitation en attente')}</div>${actions}</article>`;
}

function teamRow(item, canManage) {
  const isInvite = item.itemType === 'invite';
  const label = item.displayName || item.email || 'Membre';
  const role = roleNames[item.role] || item.title || item.role || '—';
  const status = isInvite ? 'pending' : item.status;
  const uid = item.uid || '';
  const actions = isInvite ? '<span class="permission-readonly">En attente de connexion</span>' : item.role === 'owner' ? '<span class="permission-readonly">Propriétaire</span>' : canManage ? `<div class="table-actions"><button class="small-btn" data-team-action="edit" data-uid="${escapeHtml(uid)}">Modifier</button><button class="small-btn" data-team-action="permissions" data-uid="${escapeHtml(uid)}">Droits</button><button class="small-btn" data-team-action="${status==='active'?'suspend':'activate'}" data-uid="${escapeHtml(uid)}">${status==='active'?'Suspendre':'Activer'}</button><button class="small-btn" data-team-action="purge" data-uid="${escapeHtml(uid)}">Supprimer</button></div>` : '<span class="permission-readonly">Lecture</span>';
  return `<tr data-team-search="${escapeHtml(`${label} ${item.email||''} ${role} ${item.department||''}`.toLowerCase())}"><td><div class="member-card"><span class="member-avatar">${escapeHtml(initials(label))}</span><span class="member-meta"><strong>${escapeHtml(label)}</strong><small>${escapeHtml(item.email || 'E-mail non renseigné')}</small></span></div></td><td><span class="role-chip">${escapeHtml(role)}</span></td><td>${escapeHtml(item.department || '—')}</td><td>${statusPill(status)}</td><td><small>${escapeHtml(uid ? `${uid.slice(0,8)}…` : 'Invitation')}</small></td><td>${actions}</td></tr>`;
}
function fieldHtml(field, values = {}) {
  const [name, label, type, required = false, options = []] = field;
  const value = values[name] ?? '';
  if (name === 'image' && !label) return '';
  if (type === 'textarea') return `<div class="field ${name==='description'||name==='body'?'full':''}"><label for="f-${name}">${escapeHtml(label)}</label><textarea id="f-${name}" name="${name}" ${required?'required':''}>${escapeHtml(value)}</textarea></div>`;
  if (type === 'select') return `<div class="field"><label for="f-${name}">${escapeHtml(label)}</label><select id="f-${name}" name="${name}" ${required?'required':''}>${options.map(option=>`<option value="${escapeHtml(option)}" ${String(value||'komipay')===option?'selected':''}>${escapeHtml(name==='paymentProvider'?(option==='chariow'?'Chariow':'MS Digital Network · KomiPay'):option)}</option>`).join('')}</select></div>`;
  return `<div class="field"><label for="f-${name}">${escapeHtml(label)}</label><input id="f-${name}" name="${name}" type="${type}" value="${escapeHtml(value)}" ${required?'required':''}></div>`;
}
async function loadModulePage(collection) {
  const config = modules[collection];
  const data = await api('workspace', { query: `?collection=${collection}` });
  cachedWorkspace[collection] = data.records || [];
  const records = data.records || [];
  const create = hasPermission(config.permission) ? `<button class="btn btn-primary" data-action="create-record" data-collection="${collection}">＋ Ajouter</button>` : '';
  const rows = records.length ? records.map(record => moduleRow(collection, record)).join('') : `<tr><td colspan="5">Aucune fiche enregistrée. Utilise « Ajouter » pour commencer.</td></tr>`;
  return `${pageHeading(config.eyebrow,config.title,config.desc,create)}<section class="panel"><div class="panel-head"><div><h3>Registre ${escapeHtml(config.title.toLowerCase())}</h3><p>${records.length} fiche(s) enregistrée(s)</p></div><span class="status-pill status-active">Synchronisé avec Firebase</span></div><div class="toolbar" style="padding:13px 16px 0"><div class="search-box"><span>⌕</span><input id="record-search" placeholder="Rechercher dans cette rubrique…"></div><div class="toolbar-spacer"></div><button class="small-btn" data-action="refresh-route">Actualiser</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>INTITULÉ</th><th>RESPONSABLE / DÉTAIL</th><th>STATUT</th><th>MISE À JOUR</th><th>ACTION</th></tr></thead><tbody id="record-table-body">${rows}</tbody></table></div></section>`;
}
function moduleRow(collection, record) {
  const title = record.title || record.name || 'Sans titre';
  const detail = record.sellerName || record.author || record.ownerName || record.assigneeName || record.responsibleName || record.headName || record.audience || record.category || record.description || '—';
  const status = record.status || (record.active === false ? 'archived' : 'published');
  const canManage = hasPermission(modules[collection].permission);
  const media = record.image || record.thumbnail || '';
  const thumb = media ? `<a class="msdn-record-thumb" href="${safeHref(media)}" target="_blank" rel="noopener noreferrer"><img src="${safeHref(media)}" alt="Aperçu ${escapeHtml(title)}" loading="lazy"></a>` : `<span class="msdn-record-thumb empty">${collection === 'videos' ? '🎬' : collection === 'ebooks' ? '📚' : '▧'}</span>`;
  const origin = record.origin === 'membre' ? 'Publié par un membre' : 'Publié par le fondateur';
  const resource = record.videoUrl || record.url || record.fileUrl || record.chariowUrl || '';
  const resourceLink = resource ? `<a class="small-btn" href="${safeHref(resource)}" target="_blank" rel="noopener noreferrer">${collection==='videos'||collection==='trainings'?'Voir le média':'Ouvrir la ressource'}</a>` : '';
  const mediaHint = record.image || record.thumbnail ? `<small class="msdn-media-hint">Aperçu image disponible</small>` : '';
  const resourceCell = `${escapeHtml(detail)}${mediaHint}<div class="msdn-resource-actions">${resourceLink}</div>`;
  let actions = '—';
  if (canManage) {
    const disabled = ['archived', 'removed', 'draft'].includes(String(status).toLowerCase());
    actions = `<div class="table-actions"><button class="small-btn" data-record-action="edit" data-collection="${collection}" data-id="${escapeHtml(record.id)}">Modifier</button>${disabled ? `<button class="small-btn" data-record-action="restore" data-collection="${collection}" data-id="${escapeHtml(record.id)}">Publier</button>` : `<button class="small-btn" data-record-action="archive" data-collection="${collection}" data-id="${escapeHtml(record.id)}">Archiver</button>`}<button class="small-btn danger-outline" data-record-action="delete" data-collection="${collection}" data-id="${escapeHtml(record.id)}">Retirer</button></div>`;
  }
  return `<tr data-record-search="${escapeHtml(`${title} ${detail} ${status} ${origin}`.toLowerCase())}"><td><div class="msdn-record-cell">${thumb}<span><strong>${escapeHtml(title)}</strong><small>${escapeHtml(record.id || '')} · ${escapeHtml(origin)}</small></span></div></td><td>${resourceCell}</td><td>${statusPill(status)}</td><td>${dateText(record.updatedAt || record.createdAt)}</td><td>${actions}</td></tr>`;
}

async function loadMembersPage() {
  return `${pageHeading('COMMUNAUTÉ MSDN','Recherche des membres','Recherche un compte individuel avec son UID Firebase exact. Le Fondateur principal peut aussi supprimer définitivement le compte et ses données.')}
    <div class="info-banner"><span>◎</span><div><strong>Recherche protégée par UID</strong>Cette rubrique ne parcourt pas et n’exporte pas la base des membres. Elle consulte uniquement le profil correspondant à l’UID fourni, dans les deux chemins connus.</div></div>
    <section class="panel"><div class="panel-head"><div><h3>Identifier un compte MSDN</h3><p>Recherche exacte, sans code de parrainage à six chiffres.</p></div></div><div class="panel-body"><form id="member-lookup-form" class="toolbar"><div class="search-box" style="flex:1;min-width:240px"><span>⌕</span><input name="uid" id="member-uid" placeholder="Coller l’UID Firebase du membre" required minlength="8"></div><button class="btn btn-primary" type="submit">Rechercher le compte</button></form><div id="member-result">${memberLookupResult?memberResultHtml(memberLookupResult):emptyState('◎','Aucune recherche','Saisis un UID Firebase exact pour afficher le profil correspondant.')}</div></div></section>`;
}
function memberResultHtml(member) {
  if (!member) return emptyState('◎','Aucun compte trouvé','Vérifie l’UID Firebase et réessaie.');
  const deleteButton = currentAccess?.role === 'owner' && member.uid !== currentUser?.uid
    ? `<button class="btn danger-outline" data-member-delete="${escapeHtml(member.uid)}">Supprimer Auth + toutes les données</button>`
    : '';
  return `<div class="profile-row"><div class="profile-large">${escapeHtml(initials(member.name || member.email || member.uid))}</div><div style="flex:1;min-width:0"><h3>${escapeHtml(member.name || 'Nom non renseigné')}</h3><p>${escapeHtml(member.email || 'E-mail non renseigné')} · UID : ${escapeHtml(member.uid)}</p></div>${statusPill(member.banned?'Suspendu':member.planStatus || 'Sans statut Pass')}</div><div class="stat-grid" style="margin-top:14px">${statCard('Offre',member.planId || 'Aucune','Plan enregistré','◇','tone-gold')}${statCard('État abonnement',member.planStatus || 'Aucun','Statut Firebase','💎','tone-blue')}${statCard('Compte créé',dateText(member.createdAt),'Date disponible dans le profil','◷','tone-purple')}${statCard('Source',member.sourcePath,'Chemin trouvé','⌁','tone-green')}</div>${deleteButton ? `<div class="notice notice-error" style="margin-top:14px"><strong>Zone dangereuse</strong><p>Cette action supprime définitivement le compte Firebase Authentication et les données Realtime associées.</p>${deleteButton}</div>` : ''}`;
}
function memberAccountSyncHtml(member) {
  if (!member) return emptyState('♻','Aucun compte vérifié','Saisis un UID pour comparer Firebase Authentication et Realtime Database.');
  const authState = member.authExists ? 'Compte Auth présent' : 'Compte Auth absent';
  const profileState = member.profileExists ? 'Profil Realtime présent' : 'Profil Realtime absent';
  const p = member.profile || {};
  const orphan = member.orphanedProfile === true;
  return `<div class="profile-row"><div class="profile-large">${escapeHtml(initials(p.name || member.auth?.email || member.uid))}</div><div style="flex:1;min-width:0"><h3>${escapeHtml(p.name || member.auth?.displayName || 'Profil sans nom')}</h3><p>${escapeHtml(p.email || member.auth?.email || 'E-mail non renseigné')} · UID : ${escapeHtml(member.uid)}</p><small>${escapeHtml(authState)} · ${escapeHtml(profileState)}</small></div>${statusPill(orphan ? 'Profil orphelin' : member.authExists ? (member.auth?.emailVerified ? 'E-mail vérifié' : 'E-mail non vérifié') : 'À nettoyer')}</div>
  <div class="stat-grid" style="margin-top:14px">${statCard('Firebase Auth',member.authExists?'Présent':'Absent','Identité du compte','⛨',member.authExists?'tone-green':'tone-bad')}${statCard('Realtime Database',member.profileExists?'Présent':'Absent',p.sourcePath || 'Profil utilisateur','◎',member.profileExists?'tone-blue':'tone-bad')}${statCard('Offre',p.planId || 'Aucune','Donnée de profil','◇','tone-gold')}${statCard('État du compte',p.banned?'Suspendu':p.planStatus || 'Sans statut','Profil MSDN','◷','tone-purple')}</div>
  ${member.authExists && member.profileExists ? `<section class="panel" style="margin-top:14px"><div class="panel-head"><div><h3>Synchroniser le profil</h3><p>Le nom est mis à jour dans Auth et Realtime. Les soldes, droits, Pass et historiques ne sont pas touchés.</p></div></div><div class="panel-body"><form id="account-sync-profile-form" class="form-grid" data-uid="${escapeHtml(member.uid)}"><div class="field"><label>Nom complet</label><input name="name" required minlength="2" maxlength="100" value="${escapeHtml(p.name || member.auth?.displayName || '')}"></div><div class="field"><label>Téléphone</label><input name="phone" maxlength="32" value="${escapeHtml(p.phone || '')}"></div><div class="field"><label>Pays</label><input name="country" maxlength="80" value="${escapeHtml(p.country || '')}"></div><div class="field"><label>Profession</label><input name="profession" maxlength="100" value="${escapeHtml(p.profession || '')}"></div><div class="field full"><label>Biographie</label><textarea name="bio" maxlength="500" rows="3">${escapeHtml(p.bio || '')}</textarea></div><div class="field full"><label>URL de la photo (HTTPS)</label><input name="avatarUrl" type="url" maxlength="1000" value="${escapeHtml(p.avatarUrl || '')}" placeholder="https://…"></div><div class="field full"><button class="btn btn-primary" type="submit">Synchroniser Auth + Realtime</button></div></form></div></section>` : ''}
  ${orphan ? `<div class="notice notice-error" style="margin-top:14px"><strong>Profil orphelin détecté</strong><p>L’utilisateur n’existe plus dans Firebase Authentication, mais des données liées à son UID existent encore dans Realtime Database.</p><button type="button" class="btn danger-outline" data-account-orphan-cleanup="${escapeHtml(member.uid)}">Nettoyer toutes ses données Realtime</button></div>` : ''}
  ${member.authExists ? `<p class="field-hint" style="margin-top:12px">Auth : ${escapeHtml(member.auth?.email || '—')} · vérifié : ${member.auth?.emailVerified ? 'oui' : 'non'} · dernière connexion : ${member.auth?.lastSignInAt ? dateTimeText(member.auth.lastSignInAt) : 'inconnue'}.</p>` : ''}`;
}
async function loadAccountSyncPage() {
  return `${pageHeading('ADMINISTRATION DES COMPTES','Comptes & synchronisation','Compare Firebase Authentication et Realtime Database, corrige les profils et nettoie les données d’un compte supprimé dans Auth.')}
    <div class="info-banner"><span>♻</span><div><strong>Contrôle Auth + Realtime</strong>Les profils sont comparés dans Firebase Authentication et Realtime Database. Le Worker Fondateur vérifie aussi les comptes orphelins chaque heure ; le nettoyage ne s’exécute que si Firebase Auth confirme l’absence de l’UID. Les soldes et historiques sont conservés lors d’une simple synchronisation de profil.</div></div>
    <section class="panel"><div class="panel-head"><div><h3>Vérifier un compte Firebase</h3><p>Colle l’UID complet du compte membre.</p></div></div><div class="panel-body"><form id="account-sync-lookup-form" class="toolbar"><div class="search-box" style="flex:1;min-width:240px"><span>⌕</span><input name="uid" id="account-sync-uid" required minlength="8" maxlength="128" placeholder="UID Firebase Authentication"></div><button class="btn btn-primary" type="submit">Vérifier Auth + Realtime</button></form><div id="account-sync-result" style="margin-top:14px">${memberAccountSyncResult ? memberAccountSyncHtml(memberAccountSyncResult) : emptyState('♻','Aucune vérification','La comparaison des deux bases apparaîtra ici.')}</div></div></section>
    <section class="panel" style="margin-top:16px"><div class="panel-head"><div><h3>Détecter les profils orphelins</h3><p>Compare les UID de Realtime Database avec la liste complète Firebase Authentication.</p></div><button type="button" class="btn btn-secondary" id="account-sync-scan-orphans">Analyser maintenant</button></div><div class="panel-body"><div id="account-sync-orphans">${memberAccountOrphans.length ? memberAccountOrphans.map(row=>`<div class="rowitem"><div><strong>${escapeHtml(row.name || 'Profil sans nom')}</strong><small>${escapeHtml(row.email || 'Sans e-mail')} · UID ${escapeHtml(row.uid)}</small></div><button class="small-btn danger-outline" data-account-orphan-cleanup="${escapeHtml(row.uid)}">Nettoyer</button></div>`).join('') : emptyState('◎','Aucune analyse lancée','Une analyse liste les profils RTDB dont l’identité n’existe plus dans Auth.')}</div></div></section>`;
}
async function lookupAccountSync(form) {
  const uid = String(new FormData(form).get('uid') || '').trim();
  const result = $('#account-sync-result');
  if (!result) return;
  result.innerHTML = '<div class="notice notice-info">Vérification des deux services Firebase…</div>';
  try {
    const data = await api('member-account-sync', { query: `?uid=${encodeURIComponent(uid)}` });
    memberAccountSyncResult = data.member;
    result.innerHTML = memberAccountSyncHtml(data.member);
  } catch (error) {
    memberAccountSyncResult = null;
    result.innerHTML = emptyState('◎','Vérification impossible',error.message || 'Réessaie avec un UID valide.');
  }
}
async function scanAccountOrphans(button) {
  const result = $('#account-sync-orphans');
  if (!result) return;
  if (button) { button.disabled = true; button.textContent = 'Analyse en cours…'; }
  result.innerHTML = '<div class="notice notice-info">Comparaison des comptes Auth et des profils Realtime…</div>';
  try {
    const data = await api('member-account-sync', { query: '?action=scan-orphans' });
    memberAccountOrphans = Array.isArray(data.orphans) ? data.orphans : [];
    result.innerHTML = memberAccountOrphans.length
      ? memberAccountOrphans.map(row => `<div class="rowitem"><div><strong>${escapeHtml(row.name || 'Profil sans nom')}</strong><small>${escapeHtml(row.email || 'Sans e-mail')} · UID ${escapeHtml(row.uid)}</small></div><button type="button" class="small-btn danger-outline" data-account-orphan-cleanup="${escapeHtml(row.uid)}">Nettoyer</button></div>`).join('')
      : emptyState('✓', 'Aucun profil orphelin', 'Tous les profils trouvés dans les collections utilisateurs correspondent à un compte Auth.');
    if (data.count >= 50) result.insertAdjacentHTML('beforeend', '<p class="field-hint">La liste est limitée à 50 éléments par analyse. Le contrôle automatique poursuit le nettoyage par lots chaque heure.</p>');
  } catch (error) {
    result.innerHTML = `<div class="notice notice-error">${escapeHtml(error.message || 'Analyse impossible.')}</div>`;
  } finally {
    if (button) { button.disabled = false; button.textContent = 'Analyser maintenant'; }
  }
}

async function loadFinancePage() {
  setTimeout(hydrateEcosystemTiles, 0);
  const data = await api('finance');
  const entries = data.entries || [];
  const expenses = entries.filter(item=>item.type==='expense');
  return `${pageHeading('GESTION FINANCIÈRE','Finances & journal','Registre de suivi interne. Les opérations de portefeuille MSDN et KomiPay restent séparées.',hasPermission('finance.create_entry')?'<button class="btn btn-primary" data-action="finance-entry">＋ Nouvelle écriture</button>':'')}
    <div class="info-banner"><span>ⓘ</span><div><strong>Protection des fonds</strong>Cette interface ne crédite ni ne débite aucun portefeuille membre et ne confirme aucun paiement. Les revenus réels et commissions MSDN devront être synchronisés depuis les fonctions financières existantes, avec rapprochement et validation.</div></div>
    <div class="stat-grid">${statCard('Écritures internes',String(entries.length),'Journal Founder Center','💎','tone-blue')}${statCard('Dépenses à examiner',String(expenses.filter(e=>e.status==='pending_review').length),'Aucune validation automatique','◷','tone-gold')}${statCard('Revenus MSDN', '—', 'Chargement…', '↗', 'tone-green')}${statCard('Commissions', '—', 'Journal non connecté', '◇', 'tone-purple')}</div>
    <section class="panel"><div class="panel-head"><div><h3>Journal interne</h3><p>${entries.length} entrée(s) enregistrée(s)</p></div><span class="status-pill status-pending_review">Traçabilité</span></div><div class="table-wrap"><table class="data-table"><thead><tr><th>LIBELLÉ</th><th>TYPE</th><th>MONTANT</th><th>STATUT</th><th>DATE</th></tr></thead><tbody>${entries.length?entries.map(e=>`<tr><td><strong>${escapeHtml(e.title)}</strong><br><small>${escapeHtml(e.note||'')}</small></td><td>${escapeHtml(e.type)}</td><td>${Number(e.amount).toLocaleString('fr-FR')} FCFA</td><td>${statusPill(e.status)}</td><td>${dateTimeText(e.createdAt)}</td></tr>`).join(''):'<tr><td colspan="5">Aucune écriture interne pour le moment.</td></tr>'}</tbody></table></div></section>`;
}
async function loadReportsPage() {
  const collections = ['departments','projects','tasks','apps','announcements','meetings','documents'];
  const pairs = await Promise.all(collections.filter(c=>hasPermission(`${c}.read`)).map(async c=>[c, await safeApi('workspace',{query:`?collection=${c}`},{records:[]})]));
  const counts = Object.fromEntries(pairs.map(([k,v])=>[k,(v.records||[]).length]));
  return `${pageHeading('ANALYSE & PERFORMANCE','Rapports internes','Synthèse des fiches de travail enregistrées dans Founder Center.')}<div class="stat-grid">${statCard('Départements',String(counts.departments??'—'),'Registre organisationnel','🛍️','tone-gold')}${statCard('Projets',String(counts.projects??'—'),'Portefeuille interne','◇','tone-blue')}${statCard('Tâches',String(counts.tasks??'—'),'Suivi des missions','☷','tone-green')}${statCard('Applications',String(counts.apps??'—'),'Catalogue interne','▣','tone-purple')}</div><section class="panel"><div class="panel-head"><div><h3>Couverture des modules</h3><p>Nombre de fiches enregistrées — pas des statistiques commerciales.</p></div></div><div class="panel-body">${collections.map(c=>`<div style="display:flex;align-items:center;gap:15px;margin:13px 0"><strong style="width:120px;font-size:10px;color:#0B1F44">${escapeHtml(modules[c]?.title||c)}</strong><div class="metric-bar" style="flex:1"><span style="width:${Math.min(100,(counts[c]||0)*10)}%"></span></div><small style="width:28px;text-align:right;color:#B9D4F8">${counts[c]??'—'}</small></div>`).join('')}</div></section><div class="notice notice-info">Les indicateurs de membres, d’abonnements, de revenus et de commissions seront ajoutés après validation du schéma de données MSDN et mise en place d’une synchronisation sécurisée.</div>`;
}
async function loadSecurityPage() {
  return `${pageHeading('PROTECTION','Sécurité & accès','Contrôles de sécurité et principes d’administration de Founder Center.')}<div class="stat-grid">${statCard('Authentification','Firebase Auth','Session utilisateur vérifiée','⛨','tone-green')}${statCard('Autorisation','Côté serveur','Règles vérifiées sur chaque requête','▣','tone-blue')}${statCard('Journal d’audit','Activé','Événements administratifs enregistrés','⌁','tone-gold')}${statCard('Portefeuille MSDN','Non modifiable','Aucun débit/crédit depuis ce centre','💎','tone-purple')}</div><section class="panel"><div class="panel-head"><div><h3>Principes de sécurité appliqués</h3><p>La sécurité ne dépend pas du masquage des boutons dans l’interface.</p></div></div><div class="panel-body"><div class="activity-list">${[['Identité Firebase','Chaque requête API vérifie le jeton Firebase Auth.'],['Permissions individuelles','Les droits sont lus dans founderCenter/access/{uid} et contrôlés côté serveur.'],['Compte propriétaire','Seul le compte du Fondateur principal peut recevoir le rôle propriétaire.'],['Invitations','Une invitation est réclamée avec la même adresse e-mail vérifiée.'],['Données séparées','Les données Founder Center sont isolées sous founderCenter/.'],['Finances','Aucun portefeuille de membre n’est modifié par cette application.'],['Secrets','Le compte de service Firebase doit rester dans les variables secrètes Cloudflare.']].map(([a,b])=>`<div class="activity-item"><span class="activity-dot"></span><div><strong>${escapeHtml(a)}</strong><small>${escapeHtml(b)}</small></div></div>`).join('')}</div></div></section>`;
}
async function loadMsdnSettingsPanel() {
  if (!hasPermission('msdn.settings.read')) return '';
  const { data } = await api('msdn-operations', { query: '?section=settings' });
  const v = x => escapeHtml(x || '');
  const dis = hasPermission('msdn.settings.manage') ? '' : 'disabled';
  const settings = data.settings || {};
  return `<section class="panel"><div class="panel-head"><div><h3>Paramètres de l’application MSDN</h3><p>Valeurs lues par l’application membre et par les paiements.</p></div></div><div class="panel-body"><button type="button" class="small-btn" id="languageSettings" style="margin-bottom:12px">🌐 Langue de l’application</button><form id="msdn-settings-form" class="modal-form"><div class="form-grid">
    <div class="field"><label>WhatsApp commandes (indicatif inclus)</label><input name="orderWhatsapp" value="${v(settings.orderWhatsapp)}" maxlength="20" ${dis}></div>
    <div class="field"><label>Téléphone de support (indicatif inclus)</label><input name="supportNumber" value="${v(settings.supportNumber)}" maxlength="20" ${dis}></div>
    <div class="field"><label>E-mail de support</label><input name="supportEmail" type="email" value="${v(settings.supportEmail)}" maxlength="120" ${dis}></div>
    <div class="field"><label>Lien boutique Chariow (HTTPS)</label><input name="chariowStoreUrl" type="url" value="${v(settings.chariowStoreUrl)}" maxlength="500" ${dis}></div>
    <div class="field"><label>Lien portail Chariow (HTTPS)</label><input name="chariowPortalUrl" type="url" value="${v(settings.chariowPortalUrl || 'https://portal.chariow.com/')}" maxlength="500" ${dis}></div>
    <div class="field"><label>RCCM (à compléter)</label><input name="legalRccm" value="${v(settings.legalRccm)}" maxlength="80" ${dis}></div>
    <div class="field"><label>Numéro « 9 » (à compléter)</label><input name="legalNumero9" value="${v(settings.legalNumero9)}" maxlength="80" ${dis}></div>
    <div class="field full"><label>Adresse</label><input name="legalAddress" value="${v(settings.legalAddress || "Quartier Gonio Franco, Zinder, Niger")}" maxlength="300" ${dis}></div>
    <div class="field full"><label>Message d’accueil</label><textarea name="welcomeMessage" maxlength="500" ${dis}>${v(settings.welcomeMessage)}</textarea></div>
  </div>${dis ? '<p class="muted">Lecture seule.</p>' : '<button class="btn btn-primary" type="submit">Enregistrer les paramètres</button>'}</form></div></section>`;
}
async function handleMsdnSettingsSubmit(event) {
  event.preventDefault();
  const f = new FormData(event.target);
  const body = { action: 'settings-save' };
  for (const [k, val] of f.entries()) body[k] = String(val).trim();
  try {
    const result = await api('msdn-operations', { method: 'POST', body });
    showToast(result.message || 'Paramètres enregistrés.', 'success');
    await renderPage();
  } catch (error) { showToast(error.message, 'error'); }
}
document.addEventListener('submit', event => { if (event.target && event.target.id === 'msdn-settings-form') handleMsdnSettingsSubmit(event); });
const STATUS_HOUR_CHOICES = [[1,'1 heure'],[6,'6 heures'],[12,'12 heures'],[24,'24 heures'],[48,'48 heures'],[168,'7 jours']];
function statusRetentionField(name, label, hours) {
  const preset = STATUS_HOUR_CHOICES.some(([h]) => h === hours);
  return `<div class="field"><label for="${name}-choice">${label}</label><select id="${name}-choice" name="${name}Choice" data-retention-choice="${name}">${STATUS_HOUR_CHOICES.map(([h, text]) => `<option value="${h}" ${h === hours ? 'selected' : ''}>${text}</option>`).join('')}<option value="custom" ${preset ? '' : 'selected'}>Durée personnalisée</option></select><input type="number" name="${name}Custom" id="${name}-custom" min="1" max="720" step="1" inputmode="numeric" value="${hours}" aria-label="${label} : nombre d’heures" placeholder="Nombre d’heures (1 à 720)" style="margin-top:8px" ${preset ? 'hidden' : ''}></div>`;
}
async function loadStatusRetentionPanel() {
  if (currentAccess?.role !== 'owner') return '';
  let current = { statusHours: 24, proHours: 24 };
  try {
    const r = await api('msdn-operations', { method: 'POST', body: { action: 'status-retention-get' } });
    if (r && r.ok) current = { statusHours: Number(r.statusHours) || 24, proHours: Number(r.proHours) || 24 };
  } catch (error) { /* Les valeurs par défaut restent affichées. */ }
  return `<section class="panel"><div class="panel-head"><div><h3>Durée des statuts</h3><p>Après ce délai, le statut et sa photo ou sa vidéo sont effacés automatiquement.</p></div></div><div class="panel-body"><form id="status-retention-form" class="modal-form"><div class="form-grid">${statusRetentionField('statusHours', 'Statuts des membres', current.statusHours)}${statusRetentionField('proHours', 'Statut Pro', current.proHours)}</div><p class="form-message" id="status-retention-msg" role="status"></p><button class="btn btn-primary" type="submit">Enregistrer la durée</button></form></div></section>`;
}
document.addEventListener('change', event => {
  const select = event.target;
  if (!select || !select.dataset || !select.dataset.retentionChoice) return;
  const input = document.getElementById(select.dataset.retentionChoice + '-custom');
  if (input) input.hidden = select.value !== 'custom';
});
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!form || form.id !== 'status-retention-form') return;
  event.preventDefault();
  const f = new FormData(form), msg = document.getElementById('status-retention-msg'), btn = form.querySelector('button[type="submit"]');
  const hours = name => f.get(name + 'Choice') === 'custom' ? Number(f.get(name + 'Custom')) : Number(f.get(name + 'Choice'));
  if (btn) btn.disabled = true;
  try {
    const r = await api('msdn-operations', { method: 'POST', body: { action: 'status-retention-save', statusHours: hours('statusHours'), proHours: hours('proHours') } });
    if (!r || !r.ok) throw new Error(r?.message || 'Enregistrement impossible.');
    if (msg) msg.textContent = r.message || 'Durée enregistrée.';
    showToast(r.message || 'Durée enregistrée.', 'success');
  } catch (error) {
    if (msg) msg.textContent = error.message;
    showToast(error.message, 'error');
  } finally { if (btn) btn.disabled = false; }
});
async function loadSettingsPage() {
  const msdnPanel = (await loadMsdnSettingsPanel()) + (await loadStatusRetentionPanel());
  return `${pageHeading('CONFIGURATION','Paramètres','Préférences d’affichage et informations de déploiement de Founder Center.')}${msdnPanel}<div class="dashboard-grid"><section class="panel"><div class="panel-head"><div><h3>Préférences</h3><p>Réglages enregistrés sur cet appareil.</p></div></div><div class="panel-body"><div class="field"><label>Thème de l’interface</label><select id="settings-theme"><option value="light">Clair</option><option value="dark">Sombre</option><option value="system">Automatique</option></select></div><div style="margin-top:17px"><button class="btn btn-primary" data-action="save-settings">Enregistrer les préférences</button></div></div></section><section class="panel"><div class="panel-head"><div><h3>Configuration technique</h3><p>Informations nécessaires au déploiement.</p></div></div><div class="panel-body"><div class="activity-list">${[['Authentification','Firebase Authentication'],['Base de données','Firebase Realtime Database'],['Backend sécurisé','Cloudflare Functions'],['Identité propriétaire','Compte Fondateur principal'],['Journal privé','founderCenter/audit']].map(([a,b])=>`<div class="activity-item"><span class="activity-dot"></span><div><strong>${escapeHtml(a)}</strong><small>${escapeHtml(b)}</small></div></div>`).join('')}</div></div></section></div><div class="notice notice-warning">Les clés de compte de service et mots de passe ne doivent jamais être ajoutés à cette page ni à un fichier public.</div>`;
}
async function loadProfilePage() {
  const access = currentAccess || {};
  return `${pageHeading('MON COMPTE','Profil & session','Informations de ton accès personnel au Founder Center.')}<section class="panel"><div class="panel-body"><div class="profile-row"><div class="profile-large">${access.photoUrl&&safeHref(access.photoUrl)!=='#'?`<img src="${safeHref(access.photoUrl)}" alt="">`:escapeHtml(initials(access.displayName||currentUser?.email))}</div><div style="flex:1"><h3>${escapeHtml(access.displayName||'Utilisateur')}</h3><p>${escapeHtml(currentUser?.email||'')} · ${escapeHtml(roleNames[access.role]||access.title||'Membre')}</p></div>${statusPill(access.status)}</div><div class="form-grid" style="margin-top:18px"><div><span class="field-label">UID Firebase</span><p style="font-size:10px;word-break:break-all">${escapeHtml(currentUser?.uid||'')}</p></div><div><span class="field-label">Fonction</span><p style="font-size:10px">${escapeHtml(access.title||roleNames[access.role]||'—')}</p></div><div><span class="field-label">Département</span><p style="font-size:10px">${escapeHtml(access.department||'—')}</p></div><div><span class="field-label">Adresse e-mail</span><p style="font-size:10px">${escapeHtml(currentUser?.email||'—')}</p></div></div><div style="margin-top:18px"><button class="btn btn-danger" id="profile-logout">Se déconnecter</button></div></div></section>`;
}

function loadInboxPage() {
  startSupportInboxPolling();
  setTimeout(() => {
    if (hasPermission('msdn.notifications.read')) hydrateMyNotifications();
    if (hasPermission('msdn.support.read')) hydrateSupportInbox();
    if (hasPermission('msdn.withdrawals.read')) hydrateReceipts();
    hydratePendingBadge();
  }, 0);
  const sections = [myNotificationsPanel(), supportInboxPanel(), receiptsFounderPanel()].filter(Boolean).join('');
  return `${pageHeading('ESPACE PERSONNEL','Messagerie & notifications','Un seul endroit pour lire les alertes, répondre aux membres et envoyer les reçus depuis l’application.')}<div class="inbox-intro">Les compteurs bleus indiquent les éléments à traiter. Ils disparaissent lorsque tu marques les notifications ou messages comme lus.</div>${sections || '<div class="notice notice-info">Aucune permission de messagerie ou de notification n’est attribuée à ce compte. Demande au fondateur principal de t’ajouter les accès nécessaires.</div>'}`;
}

const msdnServiceRoutes = {
  'msdn-overview': ['overview','Pilotage MSDN','Vue synthétique de l’application utilisateur et de ses opérations.'],
  'members-msdn': ['members','Annuaire membres MSDN','Comptes membres de l’application et statuts des offres, en lecture seule.'],
  'tasks-review': ['tasks','Missions & approbations','Missions publiées, preuves des membres et décisions de validation.'],
  cloudinary: ['media','Cloudinary & médias','Bibliothèque d’images et vidéos Cloudinary, aperçus et repérage indicatif de marqueurs IA dans les métadonnées.'],
  'msdn-payments': ['payments','Paiements & dépôts','Demandes KomiPay, paiements et dépôts. Consultation uniquement.'],
  subscriptions: ['subscriptions','Abonnements Starter / VIP','Offres, promotions, abonnements et demandes récentes.'],
  withdrawals: ['withdrawals','Demandes de retrait','Demandes des membres et montants déclarés. Aucun paiement n’est déclenché depuis cette page.'],
  'msdn-content': ['content','Formations & contenus','Formations, tutoriels, e-books, vidéos et liens Chariow.'],
  marketplace: ['marketplace','Marketplace & commandes','Catalogue, demandes de produits et commandes.'],
  'marketing-msdn': ['marketing','Marketing & campagnes','Campagnes publiques, paramètres et demandes de campagne.'],
  'skill-to-job': ['opportunities','Skill-to-Job & Business OS','Opportunités, candidatures et demandes Business OS.'],
  'ms-live': ['live','MS Live & classement','Lives, matchs, cadeaux, classement et paramètres associés.'],
  community: ['community','Communauté & réseau VCF','Profils professionnels, répertoire VCF et indicateurs de parrainage.'],
  'partner-applications': ['community','Demandes de partenariat','Examine les candidatures des membres VIP, approuve ou refuse les demandes et active l’espace Partenaire.'],
  'notifications-msdn': ['notifications','Notifications & annonces','Annonces destinées aux membres, liens sociaux et état push.'],
  'applications-msdn': ['applications','Catalogue d’applications','Applications disponibles et demandes reçues.'],
  'logs-msdn': ['logs','Journal MSDN','Événements d’administration enregistrés par les fonctions de l’application.'],
  'wallet-msdn': ['wallet','Portefeuille & commissions','Soldes membres, réserves et commissions de parrainage, en lecture seule.'],
  'activity-msdn': ['activity','Activité de l’application','Historique récent des paiements, dépôts, retraits, missions, commandes et demandes.'],
  'messages-msdn': ['messages','Messagerie membre','Volumes de conversations et messages non lus, sans révéler le contenu privé.'],
  'rewards-msdn': ['rewards','Récompenses & classement','Classement des membres et notifications associées aux récompenses.'],
  'support-msdn': ['support','Support & assistance','Coordonnées publiques, volume de conversations et demandes de suppression.'],
  'landing-msdn': ['support','Écran d’accueil membres','Photo de la communauté, titre, texte, bouton principal et liens du bas de page affichés avant connexion.'],
  'ai-msdn': ['ai','Studio IA & intégrations','État de configuration de Gemini, Web Push et Agora sans afficher de secrets.'],
  'settings-founder': ['settings','Paramètres','Boutique Chariow, comptes Cloudinary, fournisseurs IA et langue de l’espace.'],
  'member-tasks': ['member-tasks','Tâches des membres','Crée les missions visibles dans l’espace membre : récompense, public, durée et image.']
};
const moneyText = value => `${Math.round(Number(value)||0).toLocaleString('fr-FR')} FCFA`;
function serviceStatus(value) { return statusPill(String(value || 'Non défini')); }
function serviceTable(rows, columns, empty = 'Aucun enregistrement visible dans cette rubrique.') {
  const cell = (getter, row) => { try { return typeof getter === 'function' ? getter(row) : escapeHtml(String(getter ?? '—')); } catch (err) { console.error('cellule', err); return '—'; } };
  const body = (rows || []).slice(0, 100).map(row => `<tr>${columns.map(([label, getter]) => `<td>${cell(getter, row)}</td>`).join('')}</tr>`).join('');
  return `<div class="table-wrap"><table class="data-table"><thead><tr>${columns.map(([label])=>`<th>${escapeHtml(label)}</th>`).join('')}</tr></thead><tbody>${body || `<tr><td colspan="${columns.length}">${escapeHtml(empty)}</td></tr>`}</tbody></table></div>`;
}
function projectsPanel(rows, canManage) {
  const list = (rows || []).slice().sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  const items = list.length ? list.map(p => `<article class="service-record"><div class="service-record-head"><div><strong>${escapeHtml(p.title || 'Projet')}</strong><small>${p.status === 'draft' ? 'Brouillon' : 'Publié'}${p.url ? ' · lien HTTPS' : ''}</small></div></div><p class="small">${escapeHtml(String(p.description || '').slice(0, 240))}</p>${canManage ? `<div class="row-actions"><button class="small-btn" type="button" data-project-edit="${escapeHtml(p.id)}">Modifier</button><button class="small-btn btn-reject" type="button" data-project-delete="${escapeHtml(p.id)}">Supprimer</button></div>` : ''}</article>`).join('') : '<p class="muted small">Aucun projet dans le catalogue pour le moment.</p>';
  const form = canManage ? `<form id="founder-project-form" class="modal-form"><input type="hidden" name="id"><div class="field"><label>Nom du projet</label><input name="title" maxlength="120" required></div><div class="field full"><label>Description</label><textarea name="description" maxlength="600" required></textarea></div><div class="field full"><label>Lien du projet (HTTPS, facultatif)</label><input name="url" type="url" maxlength="500" placeholder="https://…"></div><div class="field"><label>Statut</label><select name="status"><option value="published">Publié sur la page d’accueil</option><option value="draft">Brouillon (non visible)</option></select></div><button class="btn btn-primary" type="submit">Enregistrer le projet</button></form>` : '<p class="muted small">Lecture seule.</p>';
  return `<section class="panel"><div class="panel-head"><div><h3>Catalogue de la page d’accueil</h3><p>Chaque projet publié apparaît sur la première page du site, dans la section Catalogue.</p></div></div>${form}<div class="panel-body">${items}</div></section>`;
}
async function bindFounderProjects() {
  const form = document.getElementById('founder-project-form');
  if (form && !form.dataset.bound) {
    form.dataset.bound = '1';
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const f = new FormData(form);
      const body = { action: 'project-save', id: String(f.get('id') || ''), title: String(f.get('title') || '').trim(), description: String(f.get('description') || '').trim(), url: String(f.get('url') || '').trim(), status: String(f.get('status') || 'published') };
      if (body.title.length < 3) return showToast('Le nom du projet doit contenir au moins 3 caractères.', 'error');
      if (body.description.length < 3) return showToast('La description doit contenir au moins 3 caractères.', 'error');
      const submit = form.querySelector('button[type="submit"]');
      setBusy(submit, true, 'Enregistrement…');
      try { const r = await api('msdn-operations', { method: 'POST', body }); showToast(r.message || 'Projet enregistré.', 'success'); await renderPage(); }
      catch (error) { setBusy(submit, false); showToast(error.message, 'error'); }
    });
  }
  document.querySelectorAll('[data-project-delete]').forEach(btn => {
    if (btn.dataset.bound) return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', async () => {
      if (!window.confirm('Supprimer ce projet du catalogue de la page d’accueil ?')) return;
      setBusy(btn, true, '…');
      try { const r = await api('msdn-operations', { method: 'POST', body: { action: 'project-delete', id: btn.dataset.projectDelete } }); showToast(r.message || 'Projet supprimé.', 'success'); await renderPage(); }
      catch (error) { setBusy(btn, false); showToast(error.message, 'error'); }
    });
  });
  document.querySelectorAll('[data-project-edit]').forEach(btn => {
    if (btn.dataset.bound) return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', () => {
      const card = btn.closest('article');
      const f = document.getElementById('founder-project-form');
      if (!f || !card) return;
      f.elements.id.value = btn.dataset.projectEdit;
      f.elements.title.value = card.querySelector('strong')?.textContent || '';
      f.elements.description.value = card.querySelector('p')?.textContent || '';
      f.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });
}
function renderBusinessReviews(rows) {
  const pend = (rows || []).filter(x => x.status === 'pending');
  if (!pend.length) return '<section class="panel"><h3>Demandes Annonceur — à valider</h3><p class="muted small">Aucune demande Annonceur en attente.</p></section>';
  return '<section class="panel"><h3>Demandes Annonceur — à valider</h3><p class="muted small">Valider ne publie rien : la campagne ne sera publiée qu’après paiement confirmé.</p>' + pend.map(x => `<article class="service-record"><div class="service-record-head"><div><strong>${escapeHtml(x.title || 'Campagne')}</strong><small>${escapeHtml(x.channel || '—')} · budget ${Number(x.budget) || 0} F · ${escapeHtml(x.startAt || '')} → ${escapeHtml(x.endAt || '')}</small></div></div><p class="small">${escapeHtml(String(x.content || '').slice(0, 300))}</p><div class="actions-row"><button class="btn small" type="button" data-biz-review="approve" data-uid="${escapeHtml(x.uid || '')}" data-id="${escapeHtml(x.id || '')}">Valider</button><button class="btn small outline" type="button" data-biz-review="reject" data-uid="${escapeHtml(x.uid || '')}" data-id="${escapeHtml(x.id || '')}">Refuser</button></div></article>`).join('') + '</section>';
}
function renderDiffuseurReviews(rows) {
  const pend = (rows || []).filter(x => x.status === 'pending');
  if (!pend.length) return '<section class="panel"><h3>Diffuseur — preuves à valider</h3><p class="muted small">Aucune preuve Diffuseur en attente.</p></section>';
  return '<section class="panel"><h3>Diffuseur — preuves à valider</h3>' + pend.map(x => `<article class="service-record"><div class="service-record-head"><div><strong>${escapeHtml(x.campaignTitle || 'Campagne')}</strong><small>Membre : <b>${escapeHtml(x.memberName || 'Nom non enregistré')}</b>${x.memberEmail ? ' · ' + escapeHtml(x.memberEmail) : ''}</small><small>Niveau ${escapeHtml(x.tier || '?')} · ${Number(x.perViewFcfa) || 0} F par vue · vues déclarées ${Number(x.declaredViews) || 0}</small></div><span class="pill">En attente</span></div>${x.platform ? `<p class=\"small\"><strong>Réseau :</strong> ${escapeHtml(x.platform)}${x.publicationUrl && /^https:\/\//i.test(x.publicationUrl) ? ` · <a href=\"${escapeHtml(x.publicationUrl)}\" target=\"_blank\" rel=\"noopener noreferrer\">Ouvrir la publication ↗</a>` : ' · <span class=\"muted\">aucun lien public (canal privé)</span>'}</p>` : '<p class=\"small muted\">Ancienne preuve : ni réseau ni lien enregistrés.</p>'}${x.statusCode ? `<p class="small"><strong>Code du jour (statut WhatsApp) :</strong> ${escapeHtml(x.statusCode)}${x.statusDay ? ' · ' + escapeHtml(x.statusDay) : ''}</p>` : ''}${x.proofVideoUrl && /^https:\/\//i.test(x.proofVideoUrl) ? `<video controls playsinline preload="metadata" src="${escapeHtml(x.proofVideoUrl)}" style="width:100%;max-height:360px;border-radius:12px;background:#0B1F44"></video>` : `<p class="small"><a href="${safeHref(x.proofUrl)}" target="_blank" rel="noopener noreferrer">Ouvrir la publication</a></p>`}<div class="row-actions"><button class="small-btn btn-approve" data-diff-review="approve" data-uid="${escapeHtml(x.uid)}" data-id="${escapeHtml(x.id)}" data-declared="${Number(x.declaredViews) || 0}" data-rate="${Number(x.perViewFcfa) || 0}">Valider les vues</button><button class="small-btn btn-reject" data-diff-review="reject" data-uid="${escapeHtml(x.uid)}" data-id="${escapeHtml(x.id)}">Refuser</button></div></article>`).join('') + '</section>';
}
function serviceRecordTitle(row) { return escapeHtml(row.title || row.name || row.taskTitle || row.productName || row.reference || row.id || 'Élément MSDN'); }
function serviceInfo(title, text, tone='info') { return `<div class="notice notice-${tone}"><strong>${escapeHtml(title)}</strong><br>${escapeHtml(text)}</div>`; }
function supportFormHtml(contacts) {
  return `<section class="panel"><div class="panel-head"><div><h3>Modifier les coordonnées de support</h3><p>Ces valeurs sont affichées dans l’application MSDN. Laisse vide pour retirer une information.</p></div></div><div class="panel-body"><form id="support-form" class="modal-form"><div class="form-grid"><div class="field"><label>Téléphone de support</label><input name="phone" value="${escapeHtml(contacts.phone||'')}" maxlength="30" autocomplete="off"></div><div class="field"><label>E-mail de support</label><input name="email" type="email" value="${escapeHtml(contacts.email||'')}" maxlength="120" autocomplete="off"></div><div class="field"><label>WhatsApp commandes</label><input name="whatsapp" value="${escapeHtml(contacts.whatsapp||'')}" maxlength="30" autocomplete="off"></div></div><button class="btn btn-primary" type="submit">Enregistrer les coordonnées</button></form></div></section>`;
}
function landingFormHtml(L) {
  const saved = Array.isArray(L.footerLinks) ? L.footerLinks.filter(x => x && x.label) : [];
  const links = saved.length ? saved : [{ label: 'À propos', url: '/about.html' }, { label: 'Mentions légales', url: '/legal.html' }, { label: 'CGU', url: '/terms.html' }, { label: 'Confidentialité', url: '/privacy.html' }, { label: 'Contact', url: 'mailto:support@msdigitalnetwork.site' }];
  const rows = Array.from({ length: 8 }, (_, i) => {
    const x = links[i] || {};
    return `<div class="field"><label>Lien ${i + 1} : libellé</label><input name="fl_label_${i}" maxlength="40" value="${escapeHtml(x.label||'')}" placeholder="Ex. CGU"></div><div class="field"><label>Lien ${i + 1} : adresse (https://, mailto: ou /page)</label><input name="fl_url_${i}" type="text" maxlength="500" value="${escapeHtml(x.url||'')}" placeholder="https://…"></div>`;
  }).join('');
  const photos = (Array.isArray(L.heroImages) && L.heroImages.length ? L.heroImages : (L.heroImage ? [L.heroImage] : [])).filter(u => safeHref(u) !== '#').slice(0, 10);
  const preview = `<div class="field full"><label>Photos affichées (${photos.length}/10)</label><div id="landing-gallery" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px">${photos.map(landingPhotoItem).join('')}</div><p class="muted" id="landing-gallery-empty"${photos.length ? ' hidden' : ''}>Aucune photo pour le moment.</p><p class="field-hint">Les photos défilent sur l’écran d’accueil des membres. « Supprimer » retire une photo ; valide ensuite avec « Enregistrer l’écran d’accueil ».</p></div>`;
  return `<section class="panel" id="landing-panel"><div class="panel-head"><div><h3>Écran d’accueil des membres</h3><p>Photo, titre et texte affichés avant la connexion. Les liens du bas de page s’affichent sous forme de liens discrets, avec les chaînes officielles en petits boutons.</p></div></div><div class="panel-body"><form id="landing-form" class="modal-form"><div class="form-grid">${preview}<div class="field full"><label>Ajouter des photos (JPG, PNG ou WebP · plusieurs fichiers possibles · 10 photos au total)</label><input id="landing-image-file" type="file" accept="image/*" multiple></div><div class="field"><label>Texte du bouton principal</label><input name="ctaLabel" maxlength="40" value="${escapeHtml(L.ctaLabel||'Devenir co-fondateur')}"></div><div class="field"><label>Lien du bouton (ex. page co-fondateur)</label><input name="ctaUrl" maxlength="500" value="${escapeHtml(L.ctaUrl||'')}" placeholder="https://…"></div><div class="field full"><label>Titre</label><input name="title" maxlength="120" value="${escapeHtml(L.title||'')}" placeholder="Rejoins la communauté"></div><div class="field full"><label>Texte</label><textarea name="text" rows="3" maxlength="400">${escapeHtml(L.text||'')}</textarea></div>${rows}</div><div class="modal-actions"><button type="submit" class="btn btn-primary">Enregistrer l’écran d’accueil</button></div><p class="field-hint" id="landing-msg" aria-live="polite"></p></form></div></section>`;
}
function landingPhotoItem(url) {
  return `<figure class="landing-photo-item" style="margin:0;display:grid;gap:6px"><img src="${safeHref(url)}" alt="Photo d’accueil" loading="lazy" style="width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:12px;border:1px solid #dbe4f3"><input type="hidden" name="heroImages" value="${escapeHtml(url)}"><button type="button" class="small-btn btn-reject" data-landing-photo-remove>Supprimer</button></figure>`;
}
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!form || form.id !== 'landing-form') return;
  event.preventDefault();
  const msg = document.getElementById('landing-msg');
  const btn = form.querySelector('button[type="submit"]');
  const f = new FormData(form);
  if(form.dataset.saving==='1')return;
  form.dataset.saving='1';
  if (btn) btn.disabled = true;
  if (msg) msg.textContent = 'Enregistrement…';
  try {
    const heroImages = f.getAll('heroImages').map(v => String(v || '').trim()).filter(Boolean);
    const files = Array.from(document.getElementById('landing-image-file')?.files || []).filter(file => file && file.size);
    if (heroImages.length + files.length > 10) throw new Error('10 photos au maximum : supprime d’abord une photo ou choisis moins de fichiers.');
    let photoWarning = '';
    for (let i = 0; i < files.length; i++) {
      if (msg) msg.textContent = `Envoi de la photo ${i + 1} sur ${files.length}…`;
      try { heroImages.push(await uploadAppLogo(files[i], 'content', 'landing')); }
      catch (error) { photoWarning = `Écran enregistré, mais une photo n’a pas pu être envoyée : ${error.message}`; }
    }
    const footerLinks = [];
    for (let i = 0; i < 8; i++) {
      const label = String(f.get(`fl_label_${i}`) || '').trim();
      const url = String(f.get(`fl_url_${i}`) || '').trim();
      if (!!label !== !!url) throw new Error(`Complète le libellé et le lien de la ligne ${i + 1}, ou laisse les deux champs vides.`);
      if (label && url) footerLinks.push({ label, url });
    }
    const result = await api('msdn-operations', { method: 'POST', body: { action: 'landing-save', title: String(f.get('title') || '').trim(), text: String(f.get('text') || '').trim(), heroImages, heroImage: heroImages[0] || '', footerLinks, ctaLabel: String(f.get('ctaLabel') || '').trim(), ctaUrl: String(f.get('ctaUrl') || '').trim() } });
    if (photoWarning) showToast(photoWarning, 'error'); else showToast(result.message || 'Écran d’accueil enregistré.', 'success');
    try { await renderPage(); } catch { showToast('Écran enregistré. Recharge la page pour voir les changements.', 'error'); }
  } catch (error) {
    showToast(error.message, 'error');
    if (msg) msg.textContent = error.message;
  } finally {
    delete form.dataset.saving;
    if (btn) btn.disabled = false;
  }
});
function notificationHistoryHtml(list, canDelete) {
  const items = (Array.isArray(list) ? list : []).filter(x => x && x.active !== false).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  const rows = items.map(x => `<article class="service-record"><div class="service-record-head"><div><strong>${escapeHtml(x.title || 'Notification')}</strong><small>${escapeHtml(x.kind || 'Notification')}${x.source === 'push' ? ' · envoyée aux appareils' : ''} · ${x.createdAt ? dateTimeText(x.createdAt) : ''}</small></div></div><p>${escapeHtml(x.message || x.body || '')}</p>${canDelete ? `<div class="service-actions"><button type="button" class="small-btn btn-reject" data-announcement-delete="${escapeHtml(x.id)}">Supprimer de la cloche</button></div>` : ''}</article>`).join('');
  return `<section class="panel" id="notification-history"><div class="panel-head"><div><h3>Notifications & annonces publiées</h3><p>Ce qui apparaît dans la cloche des membres. Supprimer ici la retire de la cloche de tous les membres.</p></div></div><div class="panel-body">${rows || '<p class="muted">Aucune notification publiée pour le moment.</p>'}</div></section>`;
}
const SOCIAL_LABELS = { whatsapp:'WhatsApp', telegram:'Telegram', facebook:'Facebook', tiktok:'TikTok', youtube:'YouTube', instagram:'Instagram', x:'X', linkedin:'LinkedIn', threads:'Threads', website:'Site web' };
const SOCIAL_LOGO_ALIASES = { twitter:'x', 'x.com':'x', web:'website', 'site web':'website' };
function socialPlatformLogoPath(platform){const raw=String(platform||'website').toLowerCase().trim();const key=SOCIAL_LOGO_ALIASES[raw]||raw;return Object.prototype.hasOwnProperty.call(SOCIAL_LABELS,key)?`/fondateur/assets/platform-logos/${key}.svg`:'/fondateur/assets/platform-logos/website.svg';}
function socialPlatformLogoHtml(platform, alt=''){return `<img src="${socialPlatformLogoPath(platform)}" alt="${escapeHtml(alt||SOCIAL_LABELS[String(platform||'').toLowerCase()]||'Logo de plateforme')}" width="48" height="48" loading="lazy" decoding="async">`;}
function refreshSocialLogoPreview(){const form=document.getElementById('social-link-form');const preview=document.getElementById('social-logo-preview');if(!form||!preview)return;const file=document.getElementById('social-logo-file')?.files?.[0];const custom=String(form.querySelector('[name="logoUrl"]')?.value||'').trim();if(file&&preview.dataset.objectUrl)return;if(custom){preview.innerHTML=`<img src="${safeHref(custom)}" alt="Aperçu du logo personnalisé">`;return;}const platform=form.querySelector('[name="platform"]')?.value||'website';preview.innerHTML=socialPlatformLogoHtml(platform,'Logo '+(SOCIAL_LABELS[platform]||'de plateforme'));}

function socialLinksPanelHtml(list, canManage) {
  window.__socialLinks = Array.isArray(list) ? list : [];
  const rows = window.__socialLinks.map(x => {
    const logo = x.logo && safeHref(x.logo) !== '#'
      ? `<img src="${safeHref(x.logo)}" alt="Logo ${escapeHtml(x.name||SOCIAL_LABELS[x.platform]||'réseau')}" loading="lazy" decoding="async">`
      : socialPlatformLogoHtml(x.platform, 'Logo '+(SOCIAL_LABELS[x.platform]||x.platform||'réseau'));
    const actions = canManage ? `<div class="service-actions"><button type="button" class="small-btn" data-social-edit="${escapeHtml(x.id)}">Modifier</button><button type="button" class="small-btn btn-reject" data-social-remove="${escapeHtml(x.id)}">Retirer</button></div>` : '';
    return `<article class="service-record social-link-record"><div class="service-record-head"><div class="social-link-identity">${logo}<div><strong>${escapeHtml(x.name||SOCIAL_LABELS[x.platform]||'Chaîne')}</strong><small>${escapeHtml(SOCIAL_LABELS[x.platform]||x.platform||'Réseau')} · ${x.active===false?'Masquée':'Affichée aux membres'}</small></div></div></div><p><a href="${safeHref(x.url)}" target="_blank" rel="noopener noreferrer">Ouvrir le lien ↗</a></p>${actions}</article>`;
  }).join('');
  const options = Object.entries(SOCIAL_LABELS).map(([k,l]) => `<option value="${k}">${l}</option>`).join('');
  const form = canManage ? `<form id="social-link-form" class="modal-form social-link-form" style="margin-top:16px" novalidate><input type="hidden" name="id"><div class="form-grid"><div class="field"><label for="social-platform">Plateforme</label><select id="social-platform" name="platform" required>${options}</select></div><div class="field"><label for="social-name">Nom affiché</label><input id="social-name" name="name" maxlength="60" placeholder="Ex. Canal officiel MSDN"><small class="field-hint">Le nom de la plateforme sera utilisé si tu laisses ce champ vide.</small></div><div class="field full"><label for="social-url">Lien HTTPS de la chaîne</label><input id="social-url" name="url" type="url" inputmode="url" autocapitalize="none" spellcheck="false" maxlength="500" required placeholder="https://…"></div><div class="field full"><label for="social-logo-file">Logo (facultatif · JPG, PNG ou WebP · 8 Mo max)</label><div class="social-logo-preview" id="social-logo-preview">${socialPlatformLogoHtml('whatsapp', 'Logo WhatsApp')}</div><input id="social-logo-file" name="logoFile" type="file" accept="image/jpeg,image/png,image/webp"><input id="social-logo-url" name="logoUrl" type="hidden" value=""></div><div class="field"><label for="social-active">Affichage</label><select id="social-active" name="active"><option value="true">Affichée aux membres</option><option value="false">Masquée</option></select></div></div><div class="modal-actions social-link-actions"><button type="submit" class="btn btn-primary">Enregistrer la chaîne</button><button type="button" class="btn btn-sec" data-social-reset>Nouvelle chaîne</button></div><p class="field-hint social-link-message" id="social-msg" aria-live="polite" role="status"></p></form>` : '';
  return `<section class="panel" id="social-panel"><div class="panel-head"><div><h3>Chaînes & réseaux officiels</h3><p>Les liens actifs apparaissent dans Communauté ; WhatsApp et Telegram servent aussi de raccourcis dans Support.</p></div><span class="status-pill ${window.__socialLinks.length?'status-active':'status-pending'}">${window.__socialLinks.length} chaîne(s)</span></div><div class="panel-body"><div class="social-link-list">${rows || '<p class="muted social-link-empty">Aucune chaîne configurée pour le moment. Ajoute le premier réseau ci-dessous.</p>'}</div>${form}</div></section>`;
}
async function saveSocialLinkForm(form) {
  if (!form || form.dataset.saving === '1') return;
  const msg = document.getElementById('social-msg');
  const btn = form.querySelector('button[type="submit"]');
  const say = text => { if (msg) msg.textContent = text; };
  const f = new FormData(form);
  const platform = String(f.get('platform')||'').trim().toLowerCase();
  const base = { action:'social-link-save', id:String(f.get('id')||''), platform, name:String(f.get('name')||'').trim() || SOCIAL_LABELS[platform] || platform, url:String(f.get('url')||'').trim(), logo:String(f.get('logoUrl')||'').trim(), active:f.get('active')!=='false' };
  if (!base.platform || !base.url) { say('Choisis une plateforme et renseigne son lien.'); form.querySelector('[name="url"]')?.focus(); return; }
  try {
    const parsed = new URL(base.url);
    if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) throw new Error();
  } catch { say('Le lien de la chaîne doit être une adresse HTTPS valide.'); form.querySelector('[name="url"]')?.focus(); return; }
  if (base.logo) {
    try { const parsed = new URL(base.logo); if (parsed.protocol !== 'https:' || !parsed.hostname) throw new Error(); }
    catch { say('Le lien du logo doit être une adresse HTTPS valide.'); form.querySelector('[name="logoUrl"]')?.focus(); return; }
  }
  const file = document.getElementById('social-logo-file')?.files?.[0];
  if (file && file.size) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) { say('Format du logo non accepté. Utilise JPG, PNG ou WebP.'); return; }
    if (file.size > 8 * 1024 * 1024) { say('Le logo est trop lourd. Choisis une image de 8 Mo maximum.'); return; }
  }
  form.dataset.saving = '1';
  form.setAttribute('aria-busy','true');
  if (btn) setBusy(btn,true,'Enregistrement…');
  say(file?.size ? 'Préparation du logo et enregistrement…' : 'Enregistrement de la chaîne…');
  try {
    // Le média est envoyé avant la fiche : une panne d’upload ne laisse pas
    // une chaîne enregistrée à moitié ou une fiche sans le logo demandé.
    if (file && file.size) base.logo = await uploadAppLogo(await cropToSquare(file),'content','publicSocialLinks');
    const saved = await api('msdn-operations',{method:'POST',body:base});
    const message = saved?.auditWarning || saved?.message || 'Chaîne officielle enregistrée.';
    say(message);
    showToast(message, saved?.auditWarning ? 'error' : 'success');
    try { await renderPage(); }
    catch (refreshError) { console.warn('social link saved; refresh failed', refreshError); showToast('Chaîne enregistrée. Actualise la page pour voir la mise à jour.','info'); }
  } catch (error) {
    console.error('social-link-save failed', error);
    const message = error?.message || 'Enregistrement impossible. Vérifie la connexion et réessaie.';
    say(message);
    showToast(message,'error');
  } finally {
    delete form.dataset.saving;
    form.removeAttribute('aria-busy');
    if (btn) setBusy(btn,false);
  }
}

document.addEventListener('change', event => {
  const input = event.target;
  if (input?.id === 'social-platform') { refreshSocialLogoPreview(); return; }
  if (!input || input.id !== 'social-logo-file') return;
  const preview = document.getElementById('social-logo-preview');
  const file = input.files?.[0];
  if (!preview) return;
  if (preview.dataset.objectUrl) { URL.revokeObjectURL(preview.dataset.objectUrl); delete preview.dataset.objectUrl; }
  if (!file) { refreshSocialLogoPreview(); return; }
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    preview.innerHTML = '<span>Format ou taille non accepté · JPG, PNG ou WebP · 8 Mo max</span>';
    return;
  }
  const url = URL.createObjectURL(file);
  preview.dataset.objectUrl = url;
  preview.innerHTML = `<img src="${url}" alt="Aperçu du logo sélectionné">`;
});

document.addEventListener('submit', event => {
  const form = event.target;
  if (!form || form.id !== 'social-link-form') return;
  event.preventDefault();
  void saveSocialLinkForm(form);
});

// Sur mobile, capter explicitement le clic rend le début d’enregistrement visible et évite
// de dépendre uniquement de la soumission native du formulaire.
document.addEventListener('click', event => {
  const button = event.target.closest?.('#social-link-form button[type="submit"]');
  if (!button) return;
  event.preventDefault();
  const form = button.form || button.closest('form');
  if (!form) return;
  if (!form.checkValidity()) {
    form.reportValidity();
    const msg = document.getElementById('social-msg');
    if (msg) msg.textContent = 'Vérifie les champs obligatoires et le lien HTTPS.';
    return;
  }
  void saveSocialLinkForm(form);
});
document.addEventListener('click', async event => {
  const reset = event.target.closest?.('[data-social-reset]');
  const edit = event.target.closest?.('[data-social-edit]');
  const remove = event.target.closest?.('[data-social-remove]');
  if (reset) { const form = document.getElementById('social-link-form'); if (form) { form.reset(); form.querySelector('[name="id"]').value = ''; const preview = document.getElementById('social-logo-preview'); if (preview) { if (preview.dataset.objectUrl) URL.revokeObjectURL(preview.dataset.objectUrl); delete preview.dataset.objectUrl; preview.innerHTML = socialPlatformLogoHtml(form.querySelector('[name="platform"]')?.value||'whatsapp'); } const msg = document.getElementById('social-msg'); if (msg) msg.textContent = ''; } return; }
  if (edit) {
    const x = (window.__socialLinks || []).find(l => l.id === edit.dataset.socialEdit);
    const form = document.getElementById('social-link-form');
    if (!x || !form) return;
    form.querySelector('[name="id"]').value = x.id;
    form.querySelector('[name="platform"]').value = x.platform || 'website';
    form.querySelector('[name="name"]').value = x.name || '';
    form.querySelector('[name="url"]').value = x.url || '';
    form.querySelector('[name="logoUrl"]').value = x.logo || '';
    const logoFileInput = form.querySelector('[name="logoFile"]');
    if (logoFileInput) logoFileInput.value = '';
    form.querySelector('[name="active"]').value = x.active === false ? 'false' : 'true';
    const preview = document.getElementById('social-logo-preview');
    if (preview) preview.innerHTML = x.logo ? `<img src="${safeHref(x.logo)}" alt="Aperçu du logo actuel">` : socialPlatformLogoHtml(x.platform, 'Logo '+(SOCIAL_LABELS[x.platform]||'plateforme'));
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (remove) {
    if (!confirm('Retirer cette chaîne de l’espace Membres ?')) return;
    try {
      const result = await api('msdn-operations', { method: 'POST', body: { action: 'social-link-remove', id: remove.dataset.socialRemove } });
      showToast(result.message || 'Chaîne retirée.', 'success');
      await renderPage();
    } catch (error) { showToast(error.message, 'error'); }
  }
});
async function handleSupportSubmit(event) {
  event.preventDefault();
  const f = new FormData(event.target);
  try {
    const result = await api('msdn-operations', { method: 'POST', body: { action: 'support-update', phone: String(f.get('phone')||'').trim(), email: String(f.get('email')||'').trim(), whatsapp: String(f.get('whatsapp')||'').trim() } });
    showToast(result.message || 'Coordonnées enregistrées.', 'success');
    await renderPage();
  } catch (error) {
    showToast(error.message, 'error');
  }
}
document.addEventListener('submit', event => { if (event.target && event.target.id === 'support-form') handleSupportSubmit(event); });
function withdrawalActionPanel(records) {
  const open = records.filter(x => ['submitted','pending','pending_review','under_review','approved'].includes(String(x.status||'').toLowerCase()));
  if (!hasPermission('msdn.withdrawals.manage')) return '';
  const label = { submitted:'Soumise', pending:'Soumise', pending_review:'En examen', under_review:'En examen', approved:'Approuvée' };
  const rows = open.length ? open.map(x => {
    const st = String(x.status||'').toLowerCase();
    const buttons = st === 'approved'
      ? `<button class="small-btn" data-wd-action="pay" data-uid="${escapeHtml(x.uid)}" data-id="${escapeHtml(x.id)}">Confirmer le versement</button><button class="small-btn danger" data-wd-action="reject" data-uid="${escapeHtml(x.uid)}" data-id="${escapeHtml(x.id)}">Refuser</button>`
      : `<button class="small-btn" data-wd-action="approve" data-uid="${escapeHtml(x.uid)}" data-id="${escapeHtml(x.id)}">Approuver</button><button class="small-btn danger" data-wd-action="reject" data-uid="${escapeHtml(x.uid)}" data-id="${escapeHtml(x.id)}">Refuser</button>`;
    return `<article class="service-record"><div class="service-record-head"><div><strong>${escapeHtml(x.name||x.uid||'Membre')}</strong><small>${moneyText(x.amount)} · frais ${moneyText(x.fee)} · net ${moneyText(x.net)} · ${escapeHtml(x.method||'—')} → ${escapeHtml(x.recipient||'—')}</small></div>${serviceStatus(x.status)}</div><p class="muted">${escapeHtml(label[st]||st)} · ${dateTimeText(x.createdAt)}</p><div class="table-actions">${buttons}</div></article>`;
  }).join('') : '<p class="muted">Aucune demande de retrait à traiter.</p>';
  return `<section class="panel"><div class="panel-head"><div><h3>Demandes à traiter</h3><p>Le montant est débité du portefeuille dès la soumission. Approuver ne déclenche aucun virement : effectue le paiement externe au destinataire, puis confirme-le avec sa référence. Un refus recrédite automatiquement le membre. Chaque décision est journalisée.</p></div></div><div class="panel-body">${rows}</div></section>`;
}
function passFormHtml(plan, canManage) {
  const dis = canManage ? '' : 'disabled';
  const v = (x) => escapeHtml(x ?? '');
  const ACCESS_LABELS = [['formations','Formations'],['videos','Vidéos'],['ebooks','E-books'],['marketplace','Marketplace'],['live','Lives'],['communaute','Communauté'],['support_prioritaire','Support prioritaire'],['promotions','Promotions']];
  const current = String(plan.access || '').split(',').map(x => x.trim());
  const accessBoxes = ACCESS_LABELS.map(([k, l]) => `<label class="checkbox-line"><input type="checkbox" name="access" value="${k}" ${current.includes(k) ? 'checked' : ''} ${dis}> ${l}</label>`).join('');
  return `<section class="panel"><div class="panel-head"><div><h3>Pass ${escapeHtml((plan.id||'').toUpperCase())}</h3><p>Dernière modification : ${plan.updatedAt ? dateTimeText(plan.updatedAt) : 'jamais'}</p></div>${statusPill(plan.active==='no'?'inactive':'active')}</div><div class="panel-body">
    <form class="modal-form pass-form" data-pass-id="${v(plan.id)}"><div class="form-grid">
      <div class="field"><label>Nom du Pass</label><input name="name" required minlength="2" maxlength="80" value="${v(plan.name)}" ${dis}></div>
      <div class="field"><label>Prix (FCFA)</label><input name="price" type="number" required min="1" max="100000" step="1" value="${v(plan.price)}" ${dis}></div>
      <div class="field full"><label>Accès inclus dans cette offre</label><div class="access-grid">${accessBoxes}</div></div>
      <div class="field"><label>Commission affiliation (%)</label><input name="commission" type="number" min="0" max="50" step="1" value="${v(plan.commission)}" ${dis}></div>
      <div class="field"><label>Publication</label><select name="active" ${dis}><option value="yes" ${plan.active!=='no'?'selected':''}>Publié</option><option value="no" ${plan.active==='no'?'selected':''}>Non publié</option></select></div>
      <div class="field full"><label>Description et accès</label><textarea name="description" maxlength="1000" ${dis}>${v(plan.description)}</textarea></div>
      <div class="field"><label>Prix promo (FCFA, facultatif)</label><input name="promoPrice" type="number" min="1" step="1" value="${v(plan.promoPrice)}" ${dis}></div>
      <div class="field"><label>Début promo (AAAA-MM-JJ)</label><input name="promoStart" pattern="\\d{4}-\\d{2}-\\d{2}" value="${v(plan.promoStart)}" ${dis}></div>
      <div class="field"><label>Fin promo (AAAA-MM-JJ)</label><input name="promoEnd" pattern="\\d{4}-\\d{2}-\\d{2}" value="${v(plan.promoEnd)}" ${dis}></div>
      <div class="field full"><label>Conditions de la promo</label><textarea name="promoConditions" maxlength="500" ${dis}>${v(plan.promoConditions)}</textarea></div>
    </div>${canManage?'<button class="btn btn-primary" type="submit">Enregistrer ce Pass</button>':'<p class="muted">Lecture seule.</p>'}</form>
  </div></section>`;
}
async function loadPassesPage() {
  const { data } = await api('msdn-operations', { query: '?section=passes' });
  const canManage = hasPermission('msdn.passes.manage');
  const byId = Object.fromEntries((data.plans || []).map(p => [p.id, p]));
  const starter = byId.starter || { id: 'starter' };
  const vip = byId.vip || { id: 'vip' };
  return `${pageHeading('OFFRES MSDN','Pass & promotions','Prix, commission et promotions des Pass Starter et VIP. Les paiements lisent ces valeurs : chaque modification est journalisée avec l’ancien prix.')}
    <div class="info-banner"><span>ⓘ</span><div><strong>Activation non modifiée ici</strong>Cette rubrique change le catalogue. L’activation des Pass après paiement reste assurée par le circuit de paiement existant.</div></div>
    ${passFormHtml(starter, canManage)}${passFormHtml(vip, canManage)}`;
}
async function handlePassSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const f = new FormData(form);
  const body = { action: 'pass-save', id: form.dataset.passId };
  for (const [k, v] of f.entries()) body[k] = body[k] !== undefined ? `${body[k]},${String(v).trim()}` : String(v).trim();
  try {
    const result = await api('msdn-operations', { method: 'POST', body });
    showToast(result.message || 'Pass enregistré.', 'success');
    await renderPage();
  } catch (error) {
    showToast(error.message, 'error');
  }
}
document.addEventListener('submit', event => { if (event.target && event.target.classList && event.target.classList.contains('pass-form')) handlePassSubmit(event); });
const MS_LIVE_CHECKS = [['streaming','Diffusion en direct testée sur deux appareils'],['gifts','Cadeaux virtuels et jetons vérifiés'],['payments','Paiements et retraits créateurs validés'],['security','Sécurité et contrôle d’accès serveur validés'],['moderation','Modération, signalement et blocage opérationnels']];
function liveVisibilityPanel(state) {
  const open = state.enabled === true, checks = state.checklist || {}, owner = hasPermission('self.owner');
  const boxes = MS_LIVE_CHECKS.map(([key,label]) => `<label class="msdn-check-row"><input type="checkbox" name="${key}" ${checks[key]===true?'checked':''} ${owner?'':'disabled'}><span>${escapeHtml(label)}</span></label>`).join('');
  return `<section class="panel" id="ms-live-visibility"><div class="panel-head"><div><h3>Visibilité de MS Live côté membres</h3><p>Par défaut, MS Live est retiré de l’accueil et du menu des membres. Le module reste gérable ici. L’ouverture exige les cinq validations et est contrôlée par le serveur et les règles Firebase.</p></div><span class="status-pill ${open?'status-active':'status-pending'}">${open?'Visible par les membres':'Masqué pour les membres'}</span></div><div class="panel-body"><form id="ms-live-visibility-form" class="modal-form"><div class="msdn-check-list">${boxes}</div><div class="modal-actions">${owner?`<button class="btn btn-primary" type="submit" data-live-visibility="open" ${open?'disabled':''}>Ouvrir MS Live aux membres</button> <button class="btn btn-secondary" type="submit" data-live-visibility="close" ${open?'':'disabled'}>Masquer MS Live</button>`:'<p class="muted">Seul le Fondateur principal peut modifier ce réglage.</p>'}</div><p class="field-hint" id="ms-live-visibility-msg" aria-live="polite">${state.updatedAt?('Dernière modification : '+dateTimeText(state.updatedAt)):'Aucune ouverture enregistrée.'}</p></form></div></section>`;
}
function liveModerationPanel(lives) {
  if (!hasPermission('msdn.live.manage')) return '';
  const open = lives.filter(l => String(l.status||'').toLowerCase() !== 'ended');
  const rows = open.length ? open.map(l => `<article class="service-record"><div class="service-record-head"><div><strong>${escapeHtml(l.title||l.hostName||'Live')}</strong><small>Hôte : ${escapeHtml(l.hostName||'—')} · ${dateTimeText(l.createdAt)}</small></div>${serviceStatus(l.status)}</div><div class="table-actions"><button class="small-btn" data-live-action="end" data-id="${escapeHtml(l.id)}">Terminer</button><button class="small-btn danger" data-live-action="delete" data-id="${escapeHtml(l.id)}">Supprimer</button></div></article>`).join('') : '<p class="muted">Aucun live en cours.</p>';
  return `<section class="panel"><div class="panel-head"><div><h3>Modération des lives</h3><p>Terminer ou supprimer un live. Les cadeaux et versements ne sont pas modifiés ici.</p></div></div><div class="panel-body">${rows}</div></section>`;
}
function aiGeneratorPanel() {
  if (!hasPermission('msdn.ai.use')) return '';
  return `<section class="panel"><div class="panel-head"><div><h3>Studio IA MSDN</h3><p>Prépare des textes, crée des images et des vidéos, et transforme tes scripts en narration audio WAV. Rien n’est publié automatiquement.</p></div></div><div class="panel-body"><form id="ai-generate-form" class="modal-form"><div class="field full"><label>Discussion et rédaction</label><textarea name="prompt" maxlength="6000" required placeholder="Ex. : guide détaillé de prospection digitale, étape par étape"></textarea></div><button class="btn btn-primary" type="submit">Générer le texte</button></form><div id="ai-output" class="notice" style="margin-top:12px;white-space:pre-wrap" hidden></div><hr style="margin:18px 0;border:0;border-top:1px solid var(--line,#F1F5FC)"><form id="ai-media-form" class="modal-form"><div class="field full"><label>Créer un média</label><textarea name="prompt" maxlength="6000" required placeholder="Décris une image ou une vidéo, ou colle le texte à prononcer pour créer un audio…"></textarea></div><div class="form-grid"><div class="field"><label>Type de création</label><select name="kind"><option value="image">Image IA</option><option value="video">Vidéo IA avec audio</option><option value="audio">Audio / narration WAV</option></select></div><div class="field"><label>Durée vidéo</label><select name="duration"><option value="10s">10 secondes</option><option value="8s">8 secondes</option><option value="5s">5 secondes</option><option value="3s">3 secondes</option></select></div><div class="field"><label>Format image / vidéo</label><select name="aspectRatio"><option value="16:9">Paysage 16:9</option><option value="9:16">Portrait 9:16</option><option value="1:1">Carré 1:1</option><option value="4:3">4:3</option><option value="3:4">3:4</option></select></div><div class="field"><label>Voix audio</label><select name="voice"><option>Kore</option><option>Zephyr</option><option>Puck</option><option>Charon</option><option>Aoede</option><option>Fenrir</option><option>Leda</option><option>Orus</option><option>Sulafat</option></select></div><div class="field"><label>Style vocal (facultatif)</label><input name="style" maxlength="220" placeholder="Français clair, chaleureux, voix de podcast"></div></div><button class="btn btn-primary" type="submit">Créer le média</button><p class="field-hint">La génération dépend des modèles Gemini disponibles et des quotas du compte API.</p></form><div id="ai-media-output" class="notice" style="margin-top:12px" hidden aria-live="polite"></div></div></section>`;
}
async function handleAiGenerate(event) {
  event.preventDefault();
  const form = event.target;
  const out = document.getElementById('ai-output');
  const prompt = String(new FormData(form).get('prompt') || '').trim();
  const button = form.querySelector('button[type=submit]');
  setBusy(button, true, 'Génération…');
  try {
    const token = await currentUser.getIdToken();
    const response = await fetch('/fondateur/fn/ai-assistant-msdn', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Génération impossible.');
    out.hidden = false;
    out.textContent = data.answer;
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    setBusy(button, false);
  }
}
document.addEventListener('submit', event => { if (event.target && event.target.id === 'ai-generate-form') handleAiGenerate(event); });
async function handleAiMediaGenerate(event) {
  event.preventDefault();
  const form = event.target, out = document.getElementById('ai-media-output');
  const values = new FormData(form), prompt = String(values.get('prompt') || '').trim();
  const button = form.querySelector('button[type=submit]');
  if (!prompt || !out) return;
  setBusy(button, true, 'Création…'); out.hidden = false; out.textContent = 'Génération en cours. Cela peut prendre un moment…';
  try {
    const token = await currentUser.getIdToken();
    const response = await fetch('/fondateur/fn/ai-studio', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, kind: values.get('kind'), aspectRatio: values.get('aspectRatio'), duration: values.get('duration'), voice: values.get('voice'), style: values.get('style') }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.dataUrl) throw new Error(data.error || 'Création impossible.');
    out.replaceChildren();
    const media = data.kind === 'video' ? document.createElement('video') : data.kind === 'audio' ? document.createElement('audio') : document.createElement('img');
    media.src = data.dataUrl; media.controls = data.kind === 'video' || data.kind === 'audio'; media.alt = data.kind === 'image' ? 'Image générée par le Studio IA MSDN' : '';
    media.style.cssText = 'display:block;width:100%;max-width:760px;max-height:65vh;object-fit:contain;border-radius:12px;margin:8px 0;background:#0B1F44';
    out.append(media);
    const link = document.createElement('a'); link.href = data.dataUrl; link.download = data.filename || `msdn-${data.kind}`; link.className = 'btn btn-secondary'; link.textContent = data.kind === 'video' ? 'Télécharger la vidéo' : data.kind === 'audio' ? 'Télécharger l’audio WAV' : 'Télécharger l’image'; out.append(link);
    const note = document.createElement('p'); note.className = 'field-hint'; note.textContent = `Création terminée · Modèle ${data.model} · ${data.remainingToday} création(s) restante(s) aujourd’hui.`; out.append(note);
  } catch (error) { out.textContent = error.message || 'Erreur de génération.'; }
  finally { setBusy(button, false); }
}
document.addEventListener('submit', event => { if (event.target && event.target.id === 'ai-media-form') handleAiMediaGenerate(event); });

async function bindFounderCampaigns() {
  const form = document.getElementById('founder-campaign-form');
  if (form && !form.dataset.bound) {
    form.dataset.bound = '1';
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      const message = document.getElementById('founder-campaign-message');
      setBusy(button, true, 'Enregistrement…');
      try {
        const values = Object.fromEntries(new FormData(form).entries());
        const imageFile = document.getElementById('founder-campaign-image')?.files?.[0]; if (imageFile?.size) values.imageUrl = await uploadAppLogo(imageFile, 'content', 'campaigns');
        await api('msdn-operations', { method:'POST', body:{ action:'campaign-save', ...values } });
        if (message) message.textContent = 'Campagne enregistrée et mission synchronisée dans les tâches Membres.';
        showToast('Campagne enregistrée.', 'success');
        goTo('marketing-msdn');
      } catch (error) {
        if (message) message.textContent = error.message;
        showToast(error.message, 'error');
      } finally { setBusy(button, false); }
    });
  }
  document.querySelectorAll('[data-campaign-archive]').forEach(button => {
    if (button.dataset.bound) return;
    button.dataset.bound = '1';
    button.addEventListener('click', async () => {
      if (!confirm('Archiver cette campagne ? Elle ne sera plus affichée aux membres et sa tâche sera désactivée.')) return;
      button.disabled = true;
      try {
        await api('msdn-operations', { method:'POST', body:{ action:'campaign-archive', id:button.dataset.campaignArchive } });
        showToast('Campagne et tâche associée archivées.', 'success');
        goTo('marketing-msdn');
      } catch (error) { showToast(error.message, 'error'); button.disabled = false; }
    });
  });
  document.querySelectorAll('[data-campaign-delete]').forEach(button => {
    if (button.dataset.bound) return;
    button.dataset.bound = '1';
    button.addEventListener('click', async () => {
      if (!confirm('Supprimer définitivement cette campagne et la tâche membre qui lui est associée ? Les paiements et demandes historiques seront conservés.')) return;
      button.disabled = true;
      try {
        const result = await api('msdn-operations', { method:'POST', body:{ action:'campaign-delete', id:button.dataset.campaignDelete } });
        showToast(result.message || 'Campagne supprimée.', 'success');
        goTo('marketing-msdn');
      } catch (error) { showToast(error.message, 'error'); button.disabled = false; }
    });
  });
}

async function loadMsdnServicePage(route) {
  const [section, title, description] = msdnServiceRoutes[route];
  // Ces deux rubriques n'ont pas de données côté « msdn-operations » : elles sont rendues localement
  // (tâches des membres via /fn/member-tasks, paramètres via leurs propres panneaux).
  const localOnly = ['member-tasks', 'settings'].includes(section);
  const { data } = localOnly ? { data: {} } : await api('msdn-operations', { query: `?section=${encodeURIComponent(section)}` });
  const d = data || {};
  if (section === 'overview') {
    return `${pageHeading('ÉCOSYSTÈME UTILISATEUR','Pilotage de MS Digital Network','Vue d’ensemble des services de l’application principale MSDN.')}<div class="stat-grid">${statCard('Missions publiées',String(d.tasks ?? 0),'Catalogue public','☷','tone-blue')}${statCard('Preuves à examiner',String(d.pendingTaskProofs ?? 0),'Demandes en attente','✓','tone-gold')}${statCard('Demandes de paiement',String(d.paymentRequests ?? 0),'Échantillon récent','💎','tone-green')}${statCard('Demandes de retrait',String(d.withdrawalRequests ?? 0),'Échantillon récent','⇧','tone-purple')}</div><div class="stat-grid">${statCard('Membres consultés',String(d.usersSample ?? 0),'Échantillon limité aux derniers comptes','◎','tone-blue')}${statCard('Produits Marketplace',String(d.marketplaceItems ?? 0),'Fiches visibles','▣','tone-gold')}${statCard('Campagnes',String(d.campaigns ?? 0),'Campagnes publiques','◉','tone-green')}${statCard('Opportunités',String(d.opportunities ?? 0),'Skill-to-Job','◇','tone-purple')}</div>${serviceInfo('Lecture partielle et protégée',d.note || 'Données lues depuis la base MSDN sécurisée. Les compteurs sont limités afin de préserver les performances.')}<section class="panel"><div class="panel-head"><div><h3>Services de l’application principale</h3><p>Le tableau de bord renvoie vers les services réels de l’application.</p></div></div><div class="panel-body"><div class="quick-grid">${Object.entries(msdnServiceRoutes).filter(([r])=>r!=='msdn-overview'&&canSeeRoute(r)).map(([r,v])=>quickCard(v[1],v[2], '💎',r)).join('')}</div></div></section>`;
  }
  if (section === 'members') {
    return `${pageHeading('COMPTES UTILISATEURS','Annuaire des membres MSDN',description)}${serviceInfo('Données protégées','Les informations affichées sont limitées aux champs utiles à la supervision. Recherche détaillée par UID disponible dans la rubrique Membres de gouvernance.')}<div class="stat-grid">${statCard('Comptes chargés',String(d.records?.length||0),'Échantillon récent','◎','tone-blue')}${statCard('Pass actifs',(d.records||[]).filter(x=>String(x.planStatus).toLowerCase()==='active').length.toString(),'Selon le statut du profil','♢','tone-green')}${statCard('Comptes bloqués',(d.records||[]).filter(x=>x.banned===true).length.toString(),'À vérifier','⛨','tone-gold')}${statCard('Solde cumulé visible',moneyText((d.records||[]).reduce((n,x)=>n+safeNumber(x.balance),0)),'Échantillon uniquement','💎','tone-purple')}</div>${serviceTable(d.records||[],[['NOM',x=>escapeHtml(x.name)],['UID',x=>`<code>${escapeHtml(x.uid)}</code>`],['E-MAIL',x=>escapeHtml(x.email||'—')],['OFFRE',x=>escapeHtml(x.planId||'—')],['STATUT',x=>serviceStatus(x.planStatus)],['SOLDE',x=>moneyText(x.balance)],['BLOQUÉ',x=>x.banned?'Oui':'Non']],'Aucun compte trouvé dans l’échantillon.')}`;
  }
  if (section === 'tasks') {
    const pending = (d.submissions || []).filter(x=>['pending','processing'].includes(x.status));
    const waiting = pending.filter(x=>x.status==='pending');
    const processing = pending.filter(x=>x.status==='processing');
    const canReview = hasPermission('msdn.tasks.review');
    const taskRows = d.tasks || [];
    const diffHtml = renderDiffuseurReviews(d.diffuseurSubmissions || []);
    const proofCards = pending.map(x=>`<article class="service-record"><div class="service-record-head"><div><strong>${serviceRecordTitle(x)}</strong><small>UID membre : ${escapeHtml(x.uid)} · ${dateTimeText(x.createdAt)}</small></div>${serviceStatus(x.status)}</div><p>${escapeHtml(x.proof || x.description || 'Aucun commentaire fourni')}</p><div class="service-meta"><span>Récompense : <b>${moneyText(x.reward)}</b></span><span>ID preuve : <code>${escapeHtml(x.id)}</code></span></div><div class="service-actions">${x.proofUrl?`<a class="small-btn" href="${safeHref(x.proofUrl)}" target="_blank" rel="noopener noreferrer">Voir l’image / preuve</a>`:''}${x.proofVideoUrl?`<a class="small-btn" href="${safeHref(x.proofVideoUrl)}" target="_blank" rel="noopener noreferrer">Voir la vidéo</a>`:''}${x.status==='processing'?'<span class="permission-readonly">Validation en cours — réessaie si elle reste bloquée plus de 2 minutes.</span>':canReview?`<button class="small-btn btn-approve" data-task-review="approve" data-uid="${escapeHtml(x.uid)}" data-id="${escapeHtml(x.id)}"${Number.isFinite(Number(x.declaredViews))?` data-declared="${Number(x.declaredViews)}" data-rate="${Number(x.perView)||0}" data-tier="${escapeHtml(String(x.memberTier||''))}"`:''}>Approuver</button><button class="small-btn btn-reject" data-task-review="reject" data-uid="${escapeHtml(x.uid)}" data-id="${escapeHtml(x.id)}">Refuser</button>`:'<span class="permission-readonly">Validation non autorisée</span>'}</div></article>`).join('');
    return `${pageHeading('OPÉRATIONS MEMBRES','Missions & preuves','Examine les preuves envoyées depuis l’espace utilisateur. Les crédits sont effectués côté serveur et une seule fois.')}${diffHtml}<div class="stat-grid">${statCard('Missions publiées',String(taskRows.length),'publicTasks','☷','tone-blue')}${statCard('Preuves en attente',String(waiting.length),'À examiner','✓','tone-gold')}${statCard('En cours de traitement',String(processing.length),'Verrou de validation temporaire','◷','tone-purple')}${statCard('Soumissions chargées',String((d.submissions||[]).length),'Historique récent','📚','tone-purple')}${statCard('Droit de validation',canReview?'Accordé':'Non accordé','Permission msdn.tasks.review','⛨','tone-green')}</div>${serviceInfo('Règle de validation','Une approbation crédite taskBalance via une transaction Firebase et taskRewardIds empêche un second crédit. Le montant est visible dans l’application membre et ajouté au solde retirable. Le versement mobile money n’est pas automatique : le membre demande un retrait, puis le fondateur confirme le paiement réellement effectué avec sa référence. Un refus exige un motif.')}<section class="panel"><div class="panel-head"><div><h3>Preuves en attente</h3><p>${pending.length} demande(s) visible(s)</p></div><span class="status-pill status-pending">À examiner</span></div><div class="panel-body">${proofCards || '<div class="empty-state"><div class="empty-icon">✓</div><h3>Aucune preuve en attente</h3><p>Les nouvelles soumissions apparaîtront ici.</p></div>'}</div></section><section class="panel"><div class="panel-head"><div><h3>Missions publiées</h3><p>Catalogue public chargé depuis Firebase.</p></div></div>${serviceTable(taskRows,[['MISSION',x=>serviceRecordTitle(x)],['RÉCOMPENSE',x=>moneyText(x.reward)],['PUBLIC',x=>escapeHtml(x.audience||'all')],['STATUT',x=>serviceStatus(x.status)],['ACTIVITÉ',x=>x.active===true?'Active':'Inactive']])}</section>`;
  }
  if (section === 'media') {
    const c = d.cloudinary || {};
    const usage = c.usage || {};
    const assets = c.assets || [];
    const bytes = n => {
      const v = Number(n) || 0;
      if (v < 1024) return `${v} o`;
      if (v < 1048576) return `${(v / 1024).toFixed(1)} Ko`;
      return `${(v / 1048576).toFixed(1)} Mo`;
    };
    const quotaRows = Object.entries(d.quotas || {}).map(([key, limit]) => ({ key, limit, used: d.reservations?.[key] || 0 }));
    const imageAiAssessment = asset => {
      const metadataText = [asset.publicId, asset.originalFilename, ...(asset.tags || []), JSON.stringify(asset.context || {}), JSON.stringify(asset.metadata || {})].join(' ').toLowerCase();
      const markers = ['midjourney','dall-e','dalle','stable diffusion','stable-diffusion','flux ai','leonardo ai','ideogram','firefly','generated by ai','ai generated','openai image'];
      const hits = markers.filter(marker => metadataText.includes(marker));
      return hits.length ? { label: 'Indice IA possible (métadonnées uniquement)', detail: hits.join(', '), state: 'suspect' } : { label: 'Non déterminé', detail: 'Aucun marqueur IA lisible dans les métadonnées reçues. L’outil ne lit pas les pixels et ne prouve ni l’origine IA ni l’origine humaine.', state: 'unknown' };
    };
    const assetTable = serviceTable(assets, [
      ['APERÇU', x => x.secureUrl ? (x.resourceType === 'video' ? `<video class="msdn-cloud-preview" controls preload="none" playsinline><source src="${safeHref(x.secureUrl)}"></video><a href="${safeHref(x.secureUrl)}" target="_blank" rel="noopener noreferrer">Ouvrir la vidéo</a>` : `<a href="${safeHref(x.secureUrl)}" target="_blank" rel="noopener noreferrer"><img class="msdn-cloud-preview" src="${safeHref(x.secureUrl)}" alt="Aperçu du média" loading="lazy"></a>`) : '—'],
      ['PUBLIC ID', x => `<code>${escapeHtml(x.publicId)}</code><br><small>${escapeHtml(x.originalFilename || '')}</small>`],
      ['TYPE', x => escapeHtml(x.resourceType)],
      ['FORMAT', x => escapeHtml(x.format)],
      ['ANALYSE IA INDICATIVE', x => { const a = imageAiAssessment(x); return `<span class="ai-review ai-review-${a.state}">${escapeHtml(a.label)}</span><small class="ai-review-detail">${escapeHtml(a.detail)}</small>`; }],
      ['TAILLE', x => bytes(x.bytes)],
      ['DATE', x => escapeHtml(x.createdAt || '—')]
    ]);
    const usageCards = usage.storage ? `<div class="stat-grid">${statCard('Stockage', bytes(usage.storage.usage), 'Quota Cloudinary', '▧', 'tone-blue')}${statCard('Bande passante', bytes(usage.bandwidth?.usage), 'Utilisation', '⇧', 'tone-gold')}${statCard('Crédits', String(usage.credits?.usage ?? '—'), 'Consommation', '💎', 'tone-green')}${statCard('Plan', String(usage.plan || '—'), 'Compte Cloudinary', '▣', 'tone-purple')}</div>` : '<p class="muted">Les métriques détaillées ne sont pas disponibles pour cette session.</p>';
    return `${pageHeading('STOCKAGE & MÉDIAS', 'Cloudinary', 'Supervision du stockage de photos et vidéos utilisé par les services MSDN.')}
      <div class="stat-grid">${statCard('Connexion Cloudinary', c.configured ? 'Configurée' : 'Non configurée', 'État API Admin', '▧', c.configured ? 'tone-green' : 'tone-gold')}${statCard('Ressources listées', String(assets.length), 'Derniers médias dans msdn/', '📚', 'tone-blue')}${statCard('Quotas preuves', `${d.reservations?.proof || 0} / ${d.quotas?.proof || 20}`, 'Réservations visibles', '◎', 'tone-purple')}${statCard('Quotas vidéos', `${d.reservations?.proofvideo || 0} / ${d.quotas?.proofvideo || 10}`, 'Réservations visibles', '🎬', 'tone-green')}</div>
      ${c.message ? serviceInfo('État Cloudinary', c.message, 'warning') : ''}
      <section class="panel"><div class="panel-head"><div><h3>Quotas journaliers connus</h3><p>Limites actuellement définies pour les médias MSDN.</p></div></div><div class="panel-body">${quotaRows.map(x => `<div class="quota-line"><strong>${escapeHtml(x.key)}</strong><div class="metric-bar"><span style="width:${Math.min(100, x.used / Math.max(1, x.limit) * 100)}%"></span></div><small>${x.used} / ${x.limit}</small></div>`).join('')}<div class="permission-readonly">${escapeHtml(d.reservationsScope||'Échantillon des réservations')} · Dossiers : ${(d.folders || []).map(escapeHtml).join(' · ')}</div></div></section>
      <section class="panel"><div class="panel-head"><div><h3>Utilisation du compte Cloudinary</h3><p>Valeurs retournées par Cloudinary Admin API.</p></div></div><div class="panel-body">${usageCards}</div></section>
      <section class="panel"><div class="panel-head"><div><h3>Photos, couvertures et tutoriels vidéo</h3><p>Aperçu direct des médias Cloudinary. L’indice IA utilise uniquement les métadonnées disponibles : il ne peut pas certifier l’origine réelle d’une image.</p></div></div>${assetTable}</section>`;
  }
  const tableFor = (rows, cols, heading, note='') => `<section class="panel"><div class="panel-head"><div><h3>${escapeHtml(heading)}</h3><p>${escapeHtml(note || `${rows.length} élément(s) chargés.`)}</p></div></div>${serviceTable(rows,cols)}</section>`;
  const titleCol = [['ÉLÉMENT',x=>serviceRecordTitle(x)]];
  if (section === 'payments') return `${pageHeading('FINANCES MSDN',title,description)}${serviceInfo('Consultation sécurisée','KomiPay et MoneyFusion sont suivis séparément selon le prestataire enregistré sur chaque commande. Cet écran est consultatif : il ne peut ni confirmer ni modifier une transaction.')}<div class="stat-grid">${statCard('Paiements',String(d.payments?.length||0),'Demandes récentes','💎','tone-blue')}${statCard('Dépôts',String(d.deposits?.length||0),'Demandes récentes','⇧','tone-green')}</div>${tableFor(d.payments||[],[['MEMBRE',x=>escapeHtml(x.name||x.uid||'—')],['RÉFÉRENCE',x=>escapeHtml(x.reference||x.id)],['MONTANT',x=>moneyText(x.amount)],['PRESTATAIRE',x=>escapeHtml(String(x.provider||((x.methodCode==='moneyfusion'||String(x.method||'').toLowerCase().includes('moneyfusion'))?'MoneyFusion':'KomiPay')))],['MOYEN',x=>escapeHtml(x.method||x.methodCode||'—')],['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]],'Paiements KomiPay / MoneyFusion')}${tableFor(d.deposits||[],[['MEMBRE',x=>escapeHtml(x.name||x.uid||'—')],['RÉFÉRENCE',x=>escapeHtml(x.reference||x.id)],['MONTANT',x=>moneyText(x.amount)],['PRESTATAIRE',x=>escapeHtml(String(x.provider||((x.methodCode==='moneyfusion'||String(x.method||'').toLowerCase().includes('moneyfusion'))?'MoneyFusion':'KomiPay')))],['MOYEN',x=>escapeHtml(x.method||x.methodCode||'—')],['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]],'Dépôts portefeuille · KomiPay / MoneyFusion')}`;
  if (section === 'subscriptions') return `${pageHeading('OFFRES & ABONNEMENTS',title,description)}${serviceInfo('Synchronisation MSDN','Les statuts et les demandes sont lus dans msdn/v3. L’activation d’un abonnement doit rester liée à la confirmation serveur du paiement.')}${hasPermission('msdn.passes.manage')?planAccessFormHtml(d.plans||{}):''}<section class="panel"><div class="panel-head"><div><h3>Plans et tarifs configurés</h3><p>Valeurs actuelles de Firebase.</p></div></div><pre class="json-preview">${escapeHtml(JSON.stringify(d.plans||{},null,2))}</pre></section>${tableFor(d.members||[],[['MEMBRE',x=>escapeHtml(x.name)],['UID',x=>`<code>${escapeHtml(x.uid)}</code>`],['OFFRE',x=>escapeHtml(x.planId||'—')],['STATUT',x=>serviceStatus(x.planStatus)],['EXPIRATION',x=>dateTimeText(x.expiresAt)]],'Abonnements des membres')}${tableFor(d.requests||[],[['MEMBRE',x=>escapeHtml(x.name||x.uid||'—')],['OFFRE',x=>escapeHtml(x.planId||x.plan||'—')],['MONTANT',x=>moneyText(x.amount)],['PRESTATAIRE',x=>escapeHtml(String(x.provider||((x.methodCode==='moneyfusion'||String(x.method||'').toLowerCase().includes('moneyfusion'))?'MoneyFusion':'KomiPay')))],['MOYEN',x=>escapeHtml(x.method||x.methodCode||'—')],['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]],'Demandes d’abonnement · KomiPay / MoneyFusion')}`;
  if (section === 'withdrawals') return `${pageHeading('PORTEFEUILLE MSDN',title,description)}${serviceInfo('Opérations financières protégées','Cette rubrique affiche les demandes. L’approbation, le refus et la confirmation de paiement doivent utiliser le circuit retrait sécurisé avec contrôle TOTP et journal côté serveur.')}<div class="stat-grid">${statCard('Demandes chargées',String(d.records?.length||0),'Échantillon récent','⇧','tone-blue')}${statCard('En attente',String((d.records||[]).filter(x=>['submitted','pending','pending_review'].includes(x.status)).length),'À traiter','◷','tone-gold')}${statCard('Montant demandé',moneyText((d.records||[]).reduce((n,x)=>n+safeNumber(x.amount),0)),'Somme de l’échantillon','💎','tone-green')}${statCard('En attente de versement',String((d.records||[]).filter(x=>x.status==='approved').length),'Statut approuvé','✓','tone-purple')}</div>${withdrawalActionPanel(d.records||[])}${tableFor(d.records||[],[['MEMBRE',x=>escapeHtml(x.name||x.uid||'—')],['MONTANT',x=>moneyText(x.amount)],['FRAIS',x=>moneyText(x.fee)],['NET',x=>moneyText(x.net)],['MODE',x=>escapeHtml(x.method||'—')],['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]],'Demandes de retrait')}`;
  if (section === 'content') {
    const groups = [
      ['trainings','Formations','msdn.trainings.read','msdn.trainings.manage','Créer et publier des formations avec couverture, vidéo, pass requis et ordre.'],
      ['videos','Tutoriels & vidéos','msdn.videos.read','msdn.videos.manage','Ajouter les vidéos (YouTube ou fichier Cloudinary), choisir miniature, catégorie et format, puis publier dans la vidéothèque Membres.'],
      ['ebooks','E-books','msdn.ebooks.read','msdn.ebooks.manage','Gérer les livres des fondateurs et les publications des membres.']
    ];
    const cards = groups.map(([route,label,read,write,detail]) => {
      const rows = d.catalogues?.[route] || [];
      const allowed = hasPermission(read) || hasPermission(write) || hasPermission('msdn.content.manage');
      return `<article class="content-hub-card"><div class="content-hub-top"><span class="content-hub-icon">${route==='trainings'?'📚':route==='videos'?'🎬':'🧾'}</span><span class="content-hub-count">${rows.length} fiche(s)</span></div><h3>${escapeHtml(label)}</h3><p>${escapeHtml(detail)}</p>${allowed?`<button class="btn btn-primary" data-route="${route}">Ouvrir la gestion →</button>`:'<span class="permission-readonly">Permission non attribuée</span>'}</article>`;
    }).join('');
    return `${pageHeading('RESSOURCES PÉDAGOGIQUES','Catalogue central',description)}${serviceInfo('Une seule source, plusieurs routes','Les contenus membres et fondateurs sont réunis à partir des chemins Firebase V63 et historiques. Utilise les rubriques ci-dessous pour ajouter, prévisualiser, modifier, archiver ou retirer les contenus. Le retrait masque la publication sans effacer son historique.')}<div class="content-hub-grid">${cards}</div><section class="panel"><div class="panel-head"><div><h3>Liens Chariow</h3><p>Liens de boutique et de portail enregistrés dans les paramètres MSDN.</p></div></div><div class="panel-body"><p>Boutique : ${d.chariow?.storeUrl?`<a href="${safeHref(d.chariow.storeUrl)}" target="_blank" rel="noopener noreferrer">Ouvrir la boutique</a>`:'Non configurée'}</p><p>Portail : ${d.chariow?.portalUrl?`<a href="${safeHref(d.chariow.portalUrl)}" target="_blank" rel="noopener noreferrer">Ouvrir le portail</a>`:'Non configuré'}</p></div></section>`;
  }
  if (section === 'marketplace') {
    cachedMarketplaceItems = d.items || [];
    const canModerate = hasPermission('msdn.marketplace.manage');
    const productCards = cachedMarketplaceItems.map(x => `<article class="service-record">${x.image?`<a class="marketplace-photo" href="${safeHref(x.image)}" target="_blank" rel="noopener noreferrer"><img src="${safeHref(x.image)}" alt="Photo de ${escapeHtml(x.title||'produit')}" loading="lazy" decoding="async"></a>`:''}<div class="service-record-head"><div><strong>${escapeHtml(x.title||'Produit sans titre')}</strong><small>Vendeur : ${escapeHtml(x.sellerName||x.ownerUid||x.sellerUid||'—')} · UID : ${escapeHtml(x.ownerUid||x.sellerUid||x.uid||'—')}</small></div>${serviceStatus(x.status|| (x.active===false?'archived':'published'))}</div><p>${escapeHtml(x.description||'')}</p><div class="service-meta"><span>Prix : <b>${moneyText(x.price)}</b></span><span>ID : <code>${escapeHtml(x.id)}</code></span></div>${canModerate?`<div class="service-actions"><button class="small-btn" data-marketplace-action="edit" data-id="${escapeHtml(x.id)}">Modifier</button><button class="small-btn btn-reject" data-marketplace-action="remove" data-id="${escapeHtml(x.id)}">Retirer de la Marketplace</button></div>`:'<span class="permission-readonly">Consultation uniquement</span>'}</article>`).join('');
    return `${pageHeading('COMMERCE MSDN',title,description)}${serviceInfo('Modération des publications','Les publications membres peuvent être modifiées ou retirées par les personnes autorisées. Le retrait est réversible : la fiche et son historique sont conservés pour audit.')}<section class="panel"><div class="panel-head"><div><h3>Publications des membres</h3><p>${cachedMarketplaceItems.length} publication(s) chargée(s).</p></div></div><div class="panel-body">${productCards||'<div class="empty-state"><h3>Aucune publication</h3><p>Les nouvelles annonces apparaîtront ici.</p></div>'}</div></section>${tableFor(d.orders||[],[['COMMANDE',x=>escapeHtml(x.orderId||x.id)],['MEMBRE',x=>escapeHtml(x.name||x.uid||'—')],['TOTAL',x=>moneyText(x.total||x.amount)],['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]],'Commandes Marketplace')}${tableFor(d.requests||[],titleCol.concat([['MEMBRE',x=>escapeHtml(x.uid)],['STATUT',x=>serviceStatus(x.status)]]),'Demandes de produits')}`;
  }
  if (section === 'marketing') {
    const canManage = hasPermission('msdn.marketing.manage');
    const campaignCards = (d.campaigns||[]).filter(x=>x.status!=='archived').map(x=>`<article class="service-record">${(!(Number(x.budget)>0))?'<p class="small" style="color:#0B1F44">⚠️ Budget Diffuseur non défini : aucune preuve Diffuseur de cette campagne ne pourra être payée. Modifie la campagne pour fixer un budget.</p>':''}<div class="service-record-head"><div><strong>${escapeHtml(x.title||'Campagne sans titre')}</strong><small>${escapeHtml(x.channel||'Canal non précisé')} · ${dateTimeText(x.createdAt)}</small></div>${serviceStatus(x.status||'published')}</div><p>${escapeHtml(x.description||'')}</p><div class="service-meta"><span>Audience : <b>${escapeHtml(x.audience||'Tous les membres')}</b></span><span>${x.startDate?`Début : ${escapeHtml(x.startDate)}`:'Sans date de début'}</span></div>${x.imageUrl?`<p><a href="${safeHref(x.imageUrl)}" target="_blank" rel="noopener noreferrer">Voir le visuel ↗</a></p>`:''}${x.targetUrl?`<p><a href="${safeHref(x.targetUrl)}" target="_blank" rel="noopener noreferrer">Ouvrir le lien de campagne ↗</a></p>`:''}${canManage?`<div class="service-actions"><button type="button" class="small-btn" data-campaign-archive="${escapeHtml(x.id)}">Archiver</button><button type="button" class="small-btn btn-reject" data-campaign-delete="${escapeHtml(x.id)}">Supprimer</button></div>`:'<span class="permission-readonly">Consultation uniquement</span>'}</article>`).join('');
    const form = canManage ? `<section class="panel"><div class="panel-head"><div><h3>＋ Ajouter une campagne</h3><p>Publie une campagne officielle : elle apparaît dans l’espace Marketing puis dans Diffuseur, avec son budget, son canal, son audience, ses dates et ses consignes. Elle ne doit pas être traitée comme une Tâche membre. Les récompenses sont créditées uniquement après validation d’une preuve.</p></div><span class="status-pill status-active">Gestion autorisée</span></div><div class="panel-body"><form id="founder-campaign-form" class="modal-form"><div class="form-grid"><div class="field full"><label>Nom de la campagne</label><input name="title" required minlength="3" maxlength="120" placeholder="Ex. Semaine de découverte MSDN"></div><div class="field full"><label>Description</label><textarea name="description" rows="4" required maxlength="1800" placeholder="Explique l’objectif et les informations utiles…"></textarea></div><div class="field"><label>Canal</label><select name="channel"><option value="all">Tous les canaux</option><option value="whatsapp">WhatsApp</option><option value="telegram">Telegram</option><option value="tiktok">TikTok</option><option value="facebook">Facebook</option><option value="website">Site MSDN</option></select></div><div class="field"><label>Audience</label><select name="audience"><option value="all">Tous les membres</option><option value="starter">Starter et plus</option><option value="vip">VIP</option></select></div><div class="field"><label>Récompense par mission (FCFA)</label><input name="reward" type="number" min="0" max="1000000" step="1" value="0" required><small class="muted">Versée uniquement après validation de la preuve par le Fondateur.</small></div><div class="field"><label>Budget Diffuseur (FCFA)</label><input name="budget" type="number" min="0" max="100000000" step="1" value="0"><small class="muted">Montant maximum payable aux membres pour cette campagne. 0 = mode manuel : le Fondateur saisit les vues vérifiées et le montant est calculé au tarif affiché.</small></div><div class="field"><label>Date de début (facultatif)</label><input name="startDate" type="date"></div><div class="field"><label>Date de fin (facultatif)</label><input name="endDate" type="date"></div><div class="field"><label>Renouvellement</label><select name="cycle"><option value="once">Une seule fois (une preuve par membre)</option><option value="daily">Chaque jour (une preuve par membre et par jour)</option></select></div><div class="field full"><label>Lien de destination HTTPS (facultatif)</label><input name="targetUrl" type="url" maxlength="500" placeholder="https://…"></div><div class="field full"><label>Visuel de campagne (facultatif · JPG, PNG ou WebP)</label><input id="founder-campaign-image" type="file" accept="image/jpeg,image/png,image/webp"><input type="hidden" name="imageUrl"><div id="founder-campaign-image-preview" class="msdn-media-preview"><span>Aucun visuel sélectionné</span></div></div><div class="field"><label>Publication</label><select name="status"><option value="published">Publier maintenant</option><option value="draft">Enregistrer en brouillon</option></select></div></div><div class="modal-actions"><button type="submit" class="btn btn-pri">Enregistrer la campagne</button></div><p id="founder-campaign-message" class="field-hint" aria-live="polite"></p></form></div></section>` : serviceInfo('Création non autorisée','Tu peux consulter les campagnes. Pour en ajouter, le propriétaire doit accorder la permission « Gérer les campagnes ».');
    setTimeout(bindFounderCampaigns,0);
    setTimeout(bindFounderProjects,0);
    const learningCenter = `
      <section class="msdn-marketing-hero">
        <div class="msdn-marketing-hero-copy">
          <span class="msdn-marketing-eyebrow">MSDN ACADEMY · MARKETING CENTER</span>
          <h2>Attirer. Convaincre. Vendre.</h2>
          <p>Le marketing regroupe les techniques qui permettent de faire connaître un produit, d’attirer des clients et de vendre davantage. En clair : trouver les bonnes personnes, présenter une offre utile et leur donner envie de l’acheter.</p>
          <div class="msdn-marketing-tags"><span>Stratégie</span><span>Publicité</span><span>Ventes</span><span>Fidélisation</span></div>
        </div>
        <div class="msdn-marketing-hero-art" aria-hidden="true"><div class="msdn-marketing-orbit">MSDN</div><span class="orbit-dot dot-a">↗</span><span class="orbit-dot dot-b">◎</span><span class="orbit-dot dot-c">FCFA</span></div>
      </section>
      <section class="msdn-marketing-learning">
        <div class="msdn-marketing-section-head"><div><span class="msdn-marketing-eyebrow">APPRENDRE · 5 ÉTAPES</span><h3>Comment fonctionne le marketing ?</h3><p>Une méthode simple à appliquer pour une formation, un produit ou un service.</p></div></div>
        <div class="msdn-marketing-steps">
          <article><span>01</span><b>Étudier le marché</b><p>Comprendre le besoin, les clients et les offres déjà disponibles.</p></article>
          <article><span>02</span><b>Trouver les clients</b><p>Définir les personnes qui ont réellement besoin du produit.</p></article>
          <article><span>03</span><b>Faire connaître l’offre</b><p>Publier des messages et visuels sur WhatsApp, Facebook ou TikTok.</p></article>
          <article><span>04</span><b>Convaincre</b><p>Expliquer les avantages, répondre aux questions et rassurer.</p></article>
          <article><span>05</span><b>Vendre et suivre</b><p>Confirmer la commande, accompagner le client et mesurer les résultats.</p></article>
        </div>
      </section>
      <section class="msdn-marketing-learning">
        <div class="msdn-marketing-section-head"><div><span class="msdn-marketing-eyebrow">LES PRINCIPALES MÉTHODES</span><h3>Les formes de marketing</h3></div></div>
        <div class="msdn-marketing-types">
          <article><span>🌐</span><b>Marketing digital</b><p>Promouvoir une offre sur Internet et les réseaux sociaux.</p></article>
          <article><span>💬</span><b>Marketing WhatsApp</b><p>Informer, échanger avec les prospects et assurer le suivi.</p></article>
          <article><span>🤝</span><b>Marketing d’affiliation</b><p>Des partenaires recommandent une offre et peuvent recevoir une commission selon des règles définies.</p></article>
          <article><span>✍️</span><b>Marketing de contenu</b><p>Publier des conseils, démonstrations et témoignages utiles.</p></article>
          <article><span>📢</span><b>Publicité payante</b><p>Diffuser une annonce avec un budget et une audience ciblée.</p></article>
          <article><span>🔗</span><b>Parrainage</b><p>Encourager les clients satisfaits à recommander le service.</p></article>
        </div>
      </section>
      <section class="msdn-marketing-example">
        <div><span class="msdn-marketing-eyebrow">EXEMPLE SIMPLE · MSDN</span><h3>Comprendre les résultats d’une campagne</h3><p>Une formation coûte <strong>5 000 FCFA</strong>. Sur 100 personnes qui voient l’annonce, 20 demandent des informations et 5 achètent.</p><small>Exemple pédagogique, pas une promesse de résultat.</small></div>
        <div class="msdn-marketing-example-stats"><div><small>Vues</small><b>100</b></div><div><small>Intéressés</small><b>20</b></div><div><small>Achats</small><b>5</b></div><div class="revenue"><small>Ventes totales</small><b>25 000 <em>FCFA</em></b></div></div>
      </section>
      <section class="msdn-marketing-learning">
        <div class="msdn-marketing-section-head"><div><span class="msdn-marketing-eyebrow">OUTILS DU FONDATEUR</span><h3>Piloter l’activité marketing</h3><p>Accède aux espaces déjà disponibles dans le Founder Center. Les chiffres de ventes et commissions restent ceux confirmés par les modules concernés.</p></div></div>
        <div class="msdn-marketing-tools">
          ${quickCard('Campagnes','Créer, publier et archiver les campagnes MSDN.','📣','marketing-msdn')}
          ${quickCard('Membres','Consulter les comptes et suivre la communauté.','👥','members')}
          ${quickCard('Marketplace','Suivre les produits, commandes et demandes.','🛍️','marketplace')}
          ${quickCard('Commissions','Consulter les soldes et commissions disponibles.','💰','wallet-msdn')}
          ${quickCard('Partenariats & VCF','Gérer les demandes, les partenaires et le carnet VCF.','🤝','community')}
          ${quickCard('Skill-to-Job & Business OS','Suivre les opportunités et candidatures.','🚀','skill-to-job')}
        </div>
      </section>`;
    return `${pageHeading('CROISSANCE & COMMUNICATION','Espace Annonceur MSDN',description)}${learningCenter}${renderBusinessReviews(d.businessRequests)}${projectsPanel(d.projects || [], canManage)}<div class="stat-grid">${statCard('Campagnes actives',String((d.campaigns||[]).filter(x=>x.status!=='archived'&&x.status!=='draft').length),'Campagnes non archivées','📣','tone-blue')}${statCard('Brouillons',String((d.campaigns||[]).filter(x=>x.status==='draft').length),'À préparer','✎','tone-gold')}${statCard('Demandes de campagne',String((d.requests||[]).length),'Contacts / demandes reçues','◎','tone-green')}${statCard('Demandes Business',String((d.businessRequests||[]).length),'Demandes professionnelles','◇','tone-purple')}</div><div class="stat-grid">${statCard('Commandes enregistrées',String((d.orders||[]).length),'Commandes Marketplace récentes','🛒','tone-blue')}${statCard('Commissions enregistrées',String((d.commissions||[]).length),'Écritures d’affiliation récentes','🤝','tone-purple')}${statCard('Montant des commandes',moneyText((d.orders||[]).reduce((sum,x)=>sum+Math.max(0,safeNumber(x.total||x.amount||x.price)),0)),'Somme des commandes chargées, tous statuts','💰','tone-green')}${statCard('Commissions visibles',moneyText((d.commissions||[]).reduce((sum,x)=>sum+Math.max(0,safeNumber(x.amount||x.commission||x.value)),0)),'Somme des commissions chargées','♢','tone-gold')}</div>${form}<section class="panel"><div class="panel-head"><div><h3>Campagnes publiées</h3><p>${(d.campaigns||[]).filter(x=>x.status!=='archived').length} campagne(s) active(s).</p></div></div><div class="panel-body"><div class="campaign-grid">${campaignCards||'<div class="empty-state"><div class="empty-icon">◉</div><h3>Aucune campagne affichée</h3><p>Ajoute une campagne avec le formulaire ci-dessus. Les campagnes publiées apparaîtront ici et dans l’espace Membres.</p></div>'}</div></div></section>${tableFor(d.requests||[],[['CONTACT',x=>escapeHtml(x.name||x.fullName||x.uid||'—')],['CAMPAGNE',x=>serviceRecordTitle(x)],['MONTANT',x=>moneyText(x.amount)],['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]],'Prospects / demandes de campagne')}${tableFor(d.businessRequests||[],[['DEMANDE',x=>serviceRecordTitle(x)],['MEMBRE',x=>escapeHtml(x.name||x.uid||'—')],['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]],'Demandes clients Business')}${tableFor(d.orders||[],[['COMMANDE',x=>escapeHtml(x.orderId||x.id||'—')],['CLIENT',x=>escapeHtml(x.name||x.customerName||x.uid||'—')],['PRODUIT',x=>escapeHtml(x.productName||x.title||x.product||'—')],['VENTE',x=>moneyText(x.total||x.amount||x.price)],['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]],'Suivi des ventes Marketplace')}${tableFor(d.commissions||[],[['PARTENAIRE',x=>escapeHtml(x.name||x.referrerName||x.uid||'—')],['FILLEUL',x=>escapeHtml(x.referredName||x.referredUid||x.memberUid||'—')],['COMMISSION',x=>moneyText(x.amount||x.commission||x.value)],['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]],'Suivi des commissions d’affiliation')}`;
  }
  if (section === 'opportunities') {
    const canReview = hasPermission('msdn.opportunities.review');
    const applicationRows = (d.applications || []).map(x => {
      const next = { pending:['in_review','rejected'], in_review:['shortlisted','accepted','rejected'], shortlisted:['accepted','rejected'] }[String(x.status || 'pending')] || [];
      const labels = { in_review:'Examiner', shortlisted:'Présélectionner', accepted:'Accepter', rejected:'Refuser' };
      const actions = next.map(status => `<button class=\"small-btn ${status==='accepted'?'btn-approve':status==='rejected'?'btn-reject':''}\" data-opportunity-review=\"${status}\" data-opportunity=\"${escapeHtml(x.opportunityId)}\" data-candidate=\"${escapeHtml(x.candidateUid)}\">${labels[status]}</button>`).join('');
      return { ...x, reviewControls: canReview && x.consent === true && actions ? `<div class=\"service-actions\">${actions}</div>` : 'Lecture seule' };
    });
    return `${pageHeading('EMPLOI & ENTREPRENEURIAT',title,description)}${tableFor(d.opportunities||[],titleCol.concat([['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]]),'Opportunités publiées')}${serviceInfo('Traitement des candidatures',canReview?'Les changements de statut respectent les transitions autorisées et exigent le consentement du candidat.':'La permission de traitement des candidatures n’est pas accordée.')} ${tableFor(applicationRows,[['OPPORTUNITÉ',x=>escapeHtml(x.opportunityId)],['CANDIDAT UID',x=>`<code>${escapeHtml(x.candidateUid)}</code>`],['CONSENTEMENT',x=>x.consent===true?'Oui':'Non'],['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.updatedAt||x.createdAt)],['ACTIONS',x=>x.reviewControls]],'Candidatures Skill-to-Job')}`;
  }
  if (section === 'live') return `${pageHeading('DIFFUSION & COMMUNAUTÉ',title,description)}${liveVisibilityPanel(d.msLive||{})}${liveModerationPanel(d.lives||[])}${serviceInfo('Agora','Les identifiants Agora et certificats restent exclusivement côté serveur. Le classement créateur mensuel est calculé uniquement à partir des cadeaux réellement enregistrés et des revenus hôte confirmés dans la base ; les récompenses restent manuelles.')}<div class="stat-grid">${statCard('Lives',String(d.lives?.length||0),'Enregistrements récents','◉','tone-blue')}${statCard('Matchs',String(d.matches?.length||0),'Sessions / matchs','◇','tone-gold')}${statCard('Cadeaux reçus',String(d.gifts||0),'Événements enregistrés','✧','tone-purple')}${statCard('Créateurs classés',String(d.liveCreatorRanking?.length||0),'Classement du mois','🏆','tone-green')}</div>${tableFor(d.liveCreatorRanking||[],[['RANG',x=>String(x.rank||'—')],['CRÉATEUR',x=>escapeHtml(x.name||x.uid||'—')],['DIRECTS',x=>String(x.liveCount||0)],['CADEAUX',x=>String(x.gifts||0)],['REVENU HÔTE',x=>moneyText(x.earnings||0)]],'Top créateurs Live du mois')}${tableFor(d.lives||[],titleCol.concat([['STATUT',x=>serviceStatus(x.status)],['CRÉATEUR',x=>escapeHtml(x.hostName||x.uid||'—')]]),'Lives')}${tableFor(d.leaderboard||[],[['MEMBRE',x=>escapeHtml(x.name||x.uid||'—')],['POINTS',x=>escapeHtml(x.points??x.score??'—')],['RANG',x=>escapeHtml(x.rank??'—')]],'Classement communautaire')}`;
  if (section === 'community') return `${pageHeading('RÉSEAU & COMMUNAUTÉ',title,description)}${serviceInfo('Respect de la confidentialité',d.note||'Aucune conversation privée n’est exposée dans cette interface.')}<div class="stat-grid">${statCard('Profils professionnels',String(d.professionalProfiles||0),'Répertoire profil','◎','tone-blue')}${statCard('Entrées VCF',String(d.vcfDirectory?.length||0),'Répertoire visible','♧','tone-gold')}${statCard('Groupes de parrainage',String(d.referralGroups||0),'Groupes répertoriés','⇄','tone-green')}${statCard('Candidatures Partenaire',String(d.partnerApplications?.filter(x=>x.status==='pending').length||0),'À examiner','◆','tone-purple')}</div><section class="panel"><div class="panel-head"><div><h3>📇 Carnet VCF officiel des membres</h3><p>Publie le carnet de contacts partagé dans l’espace Membres. Le fichier est stocké dans Cloudflare R2, avec un transfert par morceaux jusqu’à 1 Go.</p></div></div>${d.vcfSharedFile?.fileName?`<div class="notice notice-success"><strong>${escapeHtml(d.vcfSharedFile.title||'Carnet officiel')}</strong><p>${escapeHtml(d.vcfSharedFile.fileName)} · ${Number(d.vcfSharedFile.contactCount||0).toLocaleString('fr-FR')} contacts · ${(Number(d.vcfSharedFile.sizeBytes||0)/1024/1024).toFixed(1)} Mo</p></div>`:'<div class="empty-state">Aucun carnet VCF officiel publié.</div>'}<form id="vcf-shared-upload-form" class="modal-form"><div class="field"><label>Titre du carnet</label><input name="title" maxlength="100" value="${escapeHtml(d.vcfSharedFile?.title||'Carnet de contacts officiel MSDN')}"></div><div class="field"><label>Fichier de contacts (.vcf)</label><input name="file" type="file" accept=".vcf,text/vcard" required></div><p class="field-hint">Limite : 1 Go (1 073 741 824 octets) et 200 000 000 contacts maximum. Le fichier est vérifié avant son envoi sécurisé par morceaux de 8 Mo.</p><button type="submit" class="btn btn-primary">Vérifier et publier le carnet VCF</button></form></section><section class="panel"><div class="panel-head"><div><h3>Candidatures Partenaire VIP</h3><p>Un VIP actif peut demander l’accès. Le Fondateur valide ou refuse la période initiale de 30 jours.</p></div></div>${(d.partnerApplications||[]).length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>MEMBRE</th><th>ACTIVITÉ</th><th>CONTACT</th><th>STATUT</th><th>ACTION</th></tr></thead><tbody>${(d.partnerApplications||[]).map(x=>`<tr><td><strong>${escapeHtml(x.name||x.uid)}</strong><small><code>${escapeHtml(x.uid)}</code></small></td><td><strong>${escapeHtml(x.businessName||'—')}</strong><small>${escapeHtml(x.industry||'—')} · ${escapeHtml(x.description||'')}</small></td><td>${escapeHtml(x.phone||'—')}</td><td>${serviceStatus(x.status)}</td><td>${x.status==='pending'&&currentAccess?.role==='owner'?`<button class="small-btn" data-partner-review="approve" data-uid="${escapeHtml(x.uid)}">Approuver</button> <button class="small-btn btn-reject" data-partner-review="reject" data-uid="${escapeHtml(x.uid)}">Refuser</button>`:'—'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state">Aucune candidature pour le moment.</div>'}</section><section class="panel"><div class="panel-head"><div><h3>Niveaux et cartes Partenaire</h3><p>Niveaux calculés à partir du nombre de filleuls : Bronze 0, Silver 5, Gold 15, Diamond 40. Les cartes sont affichées pour les partenaires approuvés. Chaque action est tracée dans l’historique d’audit.</p></div></div>${(d.partnerApplications||[]).filter(x=>x.status==='approved').length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>PARTENAIRE</th><th>NIVEAU</th><th>FILLEULS</th><th>CARTE</th><th>ACTIONS</th></tr></thead><tbody>${(d.partnerApplications||[]).filter(x=>x.status==='approved').map(x=>{const n=Number(x.referralsCount)||0;const lv=n>=40?'Diamond':n>=15?'Gold':n>=5?'Silver':'Bronze';return `<tr><td><strong>${escapeHtml(x.name||x.uid)}</strong><small><code>${escapeHtml(x.uid)}</code></small></td><td>${escapeHtml(lv)}</td><td>${n}</td><td>${x.partnerVerifiedBadge===false?'Suspendue':'Vérifiée'} · ID ${escapeHtml(String(x.uid||'').replace(/[^A-Za-z0-9]/g,'').slice(0,8).toUpperCase())}</td><td>${currentAccess?.role==='owner'?`<button class="small-btn" data-partner-level="${escapeHtml(x.uid)}" data-count="${n}">Filleuls</button> <button class="small-btn" data-partner-commission="${escapeHtml(x.uid)}">Commission</button> <button class="small-btn btn-reject" data-partner-card="${escapeHtml(x.uid)}" data-verified="${x.partnerVerifiedBadge===false?'true':'false'}">${x.partnerVerifiedBadge===false?'Rétablir':'Suspendre'} la carte</button>`:'—'}</td></tr>`}).join('')}</tbody></table></div>`:'<div class="empty-state">Aucun partenaire approuvé pour le moment.</div>'}</section><section class="panel"><div class="panel-head"><div><h3>Opportunités Partenaire</h3><p>Publie une mission professionnelle visible dans le Centre Partenaire des membres approuvés. Les candidatures se traitent dans la liste ci-dessus.</p></div></div>${currentAccess?.role==='owner'?`<div class="form-grid"><label>Titre<input id="oppTitle" maxlength="100"></label><label>Récompense (FCFA)<input id="oppReward" type="number" min="0" value="0"></label><label style="grid-column:1/-1">Description<textarea id="oppDesc" rows="3" maxlength="800"></textarea></label><label>Lien HTTPS facultatif<input id="oppLink" type="url" maxlength="250"></label><label>Date limite facultative<input id="oppDeadline" type="date"></label><button class="small-btn" type="button" data-partner-opp-save="new">Publier l’opportunité</button></div>`:'<p class="muted">Réservé au Fondateur principal.</p>'}${(d.partnerOpportunities||[]).length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>TITRE</th><th>RÉCOMPENSE</th><th>LIMITE</th><th>STATUT</th><th>ACTION</th></tr></thead><tbody>${(d.partnerOpportunities||[]).map(o=>`<tr><td><strong>${escapeHtml(o.title||'—')}</strong><small>${escapeHtml(String(o.description||'').slice(0,120))}</small></td><td>${escapeHtml(String(o.reward||0))} FCFA</td><td>${o.deadline?new Date(Number(o.deadline)).toLocaleDateString('fr-FR'):'—'}</td><td>${o.active===false?'Masquée':'Visible'}</td><td>${currentAccess?.role==='owner'?`<button class="small-btn" data-partner-opp-toggle="${escapeHtml(o.id)}" data-active="${o.active===false?'true':'false'}">${o.active===false?'Afficher':'Masquer'}</button> <button class="small-btn btn-reject" data-partner-opp-delete="${escapeHtml(o.id)}">Supprimer</button>`:'—'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state">Aucune opportunité publiée.</div>'}</section><section class="panel"><div class="panel-head"><div><h3>Signalements de sécurité</h3><p>Les membres peuvent signaler un contenu ou un vendeur. Chaque signalement est examiné par un responsable ; un signalement isolé ne suspend pas automatiquement un compte.</p></div></div>${(d.safetyReports||[]).filter(x=>x.status!=='reviewed').length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>CONTENU</th><th>CATÉGORIE</th><th>MOTIF</th><th>DATE</th><th>ACTION</th></tr></thead><tbody>${(d.safetyReports||[]).filter(x=>x.status!=='reviewed').map(x=>`<tr><td>${escapeHtml(x.targetType||'contenu')} · <code>${escapeHtml(x.targetId||x.targetKey||'')}</code><small>Signalé par ${escapeHtml(x.reporterUid||'—')}</small></td><td>${escapeHtml(x.category||'—')}</td><td>${escapeHtml(x.reason||'—')}</td><td>${dateTimeText(x.createdAt)}</td><td>${currentAccess?.role==='owner'?`<button class="small-btn" data-safety-review="1" data-target-key="${escapeHtml(x.targetKey)}" data-reporter-uid="${escapeHtml(x.reporterUid)}">Marquer examiné</button>`:'—'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state">Aucun signalement en attente.</div>'}</section>${tableFor(d.vcfDirectory||[],titleCol.concat([['CATÉGORIE',x=>escapeHtml(x.category||'—')],['VILLE',x=>escapeHtml(x.city||'—')],['STATUT',x=>serviceStatus(x.status)]]),'Annuaire VCF')}`;
  if (section === 'notifications') return `<div class="msdn-notifications-page">${pageHeading('COMMUNICATION MEMBRES',title,description)}${notificationHistoryHtml(d.announcements||[], currentAccess?.role==='owner')}<div class="stat-grid">${statCard('Annonces',String(d.announcements?.length||0),'Annonces membre','◉','tone-blue')}${statCard('Applications sociales',String(Object.keys(d.socialLinks||{}).length),'Liens configurés','◎','tone-gold')}${statCard('Catalogue apps',String(d.apps?.length||0),'Références','▣','tone-green')}${statCard('Alertes sur téléphone','État détaillé','Membres · MS CHOP · Delivery','✉','tone-purple')}</div>${currentAccess?.role==='owner'?`<section class="panel"><div class="panel-head"><div><h3>Centre de notifications</h3><p>Choisis une seule application. Chaque alerte reste dans son espace et ouvre directement la page concernée.</p></div><button class="btn btn-sec" type="button" id="push-status-refresh">Actualiser l’état</button></div><div class="stat-grid" id="push-status-cards"><div class="stat-card"><b>État en cours de vérification</b><small>Les données apparaîtront après connexion aux services.</small></div></div><div class="panel-body"><div id="push-status-message" class="notice">Vérification de la configuration Web Push…</div><div id="push-failure-details" class="field-hint" aria-live="polite"></div></div><form id="push-notification-form" class="form-grid"><div class="field"><label>Plateforme destinataire</label><select name="platform"><option value="members">MSDN Membres uniquement</option><option value="shop">MS CHOP uniquement</option><option value="delivery">MSDN Delivery uniquement</option></select><small class="muted">Seuls les utilisateurs abonnés à l’application choisie recevront cette alerte.</small></div><div class="field"><label>Titre</label><input name="title" maxlength="120" required placeholder="MS Digital Network"></div><div class="field"><label>Lien interne</label><input name="url" maxlength="500" value="" placeholder="Laisser vide pour utiliser le lien par défaut de la plateforme"></div><div class="field full"><label>Message</label><textarea name="message" maxlength="240" required placeholder="Écris ton message (240 caractères maximum)…"></textarea></div><div class="field full"><div class="inbox-head-actions"><button class="btn btn-primary" type="submit" disabled>Envoyer aux appareils abonnés</button><button class="btn btn-sec" type="button" id="push-test-send" disabled>Envoyer une notification test</button></div><small class="muted">L’état est vérifié séparément pour Membres, MS CHOP et Delivery. Les boutons s’activent uniquement pour l’application réellement configurée.</small></div></form><section class="panel push-schedule-panel"><div class="panel-head"><div><h3>Programmer des notifications</h3><p>Prépare une alerte et choisis plusieurs dates et heures. Elle sera envoyée automatiquement à l’application sélectionnée.</p></div></div><div class="panel-body"><form id="push-schedule-form" class="form-grid"><div class="field full"><label>Application destinataire</label><select name="platform" required><option value="members">MSDN Membres</option><option value="shop">MS CHOP</option><option value="delivery">MSDN DELIVERY</option></select><small class="muted">La programmation sera envoyée uniquement par le Worker de cette application.</small></div><div class="field full"><label>Sujet à faire rédiger par l’assistant IA</label><input name="topic" maxlength="400" placeholder="Ex. : nouvelle version de MS CHOP disponible"></div><div class="field full"><button class="btn btn-sec" type="button" id="push-ai-compose">✧ Rédiger une notification avec l’IA</button></div><div class="field full"><label>Titre de la notification</label><input name="title" maxlength="120" required placeholder="Titre court et clair"></div><div class="field full"><label>Message à envoyer</label><textarea name="message" maxlength="240" required placeholder="Le message qui sera envoyé aux abonnés de cette application…"></textarea><small class="muted">Tu peux modifier le titre et le message proposés par l’IA avant de programmer.</small></div><div class="field full"><label>Lien interne (facultatif)</label><input name="url" maxlength="500" placeholder="Laisser vide pour ouvrir la page Notifications de l’application choisie"><small class="muted">Le lien est contrôlé côté serveur et doit appartenir à l’application sélectionnée.</small></div><div class="field full"><label>Dates et heures de diffusion</label><div id="push-schedule-dates"><div class="push-schedule-date-row"><input class="push-schedule-date" type="datetime-local" required><span class="field-hint">Date 1</span></div></div><button class="btn btn-sec" type="button" id="push-schedule-add-date">＋ Ajouter une date</button><small class="muted">Jusqu’à 10 dates. Les heures sont celles de ton téléphone. Le Worker vérifie les envois toutes les 5 minutes : un léger décalage est possible.</small></div><div class="field full"><button class="btn btn-primary" type="submit" disabled>Programmer les notifications</button><small class="muted">Le bouton s’active après la vérification de l’application destinataire.</small></div></form><div id="push-schedule-list" class="push-schedule-list" aria-live="polite"><p class="field-hint">Lecture des programmations enregistrées…</p></div></div></section></section>`:serviceInfo('Notifications Chrome','La consultation est autorisée selon les permissions. L’envoi de notifications est réservé au fondateur principal.')}${tableFor((d.announcements||[]).map(x=>({...x,deleteControl:currentAccess?.role==='owner'?`<button type="button" class="small-btn btn-reject" data-announcement-delete="${escapeHtml(x.id)}">Supprimer</button>`:'Lecture seule'})),titleCol.concat([['DATE',x=>dateTimeText(x.createdAt)],['ACTIONS',x=>x.deleteControl]]),'Annonces membres')}</div>`;
  if (section === 'applications') return `${pageHeading('ÉCOSYSTÈME NUMÉRIQUE',title,description,hasPermission('apps.manage')?'<button class="btn btn-primary" data-action="create-record" data-collection="apps">＋ Ajouter une application</button>':'')}${tableFor(d.apps||[],titleCol.concat([['CATÉGORIE',x=>escapeHtml(x.category||'—')],['VERSION',x=>escapeHtml(x.version||'—')],['STATUT',x=>serviceStatus(x.status)],['LIEN',x=>x.url?`<a href="${safeHref(x.url)}" target="_blank" rel="noopener noreferrer">Ouvrir</a>`:'—']]),'Catalogue App Center')}${tableFor(d.applications||[],titleCol.concat([['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]]),'Demandes reçues')}`;
  if (section === 'logs') return `${pageHeading('CONTRÔLE INTERNE',title,description)}${serviceTable(d.records||[],[['DATE',x=>dateTimeText(x.createdAt)],['ACTEUR',x=>`<code>${escapeHtml(x.actorUid||'—')}</code>`],['ACTION',x=>`<strong>${escapeHtml(x.action||'—')}</strong>`],['CIBLE',x=>escapeHtml(x.targetUid||x.targetType||'—')],['MONTANT',x=>moneyText(x.amount)]],'Aucun événement MSDN enregistré.')}`;
  if (section === 'wallet') return `${pageHeading('FINANCES MEMBRES',title,description)}${serviceInfo('Lecture seule','Les soldes, demandes de retrait déjà débitées, anciennes réservations et commissions sont affichés pour supervision. Aucun crédit ni débit ne peut être fait depuis cette page.')}<div class="stat-grid">${statCard('Comptes listés',String(d.members?.length||0),'Échantillon de comptes','◎','tone-blue')}${statCard('Commissions chargées',String(d.commissions?.length||0),'Enregistrements récents','⇄','tone-gold')}${statCard('Solde principal',moneyText((d.members||[]).reduce((n,x)=>n+safeNumber(x.balance),0)),'Hors récompenses tâches affichées séparément','💎','tone-green')}${statCard('Retraits en cours',moneyText((d.members||[]).reduce((n,x)=>n+safeNumber(x.reserved),0)),'Réservations historiques et débits de demandes en cours','⇧','tone-purple')}</div>${tableFor(d.members||[],[['MEMBRE',x=>escapeHtml(x.name)],['UID',x=>`<code>${escapeHtml(x.uid)}</code>`],['PORTEFEUILLE',x=>moneyText(x.balance)],['SOLDE TÂCHES',x=>moneyText(x.taskBalance)],['RETRAITS EN COURS',x=>moneyText(x.reserved)],['PARRAINAGES',x=>String(x.referrals)]],'Échantillon des portefeuilles')}${tableFor(d.commissions||[],[['PARRAIN',x=>escapeHtml(x.name||x.uid||'—')],['MEMBRE PARRAINÉ',x=>escapeHtml(x.referredUid||x.memberUid||'—')],['MONTANT',x=>moneyText(x.amount||x.commission)],['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]],'Commissions d’affiliation')}`;
  if (section === 'activity') return `${pageHeading('CENTRE D’ACTIVITÉ MEMBRES',title,description)}${serviceInfo('Historique transversal',d.note||'Les événements sont limités aux plus récents.')}<div class="stat-grid">${statCard('Événements chargés',String(d.records?.length||0),'Sept flux de demandes','☷','tone-blue')}${statCard('Paiements',String((d.records||[]).filter(x=>x.activityType==='Paiement').length),'Demandes récentes','💎','tone-green')}${statCard('Missions',String((d.records||[]).filter(x=>x.activityType==='Mission').length),'Soumissions récentes','✓','tone-gold')}${statCard('Commandes & produits',String((d.records||[]).filter(x=>['Commande','Produit'].includes(x.activityType)).length),'Marketplace','▣','tone-purple')}</div>${tableFor(d.records||[],[['TYPE',x=>escapeHtml(x.activityType)],['MEMBRE UID',x=>`<code>${escapeHtml(x.uid||'—')}</code>`],['ÉLÉMENT',x=>serviceRecordTitle(x)],['MONTANT / RÉCOMPENSE',x=>moneyText(x.amount??x.reward??0)],['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]],'Aucune activité récente.')}`;
  if (section === 'messages') return `${pageHeading('MESSAGERIE MEMBRES',title,description)}${serviceInfo('Confidentialité',d.note||'Les contenus privés ne sont pas accessibles.')}<div class="stat-grid">${statCard('Conversations',String(d.conversations||0),'Comptes consultés (échantillon)','✉','tone-blue')}${statCard('Messages non lus',String(d.unread||0),'Compteur agrégé','●','tone-gold')}${statCard('Fils récents',String(d.records?.length||0),'Métadonnées seulement','📚','tone-purple')}</div>${tableFor(d.records||[],[['MEMBRE UID',x=>`<code>${escapeHtml(x.memberUid)}</code>`],['INTERLOCUTEUR',x=>escapeHtml(x.peerName)],['UID INTERLOCUTEUR',x=>`<code>${escapeHtml(x.peerUid)}</code>`],['NON LUS',x=>String(x.unread||0)],['DERNIÈRE ACTIVITÉ',x=>dateTimeText(x.lastActivity)]],'Aucune conversation visible.')}`;
  if (section === 'rewards') return `${pageHeading('RÉCOMPENSES & CLASSEMENT',title,description)}${serviceInfo('Source des données',d.note||'Classement et récompenses issus des données MSDN.')}<div class="stat-grid">${statCard('Membres classés',String(d.ranking?.length||0),'Échantillon du classement','🏆','tone-blue')}${statCard('Notifications récompense',String(d.rewardNotices?.length||0),'Notifications récentes','✧','tone-gold')}${statCard('Revenu affiché',moneyText((d.ranking||[]).reduce((n,x)=>n+safeNumber(x.income),0)),'Total de l’échantillon','💎','tone-green')}</div>${tableFor(d.ranking||[],[['RANG',x=>String(x.rank||'—')],['MEMBRE',x=>escapeHtml(x.name)],['PAYS',x=>escapeHtml(x.country||'—')],['REVENU SYNCHRONISÉ',x=>moneyText(x.income)],['MISE À JOUR',x=>dateTimeText(x.updatedAt)]],'Classement vide.')}${tableFor(d.rewardNotices||[],[['MEMBRE UID',x=>`<code>${escapeHtml(x.uid||'—')}</code>`],['NOTIFICATION',x=>escapeHtml(x.title)],['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]],'Aucune notification de récompense récente.')}`;
  if (section === 'support') return `${pageHeading('RELATION MEMBRES',title,description)}${hasPermission('msdn.support.manage')?supportFormHtml(d.contacts||{}):''}${currentRoute==='landing-msdn'&&hasPermission('msdn.support.manage')?landingFormHtml(d.landing||{}):''}${socialLinksPanelHtml(d.socialLinks||[], hasPermission('msdn.support.manage'))}${serviceInfo('Confidentialité',d.note||'Le contenu privé est masqué.')}<div class="stat-grid">${statCard('Demandes de suppression',String(d.deletionRequests?.length||0),'Demandes à examiner','⚑','tone-gold')}${statCard('Contact support',d.contacts?.phone?'Configuré':'À configurer','Téléphone de support','☏','tone-green')}</div><section class="panel"><div class="panel-head"><div><h3>Coordonnées publiques</h3><p>Valeurs configurées dans Firebase.</p></div></div><div class="panel-body"><p>Téléphone : ${escapeHtml(d.contacts?.phone||'Non renseigné')}</p><p>E-mail : ${escapeHtml(d.contacts?.email||'Non renseigné')}</p><p>WhatsApp commandes : ${escapeHtml(d.contacts?.whatsapp||'Non renseigné')}</p></div></section>${tableFor(d.deletionRequests||[],[['UID',x=>`<code>${escapeHtml(x.uid||x.id)}</code>`],['STATUT',x=>serviceStatus(x.status)],['DATE',x=>dateTimeText(x.createdAt)]],'Demandes de suppression de compte')}<section class="panel"><div class="panel-head"><div><h3>Traiter les suppressions de compte</h3><p>La fermeture désactive la connexion et bloque le profil. Elle est refusée si le membre a encore un solde, des commissions ou un retrait en attente. Les données comptables sont conservées.</p></div></div>${(d.deletionRequests||[]).filter(x=>String(x.status||'pending').toLowerCase()==='pending').length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>UID</th><th>DATE</th><th>ACTION</th></tr></thead><tbody>${(d.deletionRequests||[]).filter(x=>String(x.status||'pending').toLowerCase()==='pending').map(x=>`<tr><td><code>${escapeHtml(x.uid||x.id)}</code></td><td>${dateTimeText(x.createdAt)}</td><td>${currentAccess?.role==='owner'?`<button class="small-btn" data-deletion-review="approve" data-uid="${escapeHtml(x.uid||x.id)}">Fermer le compte</button> <button class="small-btn btn-reject" data-deletion-review="reject" data-uid="${escapeHtml(x.uid||x.id)}">Refuser</button>`:'—'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state">Aucune demande en attente.</div>'}</section>`;
  if (section === 'member-tasks') { setTimeout(()=>bindMemberTasks(),0); return `${pageHeading('TÂCHES MEMBRES',title,description)}${memberTasksForm()}<section class="panel"><div class="panel-head"><div><h3>Tâches publiées</h3><p>Modifie ou supprime une tâche. La suppression la retire pour tous les membres.</p></div></div><div class="panel-body" id="mt-list"><p class="field-hint">Chargement…</p></div></section>`; }
  if (section === 'settings') { setTimeout(()=>{bindLanguagePanel();if(currentAccess?.role==='owner'){hydrateChariowSettings();hydrateCloudinarySettings();hydrateAiProvidersSettings();hydrateGmailSettings();}},0); const centralChariow=currentAccess?.role==='owner'?chariowSettingsPanel():serviceInfo('Clé Chariow centrale','La clé centrale est gérée uniquement par le fondateur principal. Connecte ta propre boutique dans « Ma boutique Chariow » ci-dessous.'); return `${pageHeading('PARAMÈTRES',title,description)}${currentAccess?.role==='owner'?gmailSettingsPanel():''}${languagePanel()}<section class="panel" style="margin-top:16px"><div class="panel-head"><div><h3>Application mobile & raccourcis</h3><p>Installer MSDN sur cet appareil et ouvrir rapidement les outils utiles.</p></div></div><div class="panel-body"><div class="heading-actions"><button type="button" class="btn btn-pri" data-install-pwa>↓ Installer Founder Center</button><a class="btn btn-sec" href="https://msdn-membres.msdigitalnetwork.workers.dev/utilisateur/" target="_blank" rel="noopener noreferrer">Ouvrir l’espace Membres ↗</a><a class="btn btn-sec" href="https://msdn-membres.msdigitalnetwork.workers.dev/applications/" target="_blank" rel="noopener noreferrer">Catalogue des applications ↗</a></div><p class="field-hint">Sur iPhone/iPad ou si l’invite automatique n’apparaît pas : menu du navigateur → Ajouter à l’écran d’accueil.</p><form id="msdn-google-search" class="modal-form" style="margin-top:12px"><div class="field"><label for="msdn-google-q">Recherche Google</label><input id="msdn-google-q" name="q" type="search" maxlength="180" placeholder="Rechercher sur le Web…" required></div><button class="btn btn-pri" type="submit">Rechercher sur Google ↗</button></form></div></section>${centralChariow}${currentAccess?.role==='owner'?cloudinarySettingsPanel()+aiProvidersSettingsPanel():''}${personalChariowBlock()}`; }
  if (section === 'ai') return `${pageHeading('OUTILS INTELLIGENTS',title,description)}${aiGeneratorPanel()}<div class="stat-grid">${statCard('Assistant IA',d.assistantConfigured?'Clé serveur présente':'À configurer','Google Gemini','✧',d.assistantConfigured?'tone-green':'tone-gold')}${statCard('Notifications push',d.pushConfigured?'Service de notifications prêt':'À configurer','Web Push','✉',d.pushConfigured?'tone-green':'tone-gold')}${statCard('MS Live / Agora',d.liveConfigured?'Identifiants présents':'À configurer','App ID + certificat','◉',d.liveConfigured?'tone-green':'tone-gold')}${statCard('Modèle IA',String(d.model||'—'),'Configuration serveur','◇','tone-blue')}</div>${serviceInfo('Protection des identifiants','Les clés Gemini, VAPID et Agora ne sont jamais renvoyées au navigateur. Seul leur état de présence est affiché.')}`;

  return `${pageHeading('SERVICES MSDN',title,description)}${serviceInfo('Service connecté','Cette rubrique est reliée à la base Firebase de l’application MSDN.')}`;
}

function renderPushKeyStatus(d, cards) {
  let box = document.getElementById('push-key-status');
  if (!box) { box = document.createElement('div'); box.id = 'push-key-status'; box.style.marginTop = '12px'; cards.insertAdjacentElement('afterend', box); }
  if (d.sameKeys === false) {
    box.className = 'notice notice-error';
    box.textContent = 'La configuration des notifications n’est pas identique entre les services. L’équipe technique doit vérifier la connexion des applications, puis réactiver les alertes sur les appareils.';
  } else if (d.sameKeys === true && d.memberKeyPairMatches === false) {
    box.className = 'notice notice-error';
    box.textContent = 'Le service Membres ne peut pas valider sa configuration de notifications. Vérifie les réglages du service puis relance un test.';
  } else if (d.sameKeys === true && d.memberSubjectConfigured === false) {
    box.className = 'notice notice-error';
    box.textContent = 'Le service Membres ne possède pas encore toutes les informations nécessaires pour envoyer des alertes.';
  } else if (d.sameKeys === true && d.sameShopKeys === false) {
    box.className = 'notice notice-error';
    box.textContent = 'MS CHOP utilise une configuration de notifications différente. Vérifie la connexion des alertes de la boutique et réactive les notifications sur les appareils.';
  } else if (d.sameKeys === true && d.sameDeliveryKeys === false) {
    box.className = 'notice notice-error';
    box.textContent = 'MSDN DELIVERY utilise une configuration de notifications différente. Vérifie la connexion des alertes livreur et réactive les notifications sur les appareils.';
  } else if (d.sameKeys === true && d.sameSubject === false) {
    box.className = 'notice notice-error';
    box.textContent = 'Les paramètres des notifications ne correspondent pas entre Fondateur et Membres. Une vérification technique est nécessaire.';
  } else if (d.sameKeys === true && d.memberKeyPairMatches === true && d.sameSubject === true && d.sameShopKeys === true && d.sameDeliveryKeys === true) {
    box.className = 'notice notice-success';
    box.textContent = d.sameDeliveryKeys === true ? 'Les trois applications sont reliées à leurs propres abonnements. Un essai sur chaque appareil reste nécessaire.' : 'La configuration commune est vérifiée. La connexion d’une ou plusieurs applications reste à confirmer.';
  } else {
    box.className = 'notice notice-warning';
    box.textContent = 'La vérification des notifications est incomplète. Vérifie que les trois applications sont déployées et recharge cette page.';
  }
}
let cachedPushStatus = null;
function isPushPlatformReady(state, platform) {
  if (!state || state.vapidConfigured !== true || state.keyPairMatches !== true) return false;
  if (platform === 'members') return state.memberUrlConfigured === true && state.sameKeys === true && state.memberKeyPairMatches === true && state.memberSubjectConfigured === true && state.sameSubject === true;
  if (platform === 'shop') return state.shopUrlConfigured === true && state.sameShopKeys === true;
  if (platform === 'delivery') return state.deliveryUrlConfigured === true && state.sameDeliveryKeys === true;
  return false;
}
function syncPushTargetActions() {
  const immediate = $('#push-notification-form');
  const scheduled = $('#push-schedule-form');
  const sync = (form, submit) => {
    if (!form || !submit) return;
    const platform = String(new FormData(form).get('platform') || 'members');
    const ready = isPushPlatformReady(cachedPushStatus, platform);
    submit.disabled = !ready;
    submit.title = ready ? 'Application prête pour les notifications.' : 'Cette application doit terminer sa configuration Web Push dans Fondateur.';
    submit.setAttribute('aria-disabled', String(!ready));
  };
  sync(immediate, immediate?.querySelector('button[type="submit"]'));
  sync(scheduled, scheduled?.querySelector('button[type="submit"]'));
  const test = $('#push-test-send');
  if (test) {
    const platform = String(new FormData(immediate || document.createElement('form')).get('platform') || 'members');
    test.disabled = !isPushPlatformReady(cachedPushStatus, platform);
    test.title = test.disabled ? 'Cette application doit terminer sa configuration Web Push.' : 'Envoyer une notification de test aux appareils abonnés de cette application.';
  }
}
async function hydratePushStatus(){
 const cards=$('#push-status-cards'),msg=$('#push-status-message');if(!cards||!msg)return;
 const details=$('#push-failure-details');
 const refresh=$('#push-status-refresh');if(refresh)refresh.onclick=()=>hydratePushStatus();
 try{cards.innerHTML='<div class="stat-card"><b>Vérification…</b><small>Connexion aux trois applications</small></div>';msg.className='notice';msg.textContent='Lecture des abonnements et des services Web Push…';const d=await api('push-status',{timeoutMs:25000});cachedPushStatus=d;cards.innerHTML=`${statCard('Membres abonnés',String(d.subscribers||0),'Comptes avec au moins un appareil','◎','tone-blue')}${statCard('Appareils Membres',String(d.devices||0),'Abonnements Web Push','▣','tone-green')}${statCard('Abonnés Shop',String(d.shopSubscribers||0),'Comptes Shop abonnés','🛍','tone-blue')}${statCard('Appareils Shop',String(d.shopDevices||0),'Abonnements Web Push Shop','▣','tone-green')}${statCard('Livreurs abonnés',String(d.deliverySubscribers||0),'Comptes Delivery abonnés','🚚','tone-blue')}${statCard('Appareils Delivery',String(d.deliveryDevices||0),'Alertes de livraison','▣','tone-green')}${statCard('Service de notifications',d.vapidConfigured?'Prêt':'À vérifier','Alertes sur téléphone','✉','tone-purple')}${statCard('URL Membres',d.memberUrlConfigured?'Configurée':'Absente','Domaine HTTPS requis','↗','tone-gold')}${statCard('URL MS CHOP',d.shopUrlConfigured?'Configurée':'Absente','Adresse sécurisée de la boutique','🛍','tone-blue')}${statCard('Clé Shop',d.sameShopKeys===true?'Vérifiée':'À vérifier','Connexion des alertes MS CHOP','🛍','tone-blue')}${statCard('URL Delivery',d.deliveryUrlConfigured?'Configurée':'Absente','Adresse sécurisée des livreurs','🚚','tone-gold')}${statCard('Clé Delivery',d.sameDeliveryKeys===true?'Vérifiée':'À vérifier','Connexion des alertes livreur','🚚','tone-green')}`;renderPushKeyStatus(d,cards);msg.className=d.ready?'notice notice-success':'notice notice-warning';msg.textContent=d.ready?'Les services de notifications sont configurés. Confirme le fonctionnement avec un essai sur chaque application.':'Certaines applications nécessitent encore une configuration. Choisis une plateforme : les boutons ne seront activés que pour celles qui sont prêtes.';if(details)details.textContent='Les abonnements sont séparés par application. Les appareils expirés sont retirés automatiquement ; les autres erreurs sont détaillées après un envoi test.';syncPushTargetActions()}
 catch(e){cachedPushStatus=null;cards.innerHTML='<div class="notice notice-error">État indisponible pour le moment.</div>';msg.className='notice notice-error';msg.textContent=e.message||'Impossible de lire l’état des notifications.';const retry=document.createElement('button');retry.type='button';retry.className='btn btn-sec';retry.textContent='Réessayer';retry.onclick=()=>hydratePushStatus();msg.append(' ',retry);syncPushTargetActions()}
 const immediatePlatform=$('#push-notification-form select[name="platform"]');
 const schedulePlatform=$('#push-schedule-form select[name="platform"]');
 for (const select of [immediatePlatform,schedulePlatform]) if (select && select.dataset.pushReadyBound !== '1') { select.dataset.pushReadyBound='1'; select.addEventListener('change', syncPushTargetActions); }
 const test=$('#push-test-send');if(test)test.onclick=async()=>{if(!confirm('Envoyer un test uniquement aux appareils de ton propre compte abonnés à cette application ?'))return;setBusy(test,true,'Envoi…');try{const r=await api('push-send',{method:'POST',body:{test:true,uid:currentUser.uid,platform:String($('#push-notification-form select[name=platform]')?.value||'members'),title:'Test MSDN',message:'Les notifications de MS Digital Network sont opérationnelles.',url: String($('#push-notification-form input[name=url]')?.value||'')}});if(details)details.textContent=(r.failures||[]).map(x=>`${x.status} · ${x.endpointHost||'service Push'} · ${x.reason}`).join('\n')||'Aucun échec signalé par les services Push.';showToast(`Test : ${r.sent||0} envoyé(s), ${r.failed||0} échec(s), ${r.removed||0} abonnement(s) expiré(s) supprimé(s). ${Object.entries(r.failureCounts||{}).map(([k,v])=>`${k}: ${v}`).join(' · ')}`,'info');await hydratePushStatus()}catch(e){showToast(e.message||'Envoi test impossible.','error')}finally{setBusy(test,false)}};
 }
function pushDateLocalMin() {
  const now = new Date(Date.now() + 60000);
  const pad = n => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}
async function hydratePushSchedules() {
  const list = $('#push-schedule-list');
  const form = $('#push-schedule-form');
  if (!list || !form) return;
  list.innerHTML = '<p class="field-hint">Lecture des programmations…</p>';
  try {
    const data = await api('push-scheduler', { timeoutMs: 25000 });
    const items = Array.isArray(data.items) ? data.items : [];
    const visible = items.filter(x => ['pending', 'sending', 'sent', 'failed', 'cancelled'].includes(String(x.status || '').toLowerCase())).sort((a,b) => Number(a.runAt || 0) - Number(b.runAt || 0));
    const labels = { members: 'MSDN Membres', shop: 'MS CHOP', delivery: 'MSDN DELIVERY' };
    const statusLabels = { pending: 'En attente', sending: 'Envoi en cours', sent: 'Envoyée', failed: 'Échouée', cancelled: 'Annulée' };
    list.innerHTML = visible.length
      ? `<h4>Programmations et derniers envois</h4>${visible.map(x => {
          const status = String(x.status || 'pending').toLowerCase();
          const failure = status === 'failed' && x.failure ? `<p class="push-schedule-error">${escapeHtml(x.failure)}</p>` : '';
          return `<article class="push-schedule-item" data-status="${escapeHtml(status)}"><div><strong>${escapeHtml(x.title || 'Notification')}</strong><small>${escapeHtml(labels[x.platform] || 'Application')} · ${dateTimeText(x.runAt)} · ${escapeHtml(statusLabels[status] || 'État inconnu')}</small><p>${escapeHtml(x.message || '')}</p>${failure}</div>${status === 'pending' ? `<button type="button" class="small-btn" data-push-schedule-cancel="${escapeHtml(x.id)}">Annuler</button>` : `<span class="pill" data-status="${escapeHtml(status)}">${escapeHtml(statusLabels[status] || 'État inconnu')}</span>`}</article>`;
        }).join('')}`
      : '<p class="field-hint">Aucune notification programmée. Crée une programmation ci-dessus.</p>';
    list.querySelectorAll('[data-push-schedule-cancel]').forEach(btn => btn.addEventListener('click', async () => {
      if (!confirm('Annuler cette notification programmée ?')) return;
      btn.disabled = true;
      try {
        const result = await api('push-scheduler', { method: 'POST', body: { action: 'cancel', id: btn.dataset.pushScheduleCancel }, timeoutMs: 25000 });
        showToast(result.message || 'Programmation annulée.', 'success');
        await hydratePushSchedules();
      } catch (error) { btn.disabled = false; showToast(error.message || 'Annulation impossible.', 'error'); }
    }));
  } catch (error) {
    list.innerHTML = `<div class="notice notice-error"><strong>Impossible de charger les programmations.</strong><p>${escapeHtml(error.message || 'Vérifie la connexion au Worker Fondateur.')}</p><button type="button" class="btn btn-sec" id="push-schedule-retry">Réessayer</button></div>`;
    $('#push-schedule-retry')?.addEventListener('click', () => hydratePushSchedules());
  }

  const dateWrap = $('#push-schedule-dates');
  dateWrap?.querySelectorAll('input[type="datetime-local"]').forEach(input => { input.min = pushDateLocalMin(); });
  const add = $('#push-schedule-add-date');
  if (add && add.dataset.bound !== '1') {
    add.dataset.bound = '1';
    add.onclick = () => {
      const count = dateWrap?.querySelectorAll('input[type="datetime-local"]').length || 0;
      if (!dateWrap || count >= 10) return showToast('Tu peux choisir au maximum dix dates.', 'info');
      const row = document.createElement('div'); row.className = 'push-schedule-date-row';
      const input = document.createElement('input'); input.className = 'push-schedule-date'; input.type = 'datetime-local'; input.required = true; input.min = pushDateLocalMin();
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'small-btn'; remove.textContent = 'Retirer'; remove.setAttribute('aria-label', 'Retirer cette date');
      remove.onclick = () => row.remove(); row.append(input, remove); dateWrap.appendChild(row);
    };
  }
  const ai = $('#push-ai-compose');
  if (ai && ai.dataset.bound !== '1') {
    ai.dataset.bound = '1';
    ai.onclick = async () => {
      const topic = String(new FormData(form).get('topic') || '').trim();
      if (topic.length < 3) return showToast('Écris d’abord le sujet de la notification.', 'info');
      setBusy(ai, true, 'Rédaction IA…');
      try {
        const platform = String(new FormData(form).get('platform') || 'members');
        const draft = await api('push-scheduler', { method: 'POST', body: { action: 'draft', topic, platform }, timeoutMs: 45000 });
        const title = form.querySelector('[name="title"]'), message = form.querySelector('[name="message"]');
        if (!String(draft.title || '').trim() || !String(draft.message || '').trim()) throw new Error('L’assistant n’a pas produit de titre et de message exploitables. Réessaie ou complète les champs manuellement.');
        if (title) title.value = draft.title;
        if (message) message.value = draft.message;
        showToast('Proposition IA ajoutée. Relis et modifie le texte avant de programmer.', 'success');
      } catch (error) { showToast(error.message || 'Rédaction IA indisponible.', 'error'); }
      finally { setBusy(ai, false); }
    };
  }
  if (form.dataset.bound !== '1') {
    form.dataset.bound = '1';
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const formData = new FormData(form);
      const dateValues = [...form.querySelectorAll('input[type="datetime-local"]')].map(input => input.value.trim());
      if (!dateValues.length || dateValues.some(value => !value)) return showToast('Complète toutes les dates et heures.', 'error');
      const dates = dateValues.map(value => new Date(value).getTime());
      if (dates.some(value => !Number.isFinite(value) || value <= Date.now())) return showToast('Chaque date doit être dans le futur.', 'error');
      const title = String(formData.get('title') || '').trim();
      const message = String(formData.get('message') || '').trim();
      const platform = String(formData.get('platform') || 'members');
      if (title.length < 2 || message.length < 2) return showToast('Complète le titre et le message avant de programmer.', 'error');
      const body = { action: 'schedule', platform, title, message, url: String(formData.get('url') || '').trim(), runAt: dates };
      const submit = form.querySelector('button[type="submit"]'); setBusy(submit, true, 'Programmation…');
      try {
        const result = await api('push-scheduler', { method: 'POST', body, timeoutMs: 25000 });
        showToast(result.message || 'Notifications programmées.', 'success');
        form.querySelector('[name="title"]').value = '';
        form.querySelector('[name="message"]').value = '';
        [...form.querySelectorAll('input[type="datetime-local"]')].slice(1).forEach(input => input.closest('.push-schedule-date-row')?.remove());
        const firstDate = form.querySelector('input[type="datetime-local"]'); if (firstDate) firstDate.value = '';
        await hydratePushSchedules();
      } catch (error) { showToast(error.message || 'Programmation impossible.', 'error'); }
      finally { setBusy(submit, false); }
    });
  }
}

function gmailSettingsPanel() {
  return `<section class="panel" style="margin-top:16px"><div class="panel-head"><div><h3>✉️ Messagerie officielle MSDN</h3><p>Connecte le compte Gmail officiel pour envoyer les invitations et les documents PDF depuis Founder Center.</p></div></div><div class="panel-body"><p id="gmail-connection-state" class="field-hint" aria-live="polite">Vérification de la connexion Gmail…</p><div class="heading-actions"><button type="button" class="btn btn-pri" id="gmail-connect-btn">Connecter / reconnecter Gmail</button></div><p class="field-hint">La connexion Google est obligatoire pour les envois. Les jetons sont chiffrés dans Firebase. Ne partage jamais le code secret Google.</p></div></section>`;
}
async function hydrateGmailSettings() {
  const state = $('#gmail-connection-state'), button = $('#gmail-connect-btn');
  if (!state || !button || currentAccess?.role !== 'owner') return;
  try {
    const d = await api('gmail-mail');
    state.className = d.connected ? 'notice notice-success' : 'notice notice-warning';
    state.textContent = d.connected ? `Gmail connecté : ${d.email || 'compte officiel'}${d.connectedAt ? ` · depuis le ${new Date(d.connectedAt).toLocaleDateString('fr-FR')}` : ''}.` : 'Gmail n’est pas encore connecté. Les envois d’e-mails sont bloqués jusqu’à la connexion.';
  } catch (error) { state.className = 'notice notice-error'; state.textContent = error.message || 'État Gmail indisponible.'; }
  button.onclick = async () => {
    setBusy(button, true, 'Connexion à Google…');
    try {
      const d = await api('gmail-mail', { method: 'POST', body: { action: 'connect' } });
      if (!d.authorizationUrl || !/^https:\/\/accounts\.google\.com\//.test(d.authorizationUrl)) throw new Error('Adresse de connexion Google invalide.');
      location.assign(d.authorizationUrl);
    } catch (error) { showToast(error.message || 'Connexion Gmail impossible.', 'error'); setBusy(button, false); }
  };
}

const deliveryEvidenceViewed = new Set();
const courierKycEvidenceViewed = new Set();

async function loadDeliveryControlPage() {
  const data = await api('delivery-admin', { method: 'POST', body: { action: 'admin_overview' } });
  const stats = data.stats || {};
  const statCard = (label, value, note) => `<article class="panel"><div class="panel-body"><small class="muted">${escapeHtml(label)}</small><div class="stat-value">${Number(value || 0).toLocaleString('fr-FR')}</div><small class="muted">${escapeHtml(note)}</small></div></article>`;
  const couriers = (data.couriers || []).map(row => {
    const status = String(row.status || 'pending');
    const action = status === 'approved' ? 'suspend_courier' : status === 'suspended' ? 'restore_courier' : 'approve_courier';
    const label = action === 'suspend_courier' ? 'Suspendre' : action === 'restore_courier' ? 'Réactiver' : 'Approuver';
    const isOwnProfile = Boolean(data.currentUid && String(row.uid || '') === String(data.currentUid));
    const kycEvidence = Array.isArray(row.kycEvidence) ? row.kycEvidence : [];
    const kycLabels = { identity_front: 'Recto identité', identity_back: 'Verso identité', selfie_identity: 'Selfie identité', driver_permit: 'Permis' };
    const kycButtons = kycEvidence.map(item => `<button class="btn btn-secondary btn-small" type="button" data-delivery-kyc-view="${escapeHtml(item.id)}" data-courier-uid="${escapeHtml(row.uid)}">${escapeHtml(kycLabels[item.purpose] || 'Justificatif')}</button>`).join(' ');
    const kycStatus = row.identityVerified === true ? 'Identité vérifiée' : kycEvidence.length ? 'Pièces reçues · à vérifier' : 'Pièces manquantes';
    const secondary = status === 'pending' && !isOwnProfile ? `<button class="btn btn-secondary btn-small" data-delivery-action="reject_courier" data-uid="${escapeHtml(row.uid)}">Refuser</button>` : '';
    const controls = isOwnProfile
      ? '<span class="delivery-self-profile" role="note">Profil personnel · auto-validation désactivée</span>'
      : `<button class="btn btn-primary btn-small" data-delivery-action="${action}" data-uid="${escapeHtml(row.uid)}">${label}</button> ${secondary}`;
    return `<tr class="${isOwnProfile ? 'delivery-own-profile-row' : ''}"><td><strong>${escapeHtml(row.name || 'Livreur')}</strong>${isOwnProfile ? '<br><small class="muted">Ton compte Fondateur</small>' : ''}<br><small class="muted">${escapeHtml(row.uid || '')}</small><br><small class="muted">${escapeHtml(kycStatus)}</small><div class="delivery-admin-actions">${kycButtons || '<small class="muted">Aucun justificatif</small>'}</div></td><td>${escapeHtml(row.phone || '—')}<br>${escapeHtml(row.country || 'Niger')} · ${escapeHtml(row.city || '—')} · ${escapeHtml(row.zone || '—')}</td><td><span class="status-pill">${escapeHtml(status)}</span><br><small class="muted">${escapeHtml(row.availability || 'offline')}</small></td><td>${controls}</td></tr>`;
  }).join('') || '<tr><td colspan="4" class="muted">Aucun profil livreur enregistré.</td></tr>';
  const missions = (data.missions || []).map(row => {
    const status = String(row.status || '');
    const deadline = Number(row.expectedDeliveryAt || (Number(row.createdAt || 0) + 48 * 60 * 60 * 1000));
    const isLate = row.late === true || (['offered','accepted','picked_up','in_transit','transfer_pending'].includes(status) && Number.isFinite(deadline) && deadline > 0 && Date.now() > deadline);
    const latest = row.tracking?.latest;
    const position = latest ? `<a href="https://www.openstreetmap.org/?mlat=${encodeURIComponent(latest.lat)}&mlon=${encodeURIComponent(latest.lon)}#map=16/${encodeURIComponent(latest.lat)}/${encodeURIComponent(latest.lon)}" target="_blank" rel="noopener noreferrer">Carte · ${dateTimeText(latest.updatedAt)}</a>` : 'Aucune position';
    const evidenceDetails = Array.isArray(row.evidenceDetails) ? row.evidenceDetails : [];
    const proof = row.proof ? `${escapeHtml(row.proof.method || '—')} · ${dateTimeText(row.proof.verifiedAt)}<br><small>${escapeHtml(row.proof.buyerName || 'Acheteur')} / ${escapeHtml(row.proof.courierName || 'Livreur')}</small>` : 'En attente';
    const evidenceButtons = evidenceDetails.map(item => {
      const label = item.purpose === 'delivery_photo' ? 'Photo de remise' : item.purpose === 'buyer_signature' ? 'Signature acheteur' : item.purpose === 'buyer_photo' ? 'Photo acheteur' : 'Pièce de réclamation';
      const review = item.purpose === 'delivery_photo' && ['picked_up', 'in_transit'].includes(status) ? `<button class="btn btn-primary btn-small" type="button" data-delivery-action="confirm_photo" data-mission-id="${escapeHtml(row.id)}" data-evidence-id="${escapeHtml(item.id)}">Valider après examen</button>` : '';
      return `<span class="delivery-admin-evidence-item"><button class="btn btn-secondary btn-small" type="button" data-delivery-evidence-view="${escapeHtml(item.id)}">${label}</button>${review}</span>`;
    }).join(' ');
    return `<tr data-delivery-row data-status="${escapeHtml(status)}" data-late="${isLate ? 'true' : 'false'}" data-search="${escapeHtml([row.id,row.orderId,row.orderTitle,row.buyerUid,row.sellerUid,row.courierUid].join(' ').toLowerCase())}"><td><strong>${escapeHtml(row.orderTitle || row.orderId || 'Commande')}</strong><br><small class="muted">${escapeHtml(row.id || '')}</small><br><small>${isLate ? '⚠ EN RETARD' : 'Échéance : ' + dateTimeText(row.expectedDeliveryAt || (Number(row.createdAt || 0) + 48 * 60 * 60 * 1000))}</small></td><td>${escapeHtml(row.sellerUid || '—')}<br>${escapeHtml(row.buyerUid || '—')}</td><td>${escapeHtml(row.courierUid || 'Non attribué')}</td><td><span class="status-pill">${escapeHtml(statusLabelDelivery(status))}</span></td><td>${position}<br>${row.tracking?.active === true ? '<b>GPS consenti actif</b>' : 'GPS arrêté'}</td><td>${proof}<br>${evidenceButtons || 'Aucune pièce jointe'}</td></tr>`;
  }).join('') || '<tr><td colspan="6" class="muted">Aucune mission de livraison.</td></tr>';
  const disputes = (data.disputes || []).map(row => {
    const closed = ['resolved_buyer', 'resolved_seller', 'closed_no_finding'].includes(String(row.status || ''));
    const replies = Object.values(row.replies || {}).sort((a,b) => Number(a.createdAt)-Number(b.createdAt)).map(reply => `<div class="delivery-admin-reply"><small>${escapeHtml(reply.uid || 'Participant')} · ${dateTimeText(reply.createdAt)}</small><p>${escapeHtml(reply.message || '')}</p>${(reply.evidenceIds || []).map(id => `<button class="btn btn-secondary btn-small" type="button" data-delivery-evidence-view="${escapeHtml(id)}">Voir la pièce</button>`).join(' ')}</div>`).join('');
    const evidence = Object.keys(row.evidenceIds || {}).map(id => `<button class="btn btn-secondary btn-small" type="button" data-delivery-evidence-view="${escapeHtml(id)}">Voir la preuve</button>`).join(' ');
    const actions = closed ? `<p class="muted">Décision : ${escapeHtml(row.decisionNote || 'Aucune note')} · ${dateTimeText(row.resolvedAt)}</p>` : `<div class="delivery-admin-actions"><button class="btn btn-secondary btn-small" data-delivery-action="review_dispute" data-dispute-id="${escapeHtml(row.id)}">Passer en examen</button><button class="btn btn-secondary btn-small" data-delivery-action="awaiting_evidence" data-dispute-id="${escapeHtml(row.id)}">Demander des preuves</button></div><form data-delivery-dispute="${escapeHtml(row.id)}" class="delivery-dispute-form"><label>Décision<select name="decision" required><option value="resolved_buyer">En faveur de l’acheteur</option><option value="resolved_seller">En faveur du vendeur</option><option value="closed_no_finding">Clôturer sans constat</option></select></label><label>Justification<textarea name="note" minlength="10" maxlength="1000" required placeholder="Explique la décision et les vérifications réalisées."></textarea></label><button class="btn btn-primary" type="submit">Enregistrer la décision</button></form>`;
    return `<article class="panel delivery-admin-dispute" data-delivery-dispute-row data-dispute-status="${escapeHtml(row.status || 'new')}"><div class="panel-body"><div class="row-between"><strong>${escapeHtml(({not_received:'Colis non reçu',damaged:'Colis endommagé',wrong_delivery:'Mauvaise livraison',other:'Autre problème'})[row.reason] || 'Litige')}</strong><span class="status-pill">${escapeHtml(row.status || 'new')}</span></div><p>${escapeHtml(row.details || '')}</p><small class="muted">Mission : ${escapeHtml(row.missionId || '—')} · Ouvert par : ${escapeHtml(row.openedBy || '—')} · ${dateTimeText(row.createdAt)}</small><div>${evidence}</div><div class="delivery-admin-replies">${replies || '<p class="muted">Aucune réponse des participants.</p>'}</div>${actions}</div></article>`;
  }).join('') || '<div class="panel"><div class="panel-body muted">Aucun litige de livraison enregistré.</div></div>';
  const auditLogs = (data.auditLogs || []).filter(row => row.targetType === 'dispute' || String(row.action || '').includes('delivery')).slice(0, 30).map(row => `<tr><td>${dateTimeText(row.createdAt)}</td><td>${escapeHtml(row.action || '—')}</td><td>${escapeHtml(row.actorUid || '—')}</td><td>${escapeHtml(row.targetType || '')} · ${escapeHtml(row.targetId || '')}</td><td>${escapeHtml(JSON.stringify(row.details || {}))}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Aucune décision ou action journalisée.</td></tr>';
  return `${pageHeading('CONTRÔLE CENTRAL','MSDN DELIVERY & SECURITY','Gestion des livreurs, des preuves, des échéances et des réclamations. Les actions sensibles sont vérifiées côté serveur.')}
    <div class="grid grid-3 delivery-admin-stats">${statCard('Nombre de livraisons', stats.totalDeliveries, 'Toutes les missions enregistrées')}${statCard('Livraisons en cours',stats.inProgressDeliveries ?? stats.activeDeliveries,'Colis récupérés / en route')}${statCard('Livraisons terminées',stats.completedDeliveries,'Réceptions confirmées')}${statCard('Livraisons en retard',stats.lateDeliveries,'Alertes automatiques')}${statCard('Colis non réceptionnés',stats.notReceived,'Réclamations de non-réception')}${statCard('Réclamations ouvertes',stats.openDisputes,'À examiner ou compléter')}</div>
    <section class="panel"><div class="panel-header"><h2>Demandes et profils livreurs</h2></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Compte</th><th>Contact / zone</th><th>Statut</th><th>Action</th></tr></thead><tbody>${couriers}</tbody></table></div></section>
    <section class="panel"><div class="panel-header"><h2>Suivi des missions</h2><button class="btn btn-secondary btn-small" type="button" data-delivery-refresh>Actualiser</button></div><div class="delivery-admin-filters"><input id="deliveryMissionSearch" type="search" placeholder="Rechercher commande, mission, UID…" aria-label="Rechercher dans les missions"><select id="deliveryMissionStatus" aria-label="Filtrer les missions"><option value="">Tous les statuts</option><option value="offered">Proposée</option><option value="accepted">Acceptée</option><option value="picked_up">Récupérée</option><option value="in_transit">En route</option><option value="delivered">Terminée</option><option value="transfer_pending">Transfert</option><option value="late">En retard</option></select></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Commande / échéance</th><th>Acheteur / vendeur</th><th>Livreur</th><th>Statut</th><th>GPS</th><th>Preuve</th></tr></thead><tbody id="deliveryMissionRows">${missions}</tbody></table></div></section>
    <section><div class="section-heading"><h2>Centre des réclamations</h2></div><div class="delivery-admin-filters"><select id="deliveryDisputeStatus" aria-label="Filtrer les réclamations"><option value="">Tous les dossiers</option><option value="new">Nouvelles</option><option value="in_review">En examen</option><option value="awaiting_evidence">Preuves attendues</option><option value="closed">Clôturées</option></select></div><div class="delivery-admin-disputes">${disputes}</div></section>
    <section class="panel"><div class="panel-header"><h2>Historique des actions et décisions</h2></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Action</th><th>Acteur</th><th>Cible</th><th>Détails</th></tr></thead><tbody>${auditLogs}</tbody></table></div></section>
    <div id="deliveryAdminEvidenceModal" class="delivery-admin-evidence-modal" hidden role="dialog" aria-modal="true"><button type="button" class="btn btn-secondary" data-delivery-evidence-close>Fermer</button><img alt="Pièce justificative de livraison"></div>`;
}

function statusLabelDelivery(status) {
  return ({ offered: 'Proposée', accepted: 'Acceptée', declined: 'Refusée', picked_up: 'Récupérée', in_transit: 'En route', transfer_pending: 'Transfert proposé', transferred: 'Transférée', delivered: 'Terminée', cancelled: 'Annulée' })[status] || String(status || '—');
}

async function showFounderDeliveryEvidence(evidenceId) {
  if (!currentUser) throw new Error('Session Fondateur absente.');
  const token = await currentUser.getIdToken();
  const response = await fetch('/fondateur/fn/delivery-admin', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'download_evidence', evidenceId }), cache: 'no-store' });
  if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.message || 'Preuve inaccessible.'); }
  const modal = $('#deliveryAdminEvidenceModal');
  const image = modal?.querySelector('img');
  if (!modal || !image) throw new Error('Aperçu non disponible.');
  if (!/^image\/(jpeg|png|webp)$/.test(response.headers.get('content-type') || '')) throw new Error('Type de fichier justificatif non accepté.');
  if (modal.dataset.objectUrl) URL.revokeObjectURL(modal.dataset.objectUrl);
  modal.dataset.objectUrl = URL.createObjectURL(await response.blob());
  image.src = modal.dataset.objectUrl;
  modal.dataset.evidenceId = evidenceId;
  deliveryEvidenceViewed.add(evidenceId);
  modal.hidden = false;
}

async function showFounderCourierKycEvidence(courierUid, evidenceId) {
  if (!currentUser) throw new Error('Session Fondateur absente.');
  const token = await currentUser.getIdToken();
  const response = await fetch('/fondateur/fn/delivery-admin', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'download_courier_kyc', courierUid, evidenceId }), cache: 'no-store' });
  if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.message || 'Justificatif d’identité inaccessible.'); }
  const modal = $('#deliveryAdminEvidenceModal');
  const image = modal?.querySelector('img');
  if (!modal || !image) throw new Error('Aperçu non disponible.');
  if (!/^image\/(jpeg|png|webp)$/.test(response.headers.get('content-type') || '')) throw new Error('Type de justificatif non accepté.');
  if (modal.dataset.objectUrl) URL.revokeObjectURL(modal.dataset.objectUrl);
  modal.dataset.objectUrl = URL.createObjectURL(await response.blob());
  image.src = modal.dataset.objectUrl;
  modal.dataset.evidenceId = evidenceId;
  courierKycEvidenceViewed.add(evidenceId);
  modal.hidden = false;
}

function bindDeliveryControlActions() {
  const container = $('#page-content');
  if (!container || container.dataset.deliveryControlBound === '1') return;
  container.dataset.deliveryControlBound = '1';
  container.addEventListener('click', async event => {
    const kycButton = event.target.closest('[data-delivery-kyc-view]');
    if (kycButton) { try { await showFounderCourierKycEvidence(kycButton.dataset.courierUid, kycButton.dataset.deliveryKycView); } catch (error) { showToast(error.message || 'Justificatif d’identité inaccessible.', 'error'); } return; }
    const evidenceButton = event.target.closest('[data-delivery-evidence-view]');
    if (evidenceButton) { try { await showFounderDeliveryEvidence(evidenceButton.dataset.deliveryEvidenceView); } catch (error) { showToast(error.message || 'Preuve inaccessible.', 'error'); } return; }
    const closeEvidence = event.target.closest('[data-delivery-evidence-close]');
    if (closeEvidence) { const modal = $('#deliveryAdminEvidenceModal'); if (modal) { modal.hidden = true; if (modal.dataset.objectUrl) URL.revokeObjectURL(modal.dataset.objectUrl); modal.dataset.objectUrl = ''; modal.dataset.evidenceId = ''; } return; }
    const refreshButton = event.target.closest('[data-delivery-refresh]');
    if (refreshButton) { try { await renderPage(); } catch (error) { showToast(error.message || 'Actualisation impossible.', 'error'); } return; }
    const button = event.target.closest('[data-delivery-action]');
    if (!button) return;
    const action = button.dataset.deliveryAction;
    const uid = button.dataset.uid;
    const disputeId = button.dataset.disputeId;
    button.disabled = true;
    try {
      if (action === 'confirm_photo') {
        const missionId = button.dataset.missionId;
        const evidenceId = button.dataset.evidenceId;
        if (!missionId || !evidenceId || !deliveryEvidenceViewed.has(evidenceId)) { showToast('Ouvre d’abord la photo afin de l’examiner.', 'warning'); return; }
        if (!confirm('Après avoir examiné cette photo, valider la livraison ?')) return;
        const note = prompt('Justification obligatoire de la vérification de la photo (au moins 10 caractères) :') || '';
        if (note.trim().length < 10) { showToast('Ajoute une justification suffisamment précise.', 'warning'); return; }
        await api('delivery-admin', { method: 'POST', body: { action: 'admin_confirm_delivery_photo', missionId, evidenceId, note } });
        showToast('Réception validée après examen de la photo.', 'success');
        await renderPage(); return;
      }
      if (action === 'review_dispute' || action === 'awaiting_evidence') {
        const status = action === 'review_dispute' ? 'in_review' : 'awaiting_evidence';
        const note = action === 'awaiting_evidence' ? (prompt('Quelles preuves complémentaires faut-il fournir ?') || '') : '';
        await api('delivery-admin', { method: 'POST', body: { action: 'admin_review_dispute', disputeId, status, note } });
        showToast('Statut de la réclamation mis à jour.', 'success');
        await renderPage(); return;
      }
      if (action === 'approve_courier') {
        const courierRow = button.closest('tr');
        const evidenceButtons = [...(courierRow?.querySelectorAll('[data-delivery-kyc-view]') || [])];
        const evidenceIds = evidenceButtons.map(item => String(item.dataset.deliveryKycView || '')).filter(Boolean);
        if (!evidenceIds.length || evidenceIds.some(id => !courierKycEvidenceViewed.has(id))) {
          showToast('Ouvre et examine chaque justificatif d’identité avant d’approuver ce livreur.', 'warning');
          return;
        }
      }
      if (!uid || !confirm(action === 'reject_courier' ? 'Refuser cette demande de livreur ?' : action === 'suspend_courier' ? 'Suspendre ce profil livreur ?' : action === 'restore_courier' ? 'Réactiver ce profil livreur ?' : 'Approuver ce profil livreur après vérification des pièces ?')) return;
      const note = action === 'reject_courier' || action === 'suspend_courier' ? (prompt('Note de modération (facultatif) :') || '') : '';
      await api('delivery-admin', { method: 'POST', body: { action: 'admin_action', adminAction: action, uid, note } });
      showToast('Action enregistrée.', 'success');
      await renderPage();
    } catch (error) { button.disabled = false; showToast(error.message || 'Action impossible.', 'error'); }
  });
  container.addEventListener('input', event => {
    if (event.target.matches('#deliveryMissionSearch')) filterDeliveryMissionRows(container);
  });
  container.addEventListener('change', event => {
    if (event.target.matches('#deliveryMissionStatus')) filterDeliveryMissionRows(container);
    if (event.target.matches('#deliveryDisputeStatus')) filterDeliveryDisputeRows(container);
  });
  container.addEventListener('submit', async event => {
    const form = event.target.closest('form[data-delivery-dispute]');
    if (!form) return;
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    const formData = new FormData(form);
    if (submit) submit.disabled = true;
    try {
      await api('delivery-admin', { method: 'POST', body: { action: 'admin_action', adminAction: 'resolve_dispute', disputeId: form.dataset.deliveryDispute, decision: formData.get('decision'), note: formData.get('note') } });
      showToast('Décision enregistrée et journalisée.', 'success');
      await renderPage();
    } catch (error) { if (submit) submit.disabled = false; showToast(error.message || 'Décision impossible.', 'error'); }
  });
}

function filterDeliveryMissionRows(container) {
  const search = String($('#deliveryMissionSearch', container)?.value || '').trim().toLowerCase();
  const status = String($('#deliveryMissionStatus', container)?.value || '');
  container.querySelectorAll('[data-delivery-row]').forEach(row => {
    const matchesSearch = !search || String(row.dataset.search || '').includes(search);
    const matchesStatus = !status || (status === 'late' ? row.dataset.late === 'true' : row.dataset.status === status);
    row.hidden = !(matchesSearch && matchesStatus);
  });
}

function filterDeliveryDisputeRows(container) {
  const status = String($('#deliveryDisputeStatus', container)?.value || '');
  container.querySelectorAll('[data-delivery-dispute-row]').forEach(row => {
    const rowStatus = String(row.dataset.disputeStatus || '');
    const closed = ['resolved_buyer', 'resolved_seller', 'closed_no_finding'].includes(rowStatus);
    row.hidden = status === 'closed' ? !closed : !!status && rowStatus !== status;
  });
}

// Avis publiés sur la page de présentation : relecture avant publication, réponse et retrait.
async function loadReviewsPage() {
  const data = await api('reviews-admin');
  const items = data.items || [];
  const label = { pending: 'À relire', approved: 'Publié', rejected: 'Refusé' };
  const stars = n => '★'.repeat(Math.max(0, Math.min(5, Number(n) || 0))) + '☆'.repeat(5 - Math.max(0, Math.min(5, Number(n) || 0)));
  const rows = items.map(r => `<div class="panel" style="padding:14px;margin-bottom:10px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>${escapeHtml(r.name || 'Membre')} · ${escapeHtml(r.app || 'MSDN')}</strong><span class="notif-state ${r.status === 'pending' ? 'is-new' : ''}">${label[r.status] || escapeHtml(r.status)}</span></div><div style="color:#b7791f;letter-spacing:2px">${stars(r.rating)}</div><p>${escapeHtml(r.text)}</p>${r.reply ? `<p class="muted"><b>Réponse MSDN :</b> ${escapeHtml(r.reply)}</p>` : ''}<small class="muted">${r.createdAt ? new Date(r.createdAt).toLocaleString('fr-FR') : ''}</small>${data.canModerate ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">${r.status !== 'approved' ? `<button type="button" class="small-btn" data-review-action="approve" data-uid="${escapeHtml(r.uid)}">Publier</button>` : ''}${r.status !== 'rejected' ? `<button type="button" class="small-btn" data-review-action="reject" data-uid="${escapeHtml(r.uid)}">Refuser</button>` : ''}<button type="button" class="small-btn" data-review-action="reply" data-uid="${escapeHtml(r.uid)}">Répondre</button><button type="button" class="small-btn danger" data-review-action="delete" data-uid="${escapeHtml(r.uid)}">Supprimer</button></div>` : ''}</div>`).join('');
  return `${pageHeading('APPLICATION UTILISATEUR MSDN', 'Avis & commentaires', 'Les avis viennent de comptes vérifiés. Rien n’est publié sans relecture.')}<section class="panel"><div class="panel-body">${rows || '<div class="empty-state">Aucun avis pour le moment.</div>'}</div></section>`;
}
document.addEventListener('click', async event => {
  const button = event.target.closest?.('[data-review-action]');
  if (!button) return;
  const action = button.dataset.reviewAction, uid = button.dataset.uid;
  let reply = '';
  if (action === 'reply') { reply = window.prompt('Réponse publique de MS Digital Network (500 caractères max) :') || ''; if (!reply.trim()) return; }
  if (action === 'delete' && !window.confirm('Supprimer définitivement cet avis ?')) return;
  button.disabled = true;
  try {
    const r = await api('reviews-admin', { method: 'POST', body: { action, uid, reply } });
    showToast(r.message || 'Enregistré.', 'success');
    await renderPage();
  } catch (error) { showToast(error.message, 'error'); button.disabled = false; }
});
function loadWebBuilderPage() {
  return `${pageHeading('APPLICATION UTILISATEUR MSDN', 'MSDN Web Builder', 'Sites et applications créés par les membres : quotas, suspensions, journaux et connecteur IA.')}<section class="panel"><div class="panel-body"><p>L’administration complète s’ouvre sur le domaine principal, avec la même session.</p><p><a class="btn btn-pri" href="https://msdigitalnetwork.site/builder/#/admin" target="_blank" rel="noopener">Ouvrir l’administration Web Builder →</a></p></div></section>`;
}
function loadShopManagementPage() {
  // Chaque rubrique est une vraie page de MS CHOP, ouverte en plein écran (plus de cadre intégré).
  const areas = [
    ['stores', '🏬', 'Boutiques', 'Valider, suspendre, voir les vendeurs'],
    ['products', '🛒', 'Catalogue', 'Produits publiés et à vérifier'],
    ['payments', '💳', 'Paiements', 'Commandes payées et en attente'],
    ['claims', '⚖️', 'Réclamations', 'Litiges et remboursements'],
    ['reports', '🚩', 'Signalements', 'Produits et boutiques signalés'],
    ['support', '💬', 'Assistance', 'Messages des acheteurs et vendeurs'],
    ['finance', '📈', 'Finances', 'Revenus, retraits et affiliation'],
    ['team', '👥', 'Équipe', 'Modérateurs de la boutique'],
    ['members', '🧑‍🤝‍🧑', 'Utilisateurs', 'Comptes acheteurs et vendeurs']
  ];
  const cards = areas.map(([tab, icon, title, hint]) => '<a class="quick-card" style="text-decoration:none" href="/shop/?vue=admin&embedded=founder&onglet=' + tab + '"><span class="quick-icon" aria-hidden="true">' + icon + '</span><span><strong>' + title + '</strong><small>' + hint + '</small></span></a>').join('');
  return pageHeading('MARKETPLACE · MS DIGITAL NETWORK', 'Gestion complète de MS CHOP', 'Choisis une rubrique : elle s’ouvre en pleine page, avec un bouton pour revenir ici. Cet espace est réservé au Fondateur.', '<a class="btn btn-outline" href="/shop/" target="_blank" rel="noopener">Voir la boutique ↗</a>') +
    '<section class="panel"><div class="panel-head"><div><h3>Centre de gestion MS CHOP</h3><p>Même compte MSDN ; les opérations sensibles restent contrôlées par le serveur.</p></div><span class="status-pill status-active">Espace Fondateur</span></div><div class="panel-body"><div class="quick-grid">' + cards + '</div></div></section>';
}

async function loadRealtimeMembersPage() {
  if (currentAccess?.role !== 'owner' || currentUser?.uid !== '8hq8VLvE3VXVPNANM6kyuWmw4k43') throw new Error('Cette page est réservée au Fondateur principal.');
  const query = `?section=realtime-members&source=${encodeURIComponent(realtimeMembersSource)}${realtimeMembersCursor ? `&cursor=${encodeURIComponent(realtimeMembersCursor)}` : ''}`;
  const response = await api('msdn-operations', { query });
  const data = response.data || {};
  realtimeMembersNextCursor = data.nextCursor || null;
  const rows = (data.records || []).map(row => `<tr data-rt-user-row data-search="${escapeHtml([row.name,row.email,row.uid].join(' ').toLowerCase())}"><td><strong>${escapeHtml(row.name || 'Membre sans nom')}</strong><br><small class="muted"><code>${escapeHtml(row.uid)}</code></small></td><td>${escapeHtml(row.email || '—')}<br><small class="muted">${escapeHtml(row.phone || '')}</small></td><td>${escapeHtml([row.country,row.city].filter(Boolean).join(' · ') || '—')}</td><td>${escapeHtml(row.planId || '—')} · ${escapeHtml(row.planStatus || '—')}</td><td><span class="status-pill ${row.banned ? 'status-rejected' : 'status-active'}">${escapeHtml(row.status || (row.banned ? 'Suspendu' : 'Actif'))}</span></td><td><button class="btn btn-danger btn-small" type="button" data-rt-delete="${escapeHtml(row.uid)}" data-rt-name="${escapeHtml(row.name || 'Membre')}" data-rt-source="${realtimeMembersSource}">Supprimer</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">Aucun profil trouvé dans cette branche.</td></tr>';
  const legacyActive = realtimeMembersSource === 'legacy';
  return `${pageHeading('GOUVERNANCE · DONNÉES FIREBASE','Profils Realtime Database','Consulte les profils enregistrés directement dans Firebase Realtime Database. Les comptes du schéma courant et les profils historiques sont consultables séparément. Réservé au Fondateur principal.')}
    <div class="notice notice-warning" style="margin:14px 0"><strong>Suppression complète.</strong> Le bouton supprime les données Realtime associées à l’UID et le compte Firebase Authentication correspondant s’il existe. La suppression est refusée si un solde, retrait, commande, mission ou litige reste en cours.</div>
    <section class="panel"><div class="panel-header"><h2>Sources Realtime Database</h2><button class="btn btn-secondary btn-small" type="button" data-rt-refresh>Actualiser</button></div><div class="panel-body"><div class="heading-actions"><button type="button" class="btn ${legacyActive ? 'btn-secondary' : 'btn-primary'}" data-rt-switch-source="v3">Schéma courant · msdn/v3/users</button><button type="button" class="btn ${legacyActive ? 'btn-primary' : 'btn-secondary'}" data-rt-switch-source="legacy">Historique · /users</button></div><p class="muted small" style="margin-top:10px">${escapeHtml(data.note || '')} Les mêmes UID peuvent apparaître dans les deux sources : une suppression retire les données liées dans les deux branches.</p></div></section>
    <section class="panel"><div class="panel-header"><h2>${legacyActive ? 'Profils historiques' : 'Profils du schéma courant'}</h2><span class="status-pill">${Number(data.pageSize || 0)} profil(s) sur cette page</span></div><div class="panel-body"><input id="realtimeMemberSearch" type="search" placeholder="Filtrer cette page par nom, e-mail ou UID" aria-label="Rechercher dans les profils affichés" style="width:100%;max-width:560px;margin-bottom:14px"><div class="table-wrap"><table class="data-table"><thead><tr><th>Nom / UID</th><th>E-mail / téléphone</th><th>Pays / ville</th><th>Abonnement</th><th>Statut</th><th>Action</th></tr></thead><tbody id="realtimeMemberRows">${rows}</tbody></table></div><div class="heading-actions" style="margin-top:14px"><button type="button" class="btn btn-secondary" data-rt-next ${realtimeMembersNextCursor ? '' : 'disabled'}>Charger les 100 profils suivants</button><span class="muted small">${realtimeMembersNextCursor ? 'D’autres profils existent.' : 'Fin de cette branche Realtime.'}</span></div></div></section>
    <dialog id="realtimeDeleteDialog" class="msdn-modal" aria-labelledby="realtimeDeleteTitle"><form id="realtimeDeleteForm" class="panel-body"><div class="eyebrow">ACTION IRRÉVERSIBLE · FONDATEUR</div><h2 id="realtimeDeleteTitle">Supprimer ce profil et ses données</h2><p id="realtimeDeleteTarget" class="muted"></p><div class="notice notice-danger"><strong>ATTENTION — SUPPRESSION DÉFINITIVE.</strong> Toutes les branches Realtime reliées à cet UID seront nettoyées et l’utilisateur sera supprimé de Firebase Authentication s’il existe. Cette action est irréversible. Les suppressions sont bloquées en cas de solde, retrait, commande, mission ou réclamation en cours. Les documents conservés pour des obligations légales doivent être traités séparément.</div><input type="hidden" name="uid"><input type="hidden" name="source"><label>Code Google Authenticator (6 chiffres)<input name="authenticatorCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label><label>Code fondateur personnel<input name="founderCode" type="password" autocomplete="off" minlength="16" required></label><label>Tape exactement SUPPRIMER<input name="confirm" autocomplete="off" required></label><label>Confirme l’UID affiché<input name="confirmUid" autocomplete="off" required></label><div class="heading-actions" style="justify-content:flex-end"><button type="button" class="btn btn-secondary" data-rt-cancel>Annuler</button><button type="submit" class="btn btn-danger">Supprimer définitivement</button></div></form></dialog>`;
}

function bindRealtimeMembersActions() {
  const content = $('#page-content');
  if (!content || content.dataset.rtMembersBound === '1') return;
  content.dataset.rtMembersBound = '1';
  content.addEventListener('input', event => {
    if (!event.target.matches('#realtimeMemberSearch')) return;
    const q = String(event.target.value || '').trim().toLowerCase();
    content.querySelectorAll('[data-rt-user-row]').forEach(row => { row.hidden = !!q && !String(row.dataset.search || '').includes(q); });
  });
  content.addEventListener('click', async event => {
    const source = event.target.closest('[data-rt-switch-source]');
    if (source) {
      realtimeMembersSource = source.dataset.rtSwitchSource === 'legacy' ? 'legacy' : 'v3';
      realtimeMembersCursor = '';
      await renderPage();
      return;
    }
    if (event.target.closest('[data-rt-refresh]')) { realtimeMembersCursor = ''; await renderPage(); return; }
    if (event.target.closest('[data-rt-next]')) {
      if (!realtimeMembersNextCursor) return;
      realtimeMembersCursor = realtimeMembersNextCursor;
      await renderPage();
      return;
    }
    if (event.target.closest('[data-rt-cancel]')) { $('#realtimeDeleteDialog')?.close(); return; }
    const button = event.target.closest('[data-rt-delete]');
    if (!button) return;
    if (currentAccess?.role !== 'owner' || currentUser?.uid !== '8hq8VLvE3VXVPNANM6kyuWmw4k43') return showToast('Action réservée au Fondateur principal.','error');
    const form = $('#realtimeDeleteForm');
    if (!form) return;
    form.elements.uid.value = button.dataset.rtDelete || '';
    form.elements.source.value = button.dataset.rtSource || 'v3';
    form.elements.confirm.value = '';
    form.elements.confirmUid.value = '';
    form.elements.authenticatorCode.value = '';
    form.elements.founderCode.value = '';
    $('#realtimeDeleteTarget').textContent = `${button.dataset.rtName || 'Membre'} · UID ${button.dataset.rtDelete || ''}`;
    $('#realtimeDeleteDialog')?.showModal();
  });
  content.addEventListener('submit', async event => {
    const form = event.target.closest('#realtimeDeleteForm');
    if (!form) return;
    event.preventDefault();
    if (currentAccess?.role !== 'owner' || currentUser?.uid !== '8hq8VLvE3VXVPNANM6kyuWmw4k43') return showToast('Action réservée au Fondateur principal.','error');
    const data = new FormData(form);
    const uid = String(data.get('uid') || '');
    if (String(data.get('confirm') || '') !== 'SUPPRIMER' || String(data.get('confirmUid') || '') !== uid) return showToast('La double confirmation ne correspond pas.','error');
    const submit = form.querySelector('[type="submit"]');
    if (submit) { submit.disabled = true; submit.textContent = 'Vérification et suppression…'; }
    try {
      const result = await api('msdn-operations', { method:'POST', body:{ action:'realtime-member-delete', uid, source:String(data.get('source') || 'v3'), confirm:'SUPPRIMER', confirmUid:uid, authenticatorCode:String(data.get('authenticatorCode') || ''), founderCode:String(data.get('founderCode') || '') }, timeoutMs:60000 });
      $('#realtimeDeleteDialog')?.close();
      showToast(result.message || 'Profil supprimé.','success');
      realtimeMembersCursor = '';
      await renderPage();
    } catch (error) {
      showToast(error.message || 'Suppression refusée.','error');
      if (submit) { submit.disabled = false; submit.textContent = 'Supprimer définitivement'; }
    }
  });
}

async function loadCloudStorageManagerPage() {
  const response = await api('storage-manager');
  const data = response.data || {};
  const totals = data.totals || {};
  const fmt = value => new Intl.NumberFormat('fr-FR').format(Number(value) || 0);
  const buckets = Object.entries(data.buckets || {}).map(([name, info]) => `<div class="panel" style="padding:12px"><b>${escapeHtml(name)}</b><div class="muted small">${info.error ? `Erreur : ${escapeHtml(info.error)}` : `${fmt(info.objects)} fichier(s) · ${fmt(info.bytes)} octets${info.complete ? '' : ' · inventaire partiel'}`}</div></div>`).join('');
  const apps = (data.applications || []).map(app => `<div class="panel" style="padding:10px"><b>${escapeHtml(app.app_id)}</b><div class="muted small">Worker ${escapeHtml(app.worker_name)} · ${escapeHtml(app.bucket_name)} · ${app.enabled ? 'Actif' : 'Désactivé'}</div></div>`).join('') || '<p class="muted">Aucun jeton applicatif n’est encore enregistré.</p>';
  const events = (data.recentEvents || []).map(event => `<tr><td>${escapeHtml(dateTimeText(event.created_at))}</td><td>${escapeHtml(event.app_id || '')}</td><td>${escapeHtml(event.action || '')}</td><td>${escapeHtml(event.status || '')}</td></tr>`).join('') || '<tr><td colspan="4">Aucun événement enregistré.</td></tr>';
  return `<section class="panel"><div class="panel-head"><div><h3>MSDN CLOUD STORAGE MANAGER</h3><p>Supervision de la copie secondaire R2. Les originaux et les transactions métiers ne sont jamais supprimés par ces commandes. Les reprises en file attendent encore les adaptateurs fournisseurs applicatifs.</p></div><button class="btn btn-secondary" type="button" data-storage-refresh>Actualiser</button></div><div class="panel-body"><div class="form-grid"><div class="panel"><div class="panel-body"><strong>Fichiers suivis</strong><h2>${fmt(totals.files)}</h2></div></div><div class="panel"><div class="panel-body"><strong>Volume R2 vérifié</strong><h2>${fmt(totals.bytes)} octets</h2></div></div><div class="panel"><div class="panel-body"><strong>Fichiers vérifiés</strong><h2>${fmt(totals.verified)}</h2></div></div><div class="panel"><div class="panel-body"><strong>Erreurs</strong><h2>${fmt(totals.errors)}</h2></div></div></div><p class="field-hint">Jobs en attente : ${fmt(data.pendingJobs)} · Capacité disponible : ${escapeHtml(data.capacity ?? 'Non communiquée par R2')}</p><div class="heading-actions" style="flex-wrap:wrap"><button class="btn btn-primary" type="button" data-storage-action="verify">Vérifier les fichiers</button><button class="btn btn-secondary" type="button" data-storage-action="repair">Réparer les références (mise en file)</button><button class="btn btn-secondary" type="button" data-storage-action="retry">Remettre les reprises en file</button></div><p class="field-hint" id="storage-manager-message" role="status"></p></div></section><section class="panel"><div class="panel-head"><div><h3>Buckets R2</h3><p>Inventaire observé par l’API. Il ne correspond pas à la capacité libre du compte.</p></div></div><div class="panel-body"><div class="form-grid">${buckets}</div></div></section><section class="panel"><div class="panel-head"><div><h3>Applications raccordées</h3><p>Une application apparaît ici après provisionnement de son secret et inscription de son empreinte dans D1.</p></div></div><div class="panel-body"><div class="form-grid">${apps}</div></div></section><section class="panel"><div class="panel-head"><div><h3>Événements récents</h3></div></div><div class="panel-body"><div style="overflow:auto"><table class="data-table"><thead><tr><th>Date</th><th>Application</th><th>Action</th><th>État</th></tr></thead><tbody>${events}</tbody></table></div></div></section>`;
}

async function renderPage() {
  const content = $('#page-content');
  if (!content.innerHTML.trim()) content.innerHTML = '<div class="panel"><div class="panel-body">Chargement des données…</div></div>';
  buildNavigation();
  const labels = Object.fromEntries(navGroups.flatMap(group=>group.items).map(([route,label])=>[route,label]));
  $('#breadcrumb-current').textContent = labels[currentRoute] || (currentRoute==='profile'?'Mon profil':'Vue générale');
  try {
    let html;
    if (currentRoute === 'inbox') html = loadInboxPage();
    else if (currentRoute === 'shop-management') html = loadShopManagementPage();
    else if (currentRoute === 'reviews-msdn') html = await loadReviewsPage();
    else if (currentRoute === 'web-builder') html = loadWebBuilderPage();
    else if (currentRoute === 'delivery-control') html = await loadDeliveryControlPage();
    else if (msdnServiceRoutes[currentRoute]) html = await loadMsdnServicePage(currentRoute);
    else if (currentRoute === 'overview') html = await loadOverview();
    else if (currentRoute === 'team') html = await loadTeamPage();
    else if (currentRoute === 'members') html = await loadMembersPage();
    else if (currentRoute === 'realtime-members') html = await loadRealtimeMembersPage();
    else if (currentRoute === 'account-sync') html = await loadAccountSyncPage();
    else if (currentRoute === 'passes') html = await loadPassesPage();
    else if (modules[currentRoute]) html = await loadModulePage(currentRoute);
    else if (currentRoute === 'my-earnings') html = await loadMyEarningsPage();
    else if (currentRoute === 'work-earnings') html = await loadWorkEarnPage();
    else if (currentRoute === 'withdraw-methods') html = await loadWithdrawMethodsPage();
    else if (currentRoute === 'work-settings') html = await loadWorkSettingsPage();
    else if (currentRoute === 'finance') html = await loadFinancePage();
    else if (currentRoute === 'reports') html = await loadReportsPage();
    else if (currentRoute === 'blocked-users') html = await loadBlockedUsersPage();
    else if (currentRoute === 'cloud-storage') html = await loadCloudStorageManagerPage();
    else if (currentRoute === 'mail-center') html = await loadMailCenterPage({ api, escapeHtml, showToast });
    else if (currentRoute === 'security') html = await loadSecurityPage();
    else if (currentRoute === 'settings') html = await loadSettingsPage();
    else if (currentRoute === 'profile') html = await loadProfilePage();
    else html = emptyState('⌑','Rubrique indisponible','Cette rubrique n’est pas accessible avec les permissions de ton compte.');
    content.innerHTML = html;
    if (currentRoute === 'mail-center') bindMailCenter(content, renderPage);
    if (currentRoute === 'delivery-control') bindDeliveryControlActions();
    if (currentRoute === 'realtime-members') bindRealtimeMembersActions();
    hydratePendingBadge();
    const pageCount = routeBadgeCount(currentRoute);
    const crumb = $('#breadcrumb-current');
    if (crumb) { crumb.querySelector('.page-badge')?.remove(); if (pageCount > 0) crumb.insertAdjacentHTML('beforeend', ' <span class="nav-badge page-badge">' + (pageCount > 99 ? '99+' : pageCount) + '</span>'); }
    // Pas de message à chaque ouverture de page : le titre de la page suffit (moins de bruit à l'écran).
    if (currentRoute === 'notifications-msdn') { hydratePushStatus(); hydratePushSchedules(); }
    if (currentRoute === 'settings') $('#settings-theme').value = localStorage.getItem('msdn-founder-theme') || 'light';
  } catch (error) {
    const rawMessage = String(error?.message || '');
    const friendlyMessage = currentRoute === 'delivery-control' && /compte livreur invalide|courier.*invalid/i.test(rawMessage)
      ? 'Le service livreur ne reconnaît pas encore ce compte. Actualise la page et vérifie que le profil MSDN du livreur est complet et approuvé. Si le problème continue, redéploie les services Membres et Delivery depuis le paquet de mise à jour.'
      : (/cannot read|is not a function|is not defined|undefined|null|unexpected token/i.test(rawMessage) ? 'Cette rubrique n’a pas pu s’afficher. Actualise la page ; si le problème continue, vérifie la connexion puis réessaie.' : rawMessage) || 'Une erreur inattendue est survenue. Réessaie.';
    content.innerHTML = `${pageHeading('ERREUR DE CHARGEMENT','Impossible de charger cette rubrique','La requête n’a pas abouti.') }<div class="notice notice-error">${escapeHtml(friendlyMessage)}</div><button class="btn btn-secondary" data-action="refresh-route">Réessayer</button>`;
  }
}
function setFounderSidebar(open, restoreFocus = true) {
  const sidebar = $('#sidebar');
  const overlay = $('#mobile-overlay');
  const toggle = $('#menu-toggle');
  if (!sidebar || !overlay) return;
  const mobile = window.matchMedia('(max-width:850px)').matches;
  const visible = Boolean(open) && mobile;
  const focusWasInside = sidebar.contains(document.activeElement);
  sidebar.classList.toggle('open', visible);
  sidebar.setAttribute('aria-hidden', String(mobile && !visible));
  overlay.classList.toggle('hidden', !visible);
  overlay.setAttribute('aria-hidden', String(!visible));
  document.body.classList.toggle('menu-open', visible);
  if (toggle) {
    toggle.setAttribute('aria-expanded', String(visible));
    toggle.setAttribute('aria-label', visible ? 'Fermer le menu' : 'Ouvrir le menu');
    toggle.title = visible ? 'Fermer le menu' : 'Ouvrir le menu';
    toggle.textContent = visible ? '×' : '☰';
  }
  if (visible) {
    const firstItem = sidebar.querySelector('.nav-link:not([disabled])');
    if (firstItem) requestAnimationFrame(() => firstItem.focus({ preventScroll: true }));
  } else if (restoreFocus && focusWasInside && toggle) {
    toggle.focus({ preventScroll: true });
  }
}
function goTo(route) {
  if (!canSeeRoute(route)) { showToast('Cette rubrique ne fait pas partie de tes autorisations.', 'error'); return; }
  currentRoute = route;
  setFounderSidebar(false, false);
  $('#user-dropdown').classList.add('hidden');
  renderPage();
}
function showModal(title, body, submitLabel = 'Enregistrer') {
  $('#modal-root').innerHTML = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}"><div class="modal-head"><h3>${escapeHtml(title)}</h3><button class="modal-close" type="button" data-action="close-modal">×</button></div><div class="modal-body">${body}</div><div class="modal-foot"><button class="btn btn-outline" type="button" data-action="close-modal">Annuler</button><button class="btn btn-primary" type="button" id="modal-submit">${escapeHtml(submitLabel)}</button></div></section></div>`;
}
function closeModal() { $('#modal-root').innerHTML = ''; modalSubmitBusy = false; }
function inviteModal(prefill = {}) {
  const preselected = new Set(Array.isArray(prefill.permissions) ? prefill.permissions : []);
  const permissions = permissionLabels.map(([key,label,desc])=>`<label class="permission-option"><input type="checkbox" name="permissions" value="${key}" ${preselected.has(key)?'checked':''}><span><strong>${escapeHtml(label)}</strong><small>${escapeHtml(desc)}</small></span></label>`).join('');
  showModal('Inviter un fondateur ou collaborateur',`<form id="invite-form" class="modal-form"><div class="info-banner"><span>✉</span><div><strong>Invitation par adresse e-mail</strong>Le membre devra se connecter avec cette adresse et la vérifier. L’invitation n’accorde aucun accès avant cette étape.</div></div><div class="field"><label>Nom complet</label><input name="displayName" required maxlength="120" placeholder="Nom et prénom" value="${escapeHtml(prefill.name||'')}"></div><div class="field"><label>Adresse e-mail Firebase</label><input name="email" type="email" required maxlength="180" placeholder="nom@exemple.com" value="${escapeHtml(prefill.email||'')}"></div><input type="hidden" name="existingPhotoUrl" value="${escapeHtml(prefill.photoUrl||'')}"><div class="form-grid"><div class="field"><label>Fonction</label><select name="role"><option value="cofounder">Cofondateur</option><option value="founder">Fondateur</option><option value="director">Directeur</option><option value="finance">Responsable financier</option><option value="manager">Responsable</option><option value="technician">Technique</option><option value="partner">Partenaire stratégique</option><option value="auditor">Auditeur</option><option value="collaborator">Collaborateur</option></select></div><div class="field"><label>Département</label><select name="department"><option value="direction">Direction générale</option><option value="finance">Finance</option><option value="technique">Technique</option><option value="marketing">Marketing</option><option value="formation">Formation</option><option value="communication">Communication</option><option value="assistance">Assistance</option><option value="general">Général</option></select></div></div><div class="field"><label>Intitulé du poste (facultatif)</label><input name="title" maxlength="100" placeholder="Ex. Cofondateur — Direction technique"></div><div class="field"><label>Photo de profil (Cloudinary)</label><input name="photoFile" type="file" accept="image/*"><small class="field-hint">JPG, PNG ou WebP · 200 Mo maximum. La photo sera envoyée au dossier MSDN de l’équipe.</small></div><div class="field"><label>Présentation courte (facultatif)</label><textarea name="bio" maxlength="600" placeholder="Responsabilités et présentation du membre…">${escapeHtml(prefill.bio||'')}</textarea></div><div class="field"><label>Profils de permissions (cumulables)</label><div class="work-pack-grid">${PERMISSION_PROFILES.map(profile=>`<label class="work-pack"><input type="checkbox" data-permission-profile="${profile.id}"><b>${escapeHtml(profile.label)}</b></label>`).join('')}<label class="work-pack"><input type="checkbox" data-custom-permissions><b>Accès personnalisé</b></label></div><small class="field-hint">Les profils ajoutent leurs droits aux cases ci-dessous. Tu peux ensuite ajuster chaque autorisation.</small></div><div class="field"><label>Permissions individuelles</label><div class="permission-grid">${permissions}</div></div><p class="permission-readonly">Le propriétaire principal ne peut pas être attribué depuis ce formulaire. Les permissions sont contrôlées côté serveur.</p></form>`,'Envoyer l’invitation');
  bindPermissionProfiles('#invite-form');
}
function recordModal(collection, existing = null) {
  const config = modules[collection];
  const title = existing ? `Modifier — ${config.title}` : `Ajouter — ${config.title}`;
  const hasImageUpload = ['trainings', 'videos', 'ebooks', 'products'].includes(collection);
  const fields = config.fields.filter(field => !(hasImageUpload && field[0] === 'image'));
  const imageUpload = hasImageUpload ? `<div class="field full"><label>Photo / couverture / miniature (JPG, PNG ou WebP · 200 Mo max)</label><div class="msdn-media-preview" id="content-image-preview">${existing?.image ? `<img src="${safeHref(existing.image)}" alt="Aperçu du média" loading="lazy">` : `<span>Aucune image sélectionnée</span>`}</div><input id="content-image-file" type="file" accept="image/png,image/jpeg,image/webp"><input type="hidden" name="image" value="${escapeHtml(existing?.image || '')}"></div>` : '';
  const videoUpload = ['trainings', 'videos'].includes(collection) ? `<div class="field full"><label>Ajouter une vidéo (MP4, MOV ou WebM · 200 Mo max)</label><input id="content-video-file" type="file" accept="video/mp4,video/quicktime,video/webm,video/x-m4v"><small class="field-hint">Facultatif : tu peux aussi conserver un lien YouTube ou Cloudinary. La vidéo est envoyée directement à Cloudinary.</small></div>` : '';
  const ebookUpload = collection === 'ebooks' ? `<div class="field full"><label>Fichier PDF de l’e-book (obligatoire pour un nouvel e-book · 200 Mo max)</label>${existing?.fileUrl ? `<p><a href="${safeHref(existing.fileUrl)}" target="_blank" rel="noopener noreferrer">Ouvrir le PDF actuel</a></p>` : ''}<input id="ebook-pdf-file" type="file" accept="application/pdf,.pdf" ${existing?.fileUrl?'':'required'}><input type="hidden" name="fileUrl" value="${escapeHtml(existing?.fileUrl||'')}"><span class="field-hint" id="ebook-pdf-status"></span></div><div class="field full"><div class="notice notice-info"><strong>Paiement des e-books</strong>MS Digital Network utilise KomiPay (MyNITA / Amanata). Si Chariow est choisi, le client paie sur la page Chariow du produit.</div></div>` : '';
  const appLogo = collection === 'apps' ? `<div class="field full"><label>Logo de l’application (JPG, PNG ou WebP · 200 Mo max)</label>${existing?.logo ? `<img src="${safeHref(existing.logo)}" alt="Logo actuel" style="width:72px;height:72px;object-fit:cover;border-radius:12px;margin-bottom:8px">` : ''}<input id="app-logo-file" type="file" accept="image/png,image/jpeg,image/webp"><input type="hidden" name="logo" value="${escapeHtml(existing?.logo || '')}"></div><div class="field full"><label>Fichier de l’application (APK, AAB, XAPK, ZIP ou PDF · 200 Mo maximum)</label><input id="app-file" type="file" accept=".apk,.aab,.xapk,.zip,.pdf"><p class="field-hint">Si tu choisis un fichier, il remplace le lien de téléchargement. Les limites de taille dépendent aussi de ton offre Cloudinary.</p></div>` : '';
  const origin = existing?.origin ? `<div class="notice notice-info full"><strong>Origine :</strong> ${escapeHtml(existing.origin)} · ${existing.ownerUid || existing.sellerUid ? `UID propriétaire : ${escapeHtml(existing.ownerUid || existing.sellerUid)}` : 'Fiche créée dans le Founder Center'}</div>` : '';
  showModal(title, `<form id="record-form" class="modal-form" data-collection="${collection}" data-id="${escapeHtml(existing?.id || '')}"><div class="form-grid">${origin}${fields.map(field => fieldHtml(field, existing || {})).join('')}${imageUpload}${videoUpload}${ebookUpload}${appLogo}</div></form>`, existing ? 'Enregistrer les modifications' : 'Enregistrer la fiche');
}

function financeModal() {
  showModal('Nouvelle écriture interne',`<form id="finance-form" class="modal-form"><div class="info-banner"><span>ⓘ</span><div><strong>Pas de mouvement de portefeuille</strong>Cette écriture ne modifie aucun solde membre. Une dépense est enregistrée comme « à examiner ».</div></div><div class="field"><label>Type</label><select name="type"><option value="expense">Dépense opérationnelle — à examiner</option><option value="memo">Note de suivi — informative</option></select></div><div class="field"><label>Libellé</label><input name="title" required maxlength="180"></div><div class="field"><label>Montant (FCFA)</label><input name="amount" type="number" min="1" step="1" required></div><div class="field"><label>Note</label><textarea name="note" maxlength="1000"></textarea></div></form>`,'Ajouter au journal');
}
async function editTeamModal(uid) {
  try {
    const data = await api('team');
    const selected = data.members.find(item=>item.uid===uid);
    if (!selected || selected.role==='owner') return showToast('Ce profil ne peut pas être modifié ici.','error');
    const roleField = currentAccess?.role === 'owner'
      ? `<div class="field"><label>Fonction</label><select name="role">${[['cofounder','Cofondateur'],['founder','Fondateur'],['director','Directeur'],['finance','Responsable financier'],['manager','Responsable'],['technician','Technique'],['partner','Partenaire stratégique'],['auditor','Auditeur'],['collaborator','Collaborateur']].map(([v,l])=>`<option value="${v}" ${selected.role===v?'selected':''}>${l}</option>`).join('')}</select></div>`
      : `<div class="field"><label>Fonction</label><p class="permission-readonly">${escapeHtml(roleNames[selected.role]||selected.role||'—')} · modification réservée au fondateur principal</p><input type="hidden" name="role" value="${escapeHtml(selected.role||'collaborator')}"></div>`;
    showModal(`Modifier — ${selected.displayName||selected.email}`,`<form id="team-profile-form" class="modal-form" data-uid="${escapeHtml(uid)}"><div class="field"><label>Nom complet</label><input name="displayName" required maxlength="120" value="${escapeHtml(selected.displayName||'')}"></div>${roleField}<div class="form-grid"><div class="field"><label>Département</label><select name="department">${[['direction','Direction générale'],['finance','Finance'],['technique','Technique'],['marketing','Marketing'],['formation','Formation'],['communication','Communication'],['assistance','Assistance'],['general','Général']].map(([v,l])=>`<option value="${v}" ${selected.department===v?'selected':''}>${l}</option>`).join('')}</select></div><div class="field"><label>Intitulé du poste</label><input name="title" maxlength="100" value="${escapeHtml(selected.title||'')}"></div></div><div class="field"><label>Remplacer la photo de profil</label><input name="photoFile" type="file" accept="image/*"><small class="field-hint">Photo actuelle : ${selected.photoUrl?'enregistrée':'aucune'}. JPG, PNG ou WebP · 200 Mo maximum.</small></div><div class="field"><label>Présentation courte</label><textarea name="bio" maxlength="600">${escapeHtml(selected.bio||'')}</textarea></div></form>`,'Enregistrer le profil');
  } catch(error) { showToast(error.message,'error'); }
}

function bindPermissionProfiles(selector) {
  const form = document.querySelector(selector);
  if (!form) return;
  form.querySelectorAll('[data-permission-profile]').forEach(input => input.addEventListener('change', () => {
    if (!input.checked) return;
    const profile = PERMISSION_PROFILES.find(item => item.id === input.dataset.permissionProfile);
    if (!profile) return;
    const keys = new Set(profile.permissions);
    form.querySelectorAll('input[name="permissions"]').forEach(box => { if (keys.has(box.value)) box.checked = true; });
  }));
  form.querySelector('[data-custom-permissions]')?.addEventListener('change', event => {
    if (event.currentTarget.checked) showToast('Accès personnalisé : coche ou décoche les permissions individuellement.', 'info');
  });
}
function permissionsModal(uid) {
  const member = (cachedWorkspace.teamMembers || []).find(item=>item.uid===uid);
  api('team').then(data=>{
    const selected = data.members.find(item=>item.uid===uid);
    if (!selected || selected.role==='owner') return showToast('Ce profil ne peut pas être modifié ici.','error');
    const existing = new Set(selected.permissions || []);
    const permissions = permissionLabels.map(([key,label,desc])=>`<label class="permission-option"><input type="checkbox" name="permissions" value="${key}" ${existing.has(key)?'checked':''}><span><strong>${escapeHtml(label)}</strong><small>${escapeHtml(desc)}</small></span></label>`).join('');
    showModal(`Permissions — ${selected.displayName||selected.email}`,`<form id="permissions-form" class="modal-form" data-uid="${escapeHtml(uid)}"><p class="field-hint">Sélectionne un ou plusieurs profils, puis ajuste les autorisations individuellement. Les droits financiers de modification et le rôle propriétaire restent protégés côté serveur.</p><div class="work-pack-grid">${PERMISSION_PROFILES.map(profile=>`<label class="work-pack"><input type="checkbox" data-permission-profile="${profile.id}"><b>${escapeHtml(profile.label)}</b></label>`).join('')}<label class="work-pack"><input type="checkbox" data-custom-permissions><b>Accès personnalisé</b></label></div><div class="permission-grid">${permissions}</div></form>`,'Enregistrer les droits');
    bindPermissionProfiles('#permissions-form');
  }).catch(error=>showToast(error.message,'error'));
}
async function inspectVcfFile(file) {
  if (!/\.vcf$/i.test(file.name || '')) throw new Error('Choisis un fichier au format .vcf.');
  if (!file.size || file.size > 1024 * 1024 * 1024) throw new Error('Le fichier VCF doit faire 1 Go maximum.');
  if (!file.stream || typeof TextDecoder === 'undefined') throw new Error('Ce navigateur ne permet pas de vérifier un VCF volumineux. Essaie avec Chrome à jour.');
  const reader = file.stream().getReader();
  const decoder = new TextDecoder('utf-8', { fatal:true });
  let buffer = '', previous = '', contacts = 0, endings = 0;
  const checkLine = line => {
    const value = String(line || '').replace(/\r$/, '').replace(/^\uFEFF/, '').trim();
    if (/^BEGIN:VCARD$/i.test(value)) contacts++;
    if (/^END:VCARD$/i.test(value)) endings++;
    if (/^(?:[A-Za-z0-9_-]+\.)?(?:PHOTO|LOGO|ATTACH)\s*[;:]/i.test(value)) throw new Error('Les photos et pièces jointes intégrées au VCF sont refusées.');
    if (contacts > 200000000) throw new Error('Le carnet dépasse 200 000 000 contacts.');
  };
  const acceptLine = line => {
    if (line.length > 65536) throw new Error('Une ligne du fichier VCF est trop longue ou contient une pièce jointe.');
    if (/^[ \t]/.test(line)) {
      if (!previous) throw new Error('Le fichier VCF contient une ligne de continuation invalide.');
      previous += line.slice(1);
      return;
    }
    if (previous) checkLine(previous);
    previous = line;
  };
  try {
    while (true) {
      const part = await reader.read();
      buffer += decoder.decode(part.value, { stream:!part.done });
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) { acceptLine(buffer.slice(0,index)); buffer = buffer.slice(index+1); }
      if (part.done) break;
    }
    if (buffer) acceptLine(buffer);
    if (previous) checkLine(previous);
  } catch (error) {
    if (error instanceof TypeError) throw new Error('Le fichier VCF doit être un texte UTF-8 valide.');
    throw error;
  } finally { reader.releaseLock(); }
  if (!contacts || contacts !== endings) throw new Error('Le fichier VCF est incomplet ou mal formé.');
  return contacts;
}
async function uploadTeamPhoto(file) {
  if (!file || !file.size) return '';
  if (!String(file.type || '').startsWith('image/')) throw new Error('Format photo non accepté. Utilise JPG, PNG ou WebP.');
  if (file.size > 200 * 1024 * 1024) throw new Error('La photo dépasse la limite de 200 Mo.');
  const signed = await api('team-photo-signature', { method:'POST', body:{} });
  const form = new FormData();
  form.append('file', file);
  form.append('api_key', signed.apiKey);
  form.append('timestamp', String(signed.timestamp));
  form.append('folder', signed.folder);
  form.append('public_id', signed.publicId);
  form.append('allowed_formats', signed.allowedFormats || 'jpg,jpeg,png,webp');
  form.append('signature', signed.signature);
  const response = await cloudinaryUpload(`https://api.cloudinary.com/v1_1/${encodeURIComponent(signed.cloudName)}/image/upload`, form, file);
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.secure_url) throw new Error(result.error?.message || 'Envoi de la photo impossible sur Cloudinary.');
  return result.secure_url;
}

async function cropToSquare(file, size = 800) {
  if (!file || !file.type || !file.type.startsWith('image/')) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('Image illisible.')); i.src = url; });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2, sy = (img.naturalHeight - side) / 2;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) return file;
    return new File([blob], (file.name || 'logo').replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } finally { URL.revokeObjectURL(url); }
}
async function uploadAppFile(file) {
  if (file.size > 200 * 1024 * 1024) throw new Error('Fichier trop lourd (200 Mo maximum).');
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!['apk','aab','xapk','zip','pdf'].includes(ext)) throw new Error('Format accepté : APK, AAB, XAPK, ZIP ou PDF.');
  const signed = await api('app-logo-signature', { method: 'POST', body: { kind: 'app-file', ext } });
  const form = new FormData();
  form.append('file', file);
  form.append('api_key', signed.apiKey);
  form.append('timestamp', String(signed.timestamp));
  form.append('folder', signed.folder);
  form.append('public_id', signed.publicId);
  form.append('allowed_formats', signed.allowedFormats);
  form.append('signature', signed.signature);
  const response = await cloudinaryUpload(`https://api.cloudinary.com/v1_1/${encodeURIComponent(signed.cloudName)}/raw/upload`, form, file);
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.secure_url) throw new Error(result.error?.message || 'Envoi du fichier impossible sur Cloudinary.');
  return result.secure_url;
}
async function uploadAppLogo(file, kind = 'app', collection = '') {
  if (!String(file.type || '').startsWith('image/')) throw new Error('Format logo non accepté. Utilise JPG, PNG ou WebP.');
  if (file.size > 200 * 1024 * 1024) throw new Error('Le logo dépasse la limite de 200 Mo.');
  const signed = await api('app-logo-signature', { method:'POST', body:{ kind, collection } });
  const form = new FormData();
  form.append('file', file);
  form.append('api_key', signed.apiKey);
  form.append('timestamp', String(signed.timestamp));
  form.append('folder', signed.folder);
  form.append('public_id', signed.publicId);
  form.append('allowed_formats', signed.allowedFormats || 'jpg,jpeg,png,webp');
  form.append('signature', signed.signature);
  const response = await cloudinaryUpload(`https://api.cloudinary.com/v1_1/${encodeURIComponent(signed.cloudName)}/image/upload`, form, file);
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.secure_url) throw new Error(result.error?.message || 'Envoi de l’image impossible sur Cloudinary.');
  return result.secure_url;
}

async function uploadContentVideo(file, collection = 'videos') {
  if (!file || !file.size) return '';
  const allowed = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v'];
  if (!allowed.includes(file.type)) throw new Error('Format vidéo non accepté. Utilise MP4, MOV ou WebM.');
  if (file.size > 200 * 1024 * 1024) throw new Error('La vidéo dépasse la limite de 200 Mo.');
  const signed = await api('app-logo-signature', { method: 'POST', body: { kind: 'content-video', collection } });
  const form = new FormData();
  form.append('file', file);
  form.append('api_key', signed.apiKey);
  form.append('timestamp', String(signed.timestamp));
  form.append('folder', signed.folder);
  form.append('public_id', signed.publicId);
  form.append('allowed_formats', signed.allowedFormats);
  form.append('signature', signed.signature);
  const response = await cloudinaryUpload(`https://api.cloudinary.com/v1_1/${encodeURIComponent(signed.cloudName)}/video/upload`, form, file);
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.secure_url) throw new Error(result.error?.message || 'Envoi de la vidéo impossible sur Cloudinary.');
  return result.secure_url;
}

async function uploadEbookPdf(file) {
  if (!file || !file.size) return '';
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  if (!isPdf) throw new Error('Le document doit être un fichier PDF.');
  if (file.size > 200 * 1024 * 1024) throw new Error('Le PDF dépasse la limite de 200 Mo.');
  const signed = await api('app-logo-signature', { method: 'POST', body: { kind: 'content-file', collection: 'ebooks' } });
  const form = new FormData();
  form.append('file', file);
  form.append('api_key', signed.apiKey);
  form.append('timestamp', String(signed.timestamp));
  form.append('folder', signed.folder);
  form.append('public_id', signed.publicId);
  form.append('allowed_formats', signed.allowedFormats || 'pdf');
  form.append('signature', signed.signature);
  const response = await cloudinaryUpload(`https://api.cloudinary.com/v1_1/${encodeURIComponent(signed.cloudName)}/raw/upload`, form, file);
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.secure_url) throw new Error(result.error?.message || 'Envoi du PDF impossible sur Cloudinary.');
  return result.secure_url;
}

function marketplaceEditModal(item) {
  if (!hasPermission('msdn.marketplace.manage')) return showToast('Tu ne disposes pas du droit de modération Marketplace.','error');
  const field = (name, label, type='text', value='', required=false) => `<div class="field"><label>${escapeHtml(label)}</label><input name="${name}" type="${type}" value="${escapeHtml(value ?? '')}" ${required?'required':''} maxlength="${name==='description'?4000:240}"></div>`;
  showModal('Modifier une publication membre', `<form id="marketplace-edit-form" class="modal-form" data-id="${escapeHtml(item.id)}"><div class="info-banner"><span>✎</span><div><strong>Modification supervisée</strong>Les changements seront synchronisés dans la Marketplace V63 et les chemins historiques. Le propriétaire de la publication reste inchangé.</div></div><div class="form-grid">${field('title','Titre','text',item.title,true)}${field('category','Catégorie','text',item.category,true)}${field('price','Prix FCFA','number',item.price ?? 0,true)}${field('whatsapp','WhatsApp vendeur','text',item.whatsapp||'')}<div class="field full"><label>Description</label><textarea name="description" maxlength="4000">${escapeHtml(item.description||'')}</textarea></div><div class="field full"><label>Photo de la publication (facultatif · JPG, PNG ou WebP · 200 Mo max)</label><div class="msdn-media-preview" id="marketplace-image-preview">${item.image?`<img src="${safeHref(item.image)}" alt="Photo actuelle" loading="lazy">`:'<span>Aucune image</span>'}</div><input id="marketplace-image-file" type="file" accept="image/*"><input type="hidden" name="image" value="${escapeHtml(item.image||'')}"><small class="field-hint">Sélectionne une nouvelle photo pour remplacer l’image actuelle, ou conserve le lien HTTPS existant.</small></div>${field('productUrl','Lien produit HTTPS','url',item.productUrl||'')}${field('chariowUrl','Lien Chariow HTTPS','url',item.chariowUrl||'')}<div class="field"><label>Publication</label><select name="status"><option value="published" ${item.status==='draft'?'':'selected'}>Publié</option><option value="draft" ${item.status==='draft'?'selected':''}>Brouillon</option></select></div></div></form>`, 'Enregistrer les modifications');
}

// Revue d'une preuve Diffuseur dans une fenêtre intégrée (remplace prompt()/confirm()).
function diffReviewModal({decision,uid,id,declared,rate}) {
  const isReject = decision === 'reject';
  const declaredN = Math.max(0, Math.floor(Number(declared) || 0)); const max = declaredN > 0 ? declaredN : 1000000;
  const rateText = String(rate || '').replace('.', ',');
  const body = `<form id="diffuseur-review-form" class="modal-form" data-uid="${escapeHtml(uid)}" data-ref="${escapeHtml(id)}" data-decision="${escapeHtml(decision)}" data-declared="${max}">${isReject ? `<div class="field"><label>Motif du refus (obligatoire)</label><textarea name="reason" rows="4" required minlength="3" maxlength="500" placeholder="Ce qui manque ou n’est pas conforme"></textarea></div><p class="field-hint">Le membre voit ce motif et peut envoyer une nouvelle preuve.</p>` : `<div class="notice notice-info"><strong>Crédit unique</strong>Le gain se calcule sur les vues vérifiées (${escapeHtml(rateText)} F par vue) et n’est appliqué qu’une seule fois.</div><div class="field"><label>Vues vérifiées (saisis un entier entre 0 et ${max})</label><input name="verifiedViews" type="number" inputmode="numeric" min="0" max="${max}" step="1" value="0" required></div><label class="permission-option"><input type="checkbox" name="confirmCredit" required><span><strong>Je confirme ce crédit</strong><small>J’ai vérifié la publication et le nombre de vues.</small></span></label>`}</form>`;
  showModal(isReject ? 'Refuser cette preuve' : 'Valider les vues de la preuve', body, isReject ? 'Confirmer le refus' : 'Créditer les vues vérifiées');
}

// Revue d'une tâche dans une fenêtre intégrée (remplace prompt()/confirm()).
function taskReviewModal({decision,uid,id,declared,rate,tier}) {
  const isReject = decision === 'reject';
  const hasViews = declared !== undefined && declared !== '' && decision !== 'reject';
  const max = Math.max(0, Math.floor(Number(declared) || 0));
  const rateText = String(rate || '').replace('.', ',');
  const views = hasViews ? `<div class="field"><label>Vues VÉRIFIÉES (entier entre 0 et ${max})${rateText ? ` — tarif ${escapeHtml(tier)} : ${escapeHtml(rateText)} F par vue` : ''}</label><input name="verifiedViews" type="number" inputmode="numeric" min="0" max="${max}" step="1" value="0" required></div>` : '';
  const reason = isReject ? `<div class="field"><label>Motif du refus (obligatoire)</label><textarea name="reason" rows="4" required minlength="3" maxlength="500" placeholder="Ce qui manque ou n’est pas conforme"></textarea></div>` : '';
  const confirmBox = isReject ? '' : `<label class="permission-option"><input type="checkbox" name="confirmCredit" required><span><strong>Je confirme la validation</strong><small>La récompense de cette preuve sera créditée une seule fois.</small></span></label>`;
  const body = `<form id="task-review-form" class="modal-form" data-uid="${escapeHtml(uid)}" data-ref="${escapeHtml(id)}" data-decision="${escapeHtml(decision)}" data-declared="${hasViews ? max : ''}">${reason}${views}${confirmBox}</form>`;
  showModal(isReject ? 'Refuser cette preuve de tâche' : 'Valider la preuve de tâche', body, isReject ? 'Confirmer le refus' : 'Valider la preuve');
}

// Revue d'un retrait dans une fenêtre intégrée (remplace prompt()/confirm()).
let pendingAfterModal = null;
function withdrawReviewModal({decision,memberUid,withdrawalId}) {
  const titles = { approve: 'Approuver ce retrait', pay: 'Marquer le versement effectué', reject: 'Refuser ce retrait', review: 'Mettre cette demande en examen' };
  const info = { approve: 'Le montant est débité du solde du membre dès l’approbation.', pay: 'La référence du versement sera enregistrée. Le solde n’est plus débité une seconde fois.', reject: 'Le membre voit ce motif et peut refaire une demande.', review: 'La demande reste en attente et est marquée comme en examen.' };
  const field = decision === 'reject' ? `<div class="field"><label>Motif du refus (obligatoire)</label><textarea name="reason" rows="4" required minlength="3" maxlength="500"></textarea></div>` : decision === 'pay' ? `<div class="field"><label>Référence du versement effectué (obligatoire)</label><input name="reference" type="text" required maxlength="120"></div>` : '';
  const confirmBox = decision === 'review' ? '' : `<label class="permission-option"><input type="checkbox" name="confirmAction" required><span><strong>Je confirme cette action</strong><small>${escapeHtml(info[decision] || '')}</small></span></label>`;
  const body = `<form id="withdrawal-review-form" class="modal-form" data-uid="${escapeHtml(memberUid)}" data-ref="${escapeHtml(withdrawalId)}" data-decision="${escapeHtml(decision)}">${field}${confirmBox}</form>`;
  showModal(titles[decision] || 'Décision retrait', body, decision === 'reject' ? 'Confirmer le refus' : decision === 'pay' ? 'Enregistrer le versement' : 'Confirmer');
}

async function handleModalSubmit() {
  if (modalSubmitBusy) return;
  const form = $('#invite-form') || $('#record-form') || $('#finance-form') || $('#permissions-form') || $('#team-profile-form') || $('#marketplace-edit-form') || $('#receipt-email-form') || $('#diffuseur-review-form') || $('#task-review-form') || $('#withdrawal-review-form');
  if (!form) return;
  if (!form.reportValidity()) return;
  modalSubmitBusy = true;
  const button = $('#modal-submit');
  setBusy(button,true,'Enregistrement…');
  try {
    const fd = new FormData(form);
    if (form.id === 'invite-form') {
      const photoFile = fd.get('photoFile');
      const photoUrl = photoFile instanceof File && photoFile.size ? await uploadTeamPhoto(photoFile) : String(fd.get('existingPhotoUrl')||'');
      const payload = { displayName: fd.get('displayName'), email: fd.get('email'), role: fd.get('role'), department: fd.get('department'), title: fd.get('title'), bio: fd.get('bio'), photoUrl, permissions: fd.getAll('permissions') };
      const result = await api('team',{method:'POST',body:payload});
      if (result.delivery?.ok) showToast(result.note || 'Invitation créée et e-mail envoyé.','success');
      else showToast(result.note || 'Invitation créée, mais l’e-mail n’a pas été envoyé. Ouvre l’équipe et utilise « Renvoyer l’e-mail ».','error');
    } else if (form.id === 'record-form') {
      const record = Object.fromEntries(fd.entries());
      if (form.dataset.collection === 'apps') { const logoFile = $('#app-logo-file')?.files?.[0]; if (logoFile && logoFile.size) record.logo = await uploadAppLogo(await cropToSquare(logoFile)); const appFileInput = $('#app-file')?.files?.[0]; if (appFileInput && appFileInput.size) record.downloadUrl = await uploadAppFile(appFileInput); }
      if (['trainings','videos','ebooks','products'].includes(form.dataset.collection)) { const imgFile = $('#content-image-file')?.files?.[0]; if (imgFile && imgFile.size) record.image = await uploadAppLogo(imgFile, 'content', form.dataset.collection); if (form.dataset.collection === 'ebooks' && !record.image) throw new Error('Importe une image de couverture pour cet e-book.'); }
      if (['trainings','videos'].includes(form.dataset.collection)) { const videoFile = $('#content-video-file')?.files?.[0]; if (videoFile && videoFile.size) { const uploaded = await uploadContentVideo(videoFile, form.dataset.collection); if (form.dataset.collection === 'videos') record.url = uploaded; else record.videoUrl = uploaded; } }
      if (form.dataset.collection === 'ebooks') { const pdfFile = $('#ebook-pdf-file')?.files?.[0]; if (pdfFile && pdfFile.size) { const uploaded = await uploadEbookPdf(pdfFile); record.fileUrl = uploaded; record.url = uploaded; record.contentSource = 'Cloudinary PDF'; } if (!record.fileUrl) throw new Error('Importe le fichier PDF de cet e-book.'); record.price = Math.max(0, Math.round(Number(record.price) || 0)); record.paymentProvider = record.price<=0?'free':(record.paymentProvider==='chariow'?'chariow':'komipay'); record.chariowUrl=String(record.chariowUrl||'').trim(); if(record.paymentProvider==='chariow'&&record.price>0&&!/^https:\/\/[^\s]+$/i.test(record.chariowUrl))throw new Error('Ajoute le lien HTTPS de paiement Chariow.'); if(record.paymentProvider!=='chariow')record.chariowUrl=''; }
      if (form.dataset.collection === 'videos' && !record.url) throw new Error('Ajoute un lien vidéo HTTPS ou sélectionne un fichier vidéo.');
      if (record.participants) record.participants = record.participants.split(',').map(item=>item.trim()).filter(Boolean);
      if (form.dataset.id) await api('workspace',{method:'PATCH',body:{collection:form.dataset.collection,id:form.dataset.id,action:'update',record}});
      else await api('workspace',{method:'POST',body:{collection:form.dataset.collection,record}});
      showToast(form.dataset.id?'Modifications enregistrées.':'Fiche enregistrée.','success');
    } else if (form.id === 'finance-form') {
      await api('finance',{method:'POST',body:Object.fromEntries(fd.entries())});
      showToast('Écriture ajoutée au journal interne.','success');
    } else if (form.id === 'permissions-form') {
      await api('team',{method:'PATCH',body:{uid:form.dataset.uid,action:'permissions',permissions:fd.getAll('permissions')}});
      showToast('Permissions mises à jour.','success');
    } else if (form.id === 'team-profile-form') {
      const photoFile = fd.get('photoFile');
      const photoUrl = photoFile instanceof File && photoFile.size ? await uploadTeamPhoto(photoFile) : '';
      await api('team',{method:'PATCH',body:{uid:form.dataset.uid,action:'profile',displayName:fd.get('displayName'),role:fd.get('role'),department:fd.get('department'),title:fd.get('title'),bio:fd.get('bio'),photoUrl}});
      showToast('Profil de l’équipe mis à jour.','success');
    } else if (form.id === 'receipt-email-form') {
      const result = await api('send-withdrawal-email', { method: 'POST', body: { memberUid: form.dataset.uid, withdrawalId: form.dataset.id, message: String(fd.get('message') || '').trim() } });
      showToast(result.message || 'E-mail envoyé.', 'success');
    } else if (form.id === 'task-review-form') {
      const decision = form.dataset.decision;
      const payload = { action: 'task-review', uid: form.dataset.uid, id: form.dataset.ref, decision, reason: '' };
      if (decision === 'reject') {
        payload.reason = String(fd.get('reason') || '').trim();
        if (!payload.reason) throw new Error('Le motif du refus est obligatoire.');
      } else {
        if (!fd.get('confirmCredit')) throw new Error('Confirme la validation pour continuer.');
        if (form.dataset.declared !== '') {
          const max = Number(form.dataset.declared);
          const raw = String(fd.get('verifiedViews') || '').trim();
          if (!/^\d+$/.test(raw) || Number(raw) > max) throw new Error('Nombre de vues vérifiées invalide.');
          payload.verifiedViews = Number(raw);
        }
      }
      const result = await api('msdn-operations', { method: 'POST', body: payload });
      showToast(result.message || 'Décision enregistrée.', 'success');
    } else if (form.id === 'withdrawal-review-form') {
      const decision = form.dataset.decision;
      const payload = { action: 'withdrawal-review', decision, memberUid: form.dataset.uid, withdrawalId: form.dataset.ref, reason: '', reference: '' };
      if (decision === 'reject') { payload.reason = String(fd.get('reason') || '').trim(); if (!payload.reason) throw new Error('Le motif du refus est obligatoire.'); }
      if (decision === 'pay') { payload.reference = String(fd.get('reference') || '').trim(); if (!payload.reference) throw new Error('La référence du versement est obligatoire.'); }
      if (decision !== 'review' && !fd.get('confirmAction')) throw new Error('Confirme l’action pour continuer.');
      const result = await api('msdn-operations', { method: 'POST', body: payload });
      showToast(result.message || 'Décision enregistrée.', 'success');
      if (['approve', 'pay'].includes(decision) && hasPermission('msdn.withdrawals.manage')) pendingAfterModal = () => openWithdrawalEmailComposer(form.dataset.uid, form.dataset.ref);
    } else if (form.id === 'diffuseur-review-form') {
      const decision = form.dataset.decision;
      const payload = { action: 'diffuseur-review', uid: form.dataset.uid, id: form.dataset.ref, decision };
      if (decision === 'reject') {
        payload.reason = String(fd.get('reason') || '').trim();
        if (!payload.reason) throw new Error('Le motif du refus est obligatoire.');
      } else {
        const max = Number(form.dataset.declared);
        const raw = String(fd.get('verifiedViews') || '').trim();
        if (!/^\d+$/.test(raw) || Number(raw) > max) throw new Error('Nombre de vues vérifiées invalide.');
        if (!fd.get('confirmCredit')) throw new Error('Confirme le crédit pour continuer.');
        payload.verifiedViews = Number(raw);
      }
      const result = await api('msdn-operations', { method: 'POST', body: payload });
      showToast(result.message || 'Décision enregistrée.', 'success');
    } else if (form.id === 'marketplace-edit-form') {
      const record = Object.fromEntries(fd.entries());
      const imageFile = $('#marketplace-image-file')?.files?.[0];
      if (imageFile && imageFile.size) record.image = await uploadAppLogo(imageFile, 'content', 'products');
      const result = await api('msdn-operations', { method:'POST', body:{ action:'marketplace-item-update', id:form.dataset.id, record } });
      showToast(result.message || 'Publication mise à jour.','success');
    }
    closeModal();
    await renderPage();
    if (pendingAfterModal) { const after = pendingAfterModal; pendingAfterModal = null; try { await after(); } catch (afterError) { showToast(afterError.message, 'error'); } }
    if (typeof hydratePendingBadge === 'function') await hydratePendingBadge().catch(() => {});
  } catch (error) {
    // Ne ferme jamais le formulaire après un échec : les champs restent remplis
    // et le message apparaît dans la fenêtre pour permettre une correction.
    const modalBody = $('#modal-root .modal-body');
    if (modalBody) {
      let notice = $('#modal-submit-error');
      if (!notice) {
        notice = document.createElement('div');
        notice.id = 'modal-submit-error';
        notice.className = 'notice notice-error';
        notice.setAttribute('role', 'alert');
        notice.setAttribute('aria-live', 'assertive');
        modalBody.prepend(notice);
      }
      notice.textContent = error.message || 'Enregistrement impossible. Vérifie les informations et réessaie.';
    }
    showToast(error.message,'error');
    setBusy(button,false);
  } finally {
    modalSubmitBusy = false;
  }
}
async function lookupMember(form) {
  const uid = new FormData(form).get('uid')?.trim();
  const result = $('#member-result');
  result.innerHTML = '<div class="notice notice-info">Recherche en cours…</div>';
  try {
    const data = await api('member-lookup',{query:`?uid=${encodeURIComponent(uid)}`});
    memberLookupResult = data.member;
    result.innerHTML = memberResultHtml(data.member);
  } catch (error) {
    memberLookupResult = null;
    result.innerHTML = emptyState('◎','Compte introuvable',error.message);
  }
}
async function handleTeamAction(button) {
  const uid = button.dataset.uid;
  const action = button.dataset.teamAction;
  if (action === 'permissions') return permissionsModal(uid);
  if (action === 'edit') return editTeamModal(uid);
  if (action === 'purge') {
    const typed = prompt('Suppression définitive de ce cofondateur. Tape SUPPRIMER pour confirmer.');
    if (typed !== 'SUPPRIMER') return showToast('Suppression annulée.', 'error');
    try {
      await api('team', { method: 'PATCH', body: { uid, action: 'purge', confirm: 'SUPPRIMER' } });
      showToast('Cofondateur supprimé de l’équipe.', 'success');
      await renderPage();
    } catch (error) { showToast(error.message, 'error'); }
    return;
  }
  if (!confirm(action === 'suspend' ? 'Suspendre cet accès ?' : action === 'remove' ? 'Retirer cet accès de l’équipe ?' : 'Réactiver cet accès ?')) return;
  try {
    await api('team',{method:'PATCH',body:{uid,action}});
    showToast('Accès mis à jour.','success');
    await renderPage();
  } catch (error) { showToast(error.message,'error'); }
}
async function handleRecordAction(button) {
  const { collection, id, recordAction } = button.dataset;
  const existing = (cachedWorkspace[collection] || []).find(item => item.id === id);
  if (recordAction === 'edit') { if (existing) recordModal(collection, existing); return; }
  const labels = { archive: 'Archiver et masquer ce contenu ?', delete: 'Retirer ce contenu de l’application ? L’historique sera conservé.', restore: 'Republier ce contenu côté membres ?' };
  if (!labels[recordAction] || !confirm(labels[recordAction])) return;
  try {
    const result = await api('workspace', { method: 'PATCH', body: { collection, id, action: recordAction } });
    showToast(result.message || (recordAction === 'delete' ? 'Contenu retiré. Historique conservé.' : 'Fiche mise à jour.'), 'success');
    await renderPage();
  } catch (error) { showToast(error.message, 'error'); }
}

function applyTheme(theme) {
  const selected = ['dark', 'light', 'system'].includes(theme) ? theme : 'light';
  const chosen = selected === 'system' ? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : selected;
  document.documentElement.dataset.theme = chosen;
  try { localStorage.setItem('msdn-founder-theme', selected); } catch (error) { console.warn('Préférence de thème non persistée.'); }
  const toggle = $('#theme-toggle');
  const sideToggle = $('#sidebar-theme');
  [toggle, sideToggle].filter(Boolean).forEach(button => {
    button.setAttribute('aria-pressed', String(chosen === 'dark'));
    button.setAttribute('aria-label', chosen === 'dark' ? 'Passer au mode clair' : 'Passer au mode sombre');
    button.title = chosen === 'dark' ? 'Passer au mode clair' : 'Passer au mode sombre';
  });
}
async function logout() {
  if (!auth) return;
  await signOut(auth);
  currentUser = null;
  currentAccess = null;
  cachedWorkspace = {};
  currentRoute = 'overview';
  showAuth();
  showToast('Déconnexion effectuée.','success');
}

function attachEvents() {
  // Connexion unifiée : adresse e-mail Firebase OU identifiant cofondateur
  // historique dans le même champ. Les anciens comptes restent actifs sans
  // exposer un second formulaire ou une seconde interface de connexion.
  $('#login-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!auth) return showAuthMessage('Configuration Firebase Web manquante.', 'error');
    const form = event.currentTarget;
    const identity = String(form.elements.identity.value || '').trim();
    const password = String(form.elements.password.value || '');
    const button = $('#login-button');
    setBusy(button, true, 'Connexion…');
    try {
      if (identity.includes('@')) {
        await signInWithEmailAndPassword(auth, identity.toLowerCase(), password);
      } else {
        const response = await fetch('/fondateur/fn/cofounder-accounts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'login', username: identity, password }),
          cache: 'no-store'
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.token) throw new Error(payload.message || 'Identifiant ou mot de passe incorrect.');
        await signInWithCustomToken(auth, payload.token);
      }
    } catch (error) {
      const message = error.code === 'auth/invalid-credential'
        ? 'E-mail, identifiant ou mot de passe incorrect.'
        : error.code === 'auth/too-many-requests'
          ? 'Trop de tentatives. Réessaie plus tard.'
          : error.message || 'Connexion impossible pour le moment.';
      showAuthMessage(message, 'error');
      setBusy(button, false);
    }
  });
  $('#create-account-button')?.addEventListener('click',()=>{
    $('#login-form').classList.add('hidden');
    $('#forgot-password').classList.add('hidden');
    $('#create-account-button').classList.add('hidden');
    $('#signup-form').classList.remove('hidden');
    $('#auth-message').classList.add('hidden');
  });
  $('#back-to-login').addEventListener('click',()=>{
    $('#signup-form').classList.add('hidden');
    $('#login-form').classList.remove('hidden');
    $('#forgot-password').classList.remove('hidden');
    $('#create-account-button').classList.remove('hidden');
    $('#auth-message').classList.add('hidden');
  });
  $('#signup-form').addEventListener('submit',async event=>{
    event.preventDefault();
    if (!auth) return showAuthMessage('Configuration Firebase manquante.','error');
    const form=event.currentTarget;
    const email=form.email.value.trim().toLowerCase();
    const password=form.password.value;
    if(password!==form.confirm.value) return showAuthMessage('Les deux mots de passe ne correspondent pas.','error');
    const button=$('#signup-button');
    setBusy(button,true,'Création…');
    registrationInProgress = true;
    try {
      const credential=await createUserWithEmailAndPassword(auth,email,password);
      await sendPremiumAuthEmail('verification', credential.user);
      verificationCooldownUntil = Date.now() + 60000;
      await signOut(auth);
      registrationInProgress = false;
      showAuthMessage('Compte créé. Ouvre le lien reçu par e-mail pour vérifier ton adresse, puis connecte-toi. L’accès sera accordé uniquement si une invitation active correspond à cette adresse.','success');
      $('#signup-form').classList.add('hidden');
      $('#login-form').classList.remove('hidden');
      $('#forgot-password').classList.remove('hidden');
      $('#create-account-button').classList.remove('hidden');
      form.reset();
    } catch(error) {
      registrationInProgress = false;
      showAuthMessage(error.code==='auth/email-already-in-use'?'Cette adresse possède déjà un compte. Utilise la connexion.':error.code==='auth/weak-password'?'Choisis un mot de passe d’au moins huit caractères.':error.message,'error');
      setBusy(button,false);
    }
  });
  $('#forgot-password').addEventListener('click',async()=>{
    if (!auth) return showAuthMessage('Configuration Firebase manquante.','error');
    const identity = $('#login-identity').value.trim();
    if (!identity) return showAuthMessage('Saisis ton adresse e-mail.','error');
    if (!identity.includes('@')) return showAuthMessage('La réinitialisation automatique concerne les comptes e-mail. Pour un ancien identifiant cofondateur, demande au fondateur principal de réinitialiser ton accès.','error');
    const email = identity.toLowerCase();
    try { const result = await sendPremiumReset(email); showAuthMessage(result.message || 'Demande traitée.','success'); }
    catch(error) { showAuthMessage(error.message,'error'); }
  });
  $('#verification-confirm')?.addEventListener('click', async () => {
    const button = $('#verification-confirm');
    const status = $('#verification-status');
    setBusy(button, true, 'Vérification…');
    try {
      if (!currentUser) throw new Error('Session absente. Reconnecte-toi avec le compte concerné.');
      await reload(currentUser);
      if (!currentUser.emailVerified) { status.textContent = 'Firebase indique que cette adresse n’est pas encore vérifiée. Ouvre le lien reçu, puis réessaie.'; return; }
      const token = await currentUser.getIdToken(true);
      const response = await fetch('/fondateur/fn/bootstrap', { method:'POST', headers:{ Authorization:`Bearer ${token}`, 'Content-Type':'application/json' }, body:'{}', cache:'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Accès refusé.');
      currentAccess = payload.access;
      showWorkspace();
    } catch (error) { status.textContent = error?.message || 'Impossible d’actualiser la vérification.'; }
    finally { setBusy(button, false); }
  });
  $('#verification-resend')?.addEventListener('click', async () => {
    const button = $('#verification-resend');
    const status = $('#verification-status');
    if (!currentUser || verificationCooldownUntil > Date.now()) return;
    setBusy(button, true, 'Envoi…');
    try {
      await reload(currentUser);
      if (currentUser.emailVerified) { status.textContent = 'Cette adresse est déjà vérifiée. Appuie sur « J’ai vérifié mon adresse ». '; return; }
      await sendPremiumAuthEmail('verification', currentUser);
      verificationCooldownUntil = Date.now() + 60000;
      showVerification(currentUser, 'E-mail accepté par la messagerie MSDN. Attends 60 secondes avant un nouvel envoi.');
    } catch (error) { status.textContent = error?.message || 'L’e-mail n’a pas pu être envoyé.'; }
    finally { setBusy(button, false); }
  });
  $('#verification-logout')?.addEventListener('click', () => { void logout(); });
  $('#toggle-password').addEventListener('click',()=>{const input=$('#login-password');input.type=input.type==='password'?'text':'password';});
  $('#menu-toggle').addEventListener('click',()=>setFounderSidebar(!$('#sidebar').classList.contains('open')));
  $('#sidebar-close').addEventListener('click',()=>setFounderSidebar(false));
  $('#mobile-overlay').addEventListener('click',()=>setFounderSidebar(false));
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&document.body.classList.contains('menu-open'))setFounderSidebar(false);
  });
  $('#theme-toggle').addEventListener('click',()=>applyTheme(document.documentElement.dataset.theme==='dark'?'light':'dark'));
  $('#sidebar-theme').addEventListener('click',()=>applyTheme(document.documentElement.dataset.theme==='dark'?'light':'dark'));
  $('#refresh-button').addEventListener('click',()=>renderPage());
  $('#user-menu-button').addEventListener('click',()=>$('#user-dropdown').classList.toggle('hidden'));
  $('#logout-button').addEventListener('click',logout);
  $('#profile-button').addEventListener('click',()=>goTo('profile'));
  $('#main-nav').addEventListener('click',event=>{const button=event.target.closest('[data-route]');if(button)goTo(button.dataset.route);});
  $('#page-content').addEventListener('click',async event=>{
    const landingPhotoRemove=event.target.closest('[data-landing-photo-remove]');
    if(landingPhotoRemove){
      event.preventDefault();
      const form=landingPhotoRemove.closest('#landing-form');
      if(!form||form.dataset.saving==='1')return;
      landingPhotoRemove.closest('.landing-photo-item')?.remove();
      const empty=document.getElementById('landing-gallery-empty');
      if(empty)empty.hidden=!!document.querySelector('#landing-gallery .landing-photo-item');
      const msg=document.getElementById('landing-msg');
      if(msg)msg.textContent='Enregistrement de la suppression…';
      form.requestSubmit();
      return;
    }
    const safetyReview=event.target.closest('[data-safety-review]');
    if(safetyReview){
      if(currentAccess?.role!=='owner')return showToast('Action réservée au Fondateur principal.','error');
      const targetKey=safetyReview.dataset.targetKey, reporterUid=safetyReview.dataset.reporterUid;
      const note=window.prompt('Note de modération (facultative) :','')||'';
      if(!window.confirm('Confirmer que ce signalement a été examiné ?'))return;
      setBusy(safetyReview,true,'Clôture…');
      try{const result=await api('msdn-operations',{method:'POST',body:{action:'safety-report-review',targetKey,reporterUid,note}});showToast(result.message||'Signalement examiné.','success');await renderPage();}
      catch(error){setBusy(safetyReview,false);showToast(error.message||'Impossible de clôturer le signalement.','error');}
      return;
    }
    const partnerLevel=event.target.closest('[data-partner-level]');
    if(partnerLevel){
      if(currentAccess?.role!=='owner')return showToast('Action réservée au Fondateur principal.','error');
      const uid=partnerLevel.dataset.partnerLevel;
      const raw=window.prompt('Nombre total de filleuls actifs pour ce partenaire :',partnerLevel.dataset.count||'0');
      if(raw===null)return;
      const referralsCount=Number(String(raw).trim());
      if(!Number.isInteger(referralsCount)||referralsCount<0)return showToast('Entre un nombre entier positif ou nul.','error');
      if(!window.confirm('Enregistrer '+referralsCount+' filleul(s) pour ce partenaire ?'))return;
      setBusy(partnerLevel,true,'…');
      try{const result=await api('msdn-operations',{method:'POST',body:{action:'partner-level-set',uid,referralsCount}});showToast(result.message||'Niveau mis à jour.','success');await renderPage();}
      catch(error){setBusy(partnerLevel,false);showToast(error.message||'Action impossible.','error');}
      return;
    }
    const oppSave=event.target.closest('[data-partner-opp-save]');
    if(oppSave){
      if(currentAccess?.role!=='owner')return showToast('Action réservée au Fondateur principal.','error');
      const val=id=>String(document.getElementById(id)?.value||'').trim();
      const dl=val('oppDeadline');
      const body={action:'partner-opportunity-save',title:val('oppTitle'),description:val('oppDesc'),reward:Number(val('oppReward')||0),link:val('oppLink'),deadline:dl?new Date(dl+'T23:59:59').getTime():0};
      if(!body.title||!body.description)return showToast('Titre et description obligatoires.','error');
      if(!window.confirm('Publier cette opportunité pour les membres Partenaires ?'))return;
      setBusy(oppSave,true,'…');
      try{const result=await api('msdn-operations',{method:'POST',body});showToast(result.message||'Opportunité enregistrée.','success');await renderPage();}
      catch(error){setBusy(oppSave,false);showToast(error.message||'Action impossible.','error');}
      return;
    }
    const oppToggle=event.target.closest('[data-partner-opp-toggle]');
    if(oppToggle){
      if(currentAccess?.role!=='owner')return showToast('Action réservée au Fondateur principal.','error');
      const id=oppToggle.dataset.partnerOppToggle, active=oppToggle.dataset.active==='true';
      setBusy(oppToggle,true,'…');
      try{const result=await api('msdn-operations',{method:'POST',body:{action:'partner-opportunity-save',id,title:oppToggle.dataset.title||'',description:oppToggle.dataset.desc||'',active}});showToast(result.message||'Mis à jour.','success');await renderPage();}
      catch(error){setBusy(oppToggle,false);showToast(error.message||'Action impossible.','error');}
      return;
    }
    const oppDelete=event.target.closest('[data-partner-opp-delete]');
    if(oppDelete){
      if(currentAccess?.role!=='owner')return showToast('Action réservée au Fondateur principal.','error');
      if(!window.confirm('Supprimer cette opportunité ?'))return;
      setBusy(oppDelete,true,'…');
      try{const result=await api('msdn-operations',{method:'POST',body:{action:'partner-opportunity-delete',id:oppDelete.dataset.partnerOppDelete}});showToast(result.message||'Supprimée.','success');await renderPage();}
      catch(error){setBusy(oppDelete,false);showToast(error.message||'Action impossible.','error');}
      return;
    }
    const deletionReview=event.target.closest('[data-deletion-review]');
    if(deletionReview){
      if(currentAccess?.role!=='owner')return showToast('Action réservée au Fondateur principal.','error');
      const decision=deletionReview.dataset.deletionReview, uid=deletionReview.dataset.uid;
      const note=window.prompt(decision==='approve'?'Note interne (facultative) :':'Motif du refus (facultatif) :','')||'';
      if(!window.confirm(decision==='approve'?'Fermer ce compte ? La connexion sera désactivée.':'Refuser cette demande de suppression ?'))return;
      setBusy(deletionReview,true,'…');
      try{const result=await api('msdn-operations',{method:'POST',body:{action:'account-deletion-review',uid,decision,note}});showToast(result.message||'Demande traitée.','success');await renderPage();}
      catch(error){setBusy(deletionReview,false);showToast(error.message||'Action impossible.','error');}
      return;
    }
    const partnerCard=event.target.closest('[data-partner-card]');
    if(partnerCard){
      if(currentAccess?.role!=='owner')return showToast('Action réservée au Fondateur principal.','error');
      const uid=partnerCard.dataset.partnerCard, verified=partnerCard.dataset.verified==='true';
      if(!window.confirm(verified?'Rétablir la carte Partenaire vérifiée de ce membre ?':'Suspendre la carte Partenaire de ce membre ? Son espace Partenaire restera accessible jusqu’à son expiration, mais le badge sera retiré.'))return;
      setBusy(partnerCard,true,'…');
      try{const result=await api('msdn-operations',{method:'POST',body:{action:'partner-card-toggle',uid,verified}});showToast(result.message||'Carte mise à jour.','success');await renderPage();}
      catch(error){setBusy(partnerCard,false);showToast(error.message||'Action impossible.','error');}
      return;
    }
    const partnerCommission=event.target.closest('[data-partner-commission]');
    if(partnerCommission){
      if(currentAccess?.role!=='owner')return showToast('Action réservée au Fondateur principal.','error');
      const uid=partnerCommission.dataset.partnerCommission;
      const raw=window.prompt('Montant de la commission en FCFA (entier) :','');
      if(raw===null)return;
      const amount=Number(String(raw).trim());
      if(!Number.isInteger(amount)||amount<1)return showToast('Entre un montant entier supérieur à 0.','error');
      const note=window.prompt('Motif de la commission (facultatif) :','')||'';
      if(!window.confirm('Ajouter '+amount+' FCFA de commission à ce partenaire ?'))return;
      setBusy(partnerCommission,true,'…');
      try{const result=await api('msdn-operations',{method:'POST',body:{action:'partner-commission-add',uid,amount,note}});showToast(result.message||'Commission ajoutée.','success');await renderPage();}
      catch(error){setBusy(partnerCommission,false);showToast(error.message||'Action impossible.','error');}
      return;
    }
    const partnerReview=event.target.closest('[data-partner-review]');
    if(partnerReview){
      if(currentAccess?.role!=='owner')return showToast('Action réservée au Fondateur principal.','error');
      const decision=partnerReview.dataset.partnerReview,uid=partnerReview.dataset.uid;
      const reviewNote=decision==='reject'?(window.prompt('Motif ou conseils de correction (facultatif) :','')||''):'';
      if(!window.confirm(decision==='approve'?'Approuver ce dossier VIP ? Le partenaire recevra 30 jours et son badge sera activé.':'Refuser cette candidature ? Le membre conservera son VIP.'))return;
      setBusy(partnerReview,true,'Traitement…');
      try{const result=await api('msdn-operations',{method:'POST',body:{action:'partner-application-review',uid,decision,reviewNote}});showToast(result.message||'Candidature traitée.','success');await renderPage();}
      catch(error){setBusy(partnerReview,false);showToast(error.message||'Action impossible.','error');}
      return;
    }
    const routeButton=event.target.closest('[data-route]');if(routeButton)return goTo(routeButton.dataset.route);
    const opportunityReviewButton=event.target.closest('[data-opportunity-review]');
    if(opportunityReviewButton){
      const status=opportunityReviewButton.dataset.opportunityReview, opportunityId=opportunityReviewButton.dataset.opportunity, candidateUid=opportunityReviewButton.dataset.candidate;
      const note=window.prompt('Note de traitement (facultative) :','')||'';
      if(!window.confirm(`Confirmer le nouveau statut : ${status} ?`))return;
      setBusy(opportunityReviewButton,true,'Traitement…');
      try{const result=await api('msdn-operations',{method:'POST',body:{action:'opportunity-review',status,opportunityId,candidateUid,note}});showToast(result.message||'Candidature mise à jour.','success');await renderPage();}
      catch(error){setBusy(opportunityReviewButton,false);showToast(error.message,'error');}
      return;
    }
    const wdButton=event.target.closest('[data-wd-action]');
    if(wdButton){
      withdrawReviewModal({decision:wdButton.dataset.wdAction,memberUid:wdButton.dataset.uid,withdrawalId:wdButton.dataset.id});
      return;
    }
    const marketplaceButton=event.target.closest('[data-marketplace-action]');
    if(marketplaceButton){
      if(!hasPermission('msdn.marketplace.manage')) return showToast('Tu ne disposes pas du droit de modération Marketplace.','error');
      const item=cachedMarketplaceItems.find(x=>x.id===marketplaceButton.dataset.id);
      if(!item) return showToast('Publication introuvable. Actualise la page.','error');
      if(marketplaceButton.dataset.marketplaceAction==='edit') return marketplaceEditModal(item);
      if(marketplaceButton.dataset.marketplaceAction==='remove'){
        if(!window.confirm('Retirer cette publication des espaces membres ? La fiche sera conservée dans l’historique et pourra être réexaminée.')) return;
        setBusy(marketplaceButton,true,'Retrait…');
        try{const result=await api('msdn-operations',{method:'POST',body:{action:'marketplace-item-remove',id:item.id}});showToast(result.message||'Publication retirée.','success');await renderPage();}
        catch(error){setBusy(marketplaceButton,false);showToast(error.message,'error');}
      }
      return;
    }
    const liveVisibility=event.target.closest('[data-live-visibility]');
    if(liveVisibility){
      event.preventDefault();
      const form=liveVisibility.closest('form'),enabled=liveVisibility.dataset.liveVisibility==='open',checklist={};
      form.querySelectorAll('input[type="checkbox"]').forEach(box=>{checklist[box.name]=box.checked;});
      if(enabled&&!window.confirm('Ouvrir MS Live à tous les membres ? Confirme que les cinq validations ont réellement été réalisées.'))return;
      setBusy(liveVisibility,true,'Enregistrement…');
      try{const result=await api('msdn-operations',{method:'POST',body:{action:'live-visibility-set',enabled,checklist}});showToast(result.message||'Enregistré.','success');await renderPage();}
      catch(error){setBusy(liveVisibility,false);const msg=document.getElementById('ms-live-visibility-msg');if(msg)msg.textContent=error.message;showToast(error.message,'error');}
      return;
    }
    const liveButton=event.target.closest('[data-live-action]');
    if(liveButton){
      const decision=liveButton.dataset.liveAction, liveId=liveButton.dataset.id;
      if(!window.confirm(decision==='end'?'Terminer ce live ?':'Supprimer ce live et son chat ? Action définitive.'))return;
      setBusy(liveButton,true,'Traitement…');
      try{const result=await api('msdn-operations',{method:'POST',body:{action:'live-moderate',liveId,decision}});showToast(result.message||'Fait.','success');await renderPage();}
      catch(error){setBusy(liveButton,false);showToast(error.message,'error');}
      return;
    }
    const bizButton=event.target.closest('[data-biz-review]');
    if(bizButton){
      const decision=bizButton.dataset.bizReview, uid=bizButton.dataset.uid, requestId=bizButton.dataset.id;
      const body={action:'business-campaign-review',uid,requestId,decision};
      if(decision==='reject'){const reason=window.prompt('Motif du refus (obligatoire) :','')||'';if(!reason.trim())return showToast('Le motif du refus est obligatoire.','error');body.reason=reason;}
      else if(!window.confirm('Valider cette demande ? Elle ne sera publiée qu’après paiement confirmé.'))return;
      setBusy(bizButton,true,'Traitement…');
      try{const result=await api('msdn-operations',{method:'POST',body});showToast(result.message||'Décision enregistrée.','success');await renderPage();}
      catch(error){setBusy(bizButton,false);showToast(error.message,'error');}
      return;
    }
    const diffButton=event.target.closest('[data-diff-review]');
    if(diffButton){
      diffReviewModal({decision:diffButton.dataset.diffReview,uid:diffButton.dataset.uid,id:diffButton.dataset.id,declared:Number(diffButton.dataset.declared||0),rate:String(diffButton.dataset.rate||'')});
      return;
    }
    const taskReviewButton=event.target.closest('[data-task-review]');
    if(taskReviewButton){
      taskReviewModal({decision:taskReviewButton.dataset.taskReview,uid:taskReviewButton.dataset.uid,id:taskReviewButton.dataset.id,declared:taskReviewButton.dataset.declared,rate:taskReviewButton.dataset.rate||'',tier:taskReviewButton.dataset.tier||''});
      return;
    }
    const action=event.target.closest('[data-action]');if(action){
      const name=action.dataset.action;
      if(name==='invite-team')return inviteModal();
      if(name==='create-record')return recordModal(action.dataset.collection);
      if(name==='finance-entry')return financeModal();
      if(name==='refresh-route')return renderPage();
      if(name==='save-settings'){applyTheme($('#settings-theme').value);return showToast('Préférences enregistrées sur cet appareil.','success');}
    }
    const inviteButton=event.target.closest('[data-invite-action]');
    if(inviteButton){
      const invitationKey=inviteButton.dataset.key;
      const inviteAction=inviteButton.dataset.inviteAction;
      if(!invitationKey) return showToast('Clé d’invitation absente. Actualise la page.','error');
      if(inviteAction==='attach' && currentAccess?.role!=='owner') return showToast('Seul le fondateur principal peut associer un compte existant.','error');
      if(inviteAction==='resend' && !hasPermission('team.invite')) return showToast('Tu ne disposes pas du droit d’envoyer des invitations.','error');
      if(inviteAction==='cancel' && !hasPermission('team.manage')) return showToast('Tu ne disposes pas du droit d’annuler cette invitation.','error');
      if(inviteAction==='delete' && currentAccess?.role!=='owner') return showToast('Seul le fondateur principal peut supprimer une invitation.','error');
      const confirmations={attach:'Associer à cette invitation le compte Firebase déjà créé avec la même adresse e-mail vérifiée ? Les permissions existantes du compte seront conservées.',resend:'Renvoyer l’e-mail d’invitation à cette adresse ?',cancel:'Annuler cette invitation ? Elle ne pourra plus être réclamée.',delete:'Supprimer définitivement cette invitation de la liste ?'};
      if(!confirm(confirmations[inviteAction]||'Confirmer cette action ?')) return;
      const labels={attach:'Association…',resend:'Envoi…',cancel:'Annulation…',delete:'Suppression…'};
      const actionNames={attach:'attach-invite',resend:'resend-invite',cancel:'cancel-invite',delete:'delete-invite'};
      setBusy(inviteButton,true,labels[inviteAction]||'Traitement…');
      try{const result=await api('team',{method:'PATCH',body:{action:actionNames[inviteAction],invitationKey}});showToast(result.message||'Action effectuée.','success');await renderPage();}
      catch(error){setBusy(inviteButton,false);showToast(error.message||'Action impossible.','error');}
      return;
    }
    const announcementDelete=event.target.closest('[data-announcement-delete]');
    if(announcementDelete){
      if(currentAccess?.role!=='owner')return showToast('Action réservée au fondateur principal.','error');
      const id=announcementDelete.dataset.announcementDelete;
      if(!id||!confirm('Supprimer définitivement cette annonce membre ?'))return;
      setBusy(announcementDelete,true,'Suppression…');
      try{const result=await api('msdn-operations',{method:'POST',body:{action:'announcement-delete',id}});showToast(result.message||'Annonce supprimée.','success');await renderPage();}
      catch(error){setBusy(announcementDelete,false);showToast(error.message||'Suppression impossible.','error');}
      return;
    }
    const teamButton=event.target.closest('[data-team-action]');if(teamButton)return handleTeamAction(teamButton);
    const recordButton=event.target.closest('[data-record-action]');if(recordButton)return handleRecordAction(recordButton);
    if(event.target.id==='profile-logout')return logout();
  });
  $('#page-content').addEventListener('submit',async event=>{
    if(event.target.id==='vcf-shared-upload-form'){
      event.preventDefault();
      if(currentAccess?.role!=='owner')return showToast('Publication réservée au Fondateur principal.','error');
      const form=event.target,file=form.elements.file?.files?.[0];
      if(!file)return showToast('Choisis un fichier VCF.','error');
      if(file.size>1024*1024*1024)return showToast('Le fichier dépasse 1 Go.','error');
      const button=form.querySelector('button[type="submit"]');setBusy(button,true,'Vérification du VCF…');
      let sessionId='';
      try{
        const contactCount=await inspectVcfFile(file);
        const control=async payload=>{
          const token=await currentUser.getIdToken();
          const response=await fetch('/fondateur/fn/vcf-storage',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload),cache:'no-store'});
          const data=await response.json().catch(()=>({}));
          if(!response.ok||!data.ok)throw new Error(data.message||'Opération de stockage VCF impossible.');
          return data;
        };
        const started=await control({action:'begin',fileName:file.name,title:form.elements.title.value,sizeBytes:file.size,contactCount});
        sessionId=started.sessionId;
        const chunkSize=Number(started.partSize)||8*1024*1024,parts=[];
        for(let offset=0,partNumber=1;offset<file.size;offset+=chunkSize,partNumber++){
          const chunk=file.slice(offset,Math.min(file.size,offset+chunkSize));
          setBusy(button,true,'Envoi du VCF… '+partNumber+'/'+started.totalParts);
          const partUrl='/fondateur/fn/vcf-storage?action=part&sessionId='+encodeURIComponent(sessionId)+'&partNumber='+partNumber;
          const partToken=await currentUser.getIdToken();
          const response=await fetch(partUrl,{method:'POST',headers:{Authorization:'Bearer '+partToken,'Content-Type':'application/octet-stream'},body:chunk,cache:'no-store'});
          const data=await response.json().catch(()=>({}));
          if(!response.ok||!data.ok||!data.etag)throw new Error((data.message||data.error||'Échec du morceau '+partNumber+'.')+' (HTTP '+response.status+(data.code?' · '+data.code:'')+').');
          parts.push({partNumber,etag:data.etag});
        }
        setBusy(button,true,'Finalisation et publication…');
        const result=await control({action:'complete',sessionId,parts});
        sessionId='';
        showToast(result.message||'Carnet VCF publié dans Cloudflare R2.','success');await renderPage();
      }
      catch(error){
        if(sessionId){try{const token=await currentUser.getIdToken();await fetch('/fondateur/fn/vcf-storage',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action:'abort',sessionId}),cache:'no-store'})}catch{}}
        showToast(error.message||'Publication VCF impossible.','error');
      }
      finally{setBusy(button,false);}
      return;
    }
    const orphanCleanup=event.target.closest('[data-account-orphan-cleanup]');
    if(orphanCleanup){
      if(currentAccess?.role!=='owner')return showToast('Action réservée au Fondateur principal.','error');
      const uid=orphanCleanup.dataset.accountOrphanCleanup;
      if(!window.confirm('L’UID n’existe plus dans Firebase Authentication. Supprimer tous les chemins Realtime associés ?'))return;
      const typed=window.prompt('Pour confirmer le nettoyage, tape exactement NETTOYER.','');
      if(typed!=='NETTOYER')return showToast('Nettoyage annulé.','error');
      setBusy(orphanCleanup,true,'Nettoyage…');
      try{
        const result=await api('member-account-sync',{method:'POST',body:{action:'cleanup-orphan',uid}});
        showToast(result.message||'Données orphelines nettoyées.','success');
        memberAccountSyncResult=null;
        await renderPage();
      }catch(error){setBusy(orphanCleanup,false);showToast(error.message||'Nettoyage impossible.','error');}
      return;
    }
    const memberDelete=event.target.closest('[data-member-delete]');
    if(memberDelete){
      if(currentAccess?.role!=='owner')return showToast('Action réservée au Fondateur principal.','error');
      const uid=memberDelete.dataset.memberDelete;
      if(!window.confirm('ATTENTION : cette action supprime définitivement le compte Firebase Authentication et toutes les données Realtime liées (profil, statuts, publications, commandes, messages, notifications et historique utilisateur). Elle est irréversible. Continuer ?'))return;
      const typed=window.prompt('Pour confirmer, tape exactement SUPPRIMER.','');
      if(typed!=='SUPPRIMER')return showToast('Suppression annulée.', 'info');
      if (!currentUser?.email || !currentUser?.uid) return showToast('Reconnecte-toi avec le compte Fondateur principal avant cette opération.', 'error');
      const password=window.prompt('Confirme avec le mot de passe actuel du compte Fondateur principal.');
      if(!password) return showToast('Suppression annulée.', 'info');
      setBusy(memberDelete,true,'Vérification…');
      try{
        const credential=EmailAuthProvider.credential(currentUser.email,password);
        await reauthenticateWithCredential(currentUser,credential);
        await currentUser.getIdToken(true);
        setBusy(memberDelete,true,'Suppression…');
        const result=await api('msdn-operations',{method:'POST',body:{action:'account-delete-direct',uid,confirm:'SUPPRIMER'}});
        showToast(result.message||'Compte supprimé.', 'success');memberLookupResult=null;await renderPage();
      }
      catch(error){setBusy(memberDelete,false);showToast(error?.code==='auth/wrong-password'||error?.code==='auth/invalid-credential'?'Mot de passe incorrect. Aucune donnée n’a été supprimée.':error.message||'Suppression impossible.', 'error');}
      return;
    }
    if(event.target.id==='account-sync-lookup-form'){event.preventDefault();lookupAccountSync(event.target);return;}
    if(event.target.closest('#account-sync-scan-orphans')){event.preventDefault();void scanAccountOrphans(event.target.closest('#account-sync-scan-orphans'));return;}
    if(event.target.id==='account-sync-profile-form'){
      event.preventDefault();
      if(currentAccess?.role!=='owner')return showToast('Action réservée au Fondateur principal.','error');
      const form=event.target, data=new FormData(form), uid=form.dataset.uid;
      const payload={action:'sync-profile',uid,name:String(data.get('name')||'').trim(),phone:String(data.get('phone')||'').trim(),country:String(data.get('country')||'').trim(),profession:String(data.get('profession')||'').trim(),bio:String(data.get('bio')||'').trim(),avatarUrl:String(data.get('avatarUrl')||'').trim()};
      const button=form.querySelector('button[type="submit"]');setBusy(button,true,'Synchronisation…');
      try{const result=await api('member-account-sync',{method:'POST',body:payload});showToast(result.message||'Profil synchronisé.','success');const refreshed=await api('member-account-sync',{query:'?uid='+encodeURIComponent(uid)});memberAccountSyncResult=refreshed.member;const box=$('#account-sync-result');if(box)box.innerHTML=memberAccountSyncHtml(refreshed.member);}
      catch(error){showToast(error.message||'Synchronisation impossible.','error');}
      finally{setBusy(button,false);}
      return;
    }
    if(event.target.id==='member-lookup-form'){event.preventDefault();lookupMember(event.target);return;}
    if(event.target.id==='push-notification-form'){
      event.preventDefault();
      if(currentAccess?.role!=='owner') return showToast('Seul le fondateur principal peut envoyer une notification Chrome.','error');
      const form=event.target, data=new FormData(form), title=String(data.get('title')||'').trim(), message=String(data.get('message')||'').trim(), url=String(data.get('url')||'').trim(), platform=String(data.get('platform')||'members');
      if(title.length<2||message.length<2) return showToast('Renseigne un titre et un message.','error');
      const button=form.querySelector('button[type="submit"]'); setBusy(button,true,'Envoi…');
      try{
        const result=await api('push-send',{method:'POST',body:{platform,audience:'subscribers',title,message,url}});
        showToast(`Notification ${platform==='shop'?'MS CHOP':platform==='delivery'?'MSDN Delivery':'Membres'} : ${result.sent||0} envoyée(s), ${result.failed||0} échec(s), ${result.removed||0} abonnement(s) expiré(s) supprimé(s). ${Object.entries(result.failureCounts||{}).map(([k,v])=>`${k}: ${v}`).join(' · ')}${result.failures&&result.failures[0]&&result.failures[0].reason?' — '+result.failures[0].reason:''}`,'info');
        form.reset();
      }catch(error){showToast(error.message||'Envoi impossible.','error');}
      finally{setBusy(button,false);}
    }
  });
  $('#page-content').addEventListener('input',event=>{
    if(event.target.id==='team-search'){
      const query=event.target.value.toLowerCase();$$('[data-team-search]').forEach(row=>row.classList.toggle('hidden',!row.dataset.teamSearch.includes(query)));
    }
    if(event.target.id==='record-search'){
      const query=event.target.value.toLowerCase();$$('[data-record-search]').forEach(row=>row.classList.toggle('hidden',!row.dataset.recordSearch.includes(query)));
    }
  });
  $('#modal-root').addEventListener('click',event=>{
    // Fermer uniquement si l'utilisateur clique sur le fond lui-même
    // ou sur un vrai bouton de fermeture à l'intérieur de la fenêtre.
    // Ne pas considérer le backdrop parent comme un bouton lorsque
    // le clic provient d'un champ, d'un label ou d'une case à cocher.
    const closeControl = event.target.closest('[data-action="close-modal"]');
    const clickedBackdrop = event.target.classList.contains('modal-backdrop');
    const clickedCloseButton = closeControl && !closeControl.classList.contains('modal-backdrop');
    if (clickedBackdrop || clickedCloseButton) closeModal();
  });
  $('#modal-root').addEventListener('click',event=>{if(event.target.id==='modal-submit')handleModalSubmit();});
  document.addEventListener('change', event => { const input=event.target; if (!input || !['founder-campaign-image','mt-image-file'].includes(input.id)) return; const preview=document.getElementById(input.id==='founder-campaign-image'?'founder-campaign-image-preview':'mt-image-preview'); const file=input.files?.[0]; if (!preview) return; if (preview.dataset.objectUrl) URL.revokeObjectURL(preview.dataset.objectUrl); if (!file) { preview.innerHTML='<span>Aucun visuel sélectionné</span>'; return; } if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size>8*1024*1024) { preview.innerHTML='<span>JPG, PNG ou WebP · 8 Mo maximum</span>'; input.value=''; return; } const url=URL.createObjectURL(file); preview.dataset.objectUrl=url; preview.innerHTML=`<img src="${url}" alt="Aperçu du visuel">`; });
$('#modal-root').addEventListener('change', event => { if (event.target.id === 'content-image-file') { const file = event.target.files?.[0]; const preview = $('#content-image-preview'); if (!preview || !file) return; const url = URL.createObjectURL(file); preview.innerHTML = `<img src="${url}" alt="Nouvel aperçu">`; } if (event.target.id === 'ebook-pdf-file') { const file = event.target.files?.[0]; const status = $('#ebook-pdf-status'); if (status) status.textContent = file ? `${file.name} · ${(file.size / 1048576).toFixed(1)} Mo sélectionné` : ''; } });
  $('#modal-root').addEventListener('submit',event=>{event.preventDefault();handleModalSubmit();});
  window.addEventListener('keydown',event=>{if(event.key==='Escape')closeModal();});
}

async function start() {
  attachEvents();
  initLottieAnimations();
  applyTheme(localStorage.getItem('msdn-founder-theme') || 'light');
  const configured = firebaseConfig?.apiKey && !String(firebaseConfig.apiKey).startsWith('VOTRE_') && firebaseConfig?.projectId && !String(firebaseConfig.projectId).startsWith('VOTRE_');
  if (!configured) {
    $('#config-warning').classList.remove('hidden');
    $('#login-button').disabled = true;
    return;
  }
  try {
    const app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    await setPersistence(auth,browserLocalPersistence);
    onAuthStateChanged(auth,async user=>{
      currentUser = user;
      if (!user) {currentAccess=null;showAuth();return;}
      try { await reload(user); } catch { showAuth(); showAuthMessage('Impossible d’actualiser la session Firebase. Réessaie.','error'); return; }
      if (registrationInProgress) return;
      if (!user.emailVerified) { showVerification(user, 'Vérifie ton adresse e-mail avant d’ouvrir le Founder Center.'); return; }
      const tokenResult=await user.getIdTokenResult(true);
      try {
        const token=tokenResult.token;
        const response=await fetch('/fondateur/fn/bootstrap',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:'{}',cache:'no-store'});
        let payload={};
        try{payload=await response.json();}catch{throw new Error('Le serveur a répondu de façon inattendue (vérification d’accès). Réessaie dans un instant.');}
        if(!response.ok)throw new Error(payload.error||'Accès refusé.');
        currentAccess=payload.access;
        showWorkspace();
        try{initPush(()=>user.getIdToken());}catch{}
        try{hydratePendingBadge();}catch{}
      } catch(error) {
        await signOut(auth);
        showAuth();
        showAuthMessage(/Aucune invitation active/i.test(error.message) ? 'Aucune invitation active ou autorisation cofondateur ne correspond à ce compte. Vérifie les identifiants ou demande au fondateur principal de confirmer tes droits.' : error.message,'error');
      }
    });
  } catch(error) {
    $('#config-warning').classList.remove('hidden');
    showAuthMessage(`Initialisation Firebase impossible : ${error.message}`,'error');
  }
}

start();


// Onglet « Utilisateurs bloqués » : liste des comptes suspendus et réactivation (motif + double authentification).
async function loadBlockedUsersPage() {
  try {
    const data = await api('members-directory');
    const blocked = (data.members || []).filter(m => m.banned);
    const cards = blocked.length
      ? blocked.map(m => `<div class="panel" style="margin-top:12px"><div class="panel-head"><div><h3>${escapeHtml(m.name)}</h3><p>Identifiant : ${escapeHtml(m.uid)}</p></div><button class="small-btn" type="button" data-reactivate="${escapeHtml(m.uid)}">Réactiver</button></div></div>`).join('')
      : emptyState('⊘', 'Aucun utilisateur bloqué', 'Les comptes suspendus depuis « Suspendre ou réactiver un compte » apparaissent ici.');
    return `<section class="panel"><div class="panel-head"><div><h3>${blocked.length} utilisateur(s) bloqué(s)</h3><p>Réactiver demande un motif (5 caractères minimum) et ton code de double authentification.</p></div></div></section>${cards}`;
  } catch (error) {
    return emptyState('⚠', 'Liste indisponible', error.message);
  }
}

document.addEventListener('click', async event => {
  const refresh = event.target.closest?.('[data-storage-refresh]');
  const actionButton = event.target.closest?.('[data-storage-action]');
  if (!refresh && !actionButton) return;
  if (currentAccess?.role !== 'owner' || currentUser?.uid !== '8hq8VLvE3VXVPNANM6kyuWmw4k43') return showToast('Action réservée au Fondateur principal.', 'error');
  const button = refresh || actionButton;
  button.disabled = true;
  const status = document.getElementById('storage-manager-message');
  if (status) status.textContent = 'Traitement en cours…';
  try {
    if (refresh) {
      await renderPage();
      return;
    }
    const result = await api('storage-manager', { method: 'POST', body: { action: actionButton.dataset.storageAction }, timeoutMs: 60000 });
    if (status) status.textContent = JSON.stringify(result.data || {});
    showToast('Commande envoyée au gestionnaire de stockage.', 'success');
    await renderPage();
    const updatedStatus = document.getElementById('storage-manager-message');
    if (updatedStatus) updatedStatus.textContent = JSON.stringify(result.data || {});
  } catch (error) {
    if (status) status.textContent = error.message;
    showToast(error.message, 'error');
  } finally { button.disabled = false; }
});

document.addEventListener('click', async (event) => {
  const reactivate = event.target.closest && event.target.closest('[data-reactivate]');
  if (reactivate) {
    const reason = String(window.prompt('Motif de la réactivation (5 caractères minimum) :') || '').trim();
    if (reason.length < 5) { showToast('Motif requis (5 caractères minimum).', 'error'); return; }
    reactivate.disabled = true;
    try {
      await api('admin-account', { method: 'POST', body: { uid: reactivate.dataset.reactivate, action: 'reactivate', reason } });
      showToast('Compte réactivé.', 'success');
      renderPage();
    } catch (error) {
      showToast(error.message, 'error');
      reactivate.disabled = false;
    }
    return;
  }
  const language = event.target.closest && event.target.closest('#languageSettings');
  if (language) {
    const box = document.getElementById('msdnLang');
    if (!box) { showToast('Le module de langue n’est pas encore chargé.', 'error'); return; }
    box.style.display = 'block';
    box.classList.add('settings-open');
    const trigger = box.querySelector('.main');
    if (trigger) trigger.click();
  }
});

// Formulaires de l’application : jamais d’envoi natif (rechargement de page) ; les gestionnaires traitent l’envoi.
document.addEventListener('submit', event => {
  const f = event.target;
  if (f && f.tagName === 'FORM' && /^(status-retention-form|social-link-form|landing-form|affiliate-bonus-form|work-settings-form|my-withdraw-form|plan-access-form|msdn-settings-form|push-notification-form)$/.test(f.id || '')) event.preventDefault();
}, true);

// Cloudinary limite les envois simples à 10 Mo sur certains comptes.
 // Au-delà, utiliser l’upload découpé (morceaux de 6 Mo, minimum Cloudinary respecté).
async function cloudinaryUpload(url, form, file){
  const SIMPLE_UPLOAD_LIMIT = 10*1024*1024;
  if (!file || !file.size || file.size <= SIMPLE_UPLOAD_LIMIT) return fetch(url, { method:'POST', body: form });
  const params = []; for (const [k, v] of form.entries()) if (k !== 'file') params.push([k, v]);
  const id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2));
  const CH = 6*1024*1024; let start = 0, last = null;
  while (start < file.size) {
    const end = Math.min(start + CH, file.size) - 1;
    const fd = new FormData(); for (const [k, v] of params) fd.append(k, v);
    fd.append('file', file.slice(start, end + 1), file.name || 'upload');
    const r = await fetch(url, { method:'POST', headers: { 'X-Unique-Upload-Id': id, 'Content-Range': `bytes ${start}-${end}/${file.size}` }, body: fd });
    if (!r.ok && r.status !== 206) return r;
    last = r; start = end + 1;
  }
  return last;
}

// Aucun formulaire du Fondateur ne doit déclencher un envoi natif (rechargement de page) : les gestionnaires traitent l’envoi.
document.addEventListener('submit', event => { if (event.target && event.target.tagName === 'FORM') event.preventDefault(); }, true);

document.addEventListener('input', e => {
  const form = e.target.closest?.('#my-withdraw-form');
  if (!form) return;
  const live = document.getElementById('my-wd-live');
  const a = Math.floor(Number(form.elements.amount?.value) || 0);
  if (!live) return;
  if (a <= 0) { live.textContent = 'Saisis un montant pour voir les frais et le net.'; return; }
  const fee = Math.floor((a * 10 + 99) / 100);
  live.textContent = `Frais 10 % : ${fee} FCFA · Tu recevras : ${Math.max(0, a - fee)} FCFA`;
});
