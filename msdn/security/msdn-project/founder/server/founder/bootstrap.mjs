import { appendAudit, emailKey, getAccess, getDb, handleError, json, methodGuard, requireAuth } from './_shared.mjs';
import { findLegacyCofounder, findLegacyRoleByUid } from './legacy-bridge.mjs';
import { normalizeInvitationEmail, selectInvitationForUser } from './invitations.mjs';
import { FOUNDER_UID } from '../_team.js';

export default async function handler(request) {
  const guard = methodGuard(request, ['POST']);
  if (guard) return guard;
  try {
    const user = await requireAuth(request);
    const db = getDb();
    if (user.email_verified !== true) return json({ error: 'Vérifie ton adresse e-mail Firebase avant d’ouvrir le Founder Center.' }, 403, request);
    const ownerUid = String(process.env.FOUNDER_OWNER_UID || process.env.ADMIN_UID || process.env.FOUNDER_UID || FOUNDER_UID).trim();

    let access = await getAccess(user.uid);
    if (user.uid === ownerUid) {
      const wasOwner = access?.role === 'owner';
      access = {
        uid: user.uid,
        displayName: process.env.FOUNDER_OWNER_NAME || user.name || user.email || 'Fondateur principal',
        email: user.email || '',
        role: 'owner',
        title: 'Fondateur principal',
        department: 'direction',
        permissions: ['*'],
        status: 'active',
        createdAt: access?.createdAt || Date.now(),
        updatedAt: Date.now()
      };
      await db.ref(`founderCenter/access/${user.uid}`).set(access);
      if (user.email) await db.ref(`founderCenter/emailIndex/${emailKey(user.email)}`).set(user.uid);
      if (!wasOwner) {
        await appendAudit({ uid: user.uid, action: 'owner_bootstrap', targetType: 'access', targetId: user.uid });
      }
    } else if (user.legacyCofounder === true || user.cofounder === true) {
      const legacy = await findLegacyCofounder(db, user.uid, user.legacyUsername || '');
      if (!legacy) return json({ error: 'Compte cofondateur historique introuvable, désactivé ou sans permission active. Demande au fondateur principal de vérifier ton accès.' }, 403, request);
      if (!access) {
        access = {
          uid: user.uid,
          displayName: String(legacy.account.name || legacy.role?.name || 'Cofondateur').slice(0, 120),
          email: String(legacy.account.email || legacy.role.email || user.email || ''),
          role: 'cofounder',
          title: String(legacy.role?.title || legacy.role?.role || 'Cofondateur').slice(0, 100),
          department: String(legacy.role?.department || 'general').slice(0, 60),
          permissions: legacy.permissions,
          status: 'active',
          legacy: true,
          legacyUsername: legacy.username,
          legacyRoot: legacy.accountRoot === '' ? 'root' : 'msdn/v3',
          legacyRoleRoot: legacy.roleRoot === '' ? 'root' : 'msdn/v3',
          createdAt: Number(legacy.role?.createdAt || legacy.account.createdAt) || Date.now(),
          updatedAt: Date.now()
        };
        await db.ref(`founderCenter/access/${user.uid}`).set(access);
        await appendAudit({ uid: user.uid, action: 'legacy_cofounder_imported', targetType: 'team_member', targetId: user.uid, details: { username: legacy.username, permissionCount: legacy.permissions.length } });
      } else {
        if (access.status !== 'active') return json({ error: 'Ton accès Founder Center est suspendu ou retiré. Contacte le fondateur principal.' }, 403, request);
        if (access.legacy === true && (!Array.isArray(access.permissions) || access.permissions.length === 0)) {
          access = { ...access, permissions: legacy.permissions, legacyUsername: legacy.username, updatedAt: Date.now() };
          await db.ref(`founderCenter/access/${user.uid}`).update({ permissions: legacy.permissions, legacyUsername: legacy.username, updatedAt: access.updatedAt });
        }
        if (access.legacy !== true) {
          access = { ...access, legacy: true, legacyUsername: legacy.username, updatedAt: Date.now() };
          await db.ref(`founderCenter/access/${user.uid}`).update({ legacy: true, legacyUsername: legacy.username, updatedAt: access.updatedAt });
        }
      }
    } else if (!access) {
      // Ancienne connexion V63 : le membre de l'équipe s'authentifie avec son
      // compte Firebase habituel. Son UID doit avoir un adminRoles actif.
      // Cela ne crée aucun accès à partir d'un simple e-mail ou d'un compte membre.
      const legacyRole = await findLegacyRoleByUid(db, user.uid);
      if (legacyRole) {
        const role = legacyRole.role || {};
        access = {
          uid: user.uid,
          displayName: String(role.name || user.name || user.email || 'Cofondateur').slice(0, 120),
          email: String(role.email || user.email || ''),
          role: 'cofounder',
          title: String(role.title || role.role || 'Cofondateur').slice(0, 100),
          department: String(role.department || 'general').slice(0, 60),
          permissions: legacyRole.permissions,
          status: 'active',
          legacy: true,
          legacyUsername: String(role.username || role.login || ''),
          legacyRoleRoot: legacyRole.roleRoot === '' ? 'root' : 'msdn/v3',
          createdAt: Number(role.createdAt) || Date.now(),
          updatedAt: Date.now()
        };
        await db.ref(`founderCenter/access/${user.uid}`).set(access);
        await appendAudit({ uid: user.uid, action: 'legacy_firebase_role_imported', targetType: 'team_member', targetId: user.uid, details: { permissionCount: legacyRole.permissions.length } });
      } else {
        const email = normalizeInvitationEmail(user.email);
        if (!email) return json({ error: 'Le compte Firebase doit disposer d’une adresse e-mail.' }, 403, request);
        if (!user.email_verified) return json({ error: 'Vérifie ton adresse e-mail Firebase avant de réclamer ton invitation.' }, 403, request);

        // Vérifier d'abord l'index : une adresse ne peut pas être déplacée vers un autre UID.
        const indexRef = db.ref(`founderCenter/emailIndex/${emailKey(email)}`);
        const existingIndex = await indexRef.once('value');
        if (existingIndex.exists() && existingIndex.val() !== user.uid) {
          return json({ error: 'Cette adresse e-mail est déjà rattachée à un autre compte Founder Center. Le fondateur principal doit vérifier le rattachement.' }, 409, request);
        }

        // Les anciennes versions ont parfois stocké l'invitation sous une clé non canonique.
        // La valeur de l'adresse dans la fiche est l'identité stable ; on ne déplace pas la fiche.
        const invitationsSnapshot = await db.ref('founderCenter/invites').once('value');
        const selected = selectInvitationForUser(invitationsSnapshot.val() || {}, email, user.uid);
        if (selected.error) {
          const status = selected.error.startsWith('Aucune invitation') ? 403 : 409;
          return json({ error: selected.error }, status, request);
        }
        const inviteRef = db.ref(`founderCenter/invites/${selected.key}`);
        let invite = selected.invite;
        let newlyClaimed = false;
        if (!selected.alreadyClaimed) {
          const result = await inviteRef.transaction(current => {
            if (!current || String(current.status || '').toLowerCase() !== 'pending') return;
            if (normalizeInvitationEmail(current.email || current.emailAddress || current.invitedEmail) !== email) return;
            return { ...current, status: 'claimed', claimedUid: user.uid, claimedAt: Date.now(), updatedAt: Date.now() };
          });
          if (!result.committed) return json({ error: 'Cette invitation vient d’être modifiée. Actualise la page et réessaie.' }, 409, request);
          invite = result.snapshot.val();
          newlyClaimed = true;
        }
        const accessRef = db.ref(`founderCenter/access/${user.uid}`);
        const existingAccess = await accessRef.once('value');
        if (existingAccess.exists() && existingAccess.val()?.status !== 'active') {
          if (newlyClaimed) await inviteRef.update({ status: 'pending', claimedUid: null, claimedAt: null, updatedAt: Date.now() });
          return json({ error: 'Ce compte possède déjà un accès suspendu. Le fondateur principal doit le réactiver.' }, 403, request);
        }
        access = {
          uid: user.uid,
          displayName: invite.displayName || user.name || email,
          email,
          role: invite.role || 'collaborator',
          title: invite.title || invite.role || 'Collaborateur',
          department: invite.department || 'general',
          photoUrl: invite.photoUrl || '',
          bio: invite.bio || '',
          permissions: Array.isArray(invite.permissions) ? invite.permissions : [],
          status: 'active',
          invitedBy: invite.invitedBy || '',
          createdAt: Number(invite.createdAt) || Date.now(),
          updatedAt: Date.now()
        };
        try {
          // L'index peut avoir été créé par une requête concurrente ; on le relit avant écriture.
          const indexNow = await indexRef.once('value');
          if (indexNow.exists() && indexNow.val() !== user.uid) throw new Error('Cette adresse e-mail est déjà rattachée à un autre compte Founder Center.');
          await accessRef.set(access);
          await indexRef.set(user.uid);
          await appendAudit({ uid: user.uid, action: selected.alreadyClaimed ? 'invitation_claim_recovered' : 'invitation_claimed', targetType: 'team_member', targetId: user.uid, details: { email, invitationKey: selected.key } });
        } catch (error) {
          if (newlyClaimed) {
            const current = (await inviteRef.once('value')).val();
            if (current?.claimedUid === user.uid) await inviteRef.update({ status: 'pending', claimedUid: null, claimedAt: null, updatedAt: Date.now() });
          }
          throw error;
        }
      }
    }
    if (!access || access.status !== 'active') return json({ error: 'Ton accès est suspendu ou non autorisé.' }, 403, request);
    return json({ ok: true, access: { ...access, uid: user.uid }, user: { uid: user.uid, email: user.email || '', name: user.name || '' } }, 200, request);
  } catch (error) { return handleError(error, request); }
}
