// MSDN 2027 — animations d'apparition, tarifs réels des Pass, aperçu instantané du catalogue.
(function () {
  var doc = document, root = doc.documentElement;
  root.classList.remove("no-js");
  // 1) Apparition au défilement
  var items = [].slice.call(doc.querySelectorAll(".reveal"));
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce || !("IntersectionObserver" in window)) items.forEach(function (el) { el.classList.add("in"); });
  else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    items.forEach(function (el) { io.observe(el); });
  }
  // 2) Tarifs réels des Pass (même source que le paiement)
  var slots = doc.querySelectorAll("[data-pass-price]");
  if (slots.length) {
    var fmt = function (n) { return Number(n).toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, " ") + " FCFA"; };
    fetch("/fn/public-pass-plans").then(function (r) { return r.ok ? r.json() : { plans: [] }; }).then(function (d) {
      (Array.isArray(d.plans) ? d.plans : []).forEach(function (p) {
        [].forEach.call(doc.querySelectorAll('[data-pass-price="' + p.id + '"]'), function (el) {
          el.textContent = "";
          if (p.normalPrice) { var s = doc.createElement("s"); s.textContent = fmt(p.normalPrice); el.appendChild(s); }
          el.appendChild(doc.createTextNode(fmt(p.price)));
        });
      });
    }).catch(function () {});
  }
  // 3) Catalogue : projets publiés, sinon aperçu immédiat des piliers MSDN (jamais d'attente infinie)
  var grid = doc.getElementById("projectGrid");
  if (grid) {
    var PILLARS = [
      ["👤", "Espace Membres MSDN", "Compte, Pass, formations, e-books, réseau professionnel et portefeuille.", "/utilisateur/", "Ouvrir l’Espace Membres"],
      ["🛍️", "MS CHOP", "Marketplace pour acheter et vendre e-books, formations, services et produits.", "/shop/", "Ouvrir MS CHOP"],
      ["IA", "MS Agent Studio", "Créez et utilisez des agents IA pour organiser vos projets et vos tâches.", "https://ms-agent-studio.msdigitalnetwork.workers.dev/", "Découvrir MS Agent Studio"],
      ["🚚", "MSDN Delivery", "Espace livreur : missions, zones, suivi et preuves de livraison reliés à MS CHOP.", "/livreur/", "Ouvrir MSDN Delivery"],
      ["</>", "MSDN Web Builder", "Créez, hébergez et mettez à jour vos sites et applications web.", "/builder/", "Ouvrir Web Builder"],
      ["📡", "MS Live", "Projet officiel bientôt disponible : lives rémunérés et formations en direct, cadeaux virtuels, invitations et abonnements en FCFA.", null, null, "Bientôt disponible"]
    ];
    var done = false;
    var card = function (title, text, href, label, icon, external, status) {
      var a = doc.createElement("article"); a.className = "project-card m27-pillar";
      if (icon) { var i = doc.createElement("span"); i.className = "pi"; i.setAttribute("aria-hidden", "true"); i.textContent = icon; a.appendChild(i); }
      if (status) { var badge = doc.createElement("span"); badge.className = "project-status"; badge.textContent = status; a.appendChild(badge); }
      var h = doc.createElement("h3"); h.textContent = title; a.appendChild(h);
      var p = doc.createElement("p"); p.textContent = text; a.appendChild(p);
      if (href) { var l = doc.createElement("a"); l.href = href; l.textContent = (label || "Découvrir") + " →"; if (external) { l.target = "_blank"; l.rel = "noopener noreferrer"; } a.appendChild(l); }
      return a;
    };
    var pillars = function () { if (grid.dataset.fallbackReady === "1") return; grid.textContent = ""; PILLARS.forEach(function (p) { grid.appendChild(card(p[1], p[2], p[3], p[4], p[0], false, p[5])); }); };
    var ensureOfficialApps = function () {
      var required = [
        ["Espace Membres MSDN", "Compte, Pass, formations, e-books, réseau professionnel et portefeuille.", "/utilisateur/", "Ouvrir l’Espace Membres", "👤"],
        ["MS CHOP", "Marketplace pour acheter et vendre e-books, formations, services et produits.", "/shop/", "Ouvrir MS CHOP", "🛍️"],
        ["MS Agent Studio", "Créez et utilisez des agents IA pour organiser vos projets et vos tâches.", "https://ms-agent-studio.msdigitalnetwork.workers.dev/", "Découvrir MS Agent Studio", "IA"],
        ["MSDN Delivery", "Espace livreur : missions, zones, suivi et preuves de livraison reliés à MS CHOP.", "/livreur/", "Ouvrir MSDN Delivery", "🚚"],
        ["MSDN Web Builder", "Créez, hébergez et mettez à jour vos sites et applications web.", "/builder/", "Ouvrir Web Builder", "</>"],
        ["MS Live", "Projet officiel bientôt disponible : lives rémunérés et formations en direct, cadeaux virtuels, invitations et abonnements en FCFA.", null, null, "📡", "Bientôt disponible"]
      ];
      var names = Array.prototype.map.call(grid.querySelectorAll("h3"), function (h) { return h.textContent.trim().toLowerCase(); });
      required.forEach(function (app) {
        if (names.some(function (name) { return name.indexOf(app[0].toLowerCase()) !== -1; })) return;
        grid.appendChild(card(app[0], app[1], app[2], app[3], app[4], false, app[5]));
      });
    };
    var timer = setTimeout(function () { if (!done) pillars(); }, 1500);
    fetch("/fn/public-projects", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) {
      var list = Array.isArray(d.projects) ? d.projects : [];
      done = true; clearTimeout(timer);
      if (!list.length) { pillars(); return; }
      grid.textContent = "";
      list.forEach(function (pr) { grid.appendChild(card(pr.title, pr.description, pr.url, "Découvrir", "", true)); });
      ensureOfficialApps();
    }).catch(function () { done = true; clearTimeout(timer); pillars(); });
  }
})();
