import { normalizePermissions } from './policy.mjs';

const ROOT = 'msdn/v3';

// Conversion minimale des permissions V63 historiques vers les droits explicites
// du Founder Center. Les droits financiers irréversibles ne sont jamais délégués
// automatiquement : le fondateur principal doit les accorder explicitement.
const LEGACY_TO_FOUNDER = Object.freeze({
  content: ['msdn.content.read', 'msdn.content.manage', 'msdn.media.read'],
  marketing: ['msdn.marketing.read', 'msdn.marketing.manage'],
  members: ['msdn.members.read'],
  missions: ['msdn.tasks.read', 'msdn.tasks.review'],
  marketplace: ['msdn.marketplace.read', 'msdn.marketplace.manage'],
  lives: ['msdn.live.read', 'msdn.live.manage'],
  withdrawals: ['msdn.withdrawals.read'],
  activations: ['msdn.subscriptions.read', 'msdn.passes.read'],
  stats: ['dashboard.read', 'services.overview.read', 'reports.read', 'msdn.activity.read'],
  finance: ['finance.read', 'msdn.payments.read', 'msdn.wallet.read', 'msdn.logs.read']
});

const FOUNDER_TO_LEGACY = Object.freeze({
  content: ['msdn.content.manage'],
  marketing: ['msdn.marketing.manage'],
  members: ['msdn.members.read'],
  missions: ['msdn.tasks.review'],
  marketplace: ['msdn.marketplace.manage'],
  lives: ['msdn.live.manage'],
  withdrawals: ['msdn.withdrawals.manage'],
  activations: ['msdn.passes.manage'],
  stats: ['services.overview.read'],
  finance: ['finance.read']
});

export function legacyPermissionKeys(value) {
  if (Array.isArray(value)) return value.filter(key => typeof key === 'string');
  if (!value || typeof value !== 'object') return [];
  return Object.keys(value).filter(key => value[key] === true);
}

export function legacyToFounderPermissions(value) {
  const oldKeys = legacyPermissionKeys(value);
  const next = oldKeys.flatMap(key => LEGACY_TO_FOUNDER[key] || []);
  return normalizePermissions(next);
}

export function founderToLegacyPermissions(value) {
  const next = new Set(Array.isArray(value) ? value : []);
  const mapped = {};
  for (const [legacyKey, required] of Object.entries(FOUNDER_TO_LEGACY)) {
    // Les droits historiques sont groupés. Une action nouvelle ne doit pas
    // être accordée à l'ancien écran si la permission de gestion correspondante manque.
    const canUse = required.some(permission => next.has(permission));
    if (canUse) mapped[legacyKey] = true;
  }
  return mapped;
}

export function accountIsActive(account) {
  if (!account || typeof account !== 'object') return false;
  const status = String(account.status || '').toLowerCase();
  if (account.active === false || account.enabled === false || ['disabled', 'suspended', 'removed'].includes(status)) return false;
  return account.active === true || account.enabled === true || ['active', 'approved'].includes(status);
}

// Les différentes générations MSDN ont utilisé soit la racine historique, soit
// msdn/v3. On lit les deux sans déplacer ni supprimer les données existantes.
const LEGACY_ROOTS = [ROOT, ''];
const legacyPath = (root, node, key = '') => [root, node, key].filter(Boolean).join('/');

async function readLegacyRole(db, uid) {
  const snapshots = await Promise.all(LEGACY_ROOTS.map(root =>
    db.ref(legacyPath(root, 'adminRoles', uid)).once('value')
  ));
  const roles = snapshots.map((snap, index) => ({ role: snap.val(), root: LEGACY_ROOTS[index] }))
    .filter(item => item.role && typeof item.role === 'object');
  // Une désactivation explicite dans l'un des schémas historiques bloque l'accès.
  if (roles.some(({role}) => {
    const status = String(role.status || '').toLowerCase();
    return status && !['active', 'approved', 'enabled'].includes(status);
  })) {
    return { role: roles[0]?.role || {}, roleRoot: roles[0]?.root || ROOT, disabled: true };
  }
  const selected = roles.find(({role}) => legacyToFounderPermissions(role.permissions).length) || roles[0] || null;
  return { role: selected?.role || null, roleRoot: selected?.root ?? ROOT, disabled: false };
}

// Connexion historique V63 par e-mail/mot de passe Firebase : l'UID authentifié
// est rapproché d'un adminRoles actif, racine ou msdn/v3, sans invitation.
export async function findLegacyRoleByUid(db, uid) {
  const found = await readLegacyRole(db, uid);
  if (found.disabled || !found.role) return null;
  const permissions = legacyToFounderPermissions(found.role.permissions);
  if (!permissions.length) return null;
  return { role: found.role, roleRoot: found.roleRoot, permissions };
}

export async function findLegacyCofounder(db, uid, tokenUsername = '') {
  const [legacyRole, accessSnap] = await Promise.all([
    readLegacyRole(db, uid),
    db.ref(`founderCenter/access/${uid}`).once('value')
  ]);
  const role = legacyRole.role;
  const existingAccess = accessSnap.val();
  if (legacyRole.disabled) return null;
  if (existingAccess && existingAccess.status !== 'active') return null;

  // Les permissions granulaires du portail priment sur l'ancien découpage,
  // mais ne remplacent jamais un statut explicitement suspendu.
  const accessHasPermissions = existingAccess?.status === 'active'
    && Array.isArray(existingAccess.permissions)
    && existingAccess.permissions.length > 0;
  if (!role && !accessHasPermissions) return null;

  let username = String(tokenUsername || role?.username || role?.login || existingAccess?.legacyUsername || '').trim().toLowerCase();
  let account = null;
  let accountRoot = ROOT;
  if (username) {
    for (const root of LEGACY_ROOTS) {
      const candidate = (await db.ref(legacyPath(root, 'cofounderAccounts', username)).once('value')).val();
      if (candidate?.uid === uid) { account = candidate; accountRoot = root; break; }
    }
  }
  if (!account || account.uid !== uid) {
    for (const root of LEGACY_ROOTS) {
      const accounts = (await db.ref(legacyPath(root, 'cofounderAccounts')).once('value')).val() || {};
      const match = Object.entries(accounts).find(([, item]) => item && item.uid === uid);
      if (match) { username = match[0]; account = match[1]; accountRoot = root; break; }
    }
  }
  if (!accountIsActive(account) || account.uid !== uid) return null;

  const explicitPermissions = accessHasPermissions ? normalizePermissions(existingAccess.permissions) : [];
  const legacyPermissions = role ? legacyToFounderPermissions(role.permissions) : [];
  const permissions = explicitPermissions.length ? explicitPermissions : legacyPermissions;
  if (!permissions.length) return null;
  return { username, account, accountRoot, roleRoot: legacyRole.roleRoot, role: role || {}, permissions, existingAccess: existingAccess || null };
}

export async function importLegacyCofounders(db) {
  const [versionRolesSnap, rootRolesSnap, versionAccountsSnap, rootAccountsSnap, accessSnap] = await Promise.all([
    db.ref(`${ROOT}/adminRoles`).once('value'),
    db.ref('adminRoles').once('value'),
    db.ref(`${ROOT}/cofounderAccounts`).once('value'),
    db.ref('cofounderAccounts').once('value'),
    db.ref('founderCenter/access').once('value')
  ]);
  const versionRoles = versionRolesSnap.val() || {};
  const rootRoles = rootRolesSnap.val() || {};
  const versionAccounts = versionAccountsSnap.val() || {};
  const rootAccounts = rootAccountsSnap.val() || {};
  const roles = { ...rootRoles, ...versionRoles };
  const accounts = { ...rootAccounts, ...versionAccounts };
  const currentAccess = accessSnap.val() || {};
  const updates = {};
  let imported = 0;

  for (const [username, account] of Object.entries(accounts)) {
    const uid = String(account?.uid || '');
    if (!uid || !/^[A-Za-z0-9_-]{8,128}$/.test(uid)) continue;
    const oldRole = roles[uid];
    if (!oldRole || typeof oldRole !== 'object') continue;
    const existing = currentAccess[uid];
    const isActive = accountIsActive(account)
      && (!String(oldRole.status || '').trim() || ['active', 'approved', 'enabled'].includes(String(oldRole.status || '').toLowerCase()));
    if (!existing && isActive) {
      const permissions = legacyToFounderPermissions(oldRole.permissions);
      if (!permissions.length) continue;
      const accountRoot = Object.prototype.hasOwnProperty.call(versionAccounts, username) ? ROOT : '';
      const roleRoot = Object.prototype.hasOwnProperty.call(versionRoles, uid) ? ROOT : '';
      updates[`founderCenter/access/${uid}`] = {
        uid,
        displayName: String(account.name || oldRole.name || 'Cofondateur').slice(0, 120),
        email: String(account.email || oldRole.email || ''),
        role: 'cofounder',
        title: String(oldRole.title || oldRole.role || 'Cofondateur').slice(0, 100),
        department: String(oldRole.department || 'general').slice(0, 60),
        permissions,
        status: 'active',
        legacy: true,
        legacyUsername: username,
        legacyRoot: accountRoot === '' ? 'root' : 'msdn/v3',
        legacyRoleRoot: roleRoot === '' ? 'root' : 'msdn/v3',
        createdAt: Number(oldRole.createdAt || account.createdAt) || Date.now(),
        updatedAt: Date.now()
      };
      imported++;
      continue;
    }

    // Une suspension historique est propagée dans le nouvel accès, mais aucune
    // route ni permission existante n'est supprimée ou réécrite à l'import.
    if (existing?.legacy === true && !isActive && existing.status === 'active') {
      updates[`founderCenter/access/${uid}/status`] = 'suspended';
      updates[`founderCenter/access/${uid}/updatedAt`] = Date.now();
    }
  }
  if (Object.keys(updates).length) await db.ref().update(updates);
  return { imported, totalLegacy: Object.keys(accounts).length };
}
