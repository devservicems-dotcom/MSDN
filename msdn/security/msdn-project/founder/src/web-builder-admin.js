// Administration MSDN Web Builder, intégrée à l'espace Fondateur (/fondateur/web-builder).
// L'API /builder/api/admin/* vérifie côté serveur que le compte est le Fondateur principal.
var __name = (f) => f;

async function client() {
  const cdn = "https://www.gstatic.com/firebasejs/13.1.0/";
  const { initializeApp } = await import(cdn + "firebase-app.js");
  const A = await import(cdn + "firebase-auth.js");
  const configUrl = "/fondateur/firebase-config.js"; // adresse lue par le navigateur, pas par esbuild
  const { firebaseConfig } = await import(configUrl);
  const auth = A.getAuth(initializeApp(firebaseConfig));
  const out = document.getElementById("out");
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
  let user, tab = "overview";
  const api = async (path, method = "GET", body) => {
    const r = await fetch("/builder/api/admin/" + path, { method, headers: { authorization: "Bearer " + (await user.getIdToken()), "content-type": "application/json" }, body: body && JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.message || "Opération impossible.");
    return d;
  };
  const card = (title, html) => '<article><b>' + esc(title) + "</b>" + html + "</article>";
  const btn = (label, data) => "<button " + data + ">" + label + "</button>";
  async function show() {
    out.textContent = "Chargement…";
    try {
      const d = await api(tab);
      if (tab === "overview") {
        out.innerHTML = card("Résumé", "<p>" + d.users + " utilisateurs (" + d.vipUsers + " VIP)<br>" + d.projects + " applications, " + d.liveProjects + " en ligne, " + d.suspendedProjects + " suspendues<br>" + d.visitsThisMonth + " visites ce mois<br>" + d.deploys24h + " déploiements et " + d.errors24h + " erreurs sur 24 h<br>" + ((d.draftBytes + d.deployedBytes) / 1048576).toFixed(1) + " Mo stockés</p>") + card("Coûts et limites Cloudflare", [["Stockage R2 (octets)", d.draftBytes + d.deployedBytes, d.freeTier.r2StorageBytes], ["Domaines personnalisés", d.domains, d.freeTier.customHostnames], ["Visites du mois", d.visitsThisMonth, d.freeTier.workersRequestsPerDay * 30]].map(([l, v, m]) => '<label>' + l + " : " + v + " sur " + m + '<progress style="width:100%" max="' + m + '" value="' + v + '"></progress></label>').join("")) + card("Configuration", "<p>Coffre des secrets : " + (d.config.secretsVault ? "activé" : "manquant") + "<br>Notifications MSDN : " + (d.config.memberNotifications ? "reliées" : "non reliées") + "<br>Domaines personnalisés : " + (d.config.customDomains ? "activés" : "non activés") + "<br>Connexions d’agents actives : " + d.activeAgentConnections + "</p>") +
          "<form><article><b>Quotas et limites</b>" + Object.entries(d.settings).map(([k, v]) => "<label>" + esc(k) + '<input type="number" min="0" name="' + esc(k) + '" value="' + esc(Number(v)) + '"></label>').join("") + "<button>Enregistrer</button></article></form>";
      } else if (tab === "projects") {
        out.innerHTML = d.map((p) => card(p.name, "<p>" + esc(p.slug) + " · " + esc(p.email) + "<br>" + (p.status === "suspended" ? "Suspendue" : "Active") + "</p>" + btn(p.status === "suspended" ? "Réactiver" : "Suspendre", 'data-p="' + esc(p.id) + '" data-s="' + (p.status === "suspended" ? "active" : "suspended") + '"') + btn("Limite de visites", 'data-q="' + esc(p.id) + '"'))).join("") || "Aucune application.";
      } else if (tab === "users") {
        out.innerHTML = d.map((u) => card(u.name || "—", "<p>" + esc(u.email || u.uid) + " · " + u.projects + ' projet(s)</p><select data-plan="' + esc(u.uid) + '">' + [["", "Selon le Pass"], ["starter", "STARTER"], ["vip", "VIP"]].map(([v, l]) => '<option value="' + v + '"' + ((u.planOverride || "") === v ? " selected" : "") + ">" + l + "</option>").join("") + "</select>" + btn(u.suspended ? "Rétablir" : "Suspendre", 'data-u="' + esc(u.uid) + '" data-v="' + (u.suspended ? "" : "1") + '"'))).join("") || "Aucun utilisateur.";
      } else {
        out.innerHTML = d.map((l) => card(l.level + " · " + l.action, "<p>" + esc(new Date(l.createdAt).toLocaleString("fr-FR")) + "<br>" + esc(l.message) + "</p>")).join("") || "Aucun journal.";
      }
    } catch (e) { out.textContent = e.message; }
  }
  const save = async (path, method, body) => {
    try { await api(path, method, body); await show(); } catch (e) { alert(e.message); }
  };
  document.querySelector("nav").onclick = (e) => {
    const t = e.target.dataset.t;
    if (!t) return;
    tab = t;
    document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.t === t));
    show();
  };
  out.onclick = (e) => {
    const x = e.target.dataset;
    if (x.p) {
      const reason = x.s === "suspended" ? prompt("Motif de la suspension :", "Contenu non conforme") : "";
      if (reason !== null) save("projects/" + x.p, "PATCH", { status: x.s, reason });
    }
    if (x.q) {
      const v = prompt("Visites par mois (vide = selon l’offre) :");
      if (v !== null) save("projects/" + x.q, "PATCH", { visitLimitOverride: v.trim() === "" ? null : Number(v) });
    }
    if (x.u && confirm("Confirmer ?")) save("users/" + x.u, "PATCH", { suspended: !!x.v });
  };
  out.onchange = (e) => { if (e.target.dataset.plan) save("users/" + e.target.dataset.plan, "PATCH", { planOverride: e.target.value }); };
  out.onsubmit = (e) => { e.preventDefault(); save("settings", "PUT", Object.fromEntries(new FormData(e.target))); };
  A.onAuthStateChanged(auth, (u) => {
    user = u;
    if (u) show();
    else out.innerHTML = 'Connectez-vous d’abord dans l’<a href="/fondateur/">espace Fondateur</a>, puis revenez ici.';
  });
}

// Ajoute l'entrée « Web Builder » au menu Fondateur, même quand le menu est redessiné.
function menuLink() {
  const add = () => {
    const nav = document.getElementById("main-nav");
    if (!nav || !nav.children.length || nav.querySelector("[data-wb]")) return;
    const a = document.createElement("a");
    a.href = "/fondateur/web-builder";
    a.dataset.wb = "1";
    a.textContent = "⌘ Web Builder";
    a.style.cssText = "display:block;padding:12px 14px;color:inherit;text-decoration:none;font-weight:600";
    nav.appendChild(a);
  };
  new MutationObserver(add).observe(document.documentElement, { childList: true, subtree: true });
  add();
}

const PAGE = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Web Builder · Fondateur</title><style>*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#f4f7fd;color:#0b1f44}header{background:#0b1f44;color:#fff;padding:14px}header a{color:#9cc2ff}main,nav{max-width:720px;margin:auto;padding:12px}nav{display:flex;flex-wrap:wrap;gap:6px}article{background:#fff;border-radius:14px;padding:14px;margin-bottom:10px;overflow-wrap:anywhere}button,select{font:inherit;min-height:42px;padding:6px 12px;margin:4px 6px 0 0;border:0;border-radius:10px;background:#e4edff;color:#0b1f44}button.on{background:#155eef;color:#fff}label{display:block;margin:8px 0;font-size:14px}input{display:block;width:100%;font:inherit;padding:8px;border:1px solid #c9d5ee;border-radius:8px}</style></head><body><header><a href="/fondateur/">← Fondateur</a><h2 style="margin:6px 0 0">Administration Web Builder</h2></header><nav><button class="on" data-t="overview">Vue générale</button><button data-t="projects">Applications</button><button data-t="users">Utilisateurs</button><button data-t="logs">Journaux</button></nav><main id="out">Connexion…</main><script src="/fondateur/web-builder.js"></script></body></html>';

const script = (fn) => new Response("var __name=(f)=>f;(" + fn.toString() + ")();", { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" } });

export function webBuilderAdmin(pathname) {
  const p = pathname.replace(/\/+$/, "");
  if (p === "/fondateur/web-builder") return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "x-frame-options": "DENY" } });
  if (p === "/fondateur/web-builder.js") return script(client);
  if (p === "/fondateur/web-builder-menu.js") return script(menuLink);
  return null;
}

export async function withMenuLink(response) {
  if (!(response.headers.get("content-type") || "").includes("text/html") || response.status !== 200) return response;
  const headers = new Headers(response.headers);
  ["content-length", "etag", "last-modified"].forEach((h) => headers.delete(h));
  headers.set("cache-control", "no-store");
  const html = (await response.text()).replace("</body>", '<script src="/fondateur/web-builder-menu.js" defer></script></body>');
  return new Response(html, { status: 200, headers });
}
