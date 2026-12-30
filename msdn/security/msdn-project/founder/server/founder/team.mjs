import { ALLOWED_ROLES, appendAudit, cleanText, emailKey, getAdminAuth, getDb, cleanPermissions, validUid, isHttpUrl, handleError, json, methodGuard, readBody, requireAccess } from './_shared.mjs';
import { pushToUid } from '../_push-helper.js';
import { resolvePermissionChange } from './policy.mjs';
import { founderToLegacyPermissions, importLegacyCofounders } from './legacy-bridge.mjs';
import { normalizeInvitationEmail, findInvitationCandidates } from './invitations.mjs';
import { sendMail, escHtml } from './_mail.mjs';
import { rebuildPublicTeam } from './public-team.mjs';

const FOUNDER_URL = 'https://msdn-fondateur.msdigitalnetwork.workers.dev';
function invitationLink() {
  const configured = String(process.env.FOUNDER_URL || FOUNDER_URL).trim();
  try { const url = new URL(configured); if (url.protocol === 'https:') return url.href.replace(/\/$/, ''); } catch {}
  return FOUNDER_URL;
}
function invitationMail({ invite, email }) {
  const link = invitationLink();
  const name = cleanText(invite.displayName, 120) || 'Membre MSDN';
  const title = cleanText(invite.title || invite.role, 100) || 'membre de l’équipe';
  return {
    to: email,
    subject: 'Invitation à rejoindre MS Digital Network — Founder Center',
    html: `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Invitation MSDN Founder Center</title></head><body style="margin:0;padding:24px 12px;background:#eef3fa;font-family:Arial,Helvetica,sans-serif;color:#183153"><div style="display:none;max-height:0;overflow:hidden;opacity:0">Invitation personnelle à rejoindre le Founder Center de MS Digital Network.</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#eef3fa"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid #d9e4f2;border-radius:20px;overflow:hidden"><tr><td align="center" style="background:#0b2454;padding:28px 20px"><img src="https://msdn-membres.msdigitalnetwork.workers.dev/icons/icon-192.png" width="64" height="64" alt="Logo MS Digital Network" style="display:block;width:64px;height:64px;margin:0 auto 12px;border:0;border-radius:15px"><div style="font-size:13px;font-weight:800;letter-spacing:3px;color:#f4f8ff">MS DIGITAL NETWORK</div><div style="font-size:11px;letter-spacing:2px;color:#bcd0ee;margin-top:6px">FOUNDER CENTER</div></td></tr><tr><td style="padding:30px 26px 24px"><p style="margin:0 0 8px;color:#2563eb;font-size:12px;font-weight:800;letter-spacing:1.5px">INVITATION OFFICIELLE</p><h1 style="margin:0 0 16px;font-size:25px;line-height:1.25;color:#102b52">Rejoins l’équipe MSDN</h1><p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:#334b68">Bonjour ${escHtml(name)},</p><p style="margin:0 0 18px;font-size:15px;line-height:1.7;color:#334b68">Tu es invité(e) à rejoindre le Founder Center de MS Digital Network en tant que <strong style="color:#102b52">${escHtml(title)}</strong>.</p><p style="margin:0 0 22px;padding:13px 15px;background:#f1f6ff;border:1px solid #dce8fa;border-radius:12px;font-size:14px;line-height:1.6;color:#334b68">Adresse à utiliser pour ton compte :<br><strong style="color:#102b52;overflow-wrap:anywhere">${escHtml(email)}</strong></p><table role="presentation" align="center" cellspacing="0" cellpadding="0" border="0" style="margin:0 auto 22px"><tr><td align="center" bgcolor="#155eef" style="border-radius:12px"><a href="${escHtml(link)}" style="display:inline-block;padding:15px 26px;color:#ffffff;text-decoration:none;font-size:15px;font-weight:800">Ouvrir le Founder Center</a></td></tr></table><p style="margin:0 0 12px;padding:14px;background:#f7f9fc;border:1px solid #e1e8f2;border-radius:12px;color:#536781;font-size:12px;line-height:1.65;overflow-wrap:anywhere">Si le bouton ne fonctionne pas, copie ce lien dans ton navigateur :<br><a href="${escHtml(link)}" style="color:#155eef;word-break:break-all">${escHtml(link)}</a></p><p style="margin:0;color:#6b7f98;font-size:12px;line-height:1.6">Utilise exactement l’adresse indiquée ci-dessus. Si tu n’attendais pas cette invitation, ignore ce message.</p></td></tr><tr><td align="center" style="background:#0b2454;padding:18px 20px;color:#c5d5ec;font-size:11px;line-height:1.7">Message automatique de MS DIGITAL NETWORK<br><span style="color:#9fc2ff">© 2026 MS DIGITAL NETWORK · Tous droits réservés.</span></td></tr></table></td></tr></table></body></html>`,
    text: `MS DIGITAL NETWORK — Invitation Founder Center\n\nBonjour ${name}, tu es invité(e) à rejoindre l’équipe MSDN en tant que ${title}.\nAdresse à utiliser : ${email}\nOuvrir le Founder Center : ${link}\n\nSi tu n’attendais pas cette invitation, ignore ce message.`
  };
}
async function sendInvitationEmail(invite, email) {
  return sendMail({ ...invitationMail({ invite, email }), role: 'officiel' });
}

async function handlerCore(request) {
  const guard = methodGuard(request, ['GET', 'POST', 'PATCH']);
  if (guard) return guard;
  try {
    const body = request.method === 'GET' ? {} : await readBody(request);
    const patchAction = cleanText(body.action, 30);
    const neededPermission = request.method === 'GET' ? 'team.read' : request.method === 'POST' || patchAction === 'resend-invite' ? 'team.invite' : 'team.manage';
    const { user, owner, access } = await requireAccess(request, neededPermission);
    const db = getDb();
    if (request.method === 'GET') {
      if (owner) await importLegacyCofounders(db);
      const [accessSnap, inviteSnap] = await Promise.all([
        db.ref('founderCenter/access').once('value'),
        db.ref('founderCenter/invites').once('value')
      ]);
      return json({ members: Object.values(accessSnap.val() || {}), invitations: Object.entries(inviteSnap.val() || {}).map(([key, invite]) => ({ ...invite, key })) }, 200, request);
    }
    if (request.method === 'POST') {
      const email = normalizeInvitationEmail(cleanText(body.email, 180));
      const displayName = cleanText(body.displayName, 120);
      const role = cleanText(body.role, 40);
      const department = cleanText(body.department, 60) || 'general';
      const title = cleanText(body.title, 100) || role;
      const photoUrl = cleanText(body.photoUrl, 1000);
      const bio = cleanText(body.bio, 600);
      if (photoUrl && (!isHttpUrl(photoUrl) || !photoUrl.startsWith('https://res.cloudinary.com/'))) return json({ error: 'La photo doit être une URL HTTPS Cloudinary valide.' }, 400, request);
      if (!/^\S+@\S+\.\S+$/.test(email)) return json({ error: 'Adresse e-mail invalide.' }, 400, request);
      if (!displayName) return json({ error: 'Le nom complet est obligatoire.' }, 400, request);
      if (!ALLOWED_ROLES.has(role) || role === 'owner') return json({ error: 'Rôle non autorisé. Le rôle propriétaire ne peut pas être attribué par invitation.' }, 400, request);
      const permissions = resolvePermissionChange([], body.permissions, access, owner);
      const key = emailKey(email);
      const [emailIndex, allInvites] = await Promise.all([
        db.ref(`founderCenter/emailIndex/${key}`).once('value'),
        db.ref('founderCenter/invites').once('value')
      ]);
      if (emailIndex.exists()) return json({ error: 'Un compte de l’équipe utilise déjà cette adresse e-mail.' }, 409, request);
      // Empêche les doublons même si une invitation historique utilise une clé
      // Firebase différente de la clé canonique calculée à partir de l'e-mail.
      const existingMatches = findInvitationCandidates(allInvites.val() || {}, email);
      const activeMatch = existingMatches.find(({ invite }) => ['pending', 'claimed'].includes(String(invite.status || '').toLowerCase()));
      if (activeMatch) {
        const statusText = String(activeMatch.invite.status || '').toLowerCase() === 'claimed' ? 'déjà associée à un compte' : 'déjà en attente';
        return json({ error: `Une invitation pour cette adresse est ${statusText}. Modifie ou vérifie l’invitation existante au lieu d’en créer une deuxième.`, invitationKey: activeMatch.key, status: activeMatch.invite.status }, 409, request);
      }
      const ref = db.ref(`founderCenter/invites/${key}`);
      const invite = { email, displayName, role, title, department, permissions, photoUrl, bio, status: 'pending', invitedBy: user.uid, createdAt: Date.now(), updatedAt: Date.now() };
      await ref.set(invite);
      await appendAudit({ uid: user.uid, action: 'team_invited', targetType: 'invitation', targetId: key, details: { email, role } });
      // L’e-mail est envoyé même si le compte Firebase existe déjà ; on ajoute aussi une notification interne.
      let existing = null, notification = { ok: false };
      try { existing = await getAdminAuth().getUserByEmail(email).catch(() => null); } catch {}
      if (existing) {
        try {
          const invitationMessage = `${user.name || 'Le fondateur'} t’a invité comme ${invite.title || invite.role}. Ouvre l’espace Fondateur pour accepter.`;
          await db.ref(`msdn/v3/notifications/${existing.uid}`).push({
            title: 'Invitation Founder Center', message: invitationMessage, createdAt: Date.now(), read: false
          });
          await pushToUid(db, existing.uid, { title: 'Invitation Founder Center', body: invitationMessage.slice(0, 160), url: '/fondateur/' }).catch(() => {});
          notification = { ok: true };
        } catch (error) {
          notification = { ok: false, error: String(error?.code || 'NOTIFICATION_FAILED').slice(0, 80) };
        }
      }
      let delivery;
      try {
        const mail = await sendInvitationEmail(invite, email);
        delivery = { mode: 'email', ok: mail?.ok === true, error: mail?.error || '', notification };
      } catch (error) {
        delivery = { mode: 'email', ok: false, error: String(error?.code || error?.message || 'EMAIL_SEND_FAILED').slice(0, 100), notification };
      }
      const note = delivery.ok
        ? `Invitation enregistrée et e-mail envoyé${existing && notification.ok ? ' ; notification interne également créée' : ''}.`
        : `Invitation enregistrée, mais l’e-mail n’a pas été envoyé. ${delivery.error || 'Reconnecte Gmail dans les paramètres du Founder Center.'} Tu peux réessayer avec le bouton « Renvoyer l’e-mail ». `;
      return json({ ok: true, invitation: invite, delivery, note }, 201, request);
    }
    const action = cleanText(body.action, 30);
    if (['resend-invite', 'cancel-invite', 'delete-invite'].includes(action)) {
      const invitationKey = cleanText(body.invitationKey, 180);
      if (!/^[A-Za-z0-9_-]{1,180}$/.test(invitationKey)) return json({ error: 'Clé d’invitation invalide.' }, 400, request);
      if (action === 'delete-invite' && !owner) return json({ error: 'Seul le fondateur principal peut supprimer définitivement une invitation.' }, 403, request);
      const inviteRef = db.ref(`founderCenter/invites/${invitationKey}`);
      const inviteSnap = await inviteRef.once('value');
      if (!inviteSnap.exists()) return json({ error: 'Invitation introuvable. Actualise la liste.' }, 404, request);
      const invite = inviteSnap.val() || {};
      const status = String(invite.status || '').toLowerCase();
      if (status !== 'pending') return json({ error: status === 'claimed' ? 'Cette invitation est déjà associée à un compte ; retire l’accès depuis la fiche du membre.' : 'Cette invitation n’est plus en attente.' }, 409, request);
      const email = normalizeInvitationEmail(invite.email || invite.emailAddress || invite.invitedEmail);
      if (!/^\S+@\S+\.\S+$/.test(email)) return json({ error: 'Adresse e-mail invalide dans cette invitation.' }, 422, request);
      if (action === 'resend-invite') {
        const mail = await sendInvitationEmail(invite, email);
        if (!mail?.ok) return json({ ok: false, error: mail?.error || 'Gmail n’a pas confirmé l’envoi. Reconnecte la messagerie puis réessaie.' }, 503, request);
        await inviteRef.update({ lastSentAt: Date.now(), lastSentBy: user.uid, updatedAt: Date.now(), lastDeliveryStatus: 'sent' });
        await appendAudit({ uid: user.uid, action: 'team_invitation_resent', targetType: 'invitation', targetId: invitationKey, details: { email } });
        return json({ ok: true, message: `E-mail d’invitation renvoyé à ${email}.` }, 200, request);
      }
      const now = Date.now();
      if (action === 'cancel-invite') {
        await inviteRef.update({ status: 'cancelled', cancelledAt: now, cancelledBy: user.uid, updatedAt: now });
        await appendAudit({ uid: user.uid, action: 'team_invitation_cancelled', targetType: 'invitation', targetId: invitationKey, details: { email } });
        return json({ ok: true, message: 'Invitation annulée. Elle ne peut plus être réclamée.' }, 200, request);
      }
      await inviteRef.remove();
      await appendAudit({ uid: user.uid, action: 'team_invitation_deleted', targetType: 'invitation', targetId: invitationKey, details: { email } });
      return json({ ok: true, message: 'Invitation supprimée de la liste.' }, 200, request);
    }
    if (action === 'attach-invite') {
      if (!owner) return json({ error: 'Seul le fondateur principal peut associer un compte Firebase à une invitation.' }, 403, request);
      const invitationKey = cleanText(body.invitationKey, 180);
      if (!/^[A-Za-z0-9_-]{1,180}$/.test(invitationKey)) return json({ error: 'Clé d’invitation invalide.' }, 400, request);
      const inviteRef = db.ref(`founderCenter/invites/${invitationKey}`);
      const inviteSnap = await inviteRef.once('value');
      if (!inviteSnap.exists()) return json({ error: 'Invitation introuvable. Actualise la liste avant de réessayer.' }, 404, request);
      let invite = inviteSnap.val() || {};
      const email = normalizeInvitationEmail(invite.email || invite.emailAddress || invite.invitedEmail);
      if (!/^\S+@\S+\.\S+$/.test(email)) return json({ error: 'Cette invitation ne contient pas une adresse e-mail valide.' }, 422, request);
      const matches = findInvitationCandidates((await db.ref('founderCenter/invites').once('value')).val() || {}, email);
      if (matches.length !== 1 || matches[0].key !== invitationKey) return json({ error: 'Plusieurs invitations utilisent cette adresse. Corrige les doublons avant de rattacher un compte.' }, 409, request);
      let firebaseUser;
      try { firebaseUser = await getAdminAuth().getUserByEmail(email); }
      catch (error) {
        if (error?.code === 'auth/user-not-found') return json({ error: 'Aucun compte Firebase ne possède cette adresse. Le cofondateur doit d’abord créer son compte depuis l’invitation.' }, 404, request);
        throw error;
      }
      if (!firebaseUser.emailVerified) return json({ error: 'Le compte existe, mais son adresse e-mail n’est pas encore vérifiée. Demande au cofondateur de vérifier son e-mail puis réessaie.' }, 409, request);
      const uid = String(firebaseUser.uid || '');
      if (!validUid(uid)) return json({ error: 'UID Firebase invalide pour ce compte.' }, 422, request);
      const indexRef = db.ref(`founderCenter/emailIndex/${emailKey(email)}`);
      const indexSnap = await indexRef.once('value');
      if (indexSnap.exists() && indexSnap.val() !== uid) return json({ error: 'Cette adresse est déjà liée à un autre UID Founder Center.' }, 409, request);
      const accessRef = db.ref(`founderCenter/access/${uid}`);
      const accessSnap = await accessRef.once('value');
      const existingAccess = accessSnap.val();
      if (existingAccess && existingAccess.status !== 'active') return json({ error: 'Ce compte possède déjà un accès suspendu. Réactive-le explicitement avant de rattacher l’invitation.' }, 409, request);
      if (existingAccess && normalizeInvitationEmail(existingAccess.email) !== email) return json({ error: 'Cet UID possède déjà un accès avec une autre adresse e-mail. Aucun droit n’a été remplacé.' }, 409, request);
      const inviteStatus = String(invite.status || '').toLowerCase();
      if (inviteStatus === 'claimed' && String(invite.claimedUid || '') !== uid) return json({ error: 'Cette invitation est déjà rattachée à un autre UID. Aucun changement effectué.' }, 409, request);
      if (!['pending', 'claimed'].includes(inviteStatus)) return json({ error: 'Cette invitation n’est plus active. Crée une nouvelle invitation après vérification.' }, 409, request);
      let newlyClaimed = false;
      if (inviteStatus === 'pending') {
        const claim = await inviteRef.transaction(current => {
          if (!current || String(current.status || '').toLowerCase() !== 'pending') return;
          if (normalizeInvitationEmail(current.email || current.emailAddress || current.invitedEmail) !== email) return;
          return { ...current, status: 'claimed', claimedUid: uid, claimedAt: Date.now(), updatedAt: Date.now() };
        });
        if (!claim.committed) return json({ error: 'L’invitation vient d’être modifiée. Actualise la page et réessaie.' }, 409, request);
        invite = claim.snapshot.val() || invite;
        newlyClaimed = true;
      }
      const now = Date.now();
      const accessRecord = existingAccess || {
        uid,
        displayName: cleanText(invite.displayName, 120) || firebaseUser.displayName || email,
        email,
        role: ALLOWED_ROLES.has(invite.role) && invite.role !== 'owner' ? invite.role : 'cofounder',
        title: cleanText(invite.title, 100) || 'Cofondateur',
        department: cleanText(invite.department, 60) || 'general',
        photoUrl: cleanText(invite.photoUrl, 1000),
        bio: cleanText(invite.bio, 600),
        permissions: cleanPermissions(invite.permissions),
        status: 'active',
        invitedBy: invite.invitedBy || '',
        createdAt: Number(invite.createdAt) || now,
        updatedAt: now
      };
      try {
        await db.ref().update({
          [`founderCenter/access/${uid}`]: accessRecord,
          [`founderCenter/emailIndex/${emailKey(email)}`]: uid,
          [`founderCenter/invites/${invitationKey}/claimedUid`]: uid,
          [`founderCenter/invites/${invitationKey}/claimedAt`]: invite.claimedAt || now,
          [`founderCenter/invites/${invitationKey}/updatedAt`]: now
        });
        await appendAudit({ uid: user.uid, action: existingAccess ? 'invitation_attached_existing_access' : 'invitation_attached_existing_firebase_user', targetType: 'team_member', targetId: uid, details: { email, invitationKey, preservedExistingPermissions: Boolean(existingAccess) } });
      } catch (error) {
        if (newlyClaimed) {
          const current = (await inviteRef.once('value')).val();
          if (current?.claimedUid === uid) await inviteRef.update({ status: 'pending', claimedUid: null, claimedAt: null, updatedAt: Date.now() });
        }
        throw error;
      }
      return json({ ok: true, uid, status: 'active', message: existingAccess ? 'Le compte existant a été associé. Ses permissions actuelles ont été conservées.' : 'Le compte Firebase vérifié a été associé et les permissions de l’invitation ont été activées.' }, 200, request);
    }

    const uid = cleanText(body.uid, 128);
    if (!validUid(uid) || uid === user.uid && !owner) return json({ error: 'Membre introuvable ou action non autorisée.' }, 400, request);
    const ref = db.ref(`founderCenter/access/${uid}`);
    const snap = await ref.once('value');
    if (!snap.exists()) return json({ error: 'Membre de l’équipe introuvable.' }, 404, request);
    const current = snap.val();
    if (current.role === 'owner') return json({ error: 'Le compte propriétaire ne peut pas être modifié depuis cette page.' }, 403, request);
    if (action === 'purge') {
      // Suppression définitive de l'accès d'un cofondateur (fondateur principal seulement, confirmation « SUPPRIMER »).
      if (!owner) return json({ error: 'Seul le fondateur principal peut supprimer un cofondateur.' }, 403, request);
      if (String(body.confirm || '') !== 'SUPPRIMER') return json({ error: 'Confirmation requise : tape SUPPRIMER.' }, 400, request);
      if (uid === user.uid) return json({ error: 'Tu ne peux pas supprimer ton propre accès.' }, 400, request);
      const purgeUpdates = {
        [`founderCenter/access/${uid}`]: null,
        [`founderCenter/team/${uid}`]: null,
        [`msdn/v3/publicConfig/team/${uid}`]: null,
        [`msdn/v3/adminRoles/${uid}`]: null,
        [`adminRoles/${uid}`]: null
      };
      if (current.email) {
        const key = emailKey(current.email);
        purgeUpdates[`founderCenter/emailIndex/${key}`] = null;
        const invitationSnapshot = await db.ref('founderCenter/invites').once('value');
        for (const match of findInvitationCandidates(invitationSnapshot.val() || {}, current.email)) {
          if (String(match.invite.claimedUid || '') === uid || String(match.invite.status || '') === 'pending') purgeUpdates[`founderCenter/invites/${match.key}`] = null;
        }
      }
      if (current.legacyUsername) {
        const accountRoot = current.legacyRoot === 'root' ? '' : 'msdn/v3';
        purgeUpdates[[accountRoot, 'cofounderAccounts', current.legacyUsername].filter(Boolean).join('/')] = null;
      }
      await db.ref().update(purgeUpdates);
      // Journal minimal, sans nom ni e-mail du cofondateur supprimé.
      await appendAudit({ uid: user.uid, action: 'team_purged', targetType: 'team_member', targetId: uid, details: {} });
      return json({ ok: true, status: 'purged', note: 'Le cofondateur a été supprimé de l’équipe. Il n’apparaît plus nulle part dans le Founder Center.' }, 200, request);
    }
    if (action === 'suspend' || action === 'activate' || action === 'remove') {
      const nextStatus = action === 'suspend' ? 'suspended' : action === 'remove' ? 'removed' : 'active';
      const now = Date.now();
      const updates = {
        [`founderCenter/access/${uid}/status`]: nextStatus,
        [`founderCenter/access/${uid}/updatedAt`]: now,
        [`founderCenter/access/${uid}/updatedBy`]: user.uid
      };
      if (current.legacy === true) {
        const roleRoot = current.legacyRoleRoot === 'root' || (!current.legacyRoleRoot && current.legacyRoot === 'root') ? '' : 'msdn/v3';
        const roleBase = [roleRoot, 'adminRoles', uid].filter(Boolean).join('/');
        const enabled = action === 'activate';
        updates[`${roleBase}/status`] = enabled ? 'active' : 'disabled';
        updates[`msdn/v3/publicConfig/team/${uid}/published`] = enabled;
        if (current.legacyUsername) {
          const accountRoot = current.legacyRoot === 'root' ? '' : 'msdn/v3';
          const legacyBase = [accountRoot, 'cofounderAccounts', current.legacyUsername].filter(Boolean).join('/');
          updates[`${legacyBase}/active`] = enabled;
          updates[`${legacyBase}/enabled`] = enabled;
          updates[`${legacyBase}/status`] = enabled ? 'active' : (action === 'remove' ? 'removed' : 'disabled');
        }
      }
      if (action === 'remove' && current.email) {
        const key = emailKey(current.email);
        updates[`founderCenter/emailIndex/${key}`] = null;
        // Les invitations historiques peuvent ne pas utiliser la clé canonique.
        // Annuler l'historique lié à cet UID sans supprimer la fiche ni les preuves.
        const invitationSnapshot = await db.ref('founderCenter/invites').once('value');
        const matchingInvites = findInvitationCandidates(invitationSnapshot.val() || {}, current.email)
          .filter(({ invite }) => String(invite.claimedUid || '') === uid);
        for (const match of matchingInvites) {
          updates[`founderCenter/invites/${match.key}/status`] = 'cancelled';
          updates[`founderCenter/invites/${match.key}/updatedAt`] = now;
          updates[`founderCenter/invites/${match.key}/cancelledBy`] = user.uid;
        }
      }
      await db.ref().update(updates);
      await appendAudit({ uid: user.uid, action: `team_${action}`, targetType: 'team_member', targetId: uid, details: { legacy: current.legacy === true, username: current.legacyUsername || '' } });
      return json({ ok: true, status: nextStatus, note: 'L’accès a été mis à jour sans supprimer l’historique du compte.' }, 200, request);
    }
    if (action === 'permissions') {
      const permissions = resolvePermissionChange(current.permissions, body.permissions, access, owner);
      const updates = { [`founderCenter/access/${uid}/permissions`]: permissions, [`founderCenter/access/${uid}/updatedAt`]: Date.now(), [`founderCenter/access/${uid}/updatedBy`]: user.uid };
      if (current.legacy === true) {
        const roleRoot = current.legacyRoleRoot === 'root' || (!current.legacyRoleRoot && current.legacyRoot === 'root') ? '' : 'msdn/v3';
        const roleBase = [roleRoot, 'adminRoles', uid].filter(Boolean).join('/');
        updates[`${roleBase}/permissions`] = founderToLegacyPermissions(permissions);
      }
      await db.ref().update(updates);
      await appendAudit({ uid: user.uid, action: 'team_permissions_updated', targetType: 'team_member', targetId: uid, details: { count: permissions.length, legacy: current.legacy === true } });
      return json({ ok: true, permissions }, 200, request);
    }
    if (action === 'profile') {
      const displayName = cleanText(body.displayName, 120);
      const title = cleanText(body.title, 100);
      const department = cleanText(body.department, 60);
      const role = cleanText(body.role, 40);
      const photoUrl = cleanText(body.photoUrl, 1000);
      const bio = cleanText(body.bio, 600);
      if (photoUrl && (!isHttpUrl(photoUrl) || !photoUrl.startsWith('https://res.cloudinary.com/'))) return json({ error: 'La photo doit être une URL HTTPS Cloudinary valide.' }, 400, request);
      if (!displayName) return json({ error: 'Le nom complet est obligatoire.' }, 400, request);
      if (!ALLOWED_ROLES.has(role) || role === 'owner') return json({ error: 'Rôle non autorisé.' }, 400, request);
      if (!owner && role !== current.role) return json({ error: 'Seul le fondateur principal peut modifier la fonction ou le rôle d’un membre.' }, 403, request);
      const now = Date.now();
      const updates = {
        [`founderCenter/access/${uid}/displayName`]: displayName,
        [`founderCenter/access/${uid}/title`]: title || role,
        [`founderCenter/access/${uid}/department`]: department || 'general',
        [`founderCenter/access/${uid}/role`]: role,
        [`founderCenter/access/${uid}/bio`]: bio,
        [`founderCenter/access/${uid}/updatedAt`]: now,
        [`founderCenter/access/${uid}/updatedBy`]: user.uid,
        [`msdn/v3/publicConfig/team/${uid}/name`]: displayName,
        [`msdn/v3/publicConfig/team/${uid}/role`]: title || role,
        [`msdn/v3/publicConfig/team/${uid}/bio`]: bio,
        [`msdn/v3/publicConfig/team/${uid}/updatedAt`]: now
      };
      if (photoUrl) {
        updates[`founderCenter/access/${uid}/photoUrl`] = photoUrl;
        updates[`msdn/v3/publicConfig/team/${uid}/photoUrl`] = photoUrl;
      }
      if (current.legacy === true && current.legacyUsername) {
        const legacyRoot = current.legacyRoot === 'root' ? '' : 'msdn/v3';
        const accountBase = [legacyRoot, 'cofounderAccounts', current.legacyUsername].filter(Boolean).join('/');
        updates[`${accountBase}/name`] = displayName;
      }
      await db.ref().update(updates);
      await appendAudit({ uid: user.uid, action: 'team_profile_updated', targetType: 'team_member', targetId: uid, details: { role, department } });
      return json({ ok: true }, 200, request);
    }
    return json({ error: 'Action inconnue.' }, 400, request);
  } catch (error) { return handleError(error, request); }
}


export default async function handler(request) {
  const response = await handlerCore(request);
  if (request.method !== 'GET' && response.ok) {
    try { await rebuildPublicTeam(getDb()); } catch (e) { console.warn('Synchronisation équipe publique', e?.message || e); }
  }
  return response;
}
