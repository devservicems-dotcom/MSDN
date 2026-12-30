import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDb, json } from './founder/_shared.mjs';
import { sendMail, escHtml } from './founder/_mail.mjs';
import { hitRateLimit } from './_ratelimit.js';
import { verifyLinkKey, createVerifyToken, handleVerifyLink } from './_verify-link.js';

const APP_URL = 'https://msdn-fondateur.msdigitalnetwork.workers.dev/';
const LOGO_URL = 'https://msdigitalnetwork.site/icons/icon-192.png';
const settings = { url: APP_URL, handleCodeInApp: false };
const clean = (v, n = 254) => String(v ?? '').trim().slice(0, n);
function app() {
  if (getApps().length) return getApps()[0];
  const raw = clean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON, 20000);
  const databaseURL = clean(process.env.FIREBASE_DATABASE_URL, 300);
  if (!raw || !databaseURL) throw new Error('FIREBASE_CONFIG_MISSING');
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
function mail(title, intro, link, label, note = '') {
  const safeLink = escHtml(link);
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(title)}</title></head><body style="margin:0;padding:24px 12px;background:#f1f5fc;font-family:Arial,Helvetica,sans-serif;color:#0b1f44"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5fc"><tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden"><tr><td style="background:#0b1f44;padding:28px 24px;text-align:center"><img src="${LOGO_URL}" width="64" height="64" alt="MS Digital Network" style="display:block;margin:0 auto 12px;border-radius:14px"><div style="color:#b9d4f8;font-weight:700;letter-spacing:.16em;font-size:12px">MS DIGITAL NETWORK</div></td></tr><tr><td style="padding:30px 26px 12px"><h1 style="margin:0 0 14px;color:#0b1f44;font-size:24px;line-height:1.25">${escHtml(title)}</h1><p style="margin:0 0 18px;font-size:15px;line-height:1.65;color:#0b1f44">${escHtml(intro)}</p><table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:24px auto"><tr><td bgcolor="#155eef" style="border-radius:10px"><a href="${safeLink}" style="display:inline-block;padding:14px 24px;color:#ffffff;font-weight:bold;text-decoration:none">${escHtml(label)}</a></td></tr></table><div style="margin:0 0 18px;padding:14px 16px;background:#f1f5fc;border:1px solid #b9d4f8;border-radius:10px;color:#0b1f44;font-size:13px;line-height:1.6;overflow-wrap:anywhere"><b>Le bouton ne fonctionne pas ?</b><br>Copie ce lien dans ton navigateur :<br><a href="${safeLink}" style="color:#155eef;word-break:break-all">${safeLink}</a></div>${note ? `<div style="margin:8px 0 18px;padding:14px 16px;background:#b9d4f8;border-left:4px solid #155eef;border-radius:8px;color:#0b1f44;font-size:13px;line-height:1.55">${escHtml(note)}</div>` : ''}</td></tr><tr><td style="background:#0b1f44;padding:20px 24px;text-align:center;color:#b9d4f8;font-size:12px;line-height:1.6">Message automatique de MS DIGITAL NETWORK<br><span style="color:#b9d4f8">© 2026 MS DIGITAL NETWORK. Tous droits réservés.</span></td></tr></table><p style="max-width:560px;margin:14px auto 0;text-align:center;color:#0b1f44;font-size:12px">Si tu n'es pas à l'origine de cette demande, ignore cet e-mail et ne partage aucun lien ni code.</p></td></tr></table></body></html>`;
  return { html, text: `MS DIGITAL NETWORK — ${title}\n\n${intro}\n\nLien : ${link}\n\n${note}\n\n© 2026 MS DIGITAL NETWORK. Tous droits réservés.`, subject: `MSDN — ${title}` };
}
export default async function handler(req) {
  // Lien de vérification MSDN ouvert depuis l'e-mail : page de confirmation (GET) puis validation (POST).
  let confirmUrl = null;
  try { confirmUrl = new URL(req.url); } catch { confirmUrl = null; }
  if (confirmUrl?.searchParams.has('confirm') && ['GET', 'HEAD', 'POST'].includes(req.method)) {
    try { return await handleVerifyLink(req, { auth: getAuth(app()), key: verifyLinkKey(process.env.FIREBASE_SERVICE_ACCOUNT_JSON), returnUrl: APP_URL + 'fondateur/' }); }
    catch (error) {
      console.error('founder auth-email confirm', String(error?.code || error?.message || 'CONFIRM_FAILED').slice(0, 100));
      return new Response('La vérification est momentanément indisponible. Réessaie dans quelques minutes.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
    }
  }
  if (req.method !== 'POST') return json({ ok: false, message: 'Méthode non autorisée.' }, 405, req);
  try {
    const auth = getAuth(app()), db = getDb(), body = await req.json().catch(() => ({}));
    if (body.action === 'reset') {
      const email = clean(body.email).toLowerCase();
      const generic = 'Si un compte correspond à cette adresse, un lien de réinitialisation pourra être envoyé.';
      if (!/^\S+@\S+\.\S{2,}$/.test(email)) return json({ ok: true, message: generic }, 200, req);
      try {
        const link = await auth.generatePasswordResetLink(email, settings);
        const message = mail('Réinitialise ton mot de passe', 'Une demande de réinitialisation a été reçue pour ton compte MS Digital Network.', link, 'Réinitialiser mon mot de passe', 'Si tu n’es pas à l’origine de cette demande, ignore ce message.');
        const sent = await sendMail({ to: email, ...message });
        if (!sent?.ok || !sent?.id) throw new Error(sent?.error || 'MAIL_SEND_FAILED');
        return json({ ok: true, message: 'Gmail a accepté l’envoi du lien de réinitialisation. Vérifie aussi tes courriers indésirables.' }, 200, req);
      } catch (error) {
        if (error?.code === 'auth/user-not-found') return json({ ok: true, message: generic }, 200, req);
        throw error;
      }
    }
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ ok: false, message: 'Connexion requise.' }, 401, req);
    let user;
    try { user = await auth.verifyIdToken(token, true); }
    catch (tokenError) {
      if (/id-token-expired|id-token-revoked|argument-error|invalid-id-token|user-disabled|user-not-found/.test(String(tokenError?.code || ''))) throw tokenError;
      user = await auth.verifyIdToken(token);
    }
    if (!user.email) return json({ ok: false, message: 'Adresse absente.' }, 422, req);
    if (body.action === 'verification') {
      const current = await auth.getUser(user.uid);
      if (current.emailVerified) return json({ ok: true, alreadyVerified: true, message: 'Cette adresse est déjà vérifiée.' }, 200, req);
      const limit = await hitRateLimit(db, 'founderVerificationEmail', user.uid, { limit: 3, windowMs: 900000 });
      if (!limit.allowed) return json({ ok: false, code: 'RATE_LIMIT', retryAfterMs: limit.retryAfterMs, message: 'Trop de demandes. Attends quelques minutes avant de renvoyer l’e-mail.' }, 429, req);
      // Lien Firebase en premier ; s'il est refusé (limite « trop de demandes », domaine, panne), l'e-mail part
      // quand même avec un lien signé par MSDN. Avant ce repli, tout refus de Firebase empêchait l'envoi.
      let link;
      try { link = await auth.generateEmailVerificationLink(current.email, settings); }
      catch (linkError) {
        if (String(linkError?.code || '').includes('user-not-found')) throw linkError;
        console.warn('founder auth-email firebase link refused, MSDN link used', String(linkError?.code || linkError?.message || 'LINK_FAILED').slice(0, 80));
        const token = createVerifyToken(verifyLinkKey(process.env.FIREBASE_SERVICE_ACCOUNT_JSON), { uid: current.uid, email: current.email, app: 'founder' });
        link = `${APP_URL}fondateur/fn/auth-email?confirm=${token}`;
      }
      const message = mail('Vérifie ton adresse e-mail', `Bienvenue${body.name ? ` ${clean(body.name, 100)}` : ''} chez MSDN. Confirme ton adresse pour activer ton accès.`, link, 'Vérifier mon adresse e-mail', 'Ce lien est personnel et ne doit jamais être partagé.');
      const sent = await sendMail({ to: current.email, ...message });
      if (!sent?.ok || !sent?.id) throw new Error(sent?.error || 'MAIL_SEND_FAILED');
    } else if (body.action === 'welcome') {
      const message = mail('Bienvenue dans MSDN', `Ton compte MS DIGITAL NETWORK${body.name ? ` (${clean(body.name, 100)})` : ''} a été créé.`, APP_URL, 'Ouvrir mon espace', 'La vérification de ton adresse e-mail reste nécessaire pour les fonctions qui l’exigent.');
      const sent = await sendMail({ to: user.email, ...message });
      if (!sent?.ok || !sent?.id) throw new Error(sent?.error || 'MAIL_SEND_FAILED');
    } else return json({ ok: false, message: 'Action inconnue.' }, 400, req);
    return json({ ok: true, message: 'Gmail a accepté l’envoi du message.' }, 200, req);
  } catch (error) {
    console.error('founder auth-email', String(error?.message || error).slice(0, 160));
    const code = String(error?.code || error?.message || 'EMAIL_ERROR').replace(/[^A-Za-z0-9_\/ .:-]/g, '').slice(0, 80);
    return json({ ok: false, code, message: 'E-mail indisponible pour le moment (code : ' + code + '). Vérifie la connexion Gmail du Worker Fondateur.' }, 502, req);
  }
}
