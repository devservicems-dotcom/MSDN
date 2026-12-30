import { appendAudit, cleanText, getCollection, getDb, handleError, json, methodGuard, readBody, requireAccess, safeRecord } from './_shared.mjs';

const DB_ROOT = 'msdn/v3';

// Les fiches « Applications » sont publiées dans le catalogue réellement lu par l'app membre.
async function mirrorApp(db, id, record) {
  const now = Date.now();
  const data = {
    id,
    name: String(record.name || record.title || '').slice(0, 240),
    description: String(record.description || '').slice(0, 4000),
    url: String(record.url || ''),
    downloadUrl: String(record.downloadUrl || record.url || ''),
    logo: String(record.logo || ''),
    version: String(record.version || ''),
    category: String(record.category || ''),
    status: String(record.status || 'active'),
    responsibleName: String(record.responsibleName || ''),
    updatedAt: now,
  };
  const update = {};
  update[`${DB_ROOT}/publicConfig/appCenter/apps/${id}`] = data;
  update[`publicConfig/appCenter/apps/${id}`] = data;
  await db.ref().update(update);
}

// Sources de référence des contenus. Les chemins sont les mêmes chemins V63/V19
// utilisés par l'application membre : aucun nouveau catalogue parallèle.
const CONTENT_TARGETS = Object.freeze({
  trainings: [`${DB_ROOT}/publicFormations`, `${DB_ROOT}/publicConfig/trainings`, `${DB_ROOT}/publicConfig/formations`, 'publicFormations', 'publicConfig/trainings', 'publicConfig/formations'],
  ebooks: [`${DB_ROOT}/publicEbooks`, `${DB_ROOT}/publicConfig/ebooks`, 'publicEbooks', 'publicConfig/ebooks'],
  videos: [`${DB_ROOT}/publicVideos`, `${DB_ROOT}/publicConfig/videos`, 'publicVideos', 'publicConfig/videos'],
  products: [`${DB_ROOT}/publicMarketplace`, `${DB_ROOT}/publicConfig/marketplace`, `${DB_ROOT}/publicConfig/products`, 'publicMarketplace', 'publicConfig/marketplace', 'publicConfig/products'],
});

const isVisibleStatus = status => !['draft', 'pending', 'processing', 'unapproved', 'archived', 'removed', 'rejected', 'hidden'].includes(String(status || '').toLowerCase());
const asObject = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};

function publicRecord(collection, id, record) {
  const now = Date.now();
  const status = String(record.status || 'published').toLowerCase();
  const visible = isVisibleStatus(status) && record.active !== false && record.active !== 'no' && record.published !== false;
  const common = {
    id,
    title: String(record.title || record.name || '').slice(0, 240),
    description: String(record.description || '').slice(0, 4000),
    category: String(record.category || ''),
    image: String(record.image || record.thumbnail || ''),
    fileUrl: String(record.fileUrl || ''),
    thumbnail: String(record.thumbnail || record.image || ''),
    status: visible ? 'published' : status,
    active: visible,
    published: visible,
    audience: String(record.audience || 'all'),
    ownerUid: String(record.ownerUid || record.sellerUid || record.uid || ''),
    sellerUid: String(record.sellerUid || record.ownerUid || record.uid || ''),
    sellerName: String(record.sellerName || record.seller || record.author || ''),
    author: String(record.author || record.sellerName || record.seller || ''),
    createdByUid: String(record.createdByUid || record.createdBy || ''),
    createdByRole: String(record.createdByRole || (record.createdBy ? 'founder' : 'member')),
    createdAt: Number(record.createdAt) || now,
    updatedAt: now,
  };
  if (collection === 'trainings') Object.assign(common, {
    videoUrl: String(record.videoUrl || record.url || ''),
    telegramUrl: String(record.telegramUrl || ''),
    requiredPass: String(record.requiredPass || record.accessLevel || 'starter'),
    order: Number(record.order) || 0,
  });
  if (collection === 'videos') Object.assign(common, {
    url: String(record.url || record.videoUrl || ''),
    videoUrl: String(record.videoUrl || record.url || ''),
    section: String(record.section || 'formations'),
    format: String(record.format || ''),
    orientation: String(record.orientation || ''),
  });
  if (collection === 'ebooks') {
    const price = Math.max(0, Number(record.price) || 0);
    const accessLevel = String(record.accessLevel || record.requiredPass || 'public').toLowerCase();
    const paymentProvider = price <= 0 ? 'free' : (String(record.paymentProvider || (record.chariowUrl ? 'chariow' : 'komipay')).toLowerCase() === 'chariow' ? 'chariow' : 'komipay');
    Object.assign(common, {
      chariowUrl: paymentProvider === 'chariow' ? String(record.chariowUrl || '') : '',
      paymentProvider,
      url: paymentProvider === 'chariow' ? String(record.chariowUrl || '') : (price <= 0 && accessLevel === 'public' ? String(record.fileUrl || '') : ''),
      contentSource: String(record.contentSource || ''),
      accessLevel,
      price,
    });
    if (price > 0 || accessLevel === 'vip') delete common.fileUrl;
  }
  if (collection === 'products') Object.assign(common, {
    seller: String(record.seller || record.sellerName || record.author || ''),
    sellerName: String(record.sellerName || record.seller || ''),
    whatsapp: String(record.whatsapp || '').replace(/\D/g, ''),
    productUrl: String(record.productUrl || record.url || ''),
    chariowUrl: String(record.chariowUrl || ''),
    price: Number(record.price) || 0,
  });
  return common;
}

async function mirrorContent(db, collection, id, record) {
  const targets = CONTENT_TARGETS[collection];
  if (!targets) return;
  const data = publicRecord(collection, id, record);
  const update = {};
  for (const target of targets) update[`${target}/${id}`] = data;
  if (collection === 'ebooks') {
    if (record.fileUrl) update[`${DB_ROOT}/privateEbooks/${id}`] = {
      id, fileUrl: String(record.fileUrl), ownerUid: String(record.ownerUid || record.sellerUid || record.createdByUid || ''),
      paymentProvider: data.paymentProvider, updatedAt: Date.now(),
    };
    else if (Number(record.price) <= 0 && String(record.accessLevel || 'public').toLowerCase() === 'public') update[`${DB_ROOT}/privateEbooks/${id}`] = null;
  }
  await db.ref().update(update);
}

async function readPublicContent(db, collection) {
  const targets = CONTENT_TARGETS[collection] || [];
  const snapshots = await Promise.all(targets.map(path => db.ref(path).limitToLast(500).once('value')));
  const merged = new Map();
  for (let index = 0; index < snapshots.length; index++) {
    const path = targets[index];
    const rows = asObject(snapshots[index].val());
    for (const [id, value] of Object.entries(rows)) {
      const record = asObject(value);
      const previous = merged.get(id) || {};
      const newer = Number(record.updatedAt || record.createdAt || 0) >= Number(previous.updatedAt || previous.createdAt || 0);
      merged.set(id, {
        ...(newer ? previous : record), ...(newer ? record : previous),
        id,
        source: 'public',
        sourcePaths: [...new Set([...(previous.sourcePaths || []), path])],
        origin: record.createdByRole === 'founder' ? 'fondateur' : (record.ownerUid || record.sellerUid || record.uid ? 'membre' : 'fondateur'),
      });
    }
  }
  return [...merged.values()];
}

async function readCurrentPublicRecord(db, collection, id) {
  const targets = CONTENT_TARGETS[collection] || [];
  const snapshots = await Promise.all(targets.map(path => db.ref(`${path}/${id}`).once('value')));
  const found = snapshots.map((snapshot, index) => ({ path: targets[index], value: snapshot.val() })).filter(row => row.value && typeof row.value === 'object');
  if (!found.length) return null;
  return found.reduce((best, row) => Number(row.value.updatedAt || row.value.createdAt || 0) >= Number(best.updatedAt || best.createdAt || 0) ? { ...row.value } : best, { ...found[0].value });
}

async function mirrorWorkspaceItem(db, collection, id, record) {
  if (collection === 'apps') await mirrorApp(db, id, record);
  if (CONTENT_TARGETS[collection]) await mirrorContent(db, collection, id, record);
}

export default async function handler(request) {
  const guard = methodGuard(request, ['GET', 'POST', 'PATCH']);
  if (guard) return guard;
  try {
    const url = new URL(request.url);
    const body = request.method === 'GET' ? {} : await readBody(request);
    const collection = cleanText(request.method === 'GET' ? url.searchParams.get('collection') : body.collection, 40);
    const config = getCollection(collection);
    if (!config) return json({ error: 'Rubrique inconnue.' }, 400, request);
    const permission = request.method === 'GET' ? config.read : config.write;
    const { user } = await requireAccess(request, permission);
    const base = `founderCenter/workspace/${collection}`;
    const db = getDb();

    if (request.method === 'GET') {
      const [privateSnap, publicRows] = await Promise.all([
        db.ref(base).limitToLast(500).once('value'),
        CONTENT_TARGETS[collection] ? readPublicContent(db, collection) : Promise.resolve([]),
      ]);
      const map = new Map();
      for (const [id, value] of Object.entries(asObject(privateSnap.val()))) {
        map.set(id, { id, ...asObject(value), source: 'workspace', origin: 'fondateur' });
      }
      for (const record of publicRows) {
        const prior = map.get(record.id) || {};
        const usePublic = Number(record.updatedAt || record.createdAt || 0) >= Number(prior.updatedAt || prior.createdAt || 0);
        map.set(record.id, {
          ...(usePublic ? prior : record), ...(usePublic ? record : prior),
          id: record.id,
          source: prior.source === 'workspace' ? 'workspace' : 'public',
          origin: prior.source === 'workspace' ? 'fondateur' : record.origin,
          sourcePaths: record.sourcePaths || [],
        });
      }
      const records = [...map.values()].sort((a, b) => Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0));
      return json({ records, count: records.length, sources: CONTENT_TARGETS[collection] || [] }, 200, request);
    }

    if (request.method === 'POST') {
      const record = safeRecord(body.record, collection);
      const ref = db.ref(base).push();
      const now = Date.now();
      // Une formation n'est jamais publiée à la création : le Fondateur la publie ensuite à la main.
      const defaultStatus = collection === 'trainings' ? 'draft' : (CONTENT_TARGETS[collection] ? 'published' : 'active');
      const stored = {
        ...record,
        createdAt: now,
        updatedAt: now,
        createdBy: user.uid,
        createdByUid: user.uid,
        createdByRole: 'founder',
        status: record.status || defaultStatus,
      };
      await ref.set(stored);
      await mirrorWorkspaceItem(db, collection, ref.key, stored);
      await appendAudit({ uid: user.uid, action: `${collection}_created`, targetType: collection, targetId: ref.key, details: { title: record.title || record.name || '' } });
      return json({ ok: true, id: ref.key }, 201, request);
    }

    const id = cleanText(body.id, 128);
    if (!id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return json({ error: 'Identifiant de fiche invalide.' }, 400, request);
    const privateRef = db.ref(`${base}/${id}`);
    const [privateSnap, publicRecordBefore] = await Promise.all([
      privateRef.once('value'),
      CONTENT_TARGETS[collection] ? readCurrentPublicRecord(db, collection, id) : Promise.resolve(null),
    ]);
    const existing = { ...asObject(publicRecordBefore), ...asObject(privateSnap.val()) };
    if (!privateSnap.exists() && !publicRecordBefore && collection !== 'apps') return json({ error: 'Fiche introuvable. Elle a peut-être déjà été retirée.' }, 404, request);

    if (body.action === 'archive' || body.action === 'delete' || body.action === 'restore') {
      const status = body.action === 'archive' ? 'archived' : body.action === 'delete' ? 'removed' : (CONTENT_TARGETS[collection] ? 'published' : 'active');
      const visible = body.action === 'restore';
      const patch = {
        status,
        active: CONTENT_TARGETS[collection] ? visible : undefined,
        published: CONTENT_TARGETS[collection] ? visible : undefined,
        updatedAt: Date.now(),
        updatedBy: user.uid,
        ...(body.action === 'delete' ? { removedAt: Date.now(), removedBy: user.uid } : {}),
        ...(body.action === 'restore' ? { restoredAt: Date.now(), restoredBy: user.uid } : {}),
      };
      Object.keys(patch).forEach(key => patch[key] === undefined && delete patch[key]);
      if (privateSnap.exists()) await privateRef.update(patch);
      const updated = { ...existing, ...patch };
      await mirrorWorkspaceItem(db, collection, id, updated);
      await appendAudit({ uid: user.uid, action: `${collection}_${body.action}`, targetType: collection, targetId: id, details: { title: existing.title || existing.name || '', source: privateSnap.exists() ? 'workspace' : 'public' } });
      return json({ ok: true, message: body.action === 'delete' ? 'Contenu retiré de l’application. Son historique est conservé.' : body.action === 'archive' ? 'Contenu archivé et masqué côté membre.' : 'Contenu republié.' }, 200, request);
    }

    if (body.action === 'update') {
      const record = safeRecord(body.record, collection);
      const combined = {
        ...existing,
        ...record,
        updatedAt: Date.now(),
        updatedBy: user.uid,
        ...(privateSnap.exists() ? {} : { moderatedBy: user.uid, moderatedAt: Date.now() }),
      };
      if (privateSnap.exists()) await privateRef.update({ ...record, updatedAt: combined.updatedAt, updatedBy: user.uid });
      await mirrorWorkspaceItem(db, collection, id, combined);
      await appendAudit({ uid: user.uid, action: `${collection}_updated`, targetType: collection, targetId: id, details: { title: combined.title || combined.name || '', source: privateSnap.exists() ? 'workspace' : 'public' } });
      return json({ ok: true, message: 'Fiche modifiée et synchronisée avec les chemins membres.' }, 200, request);
    }
    return json({ error: 'Action non prise en charge.' }, 400, request);
  } catch (error) { return handleError(error, request); }
}

