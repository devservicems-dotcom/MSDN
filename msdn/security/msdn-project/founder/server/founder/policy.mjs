export const PERMISSION_KEYS = Object.freeze([
  'dashboard.read', 'team.read', 'team.invite', 'team.manage', 'members.read',
  'departments.read', 'departments.manage', 'projects.read', 'projects.manage',
  'tasks.read', 'tasks.manage', 'apps.read', 'apps.manage',
  'announcements.read', 'announcements.manage', 'meetings.read', 'meetings.manage',
  'documents.read', 'documents.manage', 'finance.read', 'finance.create_entry',
  'reports.read', 'audit.read', 'security.read', 'settings.manage',
  'services.overview.read', 'msdn.members.read', 'msdn.tasks.read', 'msdn.tasks.review',
  'msdn.payments.read', 'msdn.subscriptions.read', 'msdn.withdrawals.read', 'msdn.media.read',
  'msdn.content.read', 'msdn.content.manage', 'msdn.marketing.manage', 'msdn.trainings.read', 'msdn.trainings.manage', 'msdn.videos.read', 'msdn.videos.manage', 'msdn.ebooks.read', 'msdn.ebooks.manage', 'msdn.marketplace.read', 'msdn.marketing.read', 'msdn.opportunities.read', 'msdn.opportunities.review',
  'msdn.live.read', 'msdn.community.read', 'msdn.notifications.read', 'msdn.apps.read', 'msdn.logs.read',
  'msdn.wallet.read', 'msdn.support.read', 'msdn.support.manage', 'msdn.messages.read', 'msdn.rewards.read', 'msdn.activity.read', 'msdn.ai.read', 'msdn.ai.use', 'msdn.marketplace.manage', 'msdn.live.manage', 'msdn.withdrawals.manage', 'msdn.passes.read', 'msdn.passes.manage', 'msdn.settings.read', 'msdn.settings.manage'
]);
export const ROLE_KEYS = Object.freeze(['cofounder', 'founder', 'director', 'finance', 'manager', 'technician', 'partner', 'auditor', 'collaborator']);
const allowed = new Set(PERMISSION_KEYS);
export function sanitizePermissions(value) {
  if (!Array.isArray(value)) return [];
  const aliases = { 'content.read': 'msdn.content.read', 'content.manage': 'msdn.content.manage', 'market.read': 'msdn.marketplace.read', 'market.manage': 'msdn.marketplace.manage' };
  const normalized = value.filter(item => typeof item === 'string').map(item => aliases[item] || item);
  return [...new Set(normalized.filter(item => allowed.has(item)))].slice(0, 100);
}
export function normalizePermissions(value) {
  const permissions = new Set(sanitizePermissions(value));
  permissions.add('dashboard.read');
  const dependencies = {
    'team.invite': 'team.read', 'team.manage': 'team.read',
    'departments.manage': 'departments.read', 'projects.manage': 'projects.read',
    'tasks.manage': 'tasks.read', 'apps.manage': 'apps.read',
    'announcements.manage': 'announcements.read', 'meetings.manage': 'meetings.read',
    'documents.manage': 'documents.read', 'finance.create_entry': 'finance.read',
    'msdn.tasks.review': 'msdn.tasks.read',
    'msdn.content.manage': 'msdn.content.read',
    'msdn.marketplace.manage': 'msdn.marketplace.read',
    'msdn.marketing.manage': 'msdn.marketing.read',
    'msdn.trainings.manage': 'msdn.trainings.read',
    'msdn.videos.manage': 'msdn.videos.read',
    'msdn.ebooks.manage': 'msdn.ebooks.read',
    'msdn.support.manage': 'msdn.support.read',
    'msdn.live.manage': 'msdn.live.read',
    'msdn.withdrawals.manage': 'msdn.withdrawals.read',
    'msdn.passes.manage': 'msdn.passes.read',
    'msdn.settings.manage': 'msdn.settings.read',
    'msdn.ai.use': 'msdn.ai.read',
    'msdn.opportunities.review': 'msdn.opportunities.read'
  };
  for (const [writePermission, readPermission] of Object.entries(dependencies)) {
    if (permissions.has(writePermission)) permissions.add(readPermission);
  }
  // L'ancien droit global « contenu » reste compatible, mais les nouveaux rôles
  // peuvent limiter séparément formations, tutoriels et e-books.
  if (permissions.has('msdn.content.read') || permissions.has('msdn.content.manage')) {
    for (const key of ['msdn.trainings.read', 'msdn.videos.read', 'msdn.ebooks.read']) permissions.add(key);
  }
  if (permissions.has('msdn.content.manage')) {
    for (const key of ['msdn.trainings.manage', 'msdn.videos.manage', 'msdn.ebooks.manage']) permissions.add(key);
  }
  return [...permissions];
}

export function isAllowedRole(role) {
  return ROLE_KEYS.includes(role);
}
export function hasPermission(access, permission) {
  if (access?.status !== 'active') return false;
  if (access.role === 'owner') return true;
  const permissions = new Set(Array.isArray(access.permissions) ? access.permissions : []);
  if (permissions.has('*') || permissions.has(permission)) return true;
  // Alias historiques : un rôle V63 pouvait recevoir le droit global contenu.
  if (permission === 'msdn.trainings.read' || permission === 'msdn.videos.read' || permission === 'msdn.ebooks.read') {
    return permissions.has('msdn.content.read') || permissions.has('msdn.content.manage');
  }
  if (permission === 'msdn.trainings.manage' || permission === 'msdn.videos.manage' || permission === 'msdn.ebooks.manage') {
    return permissions.has('msdn.content.manage');
  }
  return false;
}


export function validFirebaseUid(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(value);
}

// Un administrateur non propriétaire ne peut accorder que les droits qu'il détient
// et ne peut retirer que ceux qu'il détient : il conserve les droits qu'il ne possède pas.
export function resolvePermissionChange(current, requested, access, owner) {
  const requestedNormalized = normalizePermissions(requested);
  if (owner) return requestedNormalized;
  const own = new Set(Array.isArray(access?.permissions) ? access.permissions : []);
  const wildcard = own.has('*');
  const preserved = (Array.isArray(current) ? current : []).filter(permission => !wildcard && !own.has(permission));
  const granted = requestedNormalized.filter(permission => wildcard || own.has(permission) || permission === 'dashboard.read');
  return normalizePermissions([...preserved, ...granted]);
}
