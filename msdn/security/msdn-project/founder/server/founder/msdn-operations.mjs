import { appendAudit, getDb, getAdminAuth, handleError, json, methodGuard, readBody, requireAccess, cleanText, validUid } from './_shared.mjs';
const FOUNDER_UID_CONST = '8hq8VLvE3VXVPNANM6kyuWmw4k43';
import { validateReview, canTransition, normStatus, feeOf, WD_FEE_PCT } from './_withdrawal.mjs';
import { priceFor } from './_promo.mjs';
import { debitWalletWithdrawal, restoreWalletWithdrawal, releaseWalletReservation } from '../_wallet-balance.js';
import { hasPermission } from './policy.mjs';
import { saveSocialLink, removeSocialLink } from './social-links.mjs';
import { setMemberPlan } from './member-plan.mjs';
import { saveLanding } from './landing-settings.mjs';
import { saveWorkSettings } from '../_work-credit.js';
import { createHash, timingSafeEqual } from 'node:crypto';
import { matchTotp } from '../_totp.js';
import { buildLiveCreatorRanking } from './live-ranking.mjs';
import { enqueueNotificationEmail } from '../_notify.js';
import { pushToUid } from '../_push-helper.js';

const ROOT = 'msdn/v3';
const LIMIT = 60;
const SECTIONS = {
  overview: 'services.overview.read',
  members: 'msdn.members.read',
  'realtime-members': 'msdn.members.read',
  tasks: 'msdn.tasks.read',
  payments: 'msdn.payments.read',
  subscriptions: 'msdn.subscriptions.read',
  withdrawals: 'msdn.withdrawals.read',
  passes: 'msdn.passes.read',
  settings: 'msdn.settings.read',
  media: 'msdn.media.read',
  content: 'msdn.content.read',
  marketplace: 'msdn.marketplace.read',
  marketing: 'msdn.marketing.read',
  opportunities: 'msdn.opportunities.read',
  live: 'msdn.live.read',
  community: 'msdn.community.read',
  notifications: 'msdn.notifications.read',
  applications: 'msdn.apps.read',
  logs: 'msdn.logs.read',
  wallet: 'msdn.wallet.read',
  support: 'msdn.support.read',
  messages: 'msdn.messages.read',
  rewards: 'msdn.rewards.read',
  activity: 'msdn.activity.read',
  ai: 'msdn.ai.read'
};
const asObject = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
function mergeObjects(base, override) {
  const merged = { ...asObject(base) };
  for (const [key, value] of Object.entries(asObject(override))) {
    const previous = merged[key];
    merged[key] = value && typeof value === 'object' && !Array.isArray(value) && previous && typeof previous === 'object' && !Array.isArray(previous)
      ? mergeObjects(previous, value) : value;
  }
  return merged;
}
const cleanRecord = (id, value, extra = {}) => ({ ...asObject(value), ...extra, id: String(id) });
const safeNumber = value => Number.isFinite(Number(value)) ? Number(value) : 0;

function collectMemberPurgePaths(value, basePath, uid, output) {
  if (!value || typeof value !== 'object') return;
  const uidFields = [
    'uid', 'userUid', 'memberUid', 'ownerUid', 'sellerUid', 'reporterUid',
    'targetUid', 'createdBy', 'createdByUid', 'actorUid', 'authorUid', 'buyerUid', 'courierUid',
    'memberId', 'profileUid', 'recipientUid', 'receiverUid', 'senderUid', 'fromUid', 'toUid', 'userId', 'authorId', 'creatorUid', 'assignedToUid', 'reviewedBy', 'reviewedByUid', 'updatedBy', 'updatedByUid', 'deletedBy', 'requestedBy', 'participantUid', 'targetUserUid',
  ];
  const entries = Array.isArray(value) ? value.entries() : Object.entries(value);
  for (const [key, child] of entries) {
    const path = basePath ? `${basePath}/${key}` : String(key);
    if (!Array.isArray(value) && String(key) === uid) { output.add(path); continue; }
    if (child === uid) { output.add(path); continue; }
    const row = asObject(child);
    if (uidFields.some(field => row[field] === uid)) {
      output.add(path);
      continue;
    }
    collectMemberPurgePaths(child, path, uid, output);
  }
}

async function purgeMemberAccount(uid) {
  const db = getDb();
  const auth = getAdminAuth();
  // Disable sign-in and revoke refresh tokens first. If a later RTDB write fails,
  // the account stays locked and the Founder can safely retry the same cleanup.
  let authExists = true;
  try {
    await auth.updateUser(uid, { disabled: true });
    await auth.revokeRefreshTokens(uid);
  } catch (error) {
    if (error?.code === 'auth/user-not-found') authExists = false;
    else throw error;
  }
  const root = (await db.ref().once('value')).val();
  const paths = new Set([`users/${uid}`, `${ROOT}/users/${uid}`]);
  collectMemberPurgePaths(root, '', uid, paths);
  const updates = [...paths].filter(path => path && path !== ROOT && path !== 'users' && path !== ROOT + '/users').reduce((all, path) => {
    all[path] = null;
    return all;
  }, {});
  const entries = Object.entries(updates);
  for (let offset = 0; offset < entries.length; offset += 250) {
    await db.ref().update(Object.fromEntries(entries.slice(offset, offset + 250)));
  }
  // Delete Firebase Authentication last, after all Realtime Database batches succeeded.
  if (authExists) await auth.deleteUser(uid);
  return entries.length;
}

async function readLimited(db, path, limit = LIMIT) {
  const [legacySnap, versionedSnap] = await Promise.all([
    db.ref(path).limitToLast(limit).once('value'),
    db.ref(`${ROOT}/${path}`).limitToLast(limit).once('value')
  ]);
  // V63 conserve des données historiques à la racine et d'autres sous msdn/v3.
  // On fusionne les deux lectures sans écrire ni déplacer les données.
  return mergeObjects(legacySnap.val(), versionedSnap.val());
}
async function readValue(db, path) {
  const versioned = await db.ref(`${ROOT}/${path}`).once('value');
  if (versioned.exists()) return versioned.val();
  const legacy = await db.ref(path).once('value');
  return legacy.val();
}

function mergeRecordMaps(...collections) {
  const merged = {};
  for (const collection of collections) {
    for (const [id, value] of Object.entries(asObject(collection))) {
      const previous = asObject(merged[id]);
      const incoming = asObject(value);
      const oldTime = safeNumber(previous.updatedAt || previous.createdAt);
      const newTime = safeNumber(incoming.updatedAt || incoming.createdAt);
      merged[id] = newTime >= oldTime ? { ...previous, ...incoming } : { ...incoming, ...previous };
    }
  }
  return merged;
}
async function readMerged(db, paths, limit = LIMIT) {
  const values = await Promise.all(paths.map(path => readLimited(db, path, limit)));
  return mergeRecordMaps(...values);
}
async function readBuckets(db, name, perUid = 20, maxUids = 70) {
  const buckets = await readLimited(db, name, maxUids);
  const result = [];
  for (const [uid, value] of Object.entries(buckets)) {
    for (const [id, record] of Object.entries(asObject(value)).slice(-perUid)) {
      result.push(cleanRecord(id, record, { uid }));
      if (result.length >= 240) return result;
    }
  }
  return result;
}
function listRecords(value, limit = LIMIT) {
  return Object.entries(asObject(value)).slice(-limit).map(([id, record]) => cleanRecord(id, record));
}
async function taskSubmissions(db) {
  const rows = await readBuckets(db, 'taskSubmissions', 30, 80);
  return rows.sort((a, b) => safeNumber(b.createdAt) - safeNumber(a.createdAt)).slice(0, 240);
}
async function getCloudinary() {
  const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const key = String(process.env.CLOUDINARY_API_KEY || '').trim();
  const secret = String(process.env.CLOUDINARY_API_SECRET || '').trim();
  if (!cloud || !key || !secret) return { configured: false, usage: null, assets: [], message: 'Le service de médias n’est pas encore configuré.' };
  const auth = `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`;
  const request = async url => {
    const response = await fetch(url, { headers: { Authorization: auth, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error(`Cloudinary Admin API (${response.status})`);
    return response.json();
  };
  try {
    const base = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}`;
    const usagePromise = request(`${base}/usage`);
    usagePromise.catch(() => {}); // évite un rejet non géré si la liste des dossiers échoue en premier
    // V63 signe les envois avec le dossier métier. En mode dossiers dynamiques,
    // Cloudinary les expose via by_asset_folder ; en mode historique, on retombe
    // sur une recherche par préfixe de public_id.
    const folders = ['msdn/preuves','msdn/preuves-video','msdn/produits','msdn/campagnes','msdn/contenus','msdn/content-images','msdn/content-videos','msdn/app-logos'];
    let listed = [];
    try {
      const folderResults = await Promise.all(folders.map(folder => request(`${base}/resources/by_asset_folder?asset_folder=${encodeURIComponent(folder)}&max_results=30`)));
      listed = folderResults.flatMap(result => result.resources || []);
    } catch {
      try {
        const [images, videos] = await Promise.all([
          request(`${base}/resources/image/upload?prefix=msdn/&max_results=50`),
          request(`${base}/resources/video/upload?prefix=msdn/&max_results=50`)
        ]);
        listed = [...(images.resources || []), ...(videos.resources || [])];
      } catch {
        const search = await request(`${base}/resources/search?expression=${encodeURIComponent('folder:msdn/*')}&max_results=50&sort_by[]=created_at&direction=desc`);
        listed = search.resources || [];
      }
    }
    const usage = await usagePromise;
    const assets = listed.map(item => ({
      publicId: String(item.public_id || ''), assetId: String(item.asset_id || ''),
      resourceType: String(item.resource_type || ''), format: String(item.format || ''),
      originalFilename: String(item.original_filename || ''), tags: Array.isArray(item.tags) ? item.tags.slice(0, 20).map(String) : [],
      context: asObject(item.context), metadata: asObject(item.metadata),
      bytes: safeNumber(item.bytes), width: safeNumber(item.width), height: safeNumber(item.height),
      createdAt: item.created_at || null, secureUrl: item.secure_url || ''
    })).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 50);
    return { configured: true, usage: {
      plan: usage.plan || '', lastUpdated: usage.last_updated || null,
      storage: usage.storage || null, bandwidth: usage.bandwidth || null,
      transformations: usage.transformations || null, requests: usage.requests || null,
      credits: usage.credits || null
    }, assets, message: '' };
  } catch (error) {
    return { configured: true, usage: null, assets: [], message: `Cloudinary est configuré, mais son API de supervision n'a pas répondu : ${String(error.message || 'erreur').slice(0, 140)}.` };
  }
}
async function getSection(db, section) {
  const get = path => readLimited(db, path);
  if (section === 'overview') {
    const [users, tasks, submissions, payments, withdrawals, products, campaigns, opportunities] = await Promise.all([
      get('users'), readMerged(db, ['publicTasks','publicConfig/tasks']), taskSubmissions(db), readBuckets(db, 'paymentRequests', 10, 45), readBuckets(db, 'withdrawalRequests', 10, 45),
      readMerged(db, ['publicConfig/marketplace','publicConfig/products','publicMarketplace']), readMerged(db, ['publicConfig/campaigns','publicCampaigns']), get('publicOpportunities')
    ]);
    return { sampleLimit: LIMIT, usersSample: Object.keys(users).length, tasks: Object.keys(tasks).length, pendingTaskProofs: submissions.filter(x => x.status === 'pending').length, paymentRequests: payments.length, withdrawalRequests: withdrawals.length, marketplaceItems: Object.keys(products).length, campaigns: Object.keys(campaigns).length, opportunities: Object.keys(opportunities).length, note: 'Les compteurs de membres et les demandes sont des échantillons limités pour préserver les performances.' };
  }
  if (section === 'members') {
    const users = await get('users');
    return { records: listRecords(users).map(x => ({ uid: x.id, name: x.displayName || x.publicName || x.fullName || x.name || x.username || 'Membre', email: x.email || '', planId: x.planId || x.plan || '', planStatus: x.planStatus || x.subscriptionStatus || '', balance: safeNumber(x.balance), taskBalance: safeNumber(x.taskBalance), banned: x.banned === true, createdAt: x.createdAt || null })) };
  }
  if (section === 'tasks') {
    const [tasks, submissions, diffuseurSubmissions] = await Promise.all([readMerged(db, ['publicConfig/tasks','publicTasks']), taskSubmissions(db), readBuckets(db, 'diffuseurSubmissions', 30, 80)]);
    return { tasks: listRecords(tasks), submissions, diffuseurSubmissions };
  }
  if (section === 'payments') {
    const [payments, deposits] = await Promise.all([readBuckets(db, 'paymentRequests'), readBuckets(db, 'depositRequests')]);
    return { payments: payments.sort((a,b)=>safeNumber(b.createdAt)-safeNumber(a.createdAt)), deposits: deposits.sort((a,b)=>safeNumber(b.createdAt)-safeNumber(a.createdAt)) };
  }
  if (section === 'subscriptions') {
    const [plans, users, requests] = await Promise.all([get('publicConfig/passPlans'), get('users'), readBuckets(db, 'paymentRequests', 15, 60)]);
    return { plans: asObject(plans), members: listRecords(users).map(x => ({ uid:x.id, name:x.displayName||x.publicName||x.fullName||x.name||'Membre', planId:x.planId||x.plan||'', planStatus:x.planStatus||x.subscriptionStatus||'', expiresAt:x.planExpiresAt||x.subscriptionExpiresAt||null })), requests: requests.sort((a,b)=>safeNumber(b.createdAt)-safeNumber(a.createdAt)) };
  }
  if (section === 'settings') {
    const [orderWhatsapp, supportNumber, supportEmail, welcomeMessage, chariowStoreUrl, chariowPortalUrl] = await Promise.all([
      readValue(db, 'publicConfig/orderWhatsapp'), readValue(db, 'publicConfig/supportNumber'), readValue(db, 'publicConfig/supportEmail'),
      readValue(db, 'publicConfig/welcomeMessage'), readValue(db, 'publicConfig/chariowStoreUrl'), readValue(db, 'publicConfig/chariowPortalUrl'),
    ]);
    const str = v => (typeof v === 'string' ? v : '');
    const [legalRccm, legalNumero9, legalAddress] = await Promise.all([readValue(db, 'publicConfig/legalRccm'), readValue(db, 'publicConfig/legalNumero9'), readValue(db, 'publicConfig/legalAddress')]);
    return { settings: { orderWhatsapp: str(orderWhatsapp), supportNumber: str(supportNumber), supportEmail: str(supportEmail), welcomeMessage: str(welcomeMessage), chariowStoreUrl: str(chariowStoreUrl), chariowPortalUrl: str(chariowPortalUrl), legalRccm: str(legalRccm), legalNumero9: str(legalNumero9), legalAddress: str(legalAddress) } };
  }
  if (section === 'passes') {
    const plans = await readValue(db, 'publicConfig/passPlans');
    return { plans: Object.entries(asObject(plans)).map(([id, value]) => ({ id, ...asObject(value) })) };
  }
  if (section === 'withdrawals') return { records: (await readBuckets(db, 'withdrawalRequests')).sort((a,b)=>safeNumber(b.createdAt)-safeNumber(a.createdAt)) };
  if (section === 'media') {
    const cloudinary = await getCloudinary();
    const reservations = await get('mediaReservations');
    const counts = { proof:0, proofvideo:0, product:0, campaign:0 };
    const today = new Intl.DateTimeFormat('en-CA', { timeZone:'Africa/Niamey', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
    const now = Date.now();
    for (const days of Object.values(asObject(reservations))) {
      const records = asObject(asObject(days)[today]);
      for (const item of Object.values(records)) {
        if (!item || !Object.prototype.hasOwnProperty.call(counts, item.kind)) continue;
        if (item.status === 'complete' || (item.status === 'pending' && now - safeNumber(item.createdAt) < 900000)) counts[item.kind]++;
      }
    }
    return { cloudinary, reservations: counts, reservationsScope:'Jusqu’à 120 comptes (60 derniers par schéma), journée locale de Niamey', quotas: { proof:20, proofvideo:10, product:8, campaign:8 }, folders: ['msdn/preuves','msdn/preuves-video','msdn/produits','msdn/campagnes','msdn/contenus','msdn/content-images','msdn/content-videos','msdn/app-logos'] };
  }
  if (section === 'content') {
    const paths = ['publicConfig/trainings','publicFormations','publicConfig/ebooks','publicEbooks','publicConfig/videos','publicVideos','publicAnnouncements','publicConfig/announcements'];
    const [entries, storeUrl, portalUrl] = await Promise.all([
      Promise.all(paths.map(async path => [path, listRecords(await get(path))])),
      readValue(db, 'publicConfig/chariowStoreUrl'),
      readValue(db, 'publicConfig/chariowPortalUrl')
    ]);
    return { catalogues: ((raw) => ({ ...raw, trainings: mergeContentRecords(raw['publicConfig/trainings'], raw['publicFormations']), videos: mergeContentRecords(raw['publicConfig/videos'], raw['publicVideos']), ebooks: mergeContentRecords(raw['publicConfig/ebooks'], raw['publicEbooks']), announcements: mergeContentRecords(raw['publicConfig/announcements'], raw['publicAnnouncements']) }))(Object.fromEntries(entries)), chariow: { storeUrl: typeof storeUrl === 'string' ? storeUrl : '', portalUrl: typeof portalUrl === 'string' ? portalUrl : '' } };
  }
  if (section === 'marketplace') {
    const [items, orders, requests] = await Promise.all([readMerged(db, ['publicConfig/marketplace','publicConfig/products','publicMarketplace']), readBuckets(db, 'marketOrders'), readBuckets(db, 'productRequests')]);
    return { items: listRecords(items), orders: orders.sort((a,b)=>safeNumber(b.createdAt)-safeNumber(a.createdAt)), requests: requests.sort((a,b)=>safeNumber(b.createdAt)-safeNumber(a.createdAt)) };
  }
  if (section === 'marketing') {
    const [campaigns, requests, business, orders, commissions] = await Promise.all([readMerged(db, ['publicConfig/campaigns','publicCampaigns']), readBuckets(db, 'campaignRequests'), readBuckets(db, 'businessCampaignRequests'), readBuckets(db, 'marketOrders'), readBuckets(db, 'referralCommissions')]);
    const byDate = (a,b) => safeNumber(b.createdAt || b.updatedAt)-safeNumber(a.createdAt || a.updatedAt);
    const projectsSnap = await db.ref(`${ROOT}/publicConfig/projects`).limitToLast(100).get();
    return { projects: listRecords(projectsSnap.val() || {}), campaigns: listRecords(campaigns), requests: requests.sort(byDate), businessRequests: business.sort(byDate), orders: orders.sort(byDate).slice(0,180), commissions: commissions.sort(byDate).slice(0,180), note:'Les commandes et commissions sont lues depuis les enregistrements MSDN existants. Seuls les statuts enregistrés sont utilisés ; aucune vente ni commission fictive n’est créée.' };
  }
  if (section === 'opportunities') {
    const [opportunities, inbox] = await Promise.all([get('publicOpportunities'), get('jobAdminInbox')]);
    const applications = [];
    for (const [opportunityId, candidates] of Object.entries(asObject(inbox))) for (const [candidateUid, value] of Object.entries(asObject(candidates))) applications.push({ ...asObject(value), opportunityId, candidateUid });
    return { opportunities: listRecords(opportunities), applications: applications.slice(-180) };
  }
  if (section === 'live') {
    const [lives, matches, gifts, leaderboard, settings, msLive] = await Promise.all([get('lives'), get('liveMatches'), get('liveGifts'), get('leaderboard'), get('publicConfig/leaderboardSettings'), get('publicSettings/msLive')]);
    const liveRows = listRecords(lives);
    const liveCreatorRanking = buildLiveCreatorRanking(lives, gifts);
    return { lives: liveRows, matches: listRecords(matches), gifts: Object.values(asObject(gifts)).reduce((total, bucket) => total + Object.keys(asObject(bucket)).length, 0), leaderboard: listRecords(leaderboard), liveCreatorRanking, settings, msLive: { enabled: asObject(msLive).enabled === true, updatedAt: Number(asObject(msLive).updatedAt) || null, checklist: asObject(asObject(msLive).checklist) } };
  }
  if (section === 'community') {
    const [profiles, directory, referrals, groups, applications, sharedFile, safety, partnerOpps] = await Promise.all([get('professionalProfiles'), get('publicConfig/vcfDirectory'), get('referralsByReferrer'), get('referralGroups'), get('partnerApplications'), get('publicConfig/vcfSharedFile'), get('safetyReports'), get('publicConfig/partnerOpportunities')]);
    const partnerApplications = Object.entries(asObject(applications)).map(([uid, value]) => cleanRecord(uid, value, { uid })).sort((a,b)=>safeNumber(b.createdAt)-safeNumber(a.createdAt));
    const vcf = asObject(sharedFile);
    const safetyReports = []; for (const [targetKey, reporters] of Object.entries(asObject(safety))) for (const [reporterUid, value] of Object.entries(asObject(reporters))) safetyReports.push({ ...asObject(value), targetKey, reporterUid });
    safetyReports.sort((a,b)=>safeNumber(b.createdAt)-safeNumber(a.createdAt));
    const partnerOpportunities = Object.entries(asObject(partnerOpps)).map(([id, value]) => ({ ...asObject(value), id })).sort((x,y)=>safeNumber(y.createdAt)-safeNumber(x.createdAt)); return { partnerOpportunities, safetyReports: safetyReports.slice(0,300), professionalProfiles: Object.keys(profiles).length, vcfDirectory: listRecords(directory), partnerApplications, vcfSharedFile: { fileName: cleanText(vcf.fileName, 120), title: cleanText(vcf.title, 100), contactCount: safeNumber(vcf.contactCount), sizeBytes: safeNumber(vcf.sizeBytes), updatedAt: safeNumber(vcf.updatedAt) }, referralGroups: Object.keys(groups).length, referrers: Object.keys(referrals).length, note: 'Les messages privés ne sont pas exposés dans cet écran de supervision.' };
  }
  if (section === 'notifications') {
    const [announcements, social, apps] = await Promise.all([readMerged(db, ['publicConfig/announcements','publicAnnouncements','memberAnnouncements']), get('publicSocialLinks'), get('publicConfig/appCenter/apps')]);
    const pushMissing = [];
    const vapidPublic = String(process.env.VAPID_PUBLIC_KEY || '').trim();
    const vapidPrivate = String(process.env.VAPID_PRIVATE_KEY || '').trim();
    const vapidSubject = String(process.env.VAPID_SUBJECT || '').trim();
    const memberUrl = String(process.env.MSDN_MEMBER_URL || '').trim();
    if (!vapidPublic) pushMissing.push('Clé publique de notifications absente');
    else if (!/^[A-Za-z0-9_-]{80,100}$/.test(vapidPublic)) pushMissing.push('Clé publique de notifications à vérifier');
    if (!vapidPrivate) pushMissing.push('Clé privée de notifications absente');
    else if (!/^[A-Za-z0-9_-]{40,50}$/.test(vapidPrivate)) pushMissing.push('Clé privée de notifications à vérifier');
    if (!vapidSubject) pushMissing.push('Coordonnées du service de notifications absentes');
    else if (!/^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(vapidSubject)) pushMissing.push('Coordonnées du service de notifications à vérifier');
    if (!memberUrl) pushMissing.push('Adresse de l’application Membres absente');
    else { try { const parsed = new URL(memberUrl); if (parsed.protocol !== 'https:' || parsed.username || parsed.password) pushMissing.push('Adresse de l’application Membres invalide'); } catch { pushMissing.push('Adresse de l’application Membres invalide'); } }
    return { announcements: listRecords(announcements), socialLinks: asObject(social), apps: listRecords(apps), pushKeysConfigured: pushMissing.length === 0, pushMissing, memberAppUrl: memberUrl, pushConfigured: pushMissing.length === 0 };
  }
  if (section === 'applications') {
    const [apps, incoming] = await Promise.all([get('publicConfig/appCenter/apps'), get('publicApplications')]);
    return { apps: listRecords(apps), applications: listRecords(incoming) };
  }
  if (section === 'wallet') {
    const [users, commissions, withdrawals] = await Promise.all([get('users'), readBuckets(db, 'referralCommissions', 25, 70), readMerged(db, ['withdrawalRequests'])]);
    const activeStates = new Set(['submitted','pending','pending_review','under_review','approved','processing','cancelling','rejecting']);
    const balances = listRecords(users).map(x => {
      const requests = Object.values(asObject(withdrawals[x.id]));
      const active = requests.filter(r => activeStates.has(String(r?.status || '').toLowerCase()));
      const oldReserved = active.filter(r => r?.debitedAtSubmit !== true && r?.reserved === true).reduce((n,r)=>n+safeNumber(r.amount),0);
      const immediateDebits = active.filter(r => r?.debitedAtSubmit === true).reduce((n,r)=>n+safeNumber(r.amount),0);
      const legacyReserved = Math.max(safeNumber(x.withdrawalReserved), oldReserved);
      return { uid:x.id, name:x.displayName||x.publicName||x.fullName||x.name||'Membre', balance:safeNumber(x.balance), taskBalance:safeNumber(x.taskBalance), reserved:legacyReserved+immediateDebits, referrals:safeNumber(x.referralCount) };
    });
    return { members:balances, commissions:commissions.sort((a,b)=>safeNumber(b.createdAt)-safeNumber(a.createdAt)) };
  }
  if (section === 'support') {
    const [phone, email, whatsapp, deletions, socials, landing] = await Promise.all([
      readValue(db, 'publicConfig/supportNumber'), readValue(db, 'publicConfig/supportEmail'),
      readValue(db, 'publicConfig/orderWhatsapp'), get('accountDeletionRequests'), get('publicSocialLinks'), readValue(db, 'publicSettings/landing')
    ]);
    return { contacts:{ phone:typeof phone==='string'?phone:'', email:typeof email==='string'?email:'', whatsapp:typeof whatsapp==='string'?whatsapp:'' }, socialLinks:listRecords(socials), landing:(landing&&typeof landing==='object')?landing:{}, deletionRequests:listRecords(deletions), note:'Le contenu des messages privés est affiché séparément sous forme de compteurs uniquement.' };
  }
  if (section === 'messages') {
    const inbox = await get('dmInbox');
    let conversations = 0, unread = 0;
    const records = [];
    for (const [memberUid, entries] of Object.entries(inbox)) {
      for (const [peerUid, entry] of Object.entries(asObject(entries))) {
        if (!entry || typeof entry !== 'object') continue;
        conversations++; unread += Math.max(0, Math.floor(safeNumber(entry.unread)));
        records.push({ memberUid, peerUid, peerName:cleanText(entry.name, 90) || 'Membre', lastActivity:safeNumber(entry.ts), unread:safeNumber(entry.unread) });
      }
    }
    records.sort((a,b)=>b.lastActivity-a.lastActivity);
    return { conversations, unread, records:records.slice(0, LIMIT), note:'Échantillon limité aux 60 comptes les plus récents. Les textes et pièces des conversations privées ne sont jamais chargés ni affichés.' };
  }
  if (section === 'rewards') {
    const [leaderboard, notificationBuckets] = await Promise.all([get('leaderboard'), readBuckets(db, 'notifications', 20, 60)]);
    const notices = notificationBuckets.filter(x=>/récompense|reward|gain|commission|crédit|credit/i.test(`${x.title||''} ${x.message||''}`));
    const ranking = listRecords(leaderboard).sort((a,b)=>safeNumber(b.income)-safeNumber(a.income)).slice(0, LIMIT).map((x,index)=>({ rank:index+1, uid:x.id, name:cleanText(x.name,90)||'Membre', country:cleanText(x.country,40), income:safeNumber(x.income), updatedAt:x.updatedAt||null }));
    return { ranking, rewardNotices: notices.sort((a,b)=>safeNumber(b.createdAt)-safeNumber(a.createdAt)).slice(0, LIMIT).map(x=>({ uid:x.uid, title:cleanText(x.title,120)||'Notification de récompense', status:cleanText(x.status,40), createdAt:x.createdAt||null })), note:'Le classement reprend le revenu synchronisé par le serveur MSDN. Les notifications sont filtrées sur un échantillon récent de comptes. Les deux schémas Firebase sont consultés sans déplacer de données.' };
  }
  if (section === 'activity') {
    const names = ['paymentRequests','depositRequests','withdrawalRequests','taskSubmissions','campaignRequests','productRequests','marketOrders'];
    const groups = await Promise.all(names.map(name=>readBuckets(db,name,20,50)));
    const types = ['Paiement','Dépôt','Retrait','Mission','Marketing','Produit','Commande'];
    const records = groups.flatMap((rows,i)=>rows.map(x=>({ ...x, activityType:types[i] }))).sort((a,b)=>safeNumber(b.createdAt)-safeNumber(a.createdAt));
    return { records:records.slice(0, 240), count:records.length, note:'Historique limité aux événements récents dans les sept flux de demandes de l’application. Les schémas historique et msdn/v3 sont lus ensemble.' };
  }
  if (section === 'ai') return { assistantConfigured:Boolean(process.env.GEMINI_API_KEY), model:process.env.GEMINI_MODEL||'gemini-flash-latest', pushConfigured:Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT), liveConfigured:Boolean(process.env.AGORA_APP_ID && process.env.AGORA_APP_CERTIFICATE), integrations:{ assistant:'Google Gemini', push:'Web Push / VAPID', live:'Agora' } };
  if (section === 'logs') return { records: listRecords(await get('adminLogs'), 60).reverse() };
  throw Object.assign(new Error('Rubrique inconnue.'), { statusCode: 400 });
}

// Circuit des retraits (portage de withdrawal-action de la v19) : examen, approbation, refus, versement.
// Le solde est débité une seule fois au versement ; chaque décision est journalisée.
async function withdrawalReview(db, actor, body) {
  const id = cleanText(body.withdrawalId, 128), memberUid = cleanText(body.memberUid, 128);
  if (!validUid(memberUid) || !/^[A-Za-z0-9_-]{8,80}$/.test(id)) throw Object.assign(new Error('Identifiants de retrait invalides.'), { statusCode: 400 });
  const decision = cleanText(body.decision, 20);
  const reason = cleanText(body.reason, 300), reference = cleanText(body.reference, 120);
  // Les demandes historiques peuvent encore être à la racine. On agit sur le
  // nœud qui existe déjà : aucune migration ni copie de données n'est effectuée.
  const versionedPath = `${ROOT}/withdrawalRequests/${memberUid}/${id}`;
  const legacyPath = `withdrawalRequests/${memberUid}/${id}`;
  const versionedRequestRef = db.ref(versionedPath);
  const versionedRequestSnap = await versionedRequestRef.once('value');
  const requestPath = versionedRequestSnap.exists() ? versionedPath : legacyPath;
  const requestRef = db.ref(requestPath);
  const req = (versionedRequestSnap.exists() ? versionedRequestSnap : await requestRef.once('value')).val();
  if (!req) throw Object.assign(new Error('Demande de retrait introuvable.'), { statusCode: 404 });
  const v = validateReview({ action: decision, status: req.status, reason, reference });
  if (!v.ok) throw Object.assign(new Error(v.message), { statusCode: 422 });
  const amount = Number(req.amount) || 0, now = Date.now();
  const versionedUserPath = `${ROOT}/users/${memberUid}`;
  const legacyUserPath = `users/${memberUid}`;
  const versionedUserRef = db.ref(versionedUserPath);
  const versionedUserSnap = await versionedUserRef.once('value');
  const userPath = versionedUserSnap.exists() ? versionedUserPath : legacyUserPath;
  const userRef = db.ref(userPath);
  const initialUser = (versionedUserSnap.exists() ? versionedUserSnap : await userRef.once('value')).val();
  if (!initialUser || typeof initialUser !== 'object' || Array.isArray(initialUser)) {
    throw Object.assign(new Error('Profil du membre introuvable. Aucun solde modifié.'), { statusCode: 404 });
  }
  // 1. Revendication du statut. Firebase Admin peut appeler le callback avec
  // null lors de l'initialisation : on repart alors de l'état lu juste avant.
  const statusRef = requestRef.child('status');
  const claim = await statusRef.transaction(cur => {
    const currentStatus = cur === null ? req.status : cur;
    return normStatus(currentStatus) === normStatus(req.status) && canTransition(currentStatus, v.to) ? v.to : undefined;
  });
  if (!claim.committed) throw Object.assign(new Error('Cette demande a déjà été traitée.'), { statusCode: 409 });
  const restoreStatus = () => statusRef.transaction(cur => (cur === v.to ? req.status : undefined)).catch(() => {});
  const releaseReservation = async () => {
    const snapshot = await userRef.once('value'), initial = snapshot.val();
    if (initial && typeof initial === 'object') {
      await userRef.transaction(current => releaseWalletReservation(current || initial, amount) || undefined);
    }
  };
  const alreadyDebited = req.debited === true;
  // Débit au moment de l'approbation : le montant quitte le solde dès que le fondateur approuve,
  // et les commissions de retrait sont comptées à ce moment. Le versement ne débite plus une seconde fois.
  // Les demandes approuvées avant cette version (non débitées) restent débitées au versement.
  if (v.to === 'approved' || (v.to === 'paid' && !alreadyDebited)) {
    let split = null;
    const debit = await userRef.transaction(current => {
      const base = current === null ? initialUser : current;
      const result = debitWalletWithdrawal(base, amount, { requireReservation: req.reserved === true });
      if (!result) return undefined;
      split = { fromBalance: result.fromBalance, fromTaskBalance: result.fromTaskBalance };
      return result.profile;
    });
    if (!debit.committed || !split) {
      await restoreStatus();
      throw Object.assign(new Error('Solde retirable insuffisant ou réservation incohérente. Aucun débit effectué.'), { statusCode: 422 });
    }
    const update = {
      fee: Number(req.fee) || feeOf(amount), net: Number(req.net) || amount - feeOf(amount),
      debited: true, debitedAt: now, debitedFromBalance: split.fromBalance, debitedFromTaskBalance: split.fromTaskBalance,
      reviewedAt: now, reviewedBy: actor.uid,
    };
    if (v.to === 'paid') update.payoutReference = reference;
    try {
      await requestRef.update(update);
      try { const { accrueWithdrawalCommissions } = await import('../_work-credit.js'); await accrueWithdrawalCommissions(getDb(), memberUid, amount, Number(req.fee) || feeOf(amount), id); } catch (e) { console.error('commissions retrait', String(e?.message || e).slice(0, 200)); }
    } catch (err) {
      await userRef.transaction(current => restoreWalletWithdrawal(current || debit.snapshot.val(), amount, split, { restoreReservation: req.reserved === true }) || undefined).catch(() => {});
      await restoreStatus();
      throw err;
    }
  } else if (v.to === 'paid') {
    // Versement d'une demande déjà débitée à l'approbation : le solde ne bouge pas.
    await requestRef.update({ payoutReference: reference, reviewedAt: now, reviewedBy: actor.uid });
  } else {
    if (v.to === 'rejected' && req.debited === true) {
      // Refus après approbation : le montant débité est restitué au solde (la réservation est déjà levée).
      const split = { fromBalance: Number(req.debitedFromBalance) || 0, fromTaskBalance: Number(req.debitedFromTaskBalance) || 0 };
      await userRef.transaction(current => restoreWalletWithdrawal(current || initialUser, amount, split, { restoreReservation: false }) || undefined);
    } else if (v.releasesReservation && req.reserved === true && req.debited !== true) {
      await releaseReservation();
    }
    const extra = { reviewedAt: now, reviewedBy: actor.uid };
    if (v.to === 'rejected') extra.rejectReason = reason;
    await requestRef.update(extra);
  }
  await appendAudit({ uid: actor.uid, action: `withdrawal.${decision}`, targetType: 'withdrawal', targetId: id, details: { memberUid, from: normStatus(req.status), to: v.to, amount, ...(v.to === 'rejected' ? { reason } : {}), ...(v.to === 'paid' ? { reference } : {}) } });
  return { status: v.to, message: v.to === 'paid' ? 'Versement enregistré. Solde débité une seule fois.' : 'Statut du retrait mis à jour.' };
}

// Catalogue des Pass : seules les offres starter et vip sont modifiables, comme dans la v19.
// Les paiements et activations lisent ce même chemin : chaque changement est journalisé avec l'ancien prix.
async function savePass(db, actorUid, body) {
  const id = cleanText(body.id, 20).toLowerCase();
  if (!['starter', 'vip'].includes(id)) throw Object.assign(new Error('Offre inconnue. Seuls les Pass starter et vip sont modifiables.'), { statusCode: 422 });
  const name = cleanText(body.name, 80);
  if (name.length < 2) throw Object.assign(new Error('Nom du Pass : au moins 2 caractères.'), { statusCode: 422 });
  const price = Number(body.price);
  if (!Number.isSafeInteger(price) || price < 1 || price > 100000) throw Object.assign(new Error('Prix : entier entre 1 et 100 000 FCFA.'), { statusCode: 422 });
  const commission = body.commission === '' || body.commission === undefined ? 0 : Number(body.commission);
  if (!Number.isSafeInteger(commission) || commission < 0 || commission > 50) throw Object.assign(new Error('Commission : entier entre 0 et 50 %.'), { statusCode: 422 });
  const active = body.active === 'no' ? 'no' : 'yes';
  const description = cleanText(body.description, 1000);
  const promoRaw = body.promoPrice === '' || body.promoPrice === undefined || body.promoPrice === null ? null : Number(body.promoPrice);
  const promoStart = cleanText(body.promoStart, 10), promoEnd = cleanText(body.promoEnd, 10);
  const promoConditions = cleanText(body.promoConditions, 500);
  const offer = { price, promoPrice: promoRaw, promoStart, promoEnd };
  if (promoRaw !== null) {
    const status = priceFor(offer, Date.now()).status;
    if (status === 'invalid') throw Object.assign(new Error('Promotion invalide : le prix promo doit être entier, inférieur au prix normal, avec une date de début et de fin valides (AAAA-MM-JJ).'), { statusCode: 422 });
  }
  const ACCESS_KEYS = ['formations', 'videos', 'ebooks', 'marketplace', 'live', 'communaute', 'support_prioritaire', 'promotions'];
  const access = String(body.access || '').split(',').map(x => x.trim()).filter(x => ACCESS_KEYS.includes(x));
  const path = `${ROOT}/publicConfig/passPlans/${id}`;
  const before = (await db.ref(path).once('value')).val() || {};
  const next = { id, name, price, description, commission, active, promoConditions, access, lifetime: true };
  next.promoPrice = promoRaw === null ? null : promoRaw;
  next.promoStart = promoStart || null;
  next.promoEnd = promoEnd || null;
  next.updatedAt = Date.now();
  next.updatedBy = actorUid;
  await db.ref(path).update(next);
  // Copie publique du forfait (lisible avant connexion) : prix, promotion et date de fin pour l’espace membre.
  await db.ref(`${ROOT}/publicSettings/passPlans/${id}`).set({ id, name: next.name, price: next.price, description: next.description || '', active: next.active !== false, promoPrice: next.promoPrice ?? null, promoStart: next.promoStart || null, promoEnd: next.promoEnd || null, updatedAt: Date.now() });
  await appendAudit({ uid: actorUid, action: 'pass.update', targetType: 'pass_plan', targetId: id, details: { oldPrice: Number(before.price) || null, newPrice: price, promoPrice: promoRaw, active, access } });
  return { message: `Pass ${name} enregistré.` };
}

// Modération des lives (sans cadeaux ni jetons) : terminer ou supprimer, avec journal.
// Les cadeaux virtuels et les versements restent hors de ce circuit.
async function moderateLive(db, actorUid, body) {
  const id = cleanText(body.liveId, 120);
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) throw Object.assign(new Error('Identifiant de live invalide.'), { statusCode: 400 });
  const decision = cleanText(body.decision, 10);
  if (!['end', 'delete'].includes(decision)) throw Object.assign(new Error('Action inconnue.'), { statusCode: 400 });
  const path = `${ROOT}/lives/${id}`;
  const live = (await db.ref(path).once('value')).val();
  if (!live) throw Object.assign(new Error('Live introuvable ou déjà supprimé.'), { statusCode: 404 });
  if (decision === 'end') {
    await db.ref(path).update({ status: 'ended', endedAt: Date.now(), endedBy: actorUid });
  } else {
    await db.ref().update({ [`${ROOT}/lives/${id}`]: null, [`${ROOT}/liveChat/${id}`]: null });
  }
  await appendAudit({ uid: actorUid, action: `live.${decision}`, targetType: 'live', targetId: id, details: { host: String(live.hostUid || '').slice(0, 128), title: String(live.title || '').slice(0, 120) } });
  return { message: decision === 'end' ? 'Live terminé.' : 'Live supprimé.' };
}

// Ouverture de MS Live aux membres. Réservée au Fondateur principal : le service ne devient visible
// que si les cinq validations (diffusion, cadeaux, paiements, sécurité, modération) sont cochées.
export const MS_LIVE_CHECKLIST = Object.freeze(['streaming', 'gifts', 'payments', 'security', 'moderation']);
export function msLiveVisibilityDecision(body) {
  const enabled = body?.enabled === true;
  const source = body?.checklist && typeof body.checklist === 'object' ? body.checklist : {};
  const checklist = Object.fromEntries(MS_LIVE_CHECKLIST.map(key => [key, source[key] === true]));
  const missing = MS_LIVE_CHECKLIST.filter(key => !checklist[key]);
  if (enabled && missing.length) return { ok: false, missing, message: 'Ouverture refusée : valide d’abord la diffusion, les cadeaux virtuels, les paiements, la sécurité et la modération.' };
  return { ok: true, enabled, checklist };
}
async function setLiveVisibility(db, actorUid, body) {
  const decision = msLiveVisibilityDecision(body);
  if (!decision.ok) throw Object.assign(new Error(decision.message), { statusCode: 422 });
  await db.ref(`${ROOT}/publicSettings/msLive`).set({ enabled: decision.enabled, checklist: decision.checklist, updatedAt: Date.now(), updatedBy: actorUid });
  await appendAudit({ uid: actorUid, action: decision.enabled ? 'live.visibility.open' : 'live.visibility.close', targetType: 'setting', targetId: 'msLive', details: { checklist: decision.checklist } });
  return { message: decision.enabled ? 'MS Live est maintenant visible par les membres.' : 'MS Live est masqué pour les membres.' };
}

// Paramètres de l'application membre (WhatsApp, support, message d'accueil, liens Chariow).
// Écrits à la racine publicConfig de msdn/v3, là où l'application membre et les paiements les lisent.
async function saveSettings(db, actorUid, body) {
  const digits = v => String(v || '').replace(/\D/g, '');
  const clean = { legalRccm: cleanText(body.legalRccm, 80), legalNumero9: cleanText(body.legalNumero9, 80), legalAddress: cleanText(body.legalAddress, 300), orderWhatsapp: digits(body.orderWhatsapp), supportNumber: digits(body.supportNumber), supportEmail: cleanText(body.supportEmail, 120).toLowerCase(), welcomeMessage: cleanText(body.welcomeMessage, 500), chariowStoreUrl: cleanText(body.chariowStoreUrl, 500), chariowPortalUrl: cleanText(body.chariowPortalUrl, 500) || 'https://portal.chariow.com/' };
  if (clean.supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean.supportEmail)) throw Object.assign(new Error('E-mail support invalide.'), { statusCode: 422 });
  for (const key of ['orderWhatsapp', 'supportNumber']) if (clean[key] && (clean[key].length < 6 || clean[key].length > 15)) throw Object.assign(new Error('Numéro WhatsApp ou téléphone invalide (indicatif inclus, 6 à 15 chiffres).'), { statusCode: 422 });
  for (const key of ['chariowStoreUrl', 'chariowPortalUrl']) if (clean[key] && !/^https:\/\//i.test(clean[key])) throw Object.assign(new Error('Les liens Chariow doivent commencer par https://.'), { statusCode: 422 });
  const now = Date.now();
  const update = {};
  for (const [k, v] of Object.entries(clean)) update[`${ROOT}/publicConfig/${k}`] = v;
  update[`${ROOT}/publicSettings/supportNumber`] = clean.supportNumber;
  update[`${ROOT}/publicSettings/supportEmail`] = clean.supportEmail;
  update[`${ROOT}/publicSettings/updatedAt`] = now;
  update[`${ROOT}/publicConfig/settingsUpdatedAt`] = now;
  await db.ref().update(update);
  await appendAudit({ uid: actorUid, action: 'msdn.settings.update', targetType: 'settings', targetId: 'publicConfig', details: { fields: Object.keys(clean) } });
  return { message: 'Paramètres enregistrés.' };
}

async function moderateMarketplaceItem(db, actorUid, body) {
  const id = cleanText(body.id, 180);
  const action = cleanText(body.action, 40);
  if (!/^[A-Za-z0-9_-]{1,180}$/.test(id)) throw Object.assign(new Error('Identifiant de publication invalide.'), { statusCode: 400 });
  if (!['marketplace-item-update', 'marketplace-item-remove'].includes(action)) throw Object.assign(new Error('Action Marketplace non prise en charge.'), { statusCode: 400 });

  const paths = [
    `${ROOT}/publicConfig/marketplace/${id}`,
    `${ROOT}/publicConfig/products/${id}`,
    `${ROOT}/publicMarketplace/${id}`,
    `publicConfig/marketplace/${id}`,
    `publicConfig/products/${id}`,
    `publicMarketplace/${id}`
  ];
  const snapshots = await Promise.all(paths.map(path => db.ref(path).once('value')));
  const existing = snapshots.map((snapshot, index) => ({ path: paths[index], snapshot })).filter(entry => entry.snapshot.exists());
  if (!existing.length) throw Object.assign(new Error('Publication introuvable ou déjà retirée.'), { statusCode: 404 });
  const source = asObject(existing[0].snapshot.val());
  const ownerUid = cleanText(source.ownerUid || source.sellerUid || source.uid || '', 128);
  if (!validUid(ownerUid)) throw Object.assign(new Error('Le propriétaire de cette publication ne peut pas être vérifié. Aucune modification appliquée.'), { statusCode: 409 });
  const now = Date.now();

  if (action === 'marketplace-item-remove') {
    const removed = { status: 'removed', active: false, removedAt: now, removedBy: actorUid, updatedAt: now, updatedBy: actorUid };
    const patch = {};
    for (const entry of existing) for (const [key, value] of Object.entries(removed)) patch[`${entry.path}/${key}`] = value;
    for (const prefix of [`${ROOT}/productRequests/${ownerUid}/${id}`, `productRequests/${ownerUid}/${id}`]) {
      const requestSnapshot = await db.ref(prefix).once('value');
      if (requestSnapshot.exists()) {
        patch[`${prefix}/status`] = 'removed';
        patch[`${prefix}/moderatedAt`] = now;
        patch[`${prefix}/moderatedBy`] = actorUid;
      }
    }
    await db.ref().update(patch);
    await appendAudit({ uid: actorUid, action: 'marketplace.item_removed', targetType: 'member_marketplace_post', targetId: id, details: { ownerUid, paths: existing.map(entry => entry.path).join(',') } });
    return { message: 'Publication retirée de la Marketplace. Son historique est conservé.' };
  }

  const record = asObject(body.record);
  const title = cleanText(record.title, 180);
  const category = cleanText(record.category, 100);
  const description = cleanText(record.description, 4000);
  const price = Number(record.price);
  const image = cleanText(record.image, 1000);
  const productUrl = cleanText(record.productUrl, 1000);
  const chariowUrl = cleanText(record.chariowUrl, 1000);
  const whatsapp = cleanText(record.whatsapp, 30).replace(/\D/g, '');
  const status = record.status === 'draft' ? 'draft' : 'published';
  if (title.length < 2 || !category) throw Object.assign(new Error('Le titre et la catégorie sont obligatoires.'), { statusCode: 422 });
  if (!Number.isSafeInteger(price) || price < 0 || price > 100000000) throw Object.assign(new Error('Le prix doit être un entier compris entre 0 et 100 000 000 FCFA.'), { statusCode: 422 });
  for (const [label, value] of [['Image', image], ['Lien produit', productUrl], ['Lien Chariow', chariowUrl]]) {
    if (value && (!/^https:\/\//i.test(value))) throw Object.assign(new Error(`${label} : seul un lien HTTPS est accepté.`), { statusCode: 422 });
  }
  if (whatsapp && (whatsapp.length < 8 || whatsapp.length > 15)) throw Object.assign(new Error('Numéro WhatsApp invalide.'), { statusCode: 422 });

  const updated = { title, category, description, price, image, productUrl, chariowUrl, whatsapp, status, active: status === 'published', updatedAt: now, updatedBy: actorUid, moderatedAt: now, moderatedBy: actorUid };
  const patch = {};
  for (const entry of existing) for (const [key, value] of Object.entries(updated)) patch[`${entry.path}/${key}`] = value;
  for (const prefix of [`${ROOT}/productRequests/${ownerUid}/${id}`, `productRequests/${ownerUid}/${id}`]) {
    const requestSnapshot = await db.ref(prefix).once('value');
    if (requestSnapshot.exists()) {
      patch[`${prefix}/status`] = status === 'published' ? 'approved' : 'draft';
      patch[`${prefix}/moderatedAt`] = now;
      patch[`${prefix}/moderatedBy`] = actorUid;
    }
  }
  await db.ref().update(patch);
  await appendAudit({ uid: actorUid, action: 'marketplace.item_updated', targetType: 'member_marketplace_post', targetId: id, details: { ownerUid, title, status, price } });
  return { message: status === 'published' ? 'Publication mise à jour et synchronisée.' : 'Publication enregistrée en brouillon.' };
}

async function updateSupport(db, actorUid, body) {
  const phone = cleanText(body.phone, 30);
  const email = cleanText(body.email, 120).toLowerCase();
  const whatsapp = cleanText(body.whatsapp, 30);
  if (phone && !/^\+?[0-9 ()\-.]{6,30}$/.test(phone)) throw Object.assign(new Error('Numéro de téléphone invalide.'), { statusCode: 422 });
  if (whatsapp && !/^\+?[0-9 ()\-.]{6,30}$/.test(whatsapp)) throw Object.assign(new Error('Numéro WhatsApp invalide.'), { statusCode: 422 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw Object.assign(new Error('Adresse e-mail de support invalide.'), { statusCode: 422 });
  const now = Date.now();
  await db.ref().update({
    [`${ROOT}/publicConfig/supportNumber`]: phone,
    [`${ROOT}/publicConfig/supportEmail`]: email,
    [`${ROOT}/publicConfig/orderWhatsapp`]: whatsapp,
    [`${ROOT}/publicConfig/supportUpdatedAt`]: now,
    [`${ROOT}/publicConfig/supportUpdatedBy`]: actorUid,
    [`${ROOT}/publicSettings/supportNumber`]: phone,
    [`${ROOT}/publicSettings/supportEmail`]: email,
    [`${ROOT}/publicSettings/orderWhatsapp`]: whatsapp,
    [`${ROOT}/publicSettings/updatedAt`]: now,
    [`${ROOT}/publicSettings/updatedBy`]: actorUid,
  });
  return { message: 'Coordonnées de support enregistrées.', fields: ['supportNumber', 'supportEmail', 'orderWhatsapp'] };
}

async function notifyTaskDecision(db, uid, taskId, decision, amount, now) {
  const base = (await db.ref(`${ROOT}/users/${uid}`).once('value')).exists() ? ROOT : '';
  const path = base ? `${base}/notifications/${uid}` : `notifications/${uid}`;
  const ref = db.ref(path).push();
  const approved = decision === 'approve';
  const mission = cleanText(taskId, 80) || '';
  const title = approved ? 'Preuve validée' : 'Preuve refusée';
  const message = approved
    ? `Ta preuve pour la mission ${mission} a été validée. ${amount} FCFA ont été ajoutés à tes récompenses de tâches et sont comptabilisés dans ton solde retirable.`.replace(/\s+/g, ' ').trim()
    : `Ta preuve pour la mission ${mission} a été refusée. Consulte le motif dans ton espace.`.replace(/\s+/g, ' ').trim();
  await ref.set({ id: ref.key, title, message, kind: 'Mission', createdAt: now, read: false });
  await Promise.all([
    pushToUid(db, uid, { title, body: message.slice(0, 160), url: '/utilisateur/' }).catch(() => {}),
    enqueueNotificationEmail(db, uid, { title, message, url: '/utilisateur/', app: 'MSDN Membres', eventId: `founder-task-decision:${uid}:${mission}:${decision}:${now}` }).catch(() => {}),
  ]);
}

export async function reviewTask(db, actorUid, body, reviewMeta = {}) {
  const uid = cleanText(body.uid, 128), id = cleanText(body.id, 180), decision = cleanText(body.decision, 20);
  const reason = cleanText(body.reason, 500);
  if (!validUid(uid) || !/^[A-Za-z0-9_-]{1,180}$/.test(id) || !['approve','reject'].includes(decision)) throw Object.assign(new Error('Demande de validation invalide.'), { statusCode: 400 });
  if (decision === 'reject' && !reason) throw Object.assign(new Error('Le motif de refus est obligatoire.'), { statusCode: 422 });
  const versionedRef = db.ref(`${ROOT}/taskSubmissions/${uid}/${id}`);
  const legacyRef = db.ref(`taskSubmissions/${uid}/${id}`);
  const versionedSnap = await versionedRef.once('value');
  const ref = versionedSnap.exists() ? versionedRef : legacyRef;
  const initial = (await ref.once('value')).val();
  if (!initial) throw Object.assign(new Error('Preuve introuvable.'), { statusCode: 404 });
  if (['approved','rejected'].includes(String(initial.status || ''))) return { status: initial.status, message: 'Cette preuve a déjà été traitée. Aucun nouveau crédit.' };
  if (!['pending','processing'].includes(String(initial.status || ''))) throw Object.assign(new Error('Cette preuve ne peut pas être traitée dans son état actuel.'), { statusCode: 409 });
  const now = Date.now();
  const claim = await ref.transaction(current => {
    // Lors du premier appel local, le SDK peut fournir null même si la
    // lecture précédente a trouvé la preuve. Utiliser cet instantané initial.
    const base = current === null ? initial : current;
    if (!base || typeof base !== 'object' || Array.isArray(base)) return undefined;
    const status = String(base.status || 'pending');
    if (status === 'pending') return { ...base, status: 'processing', reviewStartedAt: now, reviewStartedBy: actorUid };
    if (status === 'processing' && now - (Number(base.reviewStartedAt) || 0) > 120000) return { ...base, reviewStartedAt: now, reviewStartedBy: actorUid };
    return undefined;
  });
  if (!claim.committed) throw Object.assign(new Error('Cette preuve est déjà en cours de validation.'), { statusCode: 409 });
  const submission = claim.snapshot.val() || initial;
  if (decision === 'reject') {
    await ref.update({ status:'rejected', rejectionReason:reason, reviewedAt:now, reviewedBy:actorUid, reviewStartedAt:null, reviewStartedBy:null });
  } else {
    // Montant exact en demi-FCFA. Pour une mission à la vue, le Fondateur doit indiquer les vues VÉRIFIÉES (jamais les vues déclarées).
    let verifiedViews = null, halvesEarned;
    if (submission.declaredViews !== undefined && submission.declaredViews !== null) {
      verifiedViews = Number(body.verifiedViews);
      const declared = Number(submission.declaredViews);
      if (!Number.isSafeInteger(verifiedViews) || verifiedViews < 0 || verifiedViews > declared) {
        await ref.update({ status:'pending', reviewStartedAt:null, reviewStartedBy:null });
        throw Object.assign(new Error('Indique le nombre de vues vérifiées (entier entre 0 et ' + declared + ').'), { statusCode: 422 });
      }
      const halfRate = Math.round(Number(submission.perView) * 2);
      if (!Number.isSafeInteger(halfRate) || halfRate <= 0) {
        await ref.update({ status:'pending', reviewStartedAt:null, reviewStartedBy:null });
        throw Object.assign(new Error('Tarif par vue invalide. Aucun crédit accordé.'), { statusCode: 422 });
      }
      halvesEarned = verifiedViews * halfRate;
    } else {
      halvesEarned = Number.isSafeInteger(Number(submission.rewardHalfFcfa)) ? Number(submission.rewardHalfFcfa) : Math.round((Math.floor(Number(submission.reward) || 0)) * 2);
    }
    const reward = Math.floor(halvesEarned / 2);
    if (!Number.isSafeInteger(halvesEarned) || halvesEarned < 0 || halvesEarned > 200000000) {
      await ref.update({ status:'pending', reviewStartedAt:null, reviewStartedBy:null });
      throw Object.assign(new Error('Récompense invalide. Aucun crédit accordé.'), { statusCode: 422 });
    }
    const versionedUserRef = db.ref(`${ROOT}/users/${uid}`);
    const legacyUserRef = db.ref(`users/${uid}`);
    const versionedUser = await versionedUserRef.once('value');
    const userRef = versionedUser.exists() ? versionedUserRef : legacyUserRef;
    const initialUser = (versionedUser.exists() ? versionedUser : await legacyUserRef.once('value')).val();
    if (!initialUser || typeof initialUser !== 'object' || Array.isArray(initialUser) || initialUser.banned === true) {
      await ref.update({ status:'pending', reviewStartedAt:null, reviewStartedBy:null });
      throw Object.assign(new Error('Membre introuvable ou bloqué. Aucun crédit accordé.'), { statusCode: 409 });
    }
    const credit = await userRef.transaction(current => {
      const member = current === null ? initialUser : current;
      if (!member || typeof member !== 'object' || Array.isArray(member) || member.banned === true) return undefined;
      const applied = { ...asObject(member.taskRewardIds) };
      if (applied[id] === true) return member;
      const currentTaskBalance = Math.max(0, Math.floor(Number(member.taskBalance) || 0));
      // Report de la moitié restante (carry) : aucun centime perdu par arrondi.
      const carry = Number(member.taskHalfRemainder) === 1 ? 1 : 0;
      const totalHalves = carry + halvesEarned;
      const nextTaskBalance = currentTaskBalance + Math.floor(totalHalves / 2);
      if (!Number.isSafeInteger(nextTaskBalance)) return undefined;
      applied[id] = true;
      return { ...member, taskBalance: nextTaskBalance, taskHalfRemainder: totalHalves % 2, taskRewardIds: applied };
    });
    if (!credit.committed) {
      await ref.update({ status:'pending', reviewStartedAt:null, reviewStartedBy:null });
      throw Object.assign(new Error('Membre introuvable ou bloqué. Aucun crédit accordé.'), { statusCode: 409 });
    }
    await ref.update({ status:'approved', reviewedAt:now, reviewedBy:actorUid, creditedAmount:reward, creditedHalfFcfa:halvesEarned, ...(verifiedViews !== null ? { verifiedViews } : {}), reviewStartedAt:null, reviewStartedBy:null });
  }
  try {
    await notifyTaskDecision(db, uid, submission.taskId || '', decision, Math.floor(Number(submission.reward) || 0), now);
  } catch (err) {
    console.error('task-review notification failed', err?.message || err);
  }
  const logId = `${now}_${id}`;
  await db.ref(`${ROOT}/adminLogs/${logId}`).set({ actorUid, action:decision === 'approve' ? 'task.approve' : 'task.reject', targetUid:uid, taskId:submission.taskId || '', submissionId:id, ...(decision === 'reject' ? { reason } : {}), amount:decision === 'approve' ? Math.floor(Number(submission.reward) || 0) : 0, ...(reviewMeta.source ? { reviewSource: String(reviewMeta.source).slice(0, 40), reviewConfidence: Number(reviewMeta.confidence) || 0 } : {}), createdAt:now });
  return { status: decision === 'approve' ? 'approved' : 'rejected', message: decision === 'approve' ? 'Preuve approuvée. La récompense a été créditée une seule fois dans le solde tâches, désormais inclus dans le solde retirable.' : 'Preuve refusée. Le motif est enregistré.' };
}


// Catalogue de la page d'accueil : projets publiés par le Fondateur (lecture publique via /fn/public-projects).
async function saveProject(db, actorUid, body) {
  const title = cleanText(body.title, 120), description = cleanText(body.description, 600);
  const url = cleanHttpsOptional(body.url, 'Le lien du projet');
  const status = body.status === 'draft' ? 'draft' : 'published';
  if (title.length < 3) throw Object.assign(new Error('Le nom du projet doit contenir au moins 3 caractères.'), { statusCode: 422 });
  if (description.length < 3) throw Object.assign(new Error('La description du projet doit contenir au moins 3 caractères.'), { statusCode: 422 });
  const existing = cleanText(body.id, 80);
  const id = /^[A-Za-z0-9_-]{1,80}$/.test(existing) ? existing : db.ref(`${ROOT}/publicConfig/projects`).push().key;
  const now = Date.now();
  await db.ref(`${ROOT}/publicConfig/projects/${id}`).update({ id, title, description, url: url || '', status, updatedAt: now, updatedBy: actorUid });
  await db.ref(`${ROOT}/publicConfig/projects/${id}/createdAt`).transaction(current => current || now);
  return { id, status, message: status === 'published' ? 'Projet publié sur la page d’accueil.' : 'Projet enregistré en brouillon.' };
}
async function deleteProject(db, body) {
  const id = cleanText(body.id, 80);
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw Object.assign(new Error('Projet invalide.'), { statusCode: 400 });
  await db.ref(`${ROOT}/publicConfig/projects/${id}`).remove();
  return { id, message: 'Projet supprimé du catalogue.' };
}

// Demandes de campagne Annonceur (hors paiement) : le Fondateur valide ou refuse.
// Une approbation ne publie RIEN : la publication exige un paiement KomiPay confirmé côté serveur.
async function reviewBusinessCampaign(db, actorUid, body) {
  const uid = cleanText(body.uid, 128), requestId = cleanText(body.requestId, 180), decision = String(body.decision || '');
  if (!uid || !requestId || !['approve', 'reject'].includes(decision)) throw Object.assign(new Error('Demande de validation invalide.'), { statusCode: 400 });
  const ref = db.ref(`${ROOT}/businessCampaignRequests/${uid}/${requestId}`);
  const snap = await ref.once('value');
  const current = snap.val();
  if (!current) throw Object.assign(new Error('Demande Annonceur introuvable.'), { statusCode: 404 });
  if (current.uid && current.uid !== uid) throw Object.assign(new Error('Demande incohérente.'), { statusCode: 409 });
  if (current.status !== 'pending') return { status: current.status, message: 'Cette demande a déjà été traitée.' };
  const now = Date.now();
  if (decision === 'reject') {
    const reason = cleanText(body.reason, 500);
    if (!reason) throw Object.assign(new Error('Motif du refus obligatoire.'), { statusCode: 422 });
    await ref.update({ status: 'rejected', reviewedAt: now, reviewedBy: actorUid, rejectionReason: reason });
    if (current.campaignId) await db.ref(`${ROOT}/businessCampaignRequestLocks/${uid}/${cleanText(current.campaignId, 180)}`).update({ status: 'rejected' }).catch(() => {});
    return { status: 'rejected', message: 'Demande refusée. Le motif est enregistré.' };
  }
  await ref.update({ status: 'approved', reviewedAt: now, reviewedBy: actorUid });
  if (current.campaignId) await db.ref(`${ROOT}/businessCampaignRequestLocks/${uid}/${cleanText(current.campaignId, 180)}`).update({ status: 'approved' }).catch(() => {});
  return { status: 'approved', message: 'Demande validée. Elle ne sera publiée qu’après paiement confirmé.' };
}

// Validation des preuves Diffuseur : vues vérifiées, budget de campagne contrôlé, crédit exact une seule fois.
async function reviewDiffuseur(db, actorUid, body) {
  const uid = cleanText(body.uid, 128), id = cleanText(body.id, 180), decision = String(body.decision || '');
  if (!uid || !id || !['approve', 'reject'].includes(decision)) throw Object.assign(new Error('Demande de validation invalide.'), { statusCode: 400 });
  const now = Date.now();
  const ref = db.ref(`${ROOT}/diffuseurSubmissions/${uid}/${id}`);
  const initial = (await ref.once('value')).val();
  if (!initial) throw Object.assign(new Error('Preuve Diffuseur introuvable.'), { statusCode: 404 });
  if (['approved', 'rejected'].includes(String(initial.status || ''))) return { status: initial.status, message: 'Cette preuve a déjà été traitée. Aucun nouveau crédit.' };
  const key = String(initial.proofKey || '').replace(/[.#$\[\]\/]/g, '_');
  if (decision === 'reject') {
    const reason = cleanText(body.reason, 500);
    if (!reason) throw Object.assign(new Error('Motif du refus obligatoire.'), { statusCode: 422 });
    await ref.update({ status: 'rejected', reviewedAt: now, reviewedBy: actorUid, rejectionReason: reason });
    if (key) await db.ref(`${ROOT}/proofIndex/${key}`).update({ status: 'rejected' }).catch(() => {});
    return { status: 'rejected', message: 'Preuve refusée. Le motif est enregistré.' };
  }
  const verified = Number(body.verifiedViews);
  const declared = Number(initial.declaredViews);
  const viewsCap = declared > 0 ? declared : 1000000; // 0 = vues non déclarées : le Fondateur les lit dans la vidéo
  if (!Number.isSafeInteger(verified) || verified < 0 || verified > viewsCap) throw Object.assign(new Error(`Indique les vues vérifiées (entier entre 0 et ${viewsCap}).`), { statusCode: 422 });
  const rate = Number(initial.rateHalfFcfa);
  if (!Number.isSafeInteger(rate) || rate <= 0) throw Object.assign(new Error('Tarif de la preuve invalide.'), { statusCode: 422 });
  const halves = verified * rate;
  const campaignId = cleanText(initial.campaignId, 180);
  const campaignSnaps = await Promise.all([
    db.ref(`${ROOT}/publicConfig/campaigns/${campaignId}`).once('value'),
    db.ref(`${ROOT}/publicCampaigns/${campaignId}`).once('value'),
    db.ref(`publicConfig/campaigns/${campaignId}`).once('value'),
    db.ref(`publicCampaigns/${campaignId}`).once('value'),
  ]);
  const camp = campaignSnaps.map(snap => snap.val()).find(value => value && typeof value === 'object') || {};
  const budgetFcfa = Number(camp.budget ?? camp.budgetFcfa ?? camp.budgetRemainingFcfa ?? 0);
  // Budget à 0 = mode manuel : le Fondateur saisit lui-même les vues vérifiées.
  // Le montant crédité reste tracé dans diffuseurBudgets, sans plafond financier automatique.
  const manualBudget = !(budgetFcfa > 0);
  const budgetHalf = Math.round(Math.max(0, budgetFcfa) * 2);
  // 1) Réserve la preuve (évite une double validation simultanée).
  const claim = await ref.transaction(cur => {
    if (!cur || cur.status !== 'pending') return undefined;
    return { ...cur, status: 'processing', reviewStartedAt: now, reviewStartedBy: actorUid };
  });
  if (!claim.committed) throw Object.assign(new Error('Cette preuve est déjà en cours de validation.'), { statusCode: 409 });
  const revert = () => ref.update({ status: 'pending', reviewStartedAt: null, reviewStartedBy: null });
  // 2) Réserve le budget de la campagne (jamais dépassé).
  const spentRef = db.ref(`${ROOT}/diffuseurBudgets/${campaignId}/spentHalfFcfa`);
  const spent = await spentRef.transaction(cur => {
    const c = Number(cur) || 0;
    if (!manualBudget && c + halves > budgetHalf) return undefined;
    return c + halves;
  });
  if (!spent.committed) { await revert(); throw Object.assign(new Error('Budget de la campagne dépassé. Aucun crédit accordé.'), { statusCode: 409 }); }
  // 3) Crédit du solde une seule fois, avec report de la moitié restante.
  const versionedUserRef = db.ref(`${ROOT}/users/${uid}`);
  const legacyUserRef = db.ref(`users/${uid}`);
  const versionedUser = await versionedUserRef.once('value');
  const userRef = versionedUser.exists() ? versionedUserRef : legacyUserRef;
  const initialUser = (versionedUser.exists() ? versionedUser : await legacyUserRef.once('value')).val();
  const rollback = async () => { await spentRef.transaction(cur => Math.max(0, (Number(cur) || 0) - halves)).catch(() => {}); await revert(); };
  if (!initialUser || typeof initialUser !== 'object' || Array.isArray(initialUser) || initialUser.banned === true) {
    await rollback();
    throw Object.assign(new Error('Membre introuvable ou bloqué. Aucun crédit accordé.'), { statusCode: 409 });
  }
  const applyKey = `dif_${id}`;
  const credit = await userRef.transaction(current => {
    const member = current === null ? initialUser : current;
    if (!member || typeof member !== 'object' || Array.isArray(member) || member.banned === true) return undefined;
    const applied = { ...asObject(member.taskRewardIds) };
    if (applied[applyKey] === true) return member;
    const currentBalance = Math.max(0, Math.floor(Number(member.taskBalance) || 0));
    const carry = Number(member.taskHalfRemainder) === 1 ? 1 : 0;
    const total = carry + halves;
    const next = currentBalance + Math.floor(total / 2);
    if (!Number.isSafeInteger(next)) return undefined;
    applied[applyKey] = true;
    return { ...member, taskBalance: next, taskHalfRemainder: total % 2, taskRewardIds: applied };
  });
  if (!credit.committed) {
    await rollback();
    throw Object.assign(new Error('Crédit impossible. Aucun montant accordé.'), { statusCode: 409 });
  }
  await ref.update({ status: 'approved', reviewedAt: now, reviewedBy: actorUid, verifiedViews: verified, creditedHalfFcfa: halves, creditedAmount: Math.floor(halves / 2), reviewStartedAt: null, reviewStartedBy: null });
  const spentHalfAfter = Number(spent.snapshot?.val()) || 0;
  const budgetRemainingFcfa = manualBudget ? null : Math.max(0, budgetFcfa - spentHalfAfter / 2);
  await Promise.all([`${ROOT}/publicConfig/campaigns/${campaignId}`, `${ROOT}/publicCampaigns/${campaignId}`].map(path => db.ref(path).update({ budgetRemainingFcfa, budgetUpdatedAt: now }).catch(() => {})));
  if (key) await db.ref(`${ROOT}/proofIndex/${key}`).update({ status: 'approved' }).catch(() => {});
  await db.ref(`${ROOT}/adminLogs/${now}_${id}`).set({ actorUid, action: 'diffuseur.approve', targetUid: uid, campaignId, submissionId: id, verifiedViews: verified, creditedHalfFcfa: halves, createdAt: now }).catch(() => {});
  try { await notifyTaskDecision(db, uid, campaignId, 'approve', Math.floor(halves / 2), now); } catch (err) { console.error('diffuseur notification failed', err?.message || err); }
  return { status: 'approved', message: `Vues validées et gain crédité une seule fois (${Math.floor(halves / 2)} FCFA, reste ${halves % 2 ? '0,5' : '0'} FCFA reporté).` };
}

async function reviewOpportunity(db, actorUid, body) {
  const opportunityId = cleanText(body.opportunityId, 120);
  const candidateUid = cleanText(body.candidateUid, 128);
  const status = cleanText(body.status, 24);
  const note = cleanText(body.note, 1200);
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(opportunityId) || !validUid(candidateUid)) {
    throw Object.assign(new Error('Identifiants de candidature invalides.'), { statusCode: 400 });
  }
  const allowedStatuses = new Set(['in_review', 'shortlisted', 'accepted', 'rejected']);
  if (!allowedStatuses.has(status)) throw Object.assign(new Error('Statut de candidature invalide.'), { statusCode: 400 });
  // Même résolution que la lecture : msdn/v3 s'il contient la candidature, sinon la racine historique.
  const versionedInbox = await db.ref(`${ROOT}/jobAdminInbox/${opportunityId}/${candidateUid}`).once('value');
  const base = versionedInbox.exists() ? `${ROOT}/` : '';
  const inboxSnap = base ? versionedInbox : await db.ref(`jobAdminInbox/${opportunityId}/${candidateUid}`).once('value');
  const applicationSnap = await db.ref(`${base}jobApplications/${opportunityId}/${candidateUid}`).once('value');
  if (!inboxSnap.exists() || !applicationSnap.exists()) throw Object.assign(new Error('Candidature introuvable.'), { statusCode: 404 });
  const item = asObject(inboxSnap.val());
  if (item.consent !== true) throw Object.assign(new Error('Le consentement du candidat est absent. Accès refusé.'), { statusCode: 403 });
  const current = String(item.status || 'pending');
  const transitions = {
    pending: new Set(['in_review', 'rejected']),
    in_review: new Set(['shortlisted', 'accepted', 'rejected']),
    shortlisted: new Set(['accepted', 'rejected']),
    accepted: new Set(),
    rejected: new Set()
  };
  if (current !== status && !transitions[current]?.has(status)) {
    throw Object.assign(new Error(`Transition impossible : ${current} → ${status}.`), { statusCode: 409 });
  }
  const now = Date.now();
  const patch = {
    [`${base}jobAdminInbox/${opportunityId}/${candidateUid}/status`]: status,
    [`${base}jobAdminInbox/${opportunityId}/${candidateUid}/updatedAt`]: now,
    [`${base}jobAdminInbox/${opportunityId}/${candidateUid}/reviewNote`]: note,
    [`${base}jobAdminInbox/${opportunityId}/${candidateUid}/reviewedBy`]: actorUid,
    [`${base}jobApplications/${opportunityId}/${candidateUid}/status`]: status,
    [`${base}jobApplications/${opportunityId}/${candidateUid}/updatedAt`]: now,
    [`${base}jobApplications/${opportunityId}/${candidateUid}/reviewNote`]: note,
    [`${base}jobApplications/${opportunityId}/${candidateUid}/reviewedBy`]: actorUid,
    [`${base}userJobApplications/${candidateUid}/${opportunityId}/status`]: status,
    [`${base}userJobApplications/${candidateUid}/${opportunityId}/updatedAt`]: now
  };
  await db.ref().update(patch);
  const logId = `${now}_${opportunityId}_${candidateUid}`;
  await db.ref(`${ROOT}/adminLogs/${logId}`).set({ actorUid, action: `opportunity.${status}`, targetUid: candidateUid, opportunityId, status, createdAt: now });
  {
    const labels = { in_review: 'est en cours d’examen', shortlisted: 'a été présélectionnée', accepted: 'a été acceptée', rejected: 'n’a pas été retenue' };
    const { notifyMember } = await import('../_notify.js');
    await notifyMember(db, candidateUid, { title: 'Mise à jour de ta candidature', message: `Ta candidature ${labels[status] || 'a été mise à jour'}.${note ? ' ' + note : ''}`.slice(0, 400), url: '/utilisateur/' });
  }
  return { status, message: 'Statut de candidature mis à jour.' };
}

function cleanHttpsOptional(value, label) {
  const raw = cleanText(value, 500);
  if (!raw) return '';
  try { const u = new URL(raw); if (u.protocol !== 'https:' || u.username || u.password) throw new Error(); return u.href; }
  catch { throw Object.assign(new Error(`${label} doit être une URL HTTPS valide.`), { statusCode:400 }); }
}
async function findCampaignTaskIds(db, campaignId, campaign = {}) {
  const ids = new Set();
  const known = cleanText(campaign.taskId, 128);
  if (known && /^[A-Za-z0-9_-]{1,128}$/.test(known)) ids.add(known);
  for (const path of [`${ROOT}/publicConfig/tasks`, `${ROOT}/publicTasks`]) {
    const snap = await db.ref(path).once('value');
    const rows = asObject(snap.val());
    for (const [id, task] of Object.entries(rows)) {
      if (String(task?.sourceCampaignId || '') === campaignId && /^[A-Za-z0-9_-]{1,128}$/.test(id)) ids.add(id);
    }
  }
  return [...ids];
}
function isValidCampaignDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
async function saveFounderCampaign(db, actorUid, body) {
  const title = cleanText(body.title,120), description = cleanText(body.description,1800);
  const channel = cleanText(body.channel,30) || 'all';
  const audience = cleanText(body.audience,20) || 'all';
  const status = ['published','draft'].includes(body.status) ? body.status : 'published';
  const reward = Number(body.reward ?? 0);
  if (!Number.isSafeInteger(reward) || reward < 0 || reward > 1000000) throw Object.assign(new Error('La récompense doit être un nombre entier entre 0 et 1 000 000 FCFA.'), { statusCode:400 });
  const budget = Number(body.budget ?? 0);
  if (!Number.isSafeInteger(budget) || budget < 0 || budget > 100000000) throw Object.assign(new Error('Le budget doit être un nombre entier entre 0 et 100 000 000 FCFA.'), { statusCode:400 });
  const startDate = cleanText(body.startDate,10), endDate = cleanText(body.endDate,10);
  if (title.length < 3 || description.length < 3) throw Object.assign(new Error('Le nom et la description de la campagne sont obligatoires.'), { statusCode:400 });
  if (!['all','whatsapp','telegram','tiktok','facebook','website'].includes(channel)) throw Object.assign(new Error('Canal de campagne invalide.'), { statusCode:400 });
  if (!['all','starter','vip'].includes(audience)) throw Object.assign(new Error('Audience invalide.'), { statusCode:400 });
  if (startDate && !isValidCampaignDate(startDate)) throw Object.assign(new Error('Date de début invalide.'), { statusCode:400 });
  if (endDate && !isValidCampaignDate(endDate)) throw Object.assign(new Error('Date de fin invalide.'), { statusCode:400 });
  if (startDate && endDate && endDate < startDate) throw Object.assign(new Error('La date de fin doit être après la date de début.'), { statusCode:400 });
  const targetUrl = cleanHttpsOptional(body.targetUrl,'Le lien de destination');
  const cycle = ['once','daily'].includes(String(body.cycle||'')) ? String(body.cycle) : 'once';
  const imageUrl = cleanHttpsOptional(body.imageUrl,'L’image');
  const campaignRef = db.ref('publicConfig/campaigns').push();
  const taskRef = db.ref(`${ROOT}/publicConfig/tasks`).push();
  const now = Date.now(), startsAt = startDate ? Date.parse(`${startDate}T00:00:00+01:00`) : 0;
  const endsAt = endDate ? Date.parse(`${endDate}T23:59:59.999+01:00`) : 0;
  const campaignId = campaignRef.key, taskId = taskRef.key, active = status === 'published';
  const actionLabel = channel === 'all' ? 'les canaux indiqués dans les consignes' : channel;
  const instructions = [
    description,
    `Canal demandé : ${actionLabel}.`,
    `Public ciblé : ${audience === 'all' ? 'tous les membres' : audience.toUpperCase()}.`,
    targetUrl ? `Lien à ouvrir et à promouvoir : ${targetUrl}.` : '',
    startDate ? `Début de la campagne : ${startDate}.` : '',
    endDate ? `Date limite : ${endDate}.` : '',
    'Réalise les actions décrites, respecte le canal et le public ciblés, puis envoie une preuve claire (capture d’écran ou lien public) dans cette tâche.'
  ].filter(Boolean).join(String.fromCharCode(10,10));
  const record = { id:campaignId, taskId, cycle, title, description, channel, budget, budgetMode:budget > 0 ? 'capped' : 'manual', budgetRemainingFcfa:budget > 0 ? budget : null, category:'Visibilité', audience, targetAudience:audience, startDate, endDate, startsAt, endsAt, targetUrl, imageUrl, mediaUrl:imageUrl, status, active, createdAt:now, updatedAt:now, createdBy:actorUid, source:'founder-center' };
  const task = {
    id:taskId, sourceCampaignId:campaignId, diffuseurOnly:true, legacyCampaignPointer:true, title:`Diffuseur : ${title}`,
    description, instructions, targetUrl, channel, category:'Marketing', audience,
    mediaUrl:imageUrl, image:imageUrl, goal:0, completedActions:0, reward,
    status, active, startsAt, endsAt, createdAt:now, publishedAt:active?now:0,
    createdBy:actorUid, source:'founder-campaign', proofRequired:'yes',
    repeatEveryHours:24, recurrenceAnchorAt:startsAt || now,
    campaignOptions:{ channel, category:'Marketing', audience, targetAudience:audience==='all'?'Tous les membres':audience.toUpperCase(), targetUrl, imageUrl, startDate, endDate, description, reward }
  };
  const updates = {};
  for (const path of ['publicConfig/campaigns','publicCampaigns',`${ROOT}/publicConfig/campaigns`,`${ROOT}/publicCampaigns`]) updates[`${path}/${campaignId}`] = record;
  for (const path of [`${ROOT}/publicConfig/tasks`,`${ROOT}/publicTasks`]) updates[`${path}/${taskId}`] = task;
  await db.ref().update(updates);
  return { id:campaignId, taskId, campaign:record, task };
}
async function archiveFounderCampaign(db, actorUid, body) {
  const id = cleanText(body.id,128);
  if (!id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw Object.assign(new Error('Identifiant de campagne invalide.'), { statusCode:400 });
  const updates = {}, now = Date.now(); let found = false, campaign = {};
  for (const path of ['publicConfig/campaigns','publicCampaigns',`${ROOT}/publicConfig/campaigns`,`${ROOT}/publicCampaigns`]) {
    const ref = db.ref(`${path}/${id}`), snap = await ref.once('value');
    if (snap.exists()) {
      found = true; campaign = snap.val() || {};
      updates[path + '/' + id + '/status'] = 'archived';
      updates[path + '/' + id + '/active'] = false;
      updates[path + '/' + id + '/updatedAt'] = now;
      updates[path + '/' + id + '/archivedBy'] = actorUid;
    }
  }
  if (!found) throw Object.assign(new Error('Campagne introuvable. Actualise la page.'), { statusCode:404 });
  for (const taskId of await findCampaignTaskIds(db,id,campaign)) for (const path of [`${ROOT}/publicConfig/tasks`,`${ROOT}/publicTasks`]) {
    const taskSnap = await db.ref(`${path}/${taskId}`).once('value');
    if (!taskSnap.exists()) continue;
    updates[path + '/' + taskId + '/status'] = 'archived';
    updates[path + '/' + taskId + '/active'] = false;
    updates[path + '/' + taskId + '/updatedAt'] = now;
    updates[path + '/' + taskId + '/archivedBy'] = actorUid;
  }
  await db.ref().update(updates);
  return { id, archived:true };
}
async function deleteFounderCampaign(db, actorUid, body) {
  const id = cleanText(body.id,128);
  if (!id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw Object.assign(new Error('Identifiant de campagne invalide.'), { statusCode:400 });
  const updates = {}; let found = false, campaign = {};
  for (const path of ['publicConfig/campaigns','publicCampaigns',`${ROOT}/publicConfig/campaigns`,`${ROOT}/publicCampaigns`]) {
    const snap = await db.ref(`${path}/${id}`).once('value');
    if (snap.exists()) { found = true; campaign = snap.val() || {}; updates[`${path}/${id}`] = null; }
  }
  if (!found) throw Object.assign(new Error('Campagne introuvable. Actualise la page.'), { statusCode:404 });
  const taskIds = await findCampaignTaskIds(db,id,campaign);
  for (const taskId of taskIds) for (const path of [`${ROOT}/publicConfig/tasks`,`${ROOT}/publicTasks`]) updates[`${path}/${taskId}`] = null;
  await db.ref().update(updates);
  return { id, deleted:true, removedTasks:taskIds.length };
}

async function getRealtimeProfilesPage(db, source = 'v3', cursor = '') {
  const selected = source === 'legacy' ? 'legacy' : 'v3';
  const path = selected === 'legacy' ? 'users' : `${ROOT}/users`;
  let query = db.ref(path).orderByKey();
  if (cursor) query = query.startAfter(cursor);
  const snapshot = await query.limitToFirst(101).once('value');
  const entries = [];
  snapshot.forEach(child => { entries.push([String(child.key || ''), child.val()]); });
  const hasMore = entries.length > 100;
  const page = hasMore ? entries.slice(0,100) : entries;
  const records = page.map(([uid, value]) => {
    const row = asObject(value);
    const name = cleanText(row.displayName || row.publicName || row.fullName || row.name || [row.firstName,row.lastName].filter(Boolean).join(' ') || row.username, 100) || 'Membre sans nom';
    return {
      uid, name,
      email: cleanText(row.email || row.emailAddress, 180),
      phone: cleanText(row.phone || row.phoneNumber || row.mobile, 40),
      country: cleanText(row.country, 80),
      city: cleanText(row.city, 80),
      planId: cleanText(row.planId || row.plan, 60),
      planStatus: cleanText(row.planStatus || row.subscriptionStatus, 60),
      status: cleanText(row.status || (row.banned === true ? 'suspended' : 'active'), 40),
      createdAt: row.createdAt || row.registeredAt || null,
      updatedAt: row.updatedAt || null,
      source: selected === 'legacy' ? '/users' : `${ROOT}/users`,
      hasEmail: !!(row.email || row.emailAddress),
      banned: row.banned === true,
    };
  });
  return {
    source: selected,
    sourcePath: path,
    records,
    nextCursor: hasMore && page.length ? page[page.length - 1][0] : null,
    pageSize: records.length,
    hasMore,
    note: selected === 'legacy'
      ? 'Profils issus de la racine historique /users. Certains peuvent aussi exister dans msdn/v3/users.'
      : 'Profils issus du schéma courant msdn/v3/users. Utilise l’onglet historique pour inspecter aussi /users.'
  };
}

async function verifyRealtimeDeleteCodes(db, user, body) {
  const actorUid = String(user.uid || '');
  const age = Math.floor(Date.now()/1000) - Number(user.auth_time || 0);
  if (age < 0 || age > 300) throw Object.assign(new Error('Reconnecte-toi au Centre Fondateur avant de supprimer un compte (session de moins de 5 minutes requise).'), { statusCode:401 });
  const secret = String(process.env.FOUNDER_TOTP_SECRET || '').trim();
  const hash = String(process.env.FOUNDER_DELETE_CODE_HASH || '').trim().toLowerCase();
  if (!secret || !/^[a-f0-9]{64}$/.test(hash)) throw Object.assign(new Error('Suppression désactivée : FOUNDER_TOTP_SECRET et FOUNDER_DELETE_CODE_HASH doivent être configurés dans le Worker Fondateur.'), { statusCode:503 });
  const attemptRef = db.ref(`${ROOT}/security/realtimeDeleteAttempts/${actorUid}`);
  const now = Date.now();
  const attemptTx = await attemptRef.transaction(current => {
    const state = asObject(current);
    const start = Number(state.windowStart || 0);
    const expired = !start || now < start || now - start >= 15*60*1000;
    const windowStart = expired ? now : start;
    const count = expired ? 0 : Number(state.count || 0);
    if (count >= 5) return;
    return { windowStart, count: count + 1, updatedAt: now };
  });
  if (!attemptTx.committed) throw Object.assign(new Error('Trop de tentatives de suppression. Réessaie dans 15 minutes.'), { statusCode:429 });
  const supplied = String(body.founderCode || '');
  const suppliedHash = createHash('sha256').update(supplied).digest();
  const expectedHash = Buffer.from(hash, 'hex');
  if (supplied.length < 16 || expectedHash.length !== suppliedHash.length || !timingSafeEqual(suppliedHash, expectedHash)) {
    throw Object.assign(new Error('Code fondateur incorrect.'), { statusCode:401 });
  }
  const step = matchTotp(secret, String(body.authenticatorCode || ''), now);
  if (step === null) throw Object.assign(new Error('Code Google Authenticator incorrect ou expiré.'), { statusCode:401 });
  const lastStep = await db.ref(`${ROOT}/security/realtimeDeleteLastStep/${actorUid}`).transaction(last => Number(last) >= step ? undefined : step);
  if (!lastStep.committed) throw Object.assign(new Error('Ce code Authenticator a déjà été utilisé. Attends le prochain.'), { statusCode:401 });
}

async function assertRealtimeAccountCanBeDeleted(db, uid) {
  const [legacy, versioned] = await Promise.all([
    db.ref(`users/${uid}`).once('value'),
    db.ref(`${ROOT}/users/${uid}`).once('value')
  ]);
  const profile = { ...asObject(legacy.val()), ...asObject(versioned.val()) };
  const balanceFields = ['balance','balanceFcfa','walletBalance','availableBalance','taskBalance','commissionBalance','withdrawalReserved','lockedBalance','affiliateBalance','referralBalance','earningsBalance'];
  if (balanceFields.some(key => Math.abs(Number(profile[key]) || 0) > 0.0001)) {
    throw Object.assign(new Error('Suppression bloquée : le compte possède encore un solde ou des gains. Règle-les avant la suppression.'), { statusCode:409 });
  }
  const readMany = async paths => (await Promise.all(paths.map(path => db.ref(path).once('value')))).flatMap(snap => Object.values(asObject(snap.val())));
  const [withdrawals, missions, disputes, sellerOrders, buyerOrders] = await Promise.all([
    readMany([`${ROOT}/withdrawalRequests/${uid}`,`withdrawalRequests/${uid}`,`${ROOT}/withdrawals/${uid}`,`withdrawals/${uid}`]),
    readMany([`${ROOT}/delivery/missions`,`delivery/missions`,`${ROOT}/missions`,`missions`]),
    readMany([`${ROOT}/delivery/disputes`,`delivery/disputes`,`${ROOT}/disputes`,`disputes`]),
    readMany([`${ROOT}/shop/sellerOrders/${uid}`,`shop/sellerOrders/${uid}`,`${ROOT}/sellerOrders/${uid}`,`sellerOrders/${uid}`]),
    readMany([`${ROOT}/shop/buyerOrders/${uid}`,`shop/buyerOrders/${uid}`,`${ROOT}/buyerOrders/${uid}`,`buyerOrders/${uid}`]),
  ]);
  const pending = new Set(['submitted','pending','pending_review','under_review','approved','processing','queued']);
  const activeMissions = new Set(['offered','accepted','picked_up','in_transit','transfer_pending']);
  const openOrders = row => !!row && !['delivered','completed','cancelled','canceled','refunded','rejected','expired','closed'].includes(String(row.status || '').toLowerCase());
  if (withdrawals.some(row => pending.has(String(row?.status || '').toLowerCase())) ||
      missions.some(row => row && [row.buyerUid,row.sellerUid,row.courierUid].includes(uid) && activeMissions.has(String(row.status || ''))) ||
      disputes.some(row => row && [row.buyerUid,row.sellerUid,row.courierUid].includes(uid) && ['new','in_review','awaiting_evidence'].includes(String(row.status || '')) ) ||
      [...sellerOrders,...buyerOrders].some(openOrders)) {
    throw Object.assign(new Error('Suppression bloquée : il reste un retrait, une commande, une mission ou une réclamation en cours.'), { statusCode:409 });
  }
}

export default async function handler(request) {
  const guard = methodGuard(request, ['GET','POST']);
  if (guard) return guard;
  try {
    const url = new URL(request.url);
    if (request.method === 'GET') {
      const section = cleanText(url.searchParams.get('section'), 40);
      if (section === 'realtime-members') {
        const { user, owner } = await requireAccess(request, SECTIONS['realtime-members']);
        if (!owner || user.uid !== FOUNDER_UID_CONST) return json({ error:'Cette rubrique est réservée au Fondateur principal.' }, 403, request);
        const data = await getRealtimeProfilesPage(getDb(), url.searchParams.get('source') || 'v3', url.searchParams.get('cursor') || '');
        await appendAudit({ uid:user.uid, action:'msdn.realtime_members.read', targetType:'firebase_realtime', targetId:data.sourcePath, details:{ records:data.records.length } });
        return json({ ok:true, section, data, sampledAt:Date.now() }, 200, request);
      }
      const permission = Object.hasOwn(SECTIONS, section) ? SECTIONS[section] : null;
      if (!permission) return json({ error:'Rubrique inconnue.' }, 400, request);
      const resolved = section === 'content' ? await requireAccess(request) : await requireAccess(request, permission);
      const { user, access } = resolved;
      let data = await getSection(getDb(), section);
      if (section === 'content') {
        // Le catalogue central respecte les droits séparés : un rôle qui ne lit
        // que les e-books ne reçoit pas les formations/tutoriels privés.
        const grants = {
          training: ['msdn.content.read','msdn.content.manage','msdn.trainings.read','msdn.trainings.manage'],
          video: ['msdn.content.read','msdn.content.manage','msdn.videos.read','msdn.videos.manage'],
          ebook: ['msdn.content.read','msdn.content.manage','msdn.ebooks.read','msdn.ebooks.manage'],
          announcements: ['msdn.notifications.read']
        };
        const can = keys => keys.some(key => hasPermission(access, key));
        const cataloguePermissions = {
          'publicConfig/trainings':'training', 'publicFormations':'training',
          'publicConfig/videos':'video', 'publicVideos':'video',
          'publicConfig/ebooks':'ebook', 'publicEbooks':'ebook',
          'publicAnnouncements':'announcements', 'publicConfig/announcements':'announcements'
        };
        const catalogues = { ...(data.catalogues || {}) };
        for (const [path, type] of Object.entries(cataloguePermissions)) if (!can(grants[type])) catalogues[path] = [];
        data = { ...data, catalogues, chariow: can(grants.ebook) || can(['msdn.settings.read','msdn.settings.manage']) ? data.chariow : { storeUrl:'', portalUrl:'' } };
        const allowed = Object.values(grants).some(can);
        if (!allowed) return json({ error:'Tu ne disposes d’aucune autorisation de lecture du catalogue.' }, 403, request);
      }
      await appendAudit({ uid:user.uid, action:`msdn.${section}.read`, targetType:'msdn_service', targetId:section });
      return json({ ok:true, section, data, sampledAt:Date.now() }, 200, request);
    }
    const body = await readBody(request);
    if (body.action === 'announcement-delete') {
      const { user, access } = await requireAccess(request);
      if (access?.role !== 'owner') return json({ error:'Seul le fondateur principal peut supprimer une annonce membre.' }, 403, request);
      const id = cleanText(body.id, 128);
      if (!id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return json({ error:'Identifiant d’annonce invalide.' }, 422, request);
      const db = getDb();
      const paths = ['publicConfig/announcements','publicAnnouncements','memberAnnouncements'];
      let removed = 0;
      for (const path of paths) {
        for (const target of [path, `${ROOT}/${path}`]) {
          const ref = db.ref(`${target}/${id}`);
          const snap = await ref.get();
          if (snap.exists()) { await ref.remove(); removed++; }
        }
      }
      if (!removed) return json({ error:'Cette annonce n’existe plus. Actualise la liste.' }, 404, request);
      await appendAudit({ uid:user.uid, action:'msdn.announcement.delete', targetType:'member_announcement', targetId:id, details:{ locations:removed } });
      return json({ ok:true, removed:true, message:'Annonce supprimée.' }, 200, request);
    }
    const requiredPermission = ['partner-application-review','partner-level-set','partner-commission-add','partner-card-toggle','account-deletion-review','account-delete-direct','realtime-member-delete','partner-opportunity-save','partner-opportunity-delete','vcf-shared-save','safety-report-review'].includes(body.action) ? 'msdn.community.read' : ['campaign-save','campaign-archive','campaign-delete','business-campaign-review','project-save','project-delete'].includes(body.action) ? 'msdn.marketing.manage' : body.action === 'opportunity-review' ? 'msdn.opportunities.review' : body.action === 'work-settings-save' ? 'finance.create_entry' : body.action === 'affiliate-bonus-save' ? 'finance.create_entry' : body.action === 'payment-method-set' ? 'finance.create_entry' : body.action === 'member-plan-set' ? 'msdn.passes.manage' : ['support-update','social-link-save','social-link-remove','landing-save'].includes(body.action) ? 'msdn.support.manage' : body.action === 'diffuseur-review' ? 'msdn.tasks.review' : body.action === 'withdrawal-review' ? 'msdn.withdrawals.manage' : body.action === 'pass-save' ? 'msdn.passes.manage' : ['live-moderate','live-visibility-set'].includes(body.action) ? 'msdn.live.manage' : body.action === 'settings-save' ? 'msdn.settings.manage' : String(body.action || '').startsWith('marketplace-item-') ? 'msdn.marketplace.manage' : 'msdn.tasks.review';
    const { user, owner } = await requireAccess(request, requiredPermission);

    if (body.action === 'account-delete-direct') {
      if (!owner) return json({ ok:false, message:'Seul le Fondateur principal peut supprimer définitivement un compte.' }, 403, request);
      const uid = cleanText(body.uid, 128);
      const authAge = Math.floor(Date.now() / 1000) - Number(user.auth_time || 0);
      if (!validUid(uid) || uid === FOUNDER_UID_CONST || body.confirm !== 'SUPPRIMER') return json({ ok:false, message:'Confirmation ou UID invalide.' }, 422, request);
      if (authAge < 0 || authAge > 300) return json({ ok:false, code:'RECENT_LOGIN_REQUIRED', message:'Reconnecte-toi ou confirme ton mot de passe, puis relance la suppression.' }, 401, request);
      const removed = await purgeMemberAccount(uid);
      await appendAudit({ uid:user.uid, action:'msdn.account.delete', targetType:'account', targetId:uid, details:{ removedPaths:removed } });
      return json({ ok:true, message:'Compte Authentication et toutes les données Realtime liées ont été supprimés.', removedPaths:removed }, 200, request);
    }

    if (body.action === 'realtime-member-delete') {
      if (!owner || user.uid !== FOUNDER_UID_CONST) return json({ ok:false, message:'Seul le Fondateur principal peut supprimer un compte Realtime.' }, 403, request);
      const uid = cleanText(body.uid, 128);
      if (!validUid(uid) || uid === FOUNDER_UID_CONST || body.confirm !== 'SUPPRIMER' || body.confirmUid !== uid) {
        return json({ ok:false, message:'UID ou double confirmation incorrecte.' }, 422, request);
      }
      await verifyRealtimeDeleteCodes(getDb(), user, body);
      await assertRealtimeAccountCanBeDeleted(getDb(), uid);
      const db = getDb();
      const source = body.source === 'legacy' ? 'users' : `${ROOT}/users`;
      const profile = await db.ref(`${source}/${uid}`).once('value');
      if (!profile.exists()) return json({ ok:false, message:'Ce profil n’existe plus dans cette branche Realtime Database.' }, 404, request);
      const targetHash = createHash('sha256').update(uid).digest('hex').slice(0,12);
      await appendAudit({ uid:user.uid, action:'msdn.realtime_member.delete.started', targetType:'realtime_profile', targetId:`deleted-${targetHash}`, details:{ source } });
      const removedPaths = await purgeMemberAccount(uid);
      let auditCompleted = true;
      try {
        await appendAudit({ uid:user.uid, action:'msdn.realtime_member.delete.completed', targetType:'realtime_profile', targetId:`deleted-${targetHash}`, details:{ removedPaths, source } });
      } catch (auditError) {
        auditCompleted = false;
        console.error('Realtime account deletion audit close failed', String(auditError?.code || auditError?.name || 'error').slice(0,80));
      }
      return json({ ok:true, auditCompleted, removedPaths, message:auditCompleted ? 'Profil Realtime et données liées supprimés. Le compte Firebase Authentication associé a également été supprimé s’il existait.' : 'Profil et compte supprimés. Le journal de clôture doit être vérifié par le Fondateur.' }, 200, request);
    }

    if (body.action === 'safety-report-review') {
      if (!owner) return json({ ok:false, message:'Seul le Fondateur principal peut clôturer un signalement.' }, 403, request);
      const targetKey = cleanText(body.targetKey, 180).replace(/[^A-Za-z0-9_-]/g,'_');
      const reporterUid = cleanText(body.reporterUid, 128);
      const note = cleanText(body.note, 500);
      if (!targetKey || !validUid(reporterUid)) return json({ ok:false, message:'Signalement invalide.' }, 422, request);
      const reportRef = getDb().ref(`${ROOT}/safetyReports/${targetKey}/${reporterUid}`);
      const snap = await reportRef.once('value');
      if (!snap.exists()) return json({ ok:false, message:'Signalement introuvable.' }, 404, request);
      if (asObject(snap.val()).status === 'reviewed') return json({ ok:true, message:'Ce signalement est déjà clôturé.' }, 200, request);
      const now = Date.now();
      await reportRef.update({ status:'reviewed', reviewedAt:now, reviewedBy:user.uid, reviewNote:note });
      await appendAudit({ uid:user.uid, action:'msdn.safety_report.review', targetType:'safety_report', targetId:targetKey, details:{ reporterUid, note } });
      return json({ ok:true, message:'Signalement examiné et clôturé. Aucune suspension automatique n’a été appliquée.' }, 200, request);
    }
    if (body.action === 'partner-application-review') {
      if (!owner) return json({ ok:false, message:'Seul le Fondateur principal peut valider un partenaire.' }, 403, request);
      const uid = cleanText(body.uid, 128);
      const decision = cleanText(body.decision, 20).toLowerCase();
      const reviewNote = cleanText(body.reviewNote, 500);
      if (!validUid(uid) || !['approve','reject'].includes(decision)) return json({ ok:false, message:'Candidature ou décision invalide.' }, 422, request);
      const db = getDb(), appRef = db.ref(`${ROOT}/partnerApplications/${uid}`), userRef = db.ref(`${ROOT}/users/${uid}`);
      const [appSnap,userSnap] = await Promise.all([appRef.once('value'),userRef.once('value')]);
      const application = asObject(appSnap.val()), member = asObject(userSnap.val());
      if (!appSnap.exists() || application.status !== 'pending' || !userSnap.exists()) return json({ ok:false, message:'Cette candidature n’est plus en attente ou le compte est introuvable.' }, 409, request);
      if (decision === 'approve') {
        if (member.banned === true || String(member.planId||'').toLowerCase() !== 'vip' || String(member.planStatus||'').toLowerCase() !== 'active') return json({ ok:false, message:'Le membre doit avoir un VIP actif et un compte non suspendu au moment de la validation.' }, 409, request);
        if (member.partnerTrialUsed === true) return json({ ok:false, message:'La période Partenaire offerte a déjà été utilisée. Le membre doit réactiver son espace avec le renouvellement de 4 000 FCFA.' }, 409, request);
        const now = Date.now(), expiresAt = now + 30*24*60*60*1000;
        await db.ref().update({
          [`${ROOT}/users/${uid}/partnerStatus`]: 'approved',
          [`${ROOT}/users/${uid}/partnerApproved`]: true,
          [`${ROOT}/users/${uid}/partnerTrialUsed`]: true,
          [`${ROOT}/users/${uid}/partnerVerifiedBadge`]: true,
          [`${ROOT}/users/${uid}/partnerActivatedAt`]: now,
          [`${ROOT}/users/${uid}/partnerExpiresAt`]: expiresAt,
          [`${ROOT}/users/${uid}/partnerPlan`]: { status:'active', activatedAt:now, expiresAt, amount:0, currency:'XOF', verifiedBy:'Founder', updatedAt:now },
          [`${ROOT}/partnerApplications/${uid}/status`]: 'approved',
          [`${ROOT}/partnerApplications/${uid}/reviewedAt`]: now,
          [`${ROOT}/partnerApplications/${uid}/reviewedBy`]: user.uid,
          [`${ROOT}/partnerApplications/${uid}/reviewNote`]: reviewNote,
          [`${ROOT}/notifications/${uid}/partner-approved-${now}`]: { id:`partner-approved-${now}`, title:'Candidature Partenaire approuvée', message:'Félicitations ! Ton espace Partenaire et ton badge vérifié sont activés pour 30 jours. Ton abonnement VIP reste indépendant.', type:'partner_application', createdAt:now, read:false }
        });
      } else {
        const now = Date.now();
        await db.ref().update({
          [`${ROOT}/partnerApplications/${uid}/status`]: 'rejected',
          [`${ROOT}/partnerApplications/${uid}/reviewedAt`]: now,
          [`${ROOT}/partnerApplications/${uid}/reviewedBy`]: user.uid,
          [`${ROOT}/partnerApplications/${uid}/reviewNote`]: reviewNote,
          [`${ROOT}/notifications/${uid}/partner-rejected-${now}`]: { id:`partner-rejected-${now}`, title:'Candidature Partenaire à corriger', message:reviewNote || 'Ta candidature n’a pas été approuvée. Tu peux corriger ton dossier et le soumettre à nouveau.', type:'partner_application', createdAt:now, read:false }
        });
      }
      const partnerTitle = decision === 'approve' ? 'Candidature Partenaire approuvée' : 'Candidature Partenaire à corriger';
      const partnerMessage = decision === 'approve'
        ? 'Félicitations ! Ton espace Partenaire et ton badge vérifié sont activés pour 30 jours. Ton abonnement VIP reste indépendant.'
        : (reviewNote || 'Ta candidature n’a pas été approuvée. Tu peux corriger ton dossier et le soumettre à nouveau.');
      await Promise.all([
        pushToUid(db, uid, { title: partnerTitle, body: partnerMessage.slice(0, 160), url: '/utilisateur/' }).catch(() => {}),
        enqueueNotificationEmail(db, uid, { title: partnerTitle, message: partnerMessage, url: '/utilisateur/', app: 'MSDN Membres', eventId: `partner-application-${decision}:${uid}:${Date.now()}` }).catch(() => {}),
      ]);
      await appendAudit({ uid:user.uid, action:`msdn.partner_application.${decision}`, targetType:'partner_application', targetId:uid, details:{ note:reviewNote } });
      return json({ ok:true, message:decision==='approve'?'Partenaire approuvé. L’accès est activé pour 30 jours.':'Candidature refusée. Le membre conserve son abonnement VIP.' }, 200, request);
    }
    if (body.action === 'partner-opportunity-save' || body.action === 'partner-opportunity-delete') {
      if (!owner) return json({ ok:false, message:'Seul le Fondateur principal peut gérer les opportunités Partenaire.' }, 403, request);
      const oppRef = (id) => getDb().ref(`${ROOT}/publicConfig/partnerOpportunities/${id}`);
      if (body.action === 'partner-opportunity-delete') {
        const id = cleanText(body.id, 80);
        if (!/^[a-z0-9-]{3,80}$/.test(id)) return json({ ok:false, message:'Opportunité invalide.' }, 422, request);
        await oppRef(id).remove();
        await appendAudit({ uid:user.uid, action:'msdn.partner_opportunity.delete', targetType:'partner_opportunity', targetId:id, details:{} });
        return json({ ok:true, message:'Opportunité supprimée.' }, 200, request);
      }
      let id = cleanText(body.id, 80);
      const existing = id ? asObject((await oppRef(id).once('value')).val()) : {};
      const title = cleanText(body.title, 100) || cleanText(existing.title, 100);
      const description = cleanText(body.description, 800) || cleanText(existing.description, 800);
      const reward = body.reward !== undefined ? Number(body.reward) : Number(existing.reward || 0);
      const link = body.link !== undefined ? cleanText(body.link, 250) : cleanText(existing.link, 250);
      const deadline = body.deadline !== undefined ? (body.deadline ? Number(body.deadline) : 0) : Number(existing.deadline || 0);
      const active = body.active !== undefined ? body.active !== false : existing.active !== false;
      if (!title || !description) return json({ ok:false, message:'Titre et description obligatoires.' }, 422, request);
      if (!Number.isInteger(reward) || reward < 0 || reward > 10000000) return json({ ok:false, message:'Récompense invalide (entier positif ou nul).' }, 422, request);
      if (link && !/^https:\/\//i.test(link)) return json({ ok:false, message:'Le lien doit commencer par https://.' }, 422, request);
      if (deadline && (!Number.isFinite(deadline) || deadline < Date.now() - 86400000)) return json({ ok:false, message:'Date limite invalide.' }, 422, request);
      const now = Date.now();
      if (!id) id = `opp-${now.toString(36)}-${Math.random().toString(36).slice(2,7)}`;
      if (!/^[a-z0-9-]{3,80}$/.test(id)) return json({ ok:false, message:'Identifiant invalide.' }, 422, request);
      const record = { id, title, description, reward, link, deadline, active, createdAt: existing.createdAt || now, updatedAt: now, createdBy: existing.createdBy || user.uid };
      await oppRef(id).set(record);
      await appendAudit({ uid:user.uid, action:'msdn.partner_opportunity.save', targetType:'partner_opportunity', targetId:id, details:{ title, reward, active } });
      return json({ ok:true, message:'Opportunité enregistrée. Elle est visible dans le Centre Partenaire.' }, 200, request);
    }
    if (body.action === 'account-deletion-review') {
      if (!owner) return json({ ok:false, message:'Seul le Fondateur principal peut traiter une demande de suppression.' }, 403, request);
      const uid = cleanText(body.uid, 128);
      const decision = cleanText(body.decision, 20);
      const note = cleanText(body.note, 300);
      if (!validUid(uid) || !['approve','reject'].includes(decision)) return json({ ok:false, message:'Demande invalide.' }, 422, request);
      if (uid === FOUNDER_UID_CONST) return json({ ok:false, message:'Le compte du Fondateur principal ne peut pas être fermé ici.' }, 403, request);
      const db = getDb();
      const reqRef = db.ref(`${ROOT}/accountDeletionRequests/${uid}`);
      const reqSnap = await reqRef.once('value');
      if (!reqSnap.exists()) return json({ ok:false, message:'Demande introuvable.' }, 404, request);
      const reqVal = asObject(reqSnap.val());
      if (String(reqVal.status || '').toLowerCase() !== 'pending') return json({ ok:false, message:'Cette demande a déjà été traitée.' }, 409, request);
      const now = Date.now();
      if (decision === 'reject') {
        await reqRef.update({ status:'rejected', reviewedAt:now, reviewedBy:user.uid, reviewNote:note });
        await appendAudit({ uid:user.uid, action:'msdn.account_deletion.reject', targetType:'account', targetId:uid, details:{ note } });
        return json({ ok:true, message:'Demande refusée. Le compte reste actif.' }, 200, request);
      }
      const [userSnap, versionedWithdrawals, legacyWithdrawals] = await Promise.all([
        db.ref(`${ROOT}/users/${uid}`).once('value'),
        db.ref(`${ROOT}/withdrawalRequests/${uid}`).once('value'),
        db.ref(`withdrawalRequests/${uid}`).once('value'),
      ]);
      const member = asObject(userSnap.val());
      const money = (Number(member.balance)||0) + (Number(member.taskBalance)||0) + (Number(member.commissionBalance)||0) + (Number(member.withdrawalReserved)||0) + (Number(member.lockedBalance)||0);
      const activeWithdrawalStates = new Set(['submitted','pending','pending_review','under_review','approved','processing','cancelling','rejecting']);
      const pendingWithdrawal = [versionedWithdrawals.val(), legacyWithdrawals.val()].some(bucket => Object.values(asObject(bucket)).some(row => activeWithdrawalStates.has(String(row?.status || '').toLowerCase())));
      if (money > 0 || pendingWithdrawal) return json({ ok:false, message:'Fermeture impossible : le membre a encore un solde, des commissions ou une demande de retrait non terminée. Traite les opérations financières avant de fermer le compte.' }, 409, request);
      // Fermeture : le compte d’authentification est désactivé et le profil est bloqué. Les données comptables sont conservées.
      try { await getAdminAuth().updateUser(uid, { disabled: true }); }
      catch (err) { if (err?.code !== 'auth/user-not-found') throw err; }
      await db.ref().update({
        [`${ROOT}/users/${uid}/banned`]: true,
        [`${ROOT}/users/${uid}/accountClosedAt`]: now,
        [`${ROOT}/accountDeletionRequests/${uid}/status`]: 'approved',
        [`${ROOT}/accountDeletionRequests/${uid}/reviewedAt`]: now,
        [`${ROOT}/accountDeletionRequests/${uid}/reviewedBy`]: user.uid,
        [`${ROOT}/accountDeletionRequests/${uid}/reviewNote`]: note,
      });
      await appendAudit({ uid:user.uid, action:'msdn.account_deletion.approve', targetType:'account', targetId:uid, details:{ note } });
      return json({ ok:true, message:'Compte fermé : connexion désactivée et profil bloqué.' }, 200, request);
    }
    if (body.action === 'partner-card-toggle') {
      if (!owner) return json({ ok:false, message:'Seul le Fondateur principal peut suspendre ou rétablir une carte Partenaire.' }, 403, request);
      const uid = cleanText(body.uid, 128);
      const verified = body.verified === true;
      if (!validUid(uid)) return json({ ok:false, message:'Partenaire invalide.' }, 422, request);
      const userRef = getDb().ref(`${ROOT}/users/${uid}`);
      const snap = await userRef.once('value');
      if (!snap.exists()) return json({ ok:false, message:'Compte introuvable.' }, 404, request);
      const now = Date.now();
      await userRef.update({ partnerVerifiedBadge: verified, partnerCardUpdatedAt: now, partnerCardUpdatedBy: user.uid });
      await appendAudit({ uid:user.uid, action: verified ? 'msdn.partner_card.restore' : 'msdn.partner_card.suspend', targetType:'partner', targetId:uid, details:{ verified } });
      return json({ ok:true, message: verified ? 'Carte Partenaire rétablie.' : 'Carte Partenaire suspendue.' }, 200, request);
    }
    if (body.action === 'partner-level-set' || body.action === 'partner-commission-add') {
      if (!owner) return json({ ok:false, message:'Seul le Fondateur principal peut modifier les niveaux ou les commissions Partenaire.' }, 403, request);
      const uid = cleanText(body.uid, 128);
      if (!validUid(uid)) return json({ ok:false, message:'Partenaire invalide.' }, 422, request);
      const userRef = getDb().ref(`${ROOT}/users/${uid}`);
      const snap = await userRef.once('value');
      const member = asObject(snap.val());
      if (!snap.exists()) return json({ ok:false, message:'Compte introuvable.' }, 404, request);
      if (member.partnerApproved !== true && member.partnerStatus !== 'approved') return json({ ok:false, message:'Ce membre n’a pas un espace Partenaire approuvé.' }, 409, request);
      const now = Date.now();
      if (body.action === 'partner-level-set') {
        const count = Number(body.referralsCount);
        if (!Number.isInteger(count) || count < 0 || count > 100000) return json({ ok:false, message:'Nombre de filleuls invalide (entier entre 0 et 100000).' }, 422, request);
        await userRef.update({ referralsCount: count, partnerLevelUpdatedAt: now, partnerLevelUpdatedBy: user.uid });
        await appendAudit({ uid:user.uid, action:'msdn.partner_level.set', targetType:'partner', targetId:uid, details:{ referralsCount: count } });
        return json({ ok:true, message:'Niveau Partenaire mis à jour.' }, 200, request);
      }
      const amount = Number(body.amount);
      const note = cleanText(body.note, 200);
      if (!Number.isInteger(amount) || amount < 1 || amount > 1000000) return json({ ok:false, message:'Montant invalide (entier entre 1 et 1 000 000 FCFA).' }, 422, request);
      const current = Number(member.commissionBalance) || 0;
      await userRef.update({ commissionBalance: current + amount, partnerLastCommissionAt: now });
      await appendAudit({ uid:user.uid, action:'msdn.partner_commission.add', targetType:'partner', targetId:uid, details:{ amount, note } });
      return json({ ok:true, message:'Commission Partenaire ajoutée.' }, 200, request);
    }
    if (body.action === 'vcf-shared-save') {
      return json({ ok:false, message:'Le téléversement VCF Cloudinary est désactivé. Utilise le transfert multipartie Cloudflare R2.' }, 410, request);
    }
    if (body.action === 'withdraw-method-save' || body.action === 'withdraw-method-delete') {
      if (!owner) return json({ ok:false, message:'Seul le fondateur principal peut modifier les moyens de retrait.' }, 403, request);
      const wmRef = getDb().ref(`${ROOT}/publicConfig/withdrawMethods`);
      const wmId = String(body.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
      if (body.action === 'withdraw-method-delete') {
        if (!wmId) return json({ ok:false, message:'Moyen de retrait introuvable.' }, 422, request);
        await wmRef.child(wmId).remove();
        await appendAudit({ uid:user.uid, action:'msdn.withdraw_method.delete', targetType:'withdraw_method', targetId:wmId, details:{} });
        return json({ ok:true, message:'Moyen de retrait supprimé.' }, 200, request);
      }
      const wmName = cleanText(body.name, 40).trim();
      const wmImage = String(body.image || '').trim();
      if (wmName.length < 2) return json({ ok:false, message:'Indique le nom du moyen de retrait (2 caractères minimum).' }, 422, request);
      if (wmImage && !((/^data:image\/png;base64,[A-Za-z0-9+/=]{1,200000}$/.test(wmImage)) || (wmImage.length <= 500 && /^https:\/\/[^\s"'<>]+$/.test(wmImage)))) return json({ ok:false, message:'Le logo doit être une image ou un lien HTTPS valide.' }, 422, request);
      const finalId = wmId || wmRef.push().key;
      const WD_COUNTRY_CODES = new Set('AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RW SC SD SL SN SO SS ST SZ TD TG TN TZ UG ZA ZM ZW'.split(' '));
      const requestedCountries = Array.isArray(body.countries) ? body.countries.map(x => String(x).trim().toUpperCase()).filter(Boolean) : String(body.countries || 'NE').split(',').map(x => x.trim().toUpperCase()).filter(Boolean);
      const wmCountries = [...new Set(requestedCountries.length ? requestedCountries : ['NE'])];
      if (wmCountries.some(code => !WD_COUNTRY_CODES.has(code))) return json({ ok:false, message:'Un ou plusieurs codes pays ISO2 ne sont pas valides.' }, 422, request);
      const wmActive = body.active !== false;
      await wmRef.child(finalId).set({ id: finalId, name: wmName, active: wmActive, image: wmImage || null, countries: wmCountries, updatedAt: Date.now(), updatedBy: user.uid });
      await appendAudit({ uid:user.uid, action:'msdn.withdraw_method.save', targetType:'withdraw_method', targetId:finalId, details:{ name: wmName, active: wmActive, countries: wmCountries } });
      return json({ ok:true, message: wmActive ? 'Moyen de retrait enregistré.' : 'Moyen de retrait désactivé.' }, 200, request);
    }
    if (body.action === 'payment-method-set') {
      if (!owner) return json({ ok:false, message:'Seul le fondateur principal peut modifier les moyens de paiement.' }, 403, request);
      const PM_CODES = ['bank_card','nita_transfert','amana_transfert','moov_flooz','zamani_cash','moneyfusion'];
      const pmCode = String(body.code || '').trim();
      if (!PM_CODES.includes(pmCode)) return json({ ok:false, message:'Moyen de paiement inconnu.' }, 422, request);
      const PM_LABELS = {bank_card:'Visa / Mastercard', nita_transfert:'MyNITA', amana_transfert:'Amanata', moov_flooz:'Moov Flooz', zamani_cash:'Zamani Cash', moneyfusion:'MoneyFusion'};
      const db = getDb();
      const pmRef = db.ref(`${ROOT}/publicConfig/paymentMethods`);
      const legacyPmRef = db.ref('publicConfig/paymentMethods');
      const existing = (await pmRef.once('value')).val() || (await legacyPmRef.once('value')).val() || {};
      const writes = {};
      for (const c of PM_CODES) {
        const prev = Object.values(existing).find((x) => x && (x.methodCode === c || x.code === c || x.id === c)) || {};
        const active = c === pmCode ? (body.active !== false) : (prev.active !== false);
        writes[c] = { methodCode: c, code: c, id: c, name: PM_LABELS[c], active, updatedAt: Date.now(), updatedBy: user.uid };
      }
      await db.ref().update({
        [`${ROOT}/publicConfig/paymentMethods`]: writes,
        ['publicConfig/paymentMethods']: writes,
      });
      await appendAudit({ uid:user.uid, action:'msdn.payment_method.set', targetType:'payment_method', targetId:pmCode, details:{ active: body.active !== false } });
      return json({ ok:true, message: body.active !== false ? 'Moyen de paiement activé.' : 'Moyen de paiement désactivé.', methods: writes }, 200, request);
    }
    if (body.action === 'affiliate-bonus-save') {
      if (!owner) return json({ ok:false, message:'Seul le fondateur principal peut modifier l’affiliation.' }, 403, request);
      const perPurchase = Number(body.pointsPerPurchase), cap = Number(body.cap);
      if (!Number.isSafeInteger(perPurchase) || perPurchase < 0 || perPurchase > 20) return json({ ok:false, message:'Hausse par abonnement : entier entre 0 et 20 points.' }, 422, request);
      if (!Number.isSafeInteger(cap) || cap < 0 || cap > 50) return json({ ok:false, message:'Plafond : entier entre 0 et 50 points.' }, 422, request);
      const affiliateBonus = { pointsPerPurchase: perPurchase, cap, updatedAt: Date.now(), updatedBy: user.uid };
      await getDb().ref(`${ROOT}/publicConfig/commissionSettings/affiliateBonus`).set(affiliateBonus);
      await appendAudit({ uid:user.uid, action:'msdn.affiliate_bonus.save', targetType:'commission_settings', targetId:'affiliateBonus', details:{ pointsPerPurchase: perPurchase, cap } });
      return json({ ok:true, message:'Affiliation enregistrée.', affiliateBonus }, 200, request);
    }
    if (body.action === 'member-plan-set') {
      const result = await setMemberPlan(getDb(), user.uid, body);
      let auditWarning = '';
      try {
        await appendAudit({ uid:user.uid, action:`msdn.plan.${result.mode}`, targetType:'user', targetId:result.uid, details:{ planId: result.planId || '', lifetime: result.lifetime === true, source:'founder_manual' } });
      } catch (auditError) {
        console.error('MSDN manual Pass audit failed', auditError?.code || auditError?.name || 'audit_error');
        auditWarning = 'L’accès a été enregistré, mais le journal d’audit est temporairement indisponible.';
      }
      return json({ ok:true, ...result, ...(auditWarning ? { auditWarning } : {}) }, 200, request);
    }
    if (body.action === 'work-settings-save') {
      if (!owner) return json({ ok:false, message:'Seul le fondateur principal peut modifier le barème des gains.' }, 403, request);
      return json({ ok:false, message:'L’ancien barème automatique est suspendu. Utilise MSDN WORK & EARN pour gérer les tarifs et budgets.' }, 409, request);
      const result = await saveWorkSettings(getDb(), user.uid, body);
      await appendAudit({ uid:user.uid, action:'msdn.work_settings.save', targetType:'work_settings', targetId:'publicConfig', details:{ rates: result.settings.rates } });
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'campaign-save') {
      const result = await saveFounderCampaign(getDb(), user.uid, body);
      await appendAudit({ uid:user.uid, action:'msdn.campaign.create', targetType:'campaign', targetId:result.id, details:{ title:result.campaign.title, status:result.campaign.status } });
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'campaign-archive') {
      const result = await archiveFounderCampaign(getDb(), user.uid, body);
      await appendAudit({ uid:user.uid, action:'msdn.campaign.archive', targetType:'campaign', targetId:result.id });
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'campaign-delete') {
      const result = await deleteFounderCampaign(getDb(), user.uid, body);
      await appendAudit({ uid:user.uid, action:'msdn.campaign.delete', targetType:'campaign', targetId:result.id, details:{ removedTasks:result.removedTasks } });
      return json({ ok:true, ...result, message:'Campagne et tâche associée supprimées.' }, 200, request);
    }
    if (body.action === 'status-retention-get') {
      const { readRetention, retentionHours } = await import('../_status-retention.js');
      const current = await readRetention(getDb(), ROOT);
      return json({ ok:true, statusHours: retentionHours(current.statusHours), proHours: retentionHours(current.proHours) }, 200, request);
    }
    if (body.action === 'status-retention-save') {
      if (!owner) return json({ ok:false, message:'Seul le fondateur principal peut modifier la durée des statuts.' }, 403, request);
      const { parseRetention, retentionLabel } = await import('../_status-retention.js');
      const parsed = parseRetention(body);
      if (!parsed.ok) return json({ ok:false, message: parsed.message }, 422, request);
      await getDb().ref(`${ROOT}/publicSettings/statusRetention`).set({ ...parsed.value, updatedAt: Date.now(), updatedBy: user.uid });
      await appendAudit({ uid:user.uid, action:'msdn.status_retention.save', targetType:'settings', targetId:'statusRetention', details: parsed.value });
      return json({ ok:true, ...parsed.value, message:`Durée enregistrée : statuts ${retentionLabel(parsed.value.statusHours)}, Statut Pro ${retentionLabel(parsed.value.proHours)}.` }, 200, request);
    }
    if (body.action === 'settings-save') {
      const result = await saveSettings(getDb(), user.uid, body);
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'live-visibility-set') {
      if (!owner) return json({ ok:false, message:'Seul le Fondateur principal peut ouvrir ou fermer MS Live aux membres.' }, 403, request);
      const result = await setLiveVisibility(getDb(), user.uid, body);
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'live-moderate') {
      const result = await moderateLive(getDb(), user.uid, body);
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'pass-save') {
      const result = await savePass(getDb(), user.uid, body);
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'withdrawal-review') {
      const result = await withdrawalReview(getDb(), user, body);
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'support-update') {
      const result = await updateSupport(getDb(), user.uid, body);
      await appendAudit({ uid:user.uid, action:'msdn.support.update', targetType:'support', targetId:'publicConfig', details:{ fields: result.fields } });
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'landing-save') {
      const result = await saveLanding(getDb(), user.uid, body);
      await appendAudit({ uid:user.uid, action:'msdn.landing.save', targetType:'landing', targetId:'publicSettings', details:{ links: result.links } });
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'social-link-save' || body.action === 'social-link-remove') {
      const result = body.action === 'social-link-save'
        ? await saveSocialLink(getDb(), user.uid, body)
        : await removeSocialLink(getDb(), user.uid, body);
      let auditWarning = '';
      try {
        await appendAudit({ uid:user.uid, action:`msdn.social_link.${body.action === 'social-link-save' ? 'save' : 'remove'}`, targetType:'social_link', targetId:result.id, details:{ platform: result.platform || '' } });
      } catch (auditError) {
        console.error('social-link audit failed', auditError?.message || 'audit_error');
        auditWarning = 'La chaîne est enregistrée, mais le journal d’audit est temporairement indisponible.';
      }
      return json({ ok:true, ...result, ...(auditWarning ? { auditWarning } : {}) }, 200, request);
    }
    if (body.action === 'marketplace-item-update' || body.action === 'marketplace-item-remove') {
      const result = await moderateMarketplaceItem(getDb(), user.uid, body);
      if (body.action === 'marketplace-item-update') {
        // Une vérification par publication et par jour : pas de crédit répété en modifiant plusieurs fois.
        const { creditWorkAction, dayKeyOf } = await import('../_work-credit.js');
        await creditWorkAction(getDb(), user.uid, 'marketplace_moderation', `mkt_${cleanText(body.id, 180)}_${dayKeyOf(Date.now())}`).catch(() => {});
      }
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'project-save') {
      const result = await saveProject(getDb(), user.uid, body);
      await appendAudit({ uid:user.uid, action:'msdn.project.save', targetType:'project', targetId:result.id, details:{ status:result.status } });
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'project-delete') {
      const result = await deleteProject(getDb(), body);
      await appendAudit({ uid:user.uid, action:'msdn.project.delete', targetType:'project', targetId:result.id });
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'business-campaign-review') {
      const result = await reviewBusinessCampaign(getDb(), user.uid, body);
      await appendAudit({ uid:user.uid, action:`msdn.business_campaign.${body.decision}`, targetType:'business_campaign_request', targetId:body.requestId, details:{ advertiserUid:body.uid, status:result.status } });
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'diffuseur-review') {
      const result = await reviewDiffuseur(getDb(), user.uid, body);
      await appendAudit({ uid:user.uid, action:`msdn.diffuseur.${body.decision}`, targetType:'diffuseur_submission', targetId:body.id, details:{ memberUid:body.uid, status:result.status } });
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'task-review') {
      const result = await reviewTask(getDb(), user.uid, body);
      await appendAudit({ uid:user.uid, action:`msdn.task.${body.decision}`, targetType:'task_submission', targetId:body.id, details:{ memberUid:body.uid, status:result.status } });
      return json({ ok:true, ...result }, 200, request);
    }
    if (body.action === 'opportunity-review') {
      const result = await reviewOpportunity(getDb(), user.uid, body);
      await appendAudit({ uid:user.uid, action:`msdn.opportunity.${result.status}`, targetType:'job_application', targetId:`${body.opportunityId}/${body.candidateUid}`, details:{ status:result.status } });
      return json({ ok:true, ...result }, 200, request);
    }
    return json({ error:'Action non prise en charge.' }, 400, request);
  } catch (error) {
    console.error('MSDN operations handler failed', {
      method: request.method,
      code: cleanText(error?.code || error?.name || 'server_error', 80),
      message: cleanText(error?.message || 'unknown_error', 240),
      statusCode: Number(error?.statusCode) || 500,
    });
    return handleError(error, request);
  }
}

// Fusion des listes de contenus venant de plusieurs chemins (sans doublon, par identifiant).
function mergeContentRecords(...lists) {
  const seen = new Map();
  for (const list of lists) for (const record of Array.isArray(list) ? list : []) {
    const key = String(record?.id ?? JSON.stringify(record));
    if (!seen.has(key)) seen.set(key, record);
  }
  return [...seen.values()];
}
