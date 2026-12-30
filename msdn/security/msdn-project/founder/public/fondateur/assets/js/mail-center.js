// Interface MSDN MAIL CENTER (Founder Center).
let tools;
let data = { history: [], inbox: [] };
let reply = null;
let tab = 'sent';

const esc = (v) => tools.escapeHtml(v ?? '');
const when = (at) => at ? new Date(at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
const newRequestId = () => `${Date.now()}-${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
const STATUS = { sent: 'Envoyé', failed: 'Échec', sending: 'En cours', uncertain: 'À vérifier' };

function listHtml() {
  if (tab === 'inbox') {
    if (!data.inboxEnabled) return '<p class="field-hint">Pour lire et répondre aux e-mails reçus, autorise la lecture de la boîte officielle.</p><button type="button" class="btn btn-secondary" data-mc="connect-inbox">Activer la réception</button>';
    return data.inbox.map((m, i) => `<details class="mc-item"><summary><b>${esc(m.subject || '(sans objet)')}</b><small>${esc(m.from)} · ${esc(when(m.at))}</small></summary><p>${esc(m.text)}</p>${m.replyTo ? `<button type="button" class="btn btn-secondary" data-mc="reply-inbox" data-i="${i}">Répondre</button>` : ''}</details>`).join('') || '<p class="field-hint">Aucun message reçu.</p>';
  }
  return data.history.map((m, i) => `<details class="mc-item"><summary><b>${esc(m.subject)}</b><small>${esc(m.to)} · ${esc(when(m.at))} · ${esc(STATUS[m.status] || m.status)}</small></summary><p>${esc(m.message)}</p>${m.error ? `<p class="notice notice-error">${esc(m.error)}</p>` : ''}${m.status === 'sent' ? `<button type="button" class="btn btn-secondary" data-mc="reply-sent" data-i="${i}">Répondre</button>` : m.status === 'failed' ? `<button type="button" class="btn btn-secondary" data-mc="reply-sent" data-i="${i}">Réessayer</button>` : m.status === 'uncertain' ? '<p class="field-hint">N’envoie pas une seconde fois avant d’avoir vérifié si le premier message est parti.</p><button type="button" class="btn btn-secondary" data-mc="refresh">Actualiser l’historique</button>' : ''}</details>`).join('') || '<p class="field-hint">Aucun e-mail envoyé.</p>';
}

export async function loadMailCenterPage(shared) {
  tools = shared;
  data = await tools.api('mail-center', { query: tab === 'inbox' ? '?inbox=1' : '', timeoutMs: 40000 });
  reply = null;
  const state = data.connected
    ? `<div class="notice notice-success">Connecté : ${esc(data.email)}</div>`
    : `<div class="notice notice-warning">${esc(data.notice || 'Gmail n’est pas connecté.')}</div>`;
  return `<div id="mail-center">
<style>#mail-center{display:grid;gap:16px;min-width:0}#mail-center .field{display:grid;gap:6px;margin-bottom:12px}#mail-center input,#mail-center textarea{width:100%;box-sizing:border-box;font-size:16px}#mail-center .mc-actions{display:flex;flex-wrap:wrap;gap:8px}#mail-center .mc-actions .btn{flex:1 1 140px;min-height:44px}#mail-center .mc-item{border-bottom:1px solid rgba(128,128,128,.3);padding:10px 0}#mail-center summary{cursor:pointer;overflow-wrap:anywhere}#mail-center summary small{display:block;opacity:.75}#mail-center p{white-space:pre-wrap;overflow-wrap:anywhere}</style>
<section class="panel"><div class="panel-head"><div><h3>MSDN MAIL CENTER</h3><p>Envoie tes e-mails professionnels sans quitter MSDN.</p></div></div><div class="panel-body">${state}
<div class="mc-actions"><button type="button" class="btn btn-secondary" data-mc="connect">${data.connected ? 'Reconnecter Gmail' : 'Connecter Gmail'}</button>${data.connected ? '<button type="button" class="btn btn-secondary" data-mc="disconnect">Déconnecter Gmail</button>' : ''}<button type="button" class="btn btn-secondary" data-mc="refresh">Actualiser</button></div></div></section>
<section class="panel"><div class="panel-body"><form id="mc-form" novalidate>
<p class="field-hint" id="mc-context" hidden></p>
<label class="field">Destinataire<input name="to" type="email" maxlength="254" autocomplete="off" required></label>
<label class="field">Objet<input name="subject" maxlength="180" required></label>
<label class="field">Message<textarea name="message" rows="9" maxlength="10000" required></textarea></label>
<p class="field-hint">Signature ajoutée : MS DIGITAL NETWORK (MSDN) · https://msdigitalnetwork.site</p>
<div class="mc-actions" id="mc-compose"><button type="submit" class="btn btn-pri">Envoyer</button><button type="button" class="btn btn-secondary" data-mc="clear">Effacer</button></div>
<div id="mc-confirm" hidden><p class="notice notice-warning" id="mc-summary"></p><div class="mc-actions"><button type="button" class="btn btn-pri" data-mc="confirm">Confirmer l’envoi</button><button type="button" class="btn btn-secondary" data-mc="cancel">Annuler</button></div></div>
<p id="mc-error" class="notice notice-error" role="alert" hidden></p></form></div></section>
<section class="panel"><div class="panel-body"><div class="mc-actions"><button type="button" class="btn btn-secondary" data-mc="tab-sent">Envoyés</button><button type="button" class="btn btn-secondary" data-mc="tab-inbox">Reçus</button></div><div id="mc-list">${listHtml()}</div></div></section></div>`;
}

export function bindMailCenter(root, rerender) {
  const box = root.querySelector('#mail-center');
  if (!box) return;
  const form = box.querySelector('#mc-form');
  const show = (id, visible) => { box.querySelector(id).hidden = !visible; };
  const fail = (message) => { const node = box.querySelector('#mc-error'); node.textContent = message || ''; node.hidden = !message; };
  let requestId = '';
  const editing = (locked) => { for (const f of [form.to, form.subject, form.message]) f.readOnly = locked; show('#mc-confirm', locked); show('#mc-compose', !locked); };
  const fill = (to, subject, message, context, target) => {
    editing(false); fail('');
    form.to.value = to; form.subject.value = subject; form.message.value = message; reply = target;
    const node = box.querySelector('#mc-context'); node.textContent = context; node.hidden = !context;
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const prefixed = (subject) => /^re\s*:/i.test(subject) ? subject : `Re: ${subject}`.slice(0, 180);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    fail('');
    if (!data.connected) return fail('Connecte d’abord Gmail.');
    if (!form.to.validity.valid || !form.subject.value.trim() || !form.message.value.trim()) return fail('Remplis le destinataire, l’objet et le message.');
    requestId = newRequestId();
    box.querySelector('#mc-summary').textContent = `Envoyer « ${form.subject.value.trim()} » à ${form.to.value.trim()} ?`;
    editing(true);
  });

  box.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-mc]');
    if (!button) return;
    const action = button.dataset.mc;
    try {
      if (action === 'connect' || action === 'connect-inbox') {
        button.disabled = true;
        const result = await tools.api('gmail-mail', { method: 'POST', body: { action: 'connect', inbox: action === 'connect-inbox' } });
        if (!/^https:\/\/accounts\.google\.com\//.test(result.authorizationUrl || '')) throw new Error('Adresse de connexion Google invalide.');
        location.assign(result.authorizationUrl);
      } else if (action === 'disconnect') {
        if (!window.confirm('Déconnecter et révoquer l’autorisation Gmail du compte MSDN ?')) return;
        button.disabled = true;
        const result = await tools.api('gmail-mail', { method: 'POST', body: { action: 'disconnect' } });
        tools.showToast(result.message || 'Gmail a été déconnecté.', 'success');
        await rerender();
      } else if (action === 'refresh') await rerender();
      else if (action === 'tab-sent' || action === 'tab-inbox') {
        tab = action === 'tab-inbox' ? 'inbox' : 'sent';
        if (tab === 'inbox') {
          box.querySelector('#mc-list').textContent = 'Chargement…';
          data = await tools.api('mail-center', { query: '?inbox=1', timeoutMs: 40000 });
        }
        box.querySelector('#mc-list').innerHTML = listHtml();
      } else if (action === 'reply-sent') {
        const m = data.history[Number(button.dataset.i)];
        if (m.status === 'sent') fill(m.to, prefixed(m.subject), '', `Suite du message envoyé le ${when(m.at)}`, { source: 'sent', id: m.id });
        else fill(m.to, m.subject, m.message, '', null);
      } else if (action === 'reply-inbox') {
        const m = data.inbox[Number(button.dataset.i)];
        fill(m.replyTo, prefixed(m.subject || '(sans objet)'), '', `Réponse à ${m.from}`, { source: 'inbox', id: m.id });
      } else if (action === 'clear') fill('', '', '', '', null);
      else if (action === 'cancel') editing(false);
      else if (action === 'confirm') {
        button.disabled = true; button.textContent = 'Envoi…';
        try {
          const result = await tools.api('mail-center', { method: 'POST', timeoutMs: 40000, body: { to: form.to.value.trim(), subject: form.subject.value.trim(), message: form.message.value, reply, requestId, confirmed: true } });
          tools.showToast(result.message, 'success');
          tab = 'sent';
          await rerender();
        } finally { button.disabled = false; button.textContent = 'Confirmer l’envoi'; }
      }
    } catch (error) {
      button.disabled = false;
      if (String(error?.message || '').startsWith('Gmail n’a pas répondu. Vérifie les')) {
        button.disabled = true;
        button.textContent = 'Envoi à vérifier';
        fail(`${error.message} Aucun nouvel envoi ne sera lancé depuis cette confirmation.`);
        return;
      }
      // Le texte saisi reste en place pour pouvoir corriger ou reconnecter.
      editing(false);
      fail(error.message);
    }
  });
}
