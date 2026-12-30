import { existsSync, readFileSync } from 'node:fs';
import { PERMISSION_KEYS, normalizePermissions, hasPermission } from '../server/founder/policy.mjs';
import { permissionsList } from '../server/_team.js';
import { findLegacyCofounder, findLegacyRoleByUid, legacyToFounderPermissions, founderToLegacyPermissions } from '../server/founder/legacy-bridge.mjs';
const required = ['public/index.html','public/firebase-config.js','public/fondateur/index.html','public/fondateur/assets/js/app.js','server/founder/_shared.mjs','server/founder/legacy-bridge.mjs','server/founder/msdn-operations.mjs','server/founder/workspace.mjs','src/worker.js','src/worker.js','database.rules.json'];
const missing = required.filter(file => !existsSync(file));
if (missing.length) { console.error(`Projet Fondateurs incomplet : ${missing.join(', ')}`); process.exit(1); }
if (existsSync('public/utilisateur/index.html')) { console.error('Séparation invalide : l’interface membre ne doit pas être publiée sur le site fondateur.'); process.exit(1); }
for (const key of ['msdn.trainings.read','msdn.trainings.manage','msdn.videos.read','msdn.videos.manage','msdn.ebooks.read','msdn.ebooks.manage','msdn.withdrawals.manage','msdn.passes.manage','msdn.live.manage','msdn.ai.use','msdn.marketing.read','msdn.marketing.manage']) {
  if (!PERMISSION_KEYS.includes(key)) throw new Error(`Permission absente de la liste blanche : ${key}`);
}
const expanded = normalizePermissions(['msdn.content.manage']);
for (const key of ['msdn.trainings.manage','msdn.videos.manage','msdn.ebooks.manage']) if (!expanded.includes(key)) throw new Error(`Compatibilité historique incomplète : ${key}`);
if (!hasPermission({status:'active',role:'cofounder',permissions:['msdn.content.manage']},'msdn.ebooks.manage')) throw new Error('Le droit historique contenu doit rester compatible.');
if (permissionsList(['content','members']).length !== 2) throw new Error('Les anciens rôles stockés en tableau doivent rester compatibles.');
if (permissionsList({content:true,members:true}).length !== 2) throw new Error('Les anciens rôles stockés en objet doivent rester compatibles.');
if (!legacyToFounderPermissions({ marketing: true }).includes('msdn.marketing.manage')) throw new Error('La permission legacy marketing doit être convertie en droit granulaire.');
if (!founderToLegacyPermissions(['msdn.marketing.manage']).marketing) throw new Error('Le droit marketing granulaire doit rester visible dans le schéma legacy.');

if (readFileSync('public/index.html','utf8').includes('#211c16')) throw new Error('L’écran de redirection fondateur conserve l’ancien fond brun.');
const app = readFileSync('public/fondateur/assets/js/app.js','utf8');
if (!app.includes('user.emailVerified') || !app.includes('showVerification')) throw new Error('Tous les rôles Firebase doivent passer par la vérification e-mail avant l’accès Founder Center.');
const bootstrapAuth = readFileSync('server/founder/bootstrap.mjs','utf8');
if (!bootstrapAuth.includes('user.email_verified !== true')) throw new Error('Le bootstrap Founder Center doit refuser les comptes non vérifiés côté serveur.');
if (!app.includes("signInWithCustomToken(auth, payload.token)")) throw new Error('Connexion cofondateur personnalisée manquante.');
if (!app.includes("form.elements.identity") || !app.includes("identity.includes('@')") || !app.includes("/fn/cofounder-accounts")) throw new Error('La connexion unique doit traiter les e-mails Firebase et les identifiants cofondateurs.');
if (app.includes('cofounder-login-form') || app.includes('/fondateur-legacy/')) throw new Error('Un ancien formulaire ou lien public doit être supprimé.');
if (!app.includes('uploadEbookPdf') || !app.includes('/raw/upload')) throw new Error('Import direct de PDF Cloudinary manquant.');
if (!app.includes("marketplace-image-file") || !app.includes("uploadAppLogo(imageFile, 'content', 'products')")) throw new Error('Remplacement sécurisé des photos Marketplace manquant.');
if (!app.includes("'msdn.ebooks.manage'")) throw new Error('Gestion des e-books manquante.');
if (!app.includes("['msdn-content', 'Catalogue central'")) throw new Error('Le catalogue central doit être séparé et visible dans la navigation contenu.');
if (!app.includes('Aucun marqueur IA lisible')) throw new Error('La vérification des images doit indiquer ses limites de détection.');

const login = readFileSync('server/cofounder-accounts.js','utf8');
if (!login.includes('hasFounderPermissions') || !login.includes('findAccountLocation') || !login.includes('findRoleLocations')) throw new Error('Connexion des cofondateurs aux permissions granulaires et aux anciennes routes manquante.');
const signer = readFileSync('server/founder/app-logo-signature.mjs','utf8');
if (!signer.includes('content-file') || !signer.includes('msdn/ebook-pdfs')) throw new Error('Signature de téléchargement de PDF manquante.');

const operations = readFileSync('server/founder/msdn-operations.mjs','utf8');
for (const path of ['publicConfig/tasks','publicTasks','publicConfig/marketplace','publicConfig/products','publicMarketplace','publicConfig/campaigns','publicCampaigns','publicConfig/announcements','publicAnnouncements','memberAnnouncements']) if (!operations.includes(path)) throw new Error(`Route de service MSDN non synchronisée : ${path}`);
if (!operations.includes('async function readMerged(db, paths')) throw new Error('La fusion des catalogues V63 et configuration publique est manquante.');
const workspace = readFileSync('server/founder/workspace.mjs','utf8');
for (const path of ['${DB_ROOT}/publicFormations','${DB_ROOT}/publicEbooks','${DB_ROOT}/publicVideos','${DB_ROOT}/publicMarketplace']) if (!workspace.includes(path)) throw new Error(`Route Firebase manquante : ${path}`);
for (const path of ['publicConfig/formations','publicConfig/trainings','publicConfig/ebooks','publicConfig/videos','publicConfig/marketplace']) if (!workspace.includes(path)) throw new Error(`Route historique Firebase manquante : ${path}`);

// Régressions de connexion cofondateur historique et du thème/portail bleu.
const bridge = readFileSync('server/founder/legacy-bridge.mjs','utf8');
if (!bridge.includes('const explicitPermissions = accessHasPermissions')) throw new Error('Les permissions granulaires actives doivent être prioritaires sur adminRoles incomplet.');
if (!bridge.includes('if (!role && !accessHasPermissions) return null')) throw new Error('Le pont doit accepter un compte actif avec accès granulaire même sans adminRoles.');
if (!bridge.includes("const LEGACY_ROOTS = [ROOT, '']")) throw new Error('Les rôles historiques racine et msdn/v3 doivent être lus.');
const cofounderHtml = readFileSync('public/fondateur/index.html','utf8');
if (!cofounderHtml.includes('id="login-identity" name="identity"')) throw new Error('Le champ unique e-mail ou identifiant doit être présent.');
if (cofounderHtml.includes('cofounder-login-form') || cofounderHtml.includes('login-divider') || cofounderHtml.includes('fondateur-legacy')) throw new Error('Le formulaire ancien ou le lien historique doit être retiré de l’interface.');
if (!cofounderHtml.includes('id="create-account-button" class="text-button')) throw new Error('Attribut du bouton de création de compte mal formé.');
const themeCssPath = 'public/fondateur/assets/css/app.css';
if (!existsSync(themeCssPath) || !cofounderHtml.includes('assets/css/app.css')) throw new Error('La feuille de style réellement publiée du Founder Center est absente ou non référencée.');
const themeCss = readFileSync(themeCssPath,'utf8');
if (!themeCss.includes('--blue:#155eef')) throw new Error('Le jeton bleu du thème Founder Center est manquant.');


// Test fonctionnel du pont historique, sans connexion ni écriture Firebase réelle.
function fakeDb(data) {
  return { ref(path) { return { async once() { let value = data; for (const part of String(path).split('/').filter(Boolean)) value = value && typeof value === 'object' ? value[part] : undefined; return { val: () => value ?? null }; } }; } };
}
const legacyUid = 'UidCofondateur123456789';
const activeLegacy = {
  'msdn': { v3: {
    cofounderAccounts: { sofiane: { uid: legacyUid, active: true, hash: 'hash-placeholder' } },
    adminRoles: { [legacyUid]: { status: 'active', permissions: {} } }
  } },
  founderCenter: { access: { [legacyUid]: { status: 'active', legacy: false, permissions: ['msdn.ebooks.manage'] } } }
};
const restored = await findLegacyCofounder(fakeDb(activeLegacy), legacyUid, 'sofiane');
if (!restored || !restored.permissions.includes('msdn.ebooks.manage')) throw new Error('Un ancien cofondateur avec accès actif et adminRoles incomplet doit être restauré.');
const emailLegacyData = structuredClone(activeLegacy);
emailLegacyData.msdn.v3.adminRoles[legacyUid].permissions = { content: true };
const emailLegacy = await findLegacyRoleByUid(fakeDb(emailLegacyData), legacyUid);
if (!emailLegacy || !emailLegacy.permissions.includes('msdn.ebooks.manage')) throw new Error('Un compte Firebase V63 doit être reconnu par son UID adminRoles sans invitation.');


const rootLegacyData = {
  adminRoles: { [legacyUid]: { role: 'cofondateur', permissions: { content: true } } },
  cofounderAccounts: { sofiane: { uid: legacyUid, active: true, hash: 'hash-placeholder' } }
};
const rootRole = await findLegacyRoleByUid(fakeDb(rootLegacyData), legacyUid);
if (!rootRole || !rootRole.permissions.includes('msdn.content.manage')) throw new Error('Un ancien rôle stocké à la racine doit être reconnu par UID.');
const rootCofounder = await findLegacyCofounder(fakeDb(rootLegacyData), legacyUid, 'sofiane');
if (!rootCofounder || rootCofounder.accountRoot !== '') throw new Error('Un ancien compte cofondateur stocké à la racine doit rester utilisable.');

const disabledLegacy = structuredClone(activeLegacy);
disabledLegacy.msdn.v3.adminRoles[legacyUid].status = 'suspended';
if (await findLegacyCofounder(fakeDb(disabledLegacy), legacyUid, 'sofiane')) throw new Error('Un ancien cofondateur explicitement suspendu ne doit pas se connecter.');
if (await findLegacyRoleByUid(fakeDb(disabledLegacy), legacyUid)) throw new Error('Un rôle Firebase V63 suspendu ne doit pas être importé.');
if (!login.includes('verifyPassword(body.password, storedHash)') || !login.includes('createCustomToken(acc.uid')) throw new Error('Le pont sécurisé doit authentifier les anciens identifiants et émettre un jeton Firebase personnalisé.');

if (existsSync('public/fondateur-legacy')) throw new Error('L’ancienne interface publique ne doit plus être déployée.');
console.log('Vérification MSDN Fondateurs OK : connexion unique, anciens comptes via pont serveur, permissions granulaires, thème bleu et routes communes.');


// Régression du portefeuille partagé : récompenses des tâches utilisables au retrait.
import { walletTotals, reserveWalletWithdrawal, debitWalletWithdrawal } from '../server/_wallet-balance.js';
const memberWallet = { balance: 1000, taskBalance: 5000, withdrawalReserved: 0 };
if (walletTotals(memberWallet).free !== 6000) throw new Error('Founder Center et application membre doivent compter les récompenses de tâches dans le solde retirable.');
const withReservation = reserveWalletWithdrawal(memberWallet, 4000);
const paidWallet = debitWalletWithdrawal(withReservation, 4000);
if (!paidWallet || paidWallet.fromBalance !== 1000 || paidWallet.fromTaskBalance !== 3000 || paidWallet.profile.taskBalance !== 2000) throw new Error('Le paiement d’un retrait doit débiter le portefeuille combiné.');
const ops = readFileSync('server/founder/msdn-operations.mjs','utf8');
const compactOps = ops.replace(/\s+/g,'');
if (!ops.includes('taskRewardIds') || !ops.includes('taskHalfRemainder') || !compactOps.includes('constnextTaskBalance=currentTaskBalance+Math.floor(totalHalves/2)')) throw new Error('L’approbation doit reporter les demi-FCFA et créditer une seule fois les récompenses de tâches.');
const legacyTaskReview = readFileSync('server/task-review.js','utf8');
const compactLegacyTaskReview = legacyTaskReview.replace(/\s+/g,'');
if (!legacyTaskReview.includes('taskRewardIds') || !legacyTaskReview.includes('taskHalfRemainder') || !compactLegacyTaskReview.includes('constnextTaskBalance=currentTaskBalance+creditWhole')) throw new Error('La route historique doit reporter les demi-FCFA et créditer une seule fois chaque récompense.');
if (!ops.includes('debitWalletWithdrawal(base, amount') || !ops.includes('debitedFromTaskBalance')) throw new Error('Le versement des retraits doit débiter les récompenses de tâches si nécessaire.');
const legacyWd = readFileSync('server/withdrawal-action.js','utf8');
if (!legacyWd.includes('walletTotals(actor)') || !legacyWd.includes('debitWalletWithdrawal(base, amount')) throw new Error('La route de retrait de compatibilité doit aussi utiliser le portefeuille combiné.');
console.log('Vérifications Founder Center OK : crédit de preuve idempotent et retrait du solde combiné.');


// Régression invitations historiques : lookup par e-mail normalisé, clé non canonique,
// reprise idempotente pour le même UID et refus d'un rattachement à un autre UID.
import { normalizeInvitationEmail, selectInvitationForUser, findInvitationCandidates } from '../server/founder/invitations.mjs';
const inviteRecords = {
  legacy_key_ab12: { email: '  Abou.Exemple@GMAIL.com ', status: 'pending', role: 'cofounder', permissions: ['msdn.ebooks.read'] }
};
if (normalizeInvitationEmail(' Abou.Exemple@GMAIL.com ') !== 'abou.exemple@gmail.com') throw new Error('Normalisation e-mail invitation incorrecte.');
const selectedLegacyInvite = selectInvitationForUser(inviteRecords, 'abou.exemple@gmail.com', 'UidCofondateur123456789');
if (selectedLegacyInvite.error || selectedLegacyInvite.key !== 'legacy_key_ab12') throw new Error('L’invitation doit être retrouvée même si sa clé Firebase est historique.');
const claimedInviteRecords = { legacy_key_ab12: { ...inviteRecords.legacy_key_ab12, status:'claimed', claimedUid:'UidCofondateur123456789' } };
if (!selectInvitationForUser(claimedInviteRecords, 'abou.exemple@gmail.com', 'UidCofondateur123456789').alreadyClaimed) throw new Error('Une réclamation partielle doit être récupérable par le même UID.');
if (!selectInvitationForUser(claimedInviteRecords, 'abou.exemple@gmail.com', 'AnotherUid12345678').error) throw new Error('Une invitation liée à un autre UID doit être refusée.');
if (!selectInvitationForUser({ ...inviteRecords, duplicate: { ...inviteRecords.legacy_key_ab12 } }, 'abou.exemple@gmail.com', 'UidCofondateur123456789').error) throw new Error('Les invitations en doublon doivent être signalées au propriétaire.');
const conflictWithClaim = { ...inviteRecords, claimedElsewhere: { ...inviteRecords.legacy_key_ab12, status:'claimed', claimedUid:'AnotherUid12345678' } };
if (!selectInvitationForUser(conflictWithClaim, 'abou.exemple@gmail.com', 'UidCofondateur123456789').error) throw new Error('Un ancien rattachement à un autre UID ne doit jamais être masqué par une invitation pending.');
if (findInvitationCandidates({ ...inviteRecords, alternate: { emailAddress:'abou.exemple@gmail.com', status:'pending' } }, 'ABOU.EXEMPLE@gmail.com').length !== 2) throw new Error('La recherche d’invitations doit couvrir les champs e-mail historiques.');
const teamRoute = readFileSync('server/founder/team.mjs','utf8');
if (!teamRoute.includes('findInvitationCandidates') || !teamRoute.includes('existingMatches')) throw new Error('La création d’invitation doit détecter aussi les invitations historiques sous clé non canonique.');
if (!teamRoute.includes("action === 'attach-invite'") || !teamRoute.includes('getUserByEmail(email)') || !teamRoute.includes('firebaseUser.emailVerified')) throw new Error('Le fondateur principal doit pouvoir rattacher un compte Firebase existant et vérifié.');
if (!teamRoute.includes('matchingInvites') || !teamRoute.includes('cancelledBy')) throw new Error('Le retrait d’un cofondateur doit retrouver aussi son invitation historique sans la supprimer.');
if (!app.includes('data-invite-action') || !app.includes('Associer compte Firebase existant')) throw new Error('Les invitations en attente doivent proposer une action de rattachement au propriétaire.');
const workspaceSource = readFileSync('server/founder/workspace.mjs','utf8');
if (!workspaceSource.includes("'pending', 'processing', 'unapproved'")) throw new Error('Les contenus membres en attente ne doivent pas être publiés automatiquement.');
const bootstrap = readFileSync('server/founder/bootstrap.mjs','utf8');
if (!bootstrap.includes('selectInvitationForUser') || !bootstrap.includes('invitation_claim_recovered')) throw new Error('Le bootstrap doit utiliser le résolveur d’invitations historiques.');
const operationsSource = readFileSync('server/founder/msdn-operations.mjs','utf8');
if (!operationsSource.includes("'msdn.trainings.manage'") || !operationsSource.includes('cataloguePermissions') || !operationsSource.includes('publicSettings/orderWhatsapp')) throw new Error('Les droits granulaires et la synchronisation des coordonnées support doivent être maintenus.');
console.log('Vérifications supplémentaires OK : invitations historiques, permissions granulaires et support public.');
