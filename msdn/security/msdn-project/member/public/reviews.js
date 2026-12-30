// Avis publics (relus par l'équipe) et envoi d'un avis avec le compte MSDN connecté.
(() => {
  const list = document.getElementById("avis-list");
  const form = document.getElementById("avis-form");
  if (!list || !form) return;
  const status = document.getElementById("avis-status");

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  fetch("/fn/reviews").then((r) => r.json()).then((data) => {
    if (!data.ok || !data.count) return;
    document.getElementById("avis-summary").textContent = `${String(data.average).replace(".", ",")} / 5 · ${data.count} avis de comptes vérifiés, relus avant publication.`;
    data.items.forEach((r) => {
      const card = el("article");
      card.append(el("div", "stars", "★".repeat(r.rating) + "☆".repeat(5 - r.rating)), el("p", "", r.text), el("small", "", `${r.name} · ${r.app}`));
      if (r.reply) card.append(el("p", "reply", `MS Digital Network : ${r.reply}`));
      list.append(card);
    });
  }).catch(() => {});

  // La session de l'espace Membres est réutilisée : Firebase n'est chargé qu'à l'envoi.
  async function currentUser() {
    const [{ initializeApp, getApps }, { getAuth }, { firebaseConfig }] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js"),
      import("/utilisateur/firebase-config.js"),
    ]);
    const app = getApps()[0] || initializeApp(firebaseConfig);
    const auth = getAuth(app);
    await auth.authStateReady();
    return auth.currentUser;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    status.textContent = "Envoi…";
    try {
      const user = await currentUser();
      if (!user) {
        status.innerHTML = 'Connecte-toi d’abord à <a href="/utilisateur/">ton compte MSDN</a>, puis reviens ici.';
        return;
      }
      const body = Object.fromEntries(new FormData(form));
      body.rating = Number(body.rating);
      const response = await fetch("/fn/reviews", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({}));
      status.textContent = data.message || "Envoi impossible pour le moment.";
      if (response.ok) form.reset();
    } catch {
      status.textContent = "Envoi impossible pour le moment. Vérifie ta connexion.";
    } finally {
      button.disabled = false;
    }
  });
})();
