/**
 * Helpers for safely resolving invitation records created by multiple
 * Founder Center versions. Historical builds used different Firebase keys;
 * the email stored in each invitation is the stable identity.
 */
export function normalizeInvitationEmail(value) {
  return String(value ?? '').normalize('NFKC').trim().toLowerCase();
}

export function findInvitationCandidates(invites, email) {
  const normalized = normalizeInvitationEmail(email);
  if (!normalized) return [];
  return Object.entries(invites && typeof invites === 'object' ? invites : {})
    .filter(([, invite]) => invite && typeof invite === 'object'
      && normalizeInvitationEmail(invite.email || invite.emailAddress || invite.invitedEmail) === normalized)
    .map(([key, invite]) => ({ key, invite }));
}

/**
 * Select exactly one pending invitation. A claimed invitation can only be
 * resumed by the same Firebase UID, making a retry after a partial write safe.
 */
export function selectInvitationForUser(invites, email, uid) {
  const matches = findInvitationCandidates(invites, email);
  const pending = matches.filter(({ invite }) => String(invite.status || '').toLowerCase() === 'pending');
  const sameUserClaim = matches.filter(({ invite }) =>
    String(invite.status || '').toLowerCase() === 'claimed' && String(invite.claimedUid || '') === String(uid || '')
  );
  const otherUserClaim = matches.filter(({ invite }) =>
    String(invite.status || '').toLowerCase() === 'claimed' && invite.claimedUid && String(invite.claimedUid) !== String(uid || '')
  );

  // Un claimed-by-other UID is always a hard conflict, even if a second pending
  // invitation exists. Never silently move a person's invitation to another UID.
  if (otherUserClaim.length) {
    return { error: 'Une invitation liée à cette adresse est déjà rattachée à un autre compte Firebase. Le fondateur principal doit vérifier le rattachement.' };
  }
  if (sameUserClaim.length > 1 || (sameUserClaim.length && pending.length)) {
    return { error: 'Plusieurs invitations sont associées à cette adresse. Le fondateur principal doit vérifier les doublons avant toute activation.' };
  }
  if (pending.length > 1) {
    return { error: 'Plusieurs invitations en attente utilisent cette adresse. Le fondateur principal doit les vérifier avant toute activation.' };
  }
  if (sameUserClaim.length === 1) return { ...sameUserClaim[0], alreadyClaimed: true };
  if (pending.length === 1) return { ...pending[0], alreadyClaimed: false };
  return { error: 'Aucune invitation active ne correspond à cette adresse e-mail.' };
}
