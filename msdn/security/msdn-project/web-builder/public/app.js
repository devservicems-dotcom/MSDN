// Interface MSDN WEB BUILDER (session partagée avec l'espace Membres sur msdigitalnetwork.site).
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendEmailVerification } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyB70zb-CVp5PY6cOKdb-2zbpg42TCW7Qhk",
  authDomain: "ms-digital-network.firebaseapp.com",
  databaseURL: "https://ms-digital-network-default-rtdb.firebaseio.com",
  projectId: "ms-digital-network",
  appId: "1:299448754481:web:9f75de7dfe88bb21a39010",
};

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtBytes = (n) => n >= 1048576 ? `${(n / 1048576).toFixed(1)} Mo` : `${Math.ceil((n || 0) / 1024)} Ko`;
const fmtNum = (n) => new Intl.NumberFormat("fr-FR").format(n || 0);
const fmtDate = (t) => t ? new Date(t).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "—";

const initials = (name) => String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toUpperCase() || "?";
const COPY_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>';
const statusPill = (p) => `<span class="pill dot ${p.status === "suspended" ? "bad" : p.url ? "ok" : "warn"}">${p.status === "suspended" ? "Suspendu" : p.url ? "En ligne" : "Brouillon"}</span>`;
const urlBox = (url) => url ? `<div class="urlbox"><a href="${esc(url)}" target="_blank" rel="noopener" title="${esc(url)}">${esc(url.replace("https://", "").replace(/\/$/, ""))}</a><button type="button" class="icon-btn" data-copy="${esc(url)}" aria-label="Copier l’adresse du site">${COPY_ICON}</button></div>` : `<p class="muted unpublished">Pas encore publié</p>`;
const projectStats = (p) => `<div class="stats"><div><span>Espace</span><b>${fmtBytes(p.draftBytes)}</b> <small>/ ${Math.round(p.limits.storageBytes / 1048576)} Mo</small>${bar(p.draftBytes, p.limits.storageBytes)}</div><div><span>Visites ce mois</span><b>${fmtNum(p.visitsThisMonth)}</b> <small>/ ${fmtNum(p.limits.visitsPerMonth)}</small>${bar(p.visitsThisMonth, p.limits.visitsPerMonth)}</div></div>`;
const kindLabel = (p) => p.kind === "app" ? "Application web" : "Site web";

let auth, user = null, me = null;

function toast(message, bad = false) {
  const t = $("#toast");
  t.textContent = message;
  t.className = `show${bad ? " bad" : ""}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.className = ""), 4500);
}

async function api(path, { method = "GET", body, raw } = {}) {
  const token = await user.getIdToken();
  const headers = { authorization: `Bearer ${token}` };
  if (body !== undefined && !raw) headers["content-type"] = "application/json";
  const res = await fetch(`/builder/api${path}`, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
  if (method === "GET" && res.headers.get("content-disposition")) return res.arrayBuffer();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "Opération impossible.");
  return data;
}

// Exécute une action déclenchée par un bouton et affiche le résultat ou l'erreur.
async function run(button, action, success) {
  if (button) button.disabled = true;
  try {
    const result = await action();
    if (success) toast(success);
    return result;
  } catch (error) {
    toast(error.message || "Erreur.", true);
    return null;
  } finally {
    if (button) button.disabled = false;
  }
}

const bar = (used, max) => {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return `<div class="track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i class="${pct >= 100 ? "full" : pct >= 80 ? "warn" : ""}" style="width:${pct}%"></i></div>`;
};

async function refreshMe() {
  me = await api("/me");
  const badge = $("#unread");
  badge.hidden = !me.unreadNotifications;
  badge.textContent = me.unreadNotifications > 99 ? "99+" : String(me.unreadNotifications);
}

// ---------- Vues ----------
function loginView() {
  return `<div class="auth"><div class="card"><h1>Connexion MSDN</h1><p class="muted">Utilise l’e-mail et le mot de passe de ton compte MS Digital Network.</p>
  <form id="login"><div class="field"><label for="email">E-mail</label><input id="email" name="email" type="email" autocomplete="email" required></div>
  <div class="field"><label for="password">Mot de passe</label><input id="password" name="password" type="password" autocomplete="current-password" required></div>
  <button class="btn primary" style="width:100%">Se connecter</button></form>
  <p class="muted">Pas encore de compte ? <a href="https://msdigitalnetwork.site/utilisateur/">Créer un compte MSDN</a> · <a href="https://msdigitalnetwork.site/utilisateur/">Mot de passe oublié</a></p></div></div>`;
}

async function dashboardView() {
  const [projects] = await Promise.all([api("/projects")]);
  const l = me.limits;
  const verify = me.emailVerified ? "" : `<div class="card"><b>Vérifie ton e-mail</b><p class="muted">La création et le déploiement demandent une adresse vérifiée.</p><button class="btn" id="verify">Renvoyer l’e-mail de vérification</button></div>`;
  return `<div class="wrap"><div class="hello"><div><p class="eyebrow">Tableau de bord</p><h1>Bonjour ${esc((me.name || "").split(" ")[0] || "")}</h1></div><span class="pill plan">Offre ${esc(l.plan.toUpperCase())}</span></div>${verify}
  <div class="meters">
    <div class="meter"><span>Projets</span><b>${me.usage.projects} / ${l.maxProjects}</b>${bar(me.usage.projects, l.maxProjects)}</div>
    <div class="meter"><span>Visites ce mois</span><b>${fmtNum(me.usage.visits)}</b><small class="muted">max ${fmtNum(l.visitsPerMonth)} par site</small></div>
    <div class="meter"><span>Espace utilisé</span><b>${fmtBytes(me.usage.bytes)}</b><small class="muted">max ${Math.round(l.storageBytes / 1048576)} Mo par site</small></div>
  </div>
  <form class="card create" id="create"><h2>Nouveau projet</h2><div class="create-row"><div class="c-name"><label for="pname">Nom</label><input id="pname" name="name" placeholder="Ex. Boutique de Fatima" maxlength="60" required></div>
  <div class="c-kind"><label for="kind">Type</label><select id="kind" name="kind"><option value="site">Site web</option><option value="app">Application web</option></select></div>
  <div class="c-kind"><label for="template">Modèle</label><select id="template" name="template"><option value="">Page simple</option><option value="boutique">Boutique</option><option value="portfolio">Portfolio</option><option value="restaurant">Restaurant</option></select></div>
  <button class="btn primary c-btn">Créer</button></div></form>
  <div class="section-head"><h2>Mes projets</h2><span class="muted">${projects.length}</span></div>
  <div class="grid">${projects.map((p) => `<article class="card project"><div class="row between nowrap"><div class="pname"><span class="avatar" aria-hidden="true">${esc(initials(p.name))}</span><div><h3>${esc(p.name)}</h3><small class="muted">${kindLabel(p)}</small></div></div>${statusPill(p)}</div>
  ${urlBox(p.url)}${projectStats(p)}
  <div class="pactions"><a class="btn primary" href="#/p/${p.id}">Ouvrir</a>${p.url ? `<a class="btn" href="${esc(p.url)}" target="_blank" rel="noopener">Voir le site</a>` : ""}</div></article>`).join("") || `<div class="card empty"><b>Aucun projet pour l’instant</b><p>Donne un nom à ton premier projet ci-dessus, puis appuie sur « Créer ».</p></div>`}</div></div>`;
}

function bindDashboard() {
  $("#create")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const p = await run(e.submitter, () => api("/projects", { method: "POST", body: { name: form.get("name"), kind: form.get("kind"), template: form.get("template") } }), "Projet créé.");
    if (p) location.hash = `#/p/${p.id}`;
  });
  $("#verify")?.addEventListener("click", (e) => run(e.target, () => sendEmailVerification(user), "E-mail envoyé. Vérifie ta boîte de réception."));
}

const TABS = [["", "Fichiers"], ["deploiements", "Déploiements"], ["domaines", "Domaines"], ["variables", "Variables"], ["reglages", "Réglages"]];

async function projectView(id, tab) {
  const p = await api(`/projects/${id}`);
  let content = "";
  if (!tab) {
    const files = await api(`/projects/${id}/files`);
    content = `<div class="editor"><div class="card"><div class="row between"><b>Fichiers</b><button class="btn small" id="new-file">+ Nouveau</button></div>
    <ul class="files">${files.map((f) => `<li><button data-file="${esc(f.path)}"><span>${esc(f.path)}</span><small>${fmtBytes(f.size)}</small></button></li>`).join("")}</ul>
    <div class="field"><label for="upload">Ajouter des fichiers</label><input id="upload" type="file" multiple></div>
    <div class="field"><label for="zip">Importer un projet (.zip)</label><input id="zip" type="file" accept=".zip,application/zip"></div>
    <details><summary><b>Importer depuis GitHub</b></summary><div class="field"><label for="repo">Dépôt (propriétaire/nom)</label><input id="repo" value="${esc(p.githubRepo || "")}" placeholder="monpseudo/monsite"></div><div class="field"><label for="branch">Branche</label><input id="branch" value="${esc(p.githubBranch || "main")}"></div><div class="field"><label for="ghtoken">Jeton GitHub (dépôt privé, non enregistré)</label><input id="ghtoken" type="password" autocomplete="off"></div><button class="btn" id="gh-import">Synchroniser</button></details></div>
    <div class="card"><div class="row between"><b id="current">Choisis un fichier</b><span class="row"><button class="btn small" id="preview" type="button">Aperçu</button><button class="btn small" id="save" disabled>Enregistrer</button><button class="btn small danger" id="del" disabled>Supprimer</button></span></div>
    <textarea class="code" id="code" spellcheck="false" aria-label="Contenu du fichier" disabled></textarea><iframe id="preview-frame" class="preview" title="Aperçu du site" sandbox="allow-scripts" hidden></iframe></div></div>`;
  } else if (tab === "deploiements") {
    const logs = await api(`/projects/${id}/logs`);
    content = `<div class="card table"><h2>Déploiements</h2><table><thead><tr><th>Date</th><th>État</th><th>Détail</th><th>Source</th></tr></thead><tbody>${p.deployments.map((d) => `<tr><td>${fmtDate(d.created_at)}</td><td><span class="pill ${d.status === "failed" ? "bad" : d.status === "active" ? "ok" : ""}">${{ active: "En ligne", failed: "Échec", replaced: "Remplacée", preparing: "En cours" }[d.status] || d.status}</span></td><td>${esc(d.message || "")}</td><td>${esc(d.source || "")}</td></tr>`).join("") || `<tr><td colspan="4">Aucun déploiement.</td></tr>`}</tbody></table></div>
    <div class="card table"><h2>Journal</h2><table><tbody>${logs.map((l) => `<tr><td>${fmtDate(l.createdAt)}</td><td><span class="pill ${l.level === "error" ? "bad" : l.level === "warn" ? "warn" : ""}">${esc(l.level)}</span></td><td>${esc(l.message)}</td></tr>`).join("")}</tbody></table></div>`;
  } else if (tab === "domaines") {
    const domains = await api(`/projects/${id}/domains`);
    content = `<div class="card"><h2>Nom de domaine personnalisé</h2><form id="add-domain" class="row"><input style="flex:1 1 220px" name="domain" placeholder="www.monsite.com" required><button class="btn primary">Ajouter</button></form>
    ${domains.map((d) => `<div class="notif"><div><b>${esc(d.domain)}</b> <span class="pill ${d.status === "active" ? "ok" : d.status === "error" ? "bad" : "warn"}">${d.status === "active" ? "Connecté · HTTPS" : d.status === "error" ? "Erreur" : "En attente"}</span><p class="muted">${esc(d.message || "")}</p><p class="muted">CNAME → <code>${esc(d.cnameTarget)}</code></p></div><span class="row"><button class="btn small" data-check="${esc(d.domain)}">Vérifier</button><button class="btn small danger" data-remove="${esc(d.domain)}">Retirer</button></span></div>`).join("")}</div>`;
  } else if (tab === "variables") {
    const vars = await api(`/projects/${id}/env`);
    content = `<div class="card"><h2>Variables et secrets</h2><p class="muted">Les variables <code>PUBLIC_</code> sont lisibles par votre site avec <code>&lt;script src="msdn-env.js"&gt;</code> puis <code>window.MSDN_ENV</code>. Les secrets sont chiffrés, jamais publiés, et votre site ne peut pas les lire. <a href="/builder/guide">Guide des outils</a></p>
    <form id="add-var"><div class="field"><label>Nom</label><input name="name" placeholder="PUBLIC_TITRE" required pattern="[A-Z][A-Z0-9_]+"></div><div class="field"><label>Valeur</label><input name="value" required></div><label><input type="checkbox" name="secret">Secret (chiffré)</label><button class="btn primary">Enregistrer</button></form>
    ${vars.map((v) => `<div class="notif"><div><b>${esc(v.name)}</b> ${v.secret ? '<span class="pill warn">Secret</span>' : v.public ? '<span class="pill ok">Public</span>' : ""}<p class="muted">${v.secret ? "••••••••" : esc(v.value)}</p></div><button class="btn small danger" data-delvar="${esc(v.name)}">Supprimer</button></div>`).join("")}</div>`;
  } else {
    content = `<div class="card"><h2>Réglages</h2><form id="settings"><div class="field"><label>Nom du projet</label><input name="name" value="${esc(p.name)}" maxlength="60" required></div><div class="field"><label>Type</label><select name="kind"><option value="site" ${p.kind === "site" ? "selected" : ""}>Site web</option><option value="app" ${p.kind === "app" ? "selected" : ""}>Application web (routes côté navigateur)</option></select></div><button class="btn primary">Enregistrer</button></form></div>
    <div class="card"><h2>Supprimer le projet</h2><p class="muted">Action définitive : fichiers, site en ligne et domaines sont supprimés. Tape <code>${esc(p.slug)}</code> pour confirmer.</p><form id="delete" class="row"><input style="flex:1 1 220px" name="confirm" autocomplete="off" required><button class="btn danger">Supprimer</button></form></div>`;
  }
  return `<div class="wrap" data-project="${esc(p.id)}"><a class="back" href="#/">← Mes projets</a>
  <div class="card phead"><div class="row between nowrap"><div class="pname"><span class="avatar" aria-hidden="true">${esc(initials(p.name))}</span><div><h1>${esc(p.name)}</h1><small class="muted">${kindLabel(p)}</small></div></div>${statusPill(p)}</div>
  ${p.status === "suspended" ? `<p class="suspended">Suspendu : ${esc(p.suspendedReason || "")}</p>` : ""}${urlBox(p.url)}${projectStats(p)}
  <div class="pactions"><button class="btn primary" id="deploy">${p.activeDeploymentId ? "Mettre à jour le site" : "Mettre en ligne"}</button>${p.url ? `<a class="btn" href="${esc(p.url)}" target="_blank" rel="noopener">Voir le site</a>` : ""}</div></div>
  <nav class="tabs">${TABS.map(([k, label]) => `<a href="#/p/${p.id}${k ? `/${k}` : ""}" ${k === (tab || "") ? 'aria-current="page"' : ""}>${label}</a>`).join("")}</nav>${content}</div>`;
}

let dirty = false;

async function uploadFiles(id, entries) {
  let done = 0;
  for (const [path, bytes] of entries) {
    await api(`/projects/${id}/files?path=${encodeURIComponent(path)}`, { method: "PUT", raw: bytes });
    done++;
    if (entries.length > 3) toast(`Envoi ${done}/${entries.length}…`);
  }
  return done;
}

// Retire le dossier racine commun d'une archive (mon-site/index.html → index.html).
export function stripRoot(entries) {
  const roots = new Set(entries.map(([p]) => p.split("/")[0]));
  const nested = entries.every(([p]) => p.includes("/"));
  return nested && roots.size === 1 ? entries.map(([p, b]) => [p.split("/").slice(1).join("/"), b]) : entries;
}
const keepable = (p) => p && !p.endsWith("/") && !p.split("/").some((s) => s.startsWith(".") && s !== ".well-known") && !/(^|\/)(node_modules|__MACOSX)\//.test(p);

async function importZip(id, file) {
  if (file.size > 80 * 1048576) throw new Error("Archive trop volumineuse.");
  const { unzipSync } = await import("/builder/vendor/fflate.js");
  const unzipped = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const entries = stripRoot(Object.entries(unzipped).filter(([p]) => keepable(p)));
  return uploadFiles(id, entries);
}

async function importGithub(id, repo, branch, token) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Dépôt attendu : proprietaire/nom.");
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  const tree = await fetch(`https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, { headers });
  if (!tree.ok) throw new Error("Dépôt ou branche introuvable sur GitHub.");
  const items = (await tree.json()).tree.filter((i) => i.type === "blob" && keepable(i.path));
  if (items.length > 400) throw new Error("Plus de 400 fichiers : importe seulement le dossier compilé.");
  const entries = [];
  for (const item of items) {
    const res = await fetch(`https://api.github.com/repos/${repo}/git/blobs/${item.sha}`, { headers: { ...headers, accept: "application/vnd.github.raw+json" } });
    if (!res.ok) throw new Error(`Lecture GitHub impossible : ${item.path} (limite GitHub atteinte ?)`);
    entries.push([item.path, new Uint8Array(await res.arrayBuffer())]);
  }
  await api(`/projects/${id}`, { method: "PATCH", body: { githubRepo: repo, githubBranch: branch } });
  return uploadFiles(id, entries);
}

function bindProject(id, tab) {
  $("#deploy")?.addEventListener("click", async (e) => {
    if (dirty && !confirm("Des changements ne sont pas enregistrés. Déployer quand même ?")) return;
    await run(e.target, async () => {
      const r = await api(`/projects/${id}/deploy`, { method: "POST" });
      toast(r.update ? "Mise à jour terminée." : "Déploiement réussi.");
    });
    await render();
  });
  if (!tab) {
    let current = null;
    const code = $("#code");
    const textual = /\.(html?|css|m?js|json|txt|md|csv|xml|svg|webmanifest|map)$/i;
    const open = async (path) => {
      if (dirty && !confirm("Abandonner les changements non enregistrés ?")) return;
      current = path;
      $("#preview-frame").hidden = true; code.hidden = false; $("#preview").textContent = "Aperçu";
      $("#current").textContent = path;
      $$("[data-file]").forEach((b) => b.setAttribute("aria-current", String(b.dataset.file === path)));
      $("#del").disabled = false;
      dirty = false;
      if (!textual.test(path)) {
        code.value = "Fichier binaire : remplace-le avec « Ajouter des fichiers ».";
        code.disabled = true;
        $("#save").disabled = true;
        return;
      }
      const buffer = await run(null, () => api(`/projects/${id}/files?path=${encodeURIComponent(path)}`));
      if (buffer === null) return;
      code.value = new TextDecoder().decode(buffer);
      code.disabled = false;
      $("#save").disabled = false;
    };
    const save = async () => {
      if (!current || code.disabled) return;
      const r = await run($("#save"), () => api(`/projects/${id}/files?path=${encodeURIComponent(current)}`, { method: "PUT", raw: new TextEncoder().encode(code.value) }), "Enregistré.");
      if (r) { dirty = false; if (r.warning) toast(r.warning, true); }
    };
    $$("[data-file]").forEach((b) => b.addEventListener("click", () => open(b.dataset.file)));
    code.addEventListener("input", () => (dirty = true));
    code.addEventListener("keydown", (e) => {
      if (e.key === "Tab") { e.preventDefault(); code.setRangeText("  ", code.selectionStart, code.selectionEnd, "end"); dirty = true; }
      if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); save(); }
    });
    $("#save").addEventListener("click", save);
    // Aperçu avant déploiement : page d'accueil avec les CSS et scripts du projet, dans un cadre isolé.
    // Le texte en cours de saisie est pris tel quel ; les images du projet n'apparaissent qu'après déploiement.
    $("#preview").addEventListener("click", async (e) => {
      const frame = $("#preview-frame"), button = e.currentTarget;
      if (!frame.hidden) { frame.hidden = true; code.hidden = false; button.textContent = "Aperçu"; return; }
      const paths = new Set($$("[data-file]").map((b) => b.dataset.file));
      const read = async (path) => {
        if (path === current && !code.disabled) return code.value;
        if (!paths.has(path)) return null;
        return new TextDecoder().decode(await api(`/projects/${id}/files?path=${encodeURIComponent(path)}`));
      };
      const html = await run(button, async () => {
        const source = await read("index.html");
        if (source === null) throw new Error("Ajoute d’abord un fichier index.html.");
        const doc = new DOMParser().parseFromString(source, "text/html");
        const local = (url) => (url || "").replace(/^\.?\//, "").split(/[?#]/)[0];
        for (const link of doc.querySelectorAll('link[rel="stylesheet"][href]')) {
          const css = await read(local(link.getAttribute("href")));
          if (css === null) continue;
          const style = doc.createElement("style");
          style.textContent = css;
          link.replaceWith(style);
        }
        for (const script of doc.querySelectorAll("script[src]")) {
          const js = await read(local(script.getAttribute("src")));
          if (js === null) continue;
          script.removeAttribute("src");
          script.textContent = js.replace(/<\/script/gi, "<\\/script");
        }
        return `<!doctype html>${doc.documentElement.outerHTML}`;
      });
      if (!html) return;
      frame.srcdoc = html;
      frame.hidden = false;
      code.hidden = true;
      button.textContent = "Revenir au code";
    });
    $("#del").addEventListener("click", async (e) => {
      if (!current || !confirm(`Supprimer ${current} ?`)) return;
      await run(e.target, () => api(`/projects/${id}/files?path=${encodeURIComponent(current)}`, { method: "DELETE" }), "Fichier supprimé.");
      dirty = false;
      await render();
    });
    $("#new-file").addEventListener("click", async () => {
      const name = prompt("Nom du fichier (ex. contact.html)");
      if (!name) return;
      const ok = await run(null, () => api(`/projects/${id}/files?path=${encodeURIComponent(name)}`, { method: "PUT", raw: new Uint8Array() }), "Fichier créé.");
      if (ok) { dirty = false; await render(); }
    });
    $("#upload").addEventListener("change", async (e) => {
      const entries = await Promise.all([...e.target.files].map(async (f) => [f.name, new Uint8Array(await f.arrayBuffer())]));
      await run(e.target, () => uploadFiles(id, entries), "Fichiers ajoutés.");
      await render();
    });
    $("#zip").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      await run(e.target, () => importZip(id, file), "Projet importé.");
      await render();
    });
    $("#gh-import").addEventListener("click", async (e) => {
      await run(e.target, () => importGithub(id, $("#repo").value.trim(), $("#branch").value.trim() || "main", $("#ghtoken").value.trim()), "Dépôt synchronisé.");
      await render();
    });
    const first = $('[data-file="index.html"]');
    if (first) { dirty = false; open("index.html"); }
  }
  if (tab === "domaines") {
    $("#add-domain").addEventListener("submit", async (e) => {
      e.preventDefault();
      await run(e.submitter, () => api(`/projects/${id}/domains`, { method: "POST", body: { domain: new FormData(e.target).get("domain") } }), "Domaine ajouté.");
      await render();
    });
    $$("[data-check]").forEach((b) => b.addEventListener("click", async () => { await run(b, () => api(`/projects/${id}/domains/check`, { method: "POST", body: { domain: b.dataset.check } }), "Vérification faite."); await render(); }));
    $$("[data-remove]").forEach((b) => b.addEventListener("click", async () => { if (!confirm("Retirer ce domaine ?")) return; await run(b, () => api(`/projects/${id}/domains?domain=${encodeURIComponent(b.dataset.remove)}`, { method: "DELETE" }), "Domaine retiré."); await render(); }));
  }
  if (tab === "variables") {
    $("#add-var").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      await run(e.submitter, () => api(`/projects/${id}/env`, { method: "PUT", body: { name: f.get("name"), value: f.get("value"), secret: f.get("secret") === "on" } }), "Enregistré.");
      await render();
    });
    $$("[data-delvar]").forEach((b) => b.addEventListener("click", async () => { await run(b, () => api(`/projects/${id}/env?name=${encodeURIComponent(b.dataset.delvar)}`, { method: "DELETE" }), "Supprimé."); await render(); }));
  }
  if (tab === "reglages") {
    $("#settings").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      await run(e.submitter, () => api(`/projects/${id}`, { method: "PATCH", body: { name: f.get("name"), kind: f.get("kind") } }), "Réglages enregistrés.");
      await render();
    });
    $("#delete").addEventListener("submit", async (e) => {
      e.preventDefault();
      const ok = await run(e.submitter, () => api(`/projects/${id}?confirm=${encodeURIComponent(new FormData(e.target).get("confirm"))}`, { method: "DELETE" }), "Projet supprimé.");
      if (ok) location.hash = "#/";
    });
  }
}

async function agentsView() {
  const tokens = await api("/tokens");
  const url = `${location.origin}/builder/mcp`;
  return `<div class="wrap"><div class="head"><h1>Agents IA (MCP)</h1></div>
  <div class="card"><h2>Connecter Claude</h2><p>Dans Claude : <b>Paramètres → Connecteurs → Ajouter un connecteur personnalisé</b>, colle cette adresse puis autorise avec ton compte MSDN :</p><p><code>${esc(url)}</code> <button class="btn small" data-copy="${esc(url)}">Copier</button></p>
  <p class="muted">Pour Claude Code ou un autre agent avec jeton :</p><p><code>claude mcp add --transport http msdn ${esc(url)} --header "Authorization: Bearer TON_JETON"</code></p>
  <p class="muted">Un agent ne voit que tes projets et seulement les actions que tu autorises.</p></div>
  <form class="card" id="new-token"><h2>Créer un jeton</h2><div class="field"><label>Nom de la connexion</label><input name="name" value="Claude" maxlength="60" required></div>
  <div class="row">${[["read", "Lire", true], ["write", "Modifier", true], ["deploy", "Déployer", true], ["domains", "Domaines", false], ["secrets", "Secrets", false]].map(([k, l, c]) => `<label><input type="checkbox" name="scope" value="${k}" ${c ? "checked" : ""} ${k === "read" ? "disabled checked" : ""}>${l}</label>`).join("")}</div>
  <button class="btn primary">Créer le jeton (90 jours)</button><div id="secret"></div></form>
  <div class="card"><h2>Connexions actives</h2>${tokens.map((t) => `<div class="notif"><div><b>${esc(t.name)}</b><p class="muted">${esc(t.scopes.join(", "))} · dernière utilisation ${fmtDate(t.lastUsedAt)} · expire ${fmtDate(t.expiresAt)}</p></div><button class="btn small danger" data-revoke="${t.id}">Révoquer</button></div>`).join("") || `<p class="muted">Aucune connexion.</p>`}</div></div>`;
}

function bindAgents() {
  $("#new-token").addEventListener("submit", async (e) => {
    e.preventDefault();
    const scopes = ["read", ...$$('input[name="scope"]:checked', e.target).map((i) => i.value)];
    const r = await run(e.submitter, () => api("/tokens", { method: "POST", body: { name: new FormData(e.target).get("name"), scopes: [...new Set(scopes)] } }));
    if (r) $("#secret").innerHTML = `<p><b>Copie ce jeton maintenant, il ne sera plus affiché :</b></p><p><code>${esc(r.token)}</code></p><button type="button" class="btn small" id="copy-secret">Copier le jeton</button>`;
    $("#copy-secret")?.addEventListener("click", () => navigator.clipboard.writeText(r.token).then(() => toast("Jeton copié.")));
  });
  $$("[data-revoke]").forEach((b) => b.addEventListener("click", async () => { if (!confirm("Révoquer cette connexion ?")) return; await run(b, () => api(`/tokens/${b.dataset.revoke}`, { method: "DELETE" }), "Connexion révoquée."); await render(); }));
}

async function notificationsView() {
  const items = await api("/notifications");
  return `<div class="wrap"><div class="head"><h1>Notifications</h1><button class="btn" id="read-all">Tout marquer comme lu</button></div><div class="card">${items.map((n) => `<div class="notif ${n.readAt ? "" : "unread"}"><div><b>${esc(n.title)}</b><p>${esc(n.message)}</p><small class="muted">${fmtDate(n.createdAt)}</small></div><span class="row">${n.projectId ? `<a class="btn small" href="#/p/${n.projectId}">Voir</a>` : ""}${n.readAt ? "" : `<button class="btn small" data-read="${n.id}">Lu</button>`}</span></div>`).join("") || `<p class="empty">Aucune notification.</p>`}</div>
  <p class="muted">Les événements importants arrivent aussi dans l’Espace Membres MSDN, en notification et par e-mail si tu les as activés.</p></div>`;
}

function bindNotifications() {
  $("#read-all")?.addEventListener("click", async (e) => { await run(e.target, () => api("/notifications/read", { method: "POST", body: {} })); await render(); });
  $$("[data-read]").forEach((b) => b.addEventListener("click", async () => { await run(b, () => api("/notifications/read", { method: "POST", body: { id: b.dataset.read } })); await render(); }));
}


// ---------- Autorisation OAuth d'un agent ----------
async function authorizeView() {
  const q = new URLSearchParams(location.search);
  const res = await fetch(`/builder/api/oauth/client?client_id=${encodeURIComponent(q.get("client_id") || "")}&redirect_uri=${encodeURIComponent(q.get("redirect_uri") || "")}`);
  const info = await res.json().catch(() => ({}));
  if (!res.ok) return `<div class="auth"><div class="card"><h1>Demande invalide</h1><p>${esc(info.message)}</p></div></div>`;
  return `<div class="auth"><div class="card"><h1>Autoriser « ${esc(info.name)} » ?</h1><p>Il sera renvoyé vers <b>${esc(info.redirectHost)}</b> et pourra, sur tes projets uniquement :</p>
  <form id="consent">${[["read", "Lire tes projets et journaux", true, true], ["write", "Créer et modifier des fichiers", true], ["deploy", "Déployer", true], ["domains", "Gérer les domaines", false], ["secrets", "Enregistrer des secrets (jamais les lire)", false]].map(([k, l, c, lock]) => `<label class="field"><input type="checkbox" name="s" value="${k}" ${c ? "checked" : ""} ${lock ? "disabled" : ""}>${l}</label>`).join("")}
  <div class="row"><button class="btn primary">Autoriser</button><button type="button" class="btn" id="deny">Refuser</button></div></form><p class="muted">Tu peux révoquer l’accès à tout moment dans « Agents IA ».</p></div></div>`;
}

function bindAuthorize() {
  const q = new URLSearchParams(location.search);
  $("#deny")?.addEventListener("click", () => {
    const u = new URL(q.get("redirect_uri"));
    u.searchParams.set("error", "access_denied");
    if (q.get("state")) u.searchParams.set("state", q.get("state"));
    location.href = u.href;
  });
  $("#consent")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const scopes = ["read", ...$$('input[name="s"]:checked', e.target).map((i) => i.value)];
    const r = await run(e.submitter, () => api("/oauth/approve", { method: "POST", body: { clientId: q.get("client_id"), redirectUri: q.get("redirect_uri"), state: q.get("state"), codeChallenge: q.get("code_challenge"), codeChallengeMethod: q.get("code_challenge_method"), scopes: [...new Set(scopes)] } }));
    if (r) location.href = r.redirect;
  });
}

// ---------- Routage ----------
let renderId = 0;
async function render() {
  const current = ++renderId;
  const view = $("#view"), landing = $("#landing");
  const hash = location.hash.replace(/^#\/?/, "");
  const [page, a, b] = hash.split("/");
  const consent = location.pathname.endsWith("/oauth/authorize");
  markNav(page);
  const showLanding = !consent && page !== "connexion" && (!user || page === "offres");
  landing.hidden = !showLanding;
  view.hidden = showLanding;
  if (showLanding) return;
  if (!user) { view.innerHTML = loginView(); bindLogin(); return; }
  view.innerHTML = view.innerHTML || `<div class="wrap"><div class="card empty">Chargement…</div></div>`;
  try {
    let html, bind;
    if (consent) { html = await authorizeView(); bind = bindAuthorize; }
    else {
      await refreshMe();
      if (page === "p" && a) { html = await projectView(a, b); bind = () => bindProject(a, b); }
      else if (page === "agents") { html = await agentsView(); bind = bindAgents; }
      else if (page === "notifications") { html = await notificationsView(); bind = bindNotifications; }
      else if (page === "admin") { location.replace("/fondateur/web-builder"); return; }
      else { html = await dashboardView(); bind = bindDashboard; }
    }
    if (current !== renderId) return;
    view.innerHTML = html;
    bind?.();
  } catch (error) {
    view.innerHTML = `<div class="wrap"><div class="card"><h2>Impossible de charger la page</h2><p>${esc(error.message)}</p><button class="btn" id="retry">Réessayer</button></div></div>`;
    $("#retry").addEventListener("click", render);
  }
}

function bindLogin() {
  $("#login")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const ok = await run(e.submitter, async () => {
      try { return await signInWithEmailAndPassword(auth, f.get("email"), f.get("password")); }
      catch { throw new Error("E-mail ou mot de passe incorrect, ou connexion impossible."); }
    });
    if (ok && location.hash === "#/connexion") location.hash = "#/";
  });
}

async function loadPublic() {
  try {
    const info = await (await fetch("/builder/api/public")).json();
    $$("[data-offer]").forEach((el) => {
      const [plan, key] = el.dataset.offer.split(".");
      if (info.offers?.[plan]?.[key] !== undefined) el.textContent = fmtNum(info.offers[plan][key]);
    });
  } catch { /* les valeurs par défaut restent affichées */ }
  try {
    const data = await (await fetch("/fn/reviews")).json();
    if (data.ok && data.count) {
      $("#reviews").hidden = false;
      $("#reviews-summary").textContent = `${data.average} / 5 sur ${data.count} avis vérifiés`;
      $("#reviews-list").innerHTML = data.items.slice(0, 8).map((r) => `<article><div class="stars">${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)}</div><p>${esc(r.text)}</p><small class="muted">${esc(r.name)} · ${esc(r.app)}</small></article>`).join("");
    }
  } catch { /* les avis sont facultatifs */ }
}

// Copie d'une adresse : un seul écouteur pour tous les boutons, quel que soit l'écran.
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-copy]");
  if (b) navigator.clipboard.writeText(b.dataset.copy).then(() => toast("Adresse copiée."), () => toast("Copie impossible.", true));
});

function markNav(page) {
  const key = page === "agents" || page === "notifications" || page === "admin" ? page : "projets";
  $$("[data-nav]").forEach((a) => a.dataset.nav === key ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
}

function setSignedIn(signed) {
  document.body.classList.toggle("signed", signed);
  $$("[data-signed-in]").forEach((el) => (el.hidden = !signed));
  $$("[data-signed-out]").forEach((el) => (el.hidden = signed));
}

window.addEventListener("hashchange", () => { dirty = false; render(); window.scrollTo(0, 0); });
window.addEventListener("beforeunload", (e) => { if (dirty) e.preventDefault(); });
loadPublic();

try {
  auth = getAuth(initializeApp(firebaseConfig));
  onAuthStateChanged(auth, (u) => {
    user = u;
    setSignedIn(Boolean(u));
    if (u && location.hash === "#/connexion") location.hash = "#/";
    render();
  });
  $("#logout").addEventListener("click", () => signOut(auth).then(() => { location.hash = "#/"; }));
  // Les notifications se mettent à jour tant que la page est ouverte.
  setInterval(() => { if (user && document.visibilityState === "visible" && !location.pathname.endsWith("/oauth/authorize")) refreshMe().catch(() => {}); }, 60_000);
} catch {
  render();
}
