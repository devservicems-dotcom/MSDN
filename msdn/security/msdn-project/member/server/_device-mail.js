// E-mail de vérification d'un nouvel appareil — charte MSDN : bleu nuit et or, responsive, sans script.
const LOGO_URL = "https://msdigitalnetwork.site/icons/icon-192.png";
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function buildDeviceCodeEmail({ code, expiresMinutes = 5, deviceLabel = "un nouvel appareil" }) {
  if (!/^\d{6}$/.test(String(code))) throw new Error("code invalide");
  const minutes = Math.max(1, Math.min(60, Number(expiresMinutes) || 5));
  const label = esc(deviceLabel).slice(0, 120);
  // Code d'un seul tenant (copiable, lisible par les lecteurs d'écran), espacé visuellement.
  const codeCell = `<span role="text" aria-label="Code de vérification ${esc(code)}" style="display:inline-block;font:700 30px Arial,Helvetica,sans-serif;letter-spacing:10px;color:#0b1f44;background:#b9d4f8;border:2px solid #155eef;border-radius:12px;padding:12px 18px 12px 28px">${esc(code)}</span>`;
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Code de vérification MSDN</title></head>
<body style="margin:0;padding:0;background:#f1f5fc;font-family:Arial,Helvetica,sans-serif;color:#0b1f44">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5fc;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 8px 28px rgba(11, 31, 68, .15)">
<tr><td style="background:linear-gradient(135deg,#0b1f44,#0b1f44);padding:26px 24px;text-align:center">
<img src="${LOGO_URL}" width="64" height="64" alt="MS Digital Network" style="display:block;margin:0 auto 10px;border-radius:14px">
<div style="color:#b9d4f8;font-weight:700;letter-spacing:.14em;font-size:13px">MS DIGITAL NETWORK</div></td></tr>
<tr><td style="padding:28px 24px 8px">
<h1 style="margin:0 0 10px;font-size:22px;color:#0b1f44">Confirme ton nouvel appareil</h1>
<p style="margin:0 0 18px;font-size:15px;line-height:1.55;color:#0b1f44">Une connexion à ton compte MSDN a été demandée depuis <b>${label}</b>. Saisis ce code pour l'autoriser :</p>
<p style="margin:0 0 18px;text-align:center">${codeCell}</p>
<p style="margin:0 0 18px;font-size:15px;line-height:1.55;color:#0b1f44">Ce code expire dans <b>${minutes} minutes</b> et ne peut être utilisé qu'une seule fois.</p>
</td></tr>
<tr><td style="padding:0 24px 26px">
<div style="background:#b9d4f8;border-left:4px solid #155eef;border-radius:8px;padding:14px 16px;font-size:14px;line-height:1.55;color:#0b1f44">
<b>Ce n'est pas toi ?</b> Ne saisis pas ce code. Ne le communique jamais, même à une personne se présentant comme membre de MSDN. Change ton mot de passe dans les paramètres de sécurité.
</div></td></tr>
<tr><td style="background:#0b1f44;padding:16px 24px;text-align:center;font-size:12px;color:#b9d4f8">MS Digital Network · Message automatique, merci de ne pas répondre.<br><span style="color:#b9d4f8">© 2026 MS DIGITAL NETWORK. Tous droits réservés.</span></td></tr>
</table></td></tr></table></body></html>`;
  const text = `MS Digital Network — Confirme ton nouvel appareil\n\nUne connexion à ton compte a été demandée depuis ${deviceLabel}.\nCode : ${code}\nCe code expire dans ${minutes} minutes et ne peut être utilisé qu'une fois.\n\nCe n'est pas toi ? Ne saisis pas ce code et ne le communique à personne. Change ton mot de passe.`;
  return { subject: `Code de vérification MSDN : ${code}`, html, text };
}

// Avertissement envoyé lorsqu'un appareil est ajouté avec un code de récupération.
export function buildRecoveryNoticeEmail({ when, label = "" }) {
  const date = new Date(Number(when) || Date.now()).toISOString().replace("T", " ").slice(0, 16) + " UTC";
  const safeLabel = esc(label).slice(0, 80);
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#f1f5fc;font-family:Arial,Helvetica,sans-serif;color:#0b1f44">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:linear-gradient(135deg,#0b1f44,#0b1f44);padding:22px;text-align:center;color:#b9d4f8;font-weight:700;letter-spacing:.14em">MS DIGITAL NETWORK</td></tr>
<tr><td style="padding:24px"><h1 style="margin:0 0 12px;font-size:20px">Un appareil a été ajouté à ton compte</h1>
<p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#0b1f44">Un appareil${safeLabel ? ` (${safeLabel})` : ""} a été autorisé le ${esc(date)} avec un code de récupération.</p>
<p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#0b1f44"><b>Si ce n'est pas toi</b>, change ton mot de passe immédiatement et révoque cet appareil depuis les paramètres de sécurité.</p>
</td></tr><tr><td style="background:#0b1f44;padding:16px;text-align:center;color:#b9d4f8;font-size:12px">© 2026 MS DIGITAL NETWORK. Tous droits réservés.</td></tr></table></td></tr></table></body></html>`;
  const text = `MS Digital Network — Un appareil a été ajouté à ton compte le ${date} avec un code de récupération.\nSi ce n'est pas toi, change ton mot de passe et révoque cet appareil dans les paramètres de sécurité.`;
  return { subject: "Un appareil a été ajouté à ton compte MSDN", html, text };
}
