import { appendAudit, getDb, handleError, json, methodGuard, requireAccess, cleanText } from './_shared.mjs';

const ROOT = 'msdn/v3';
const MAX_BYTES = 1024 * 1024 * 1024;
const PART_BYTES = 8 * 1024 * 1024;
const MAX_CONTACTS = 200000000;
const safeFileName = value => (cleanText(value, 120) || 'MSDN_Contacts_Officiels.vcf').replace(/[^A-Za-z0-9_.-]/g, '_');
const validSessionId = value => /^[A-Za-z0-9_-]{20,80}$/.test(String(value || ''));

async function readJson(request) {
  const raw = await request.text();
  if (raw.length > 64000) throw Object.assign(new Error('Requête trop volumineuse.'), { statusCode: 413 });
  try { return raw ? JSON.parse(raw) : {}; }
  catch { throw Object.assign(new Error('Corps JSON invalide.'), { statusCode: 400 }); }
}
function jsonError(message, status, request) { return json({ ok:false, message }, status, request); }

export default async function handler(request, env = {}) {
  const guard = methodGuard(request, ['POST']);
  if (guard) return guard;
  try {
    if (!env.MSDN_VCF_BUCKET) return jsonError('Le stockage Cloudflare R2 (MSDN_VCF_BUCKET) n’est pas relié à ce Worker.', 503, request);
    const { user, owner } = await requireAccess(request, 'msdn.community.read');
    if (!owner) return jsonError('Seul le Fondateur principal peut gérer le carnet VCF officiel.', 403, request);
    const url = new URL(request.url);
    const action = url.searchParams.get('action') || '';
    const db = getDb();

    if (action === 'part') {
      const sessionId = url.searchParams.get('sessionId') || '';
      const partNumber = Number(url.searchParams.get('partNumber'));
      if (!validSessionId(sessionId) || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) return jsonError('Identifiant de transfert ou numéro de morceau invalide.', 422, request);
      const sessionRef = db.ref(`${ROOT}/vcfUploads/${user.uid}/${sessionId}`);
      const session = (await sessionRef.once('value')).val();
      if (!session || session.status !== 'uploading') return jsonError('Transfert VCF introuvable ou expiré.', 404, request);
      if (!request.body) return jsonError('Morceau vide.', 400, request);
      const expectedParts = Math.ceil(Number(session.sizeBytes) / PART_BYTES);
      if (partNumber > expectedParts) return jsonError('Numéro de morceau hors limites.', 422, request);
      const expectedBytes = Math.min(PART_BYTES, Number(session.sizeBytes) - (partNumber - 1) * PART_BYTES);
      const declaredLength = Number(request.headers.get('content-length'));
      if (Number.isFinite(declaredLength) && declaredLength > 0 && declaredLength !== expectedBytes) return jsonError('Taille du morceau incorrecte.', 422, request);
      // Bufferise uniquement le morceau courant (8 Mio max), jamais le fichier complet.
      // L'API R2 multipart reçoit ainsi une taille connue et un Uint8Array fiable.
      const chunk = new Uint8Array(await request.arrayBuffer());
      if (chunk.byteLength !== expectedBytes) return jsonError(`Morceau incomplet : ${chunk.byteLength} octets reçus, ${expectedBytes} attendus.`, 422, request);
      const upload = env.MSDN_VCF_BUCKET.resumeMultipartUpload(session.objectKey, session.r2UploadId);
      let part;
      try {
        part = await upload.uploadPart(partNumber, chunk);
      } catch (error) {
        console.error('R2 VCF uploadPart failed', { partNumber, code:error?.code || error?.name || 'R2_ERROR', message:String(error?.message || error).slice(0,240) });
        return json({ ok:false, code:String(error?.code || error?.name || 'R2_UPLOAD_PART_FAILED').slice(0,60), message:`Cloudflare R2 a refusé le morceau ${partNumber}. Vérifie le binding MSDN_VCF_BUCKET et réessaie.` }, 502, request);
      }
      if (!part?.etag) return json({ ok:false, code:'R2_ETAG_MISSING', message:'Cloudflare R2 n’a pas renvoyé de confirmation pour ce morceau.' }, 502, request);
      await sessionRef.child('parts').child(String(partNumber)).set({ etag:part.etag, sizeBytes:chunk.byteLength });
      return json({ ok:true, partNumber, etag:part.etag, sizeBytes:chunk.byteLength }, 200, request);
    }

    const body = await readJson(request);
    const operation = cleanText(body.action, 20);
    if (operation === 'begin') {
      const fileName = safeFileName(body.fileName);
      const title = cleanText(body.title, 100) || 'Carnet de contacts officiel MSDN';
      const sizeBytes = Number(body.sizeBytes);
      const contactCount = Number(body.contactCount);
      if (!/\.vcf$/i.test(fileName) || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_BYTES
        || !Number.isInteger(contactCount) || contactCount < 1 || contactCount > MAX_CONTACTS) {
        return jsonError('Fichier VCF invalide : .vcf, 1 Go maximum et 200 000 000 contacts maximum.', 422, request);
      }
      const sessionId = crypto.randomUUID().replace(/-/g, '');
      const objectKey = `vcf/${user.uid}/${sessionId}.vcf`;
      const upload = await env.MSDN_VCF_BUCKET.createMultipartUpload(objectKey, {
        httpMetadata: { contentType:'text/vcard; charset=utf-8', contentDisposition:`attachment; filename="${fileName}"` },
        customMetadata: { ownerUid:user.uid, purpose:'msdn-official-vcf' }
      });
      const expectedParts = Math.ceil(sizeBytes / PART_BYTES);
      await db.ref(`${ROOT}/vcfUploads/${user.uid}/${sessionId}`).set({
        sessionId, r2UploadId:upload.uploadId, objectKey, fileName, title, sizeBytes, contactCount,
        expectedParts, status:'uploading', createdAt:Date.now(), createdBy:user.uid
      });
      return json({ ok:true, sessionId, partSize:PART_BYTES, totalParts:expectedParts }, 200, request);
    }

    const sessionId = cleanText(body.sessionId, 80);
    if (!validSessionId(sessionId)) return jsonError('Identifiant de transfert invalide.', 422, request);
    const sessionRef = db.ref(`${ROOT}/vcfUploads/${user.uid}/${sessionId}`);
    const session = (await sessionRef.once('value')).val();
    if (!session || session.status !== 'uploading') return jsonError('Transfert VCF introuvable ou déjà terminé.', 404, request);
    const upload = env.MSDN_VCF_BUCKET.resumeMultipartUpload(session.objectKey, session.r2UploadId);

    if (operation === 'abort') {
      await upload.abort();
      await sessionRef.remove();
      return json({ ok:true, message:'Transfert interrompu.' }, 200, request);
    }
    if (operation !== 'complete') return jsonError('Action VCF inconnue.', 400, request);
    const supplied = Array.isArray(body.parts) ? body.parts : [];
    if (supplied.length !== Number(session.expectedParts)) return jsonError('Tous les morceaux du fichier doivent être envoyés avant la finalisation.', 409, request);
    const parts = supplied.map(item => ({ partNumber:Number(item?.partNumber), etag:String(item?.etag || '') }))
      .sort((a,b) => a.partNumber - b.partNumber);
    if (parts.some((part,index) => {
      const recorded = session.parts?.[String(index + 1)];
      const expectedBytes = Math.min(PART_BYTES, Number(session.sizeBytes) - index * PART_BYTES);
      return part.partNumber !== index + 1 || !part.etag || !recorded || recorded.etag !== part.etag || Number(recorded.sizeBytes) !== expectedBytes;
    })) return jsonError('Un ou plusieurs morceaux sont absents ou ne correspondent pas au transfert.', 409, request);
    const saved = await upload.complete(parts);
    const object = await env.MSDN_VCF_BUCKET.head(session.objectKey);
    if (!object || Number(object.size) !== Number(session.sizeBytes)) {
      await env.MSDN_VCF_BUCKET.delete(session.objectKey);
      await sessionRef.remove();
      return jsonError('Le fichier stocké ne correspond pas à la taille annoncée.', 409, request);
    }
    const previous = (await db.ref(`${ROOT}/publicConfig/vcfSharedFile`).once('value')).val() || {};
    const now = Date.now();
    const metadata = {
      fileName:session.fileName, title:session.title, objectKey:session.objectKey,
      sizeBytes:Number(object.size), contactCount:Number(session.contactCount),
      updatedAt:now, updatedBy:user.uid, storage:'cloudflare-r2', version:3
    };
    await db.ref(`${ROOT}/publicConfig/vcfSharedFile`).set(metadata);
    await sessionRef.remove();
    if (previous.objectKey && previous.objectKey !== session.objectKey && String(previous.objectKey).startsWith('vcf/')) {
      try { await env.MSDN_VCF_BUCKET.delete(previous.objectKey); } catch (error) { console.warn('Ancien VCF R2 non supprimé', String(error?.message || error).slice(0,120)); }
    }
    await appendAudit({ uid:user.uid, action:'msdn.vcf_shared.publish', targetType:'vcf_shared_file', targetId:'vcfSharedFile', details:{ contactCount:session.contactCount, sizeBytes:session.sizeBytes, objectKey:session.objectKey, multipartEtag:saved?.etag || '' } });
    return json({ ok:true, message:`Carnet VCF publié : ${Number(session.contactCount).toLocaleString('fr-FR')} contacts disponibles pour les membres.`, file:metadata }, 200, request);
  } catch (error) {
    return handleError(error, request);
  }
}
