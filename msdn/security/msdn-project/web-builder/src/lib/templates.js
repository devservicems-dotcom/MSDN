// Modèles de départ proposés à la création d'un projet. Les textes sont des exemples à remplacer par le membre.
const CSS = `:root { font-family: system-ui, sans-serif; color: #0b1f44; background: #f6f8fc; }
body { margin: 0; line-height: 1.6; }
header { padding: 56px 20px; text-align: center; color: #fff; background: var(--accent); }
header h1 { margin: 0 0 8px; font-size: clamp(2rem, 8vw, 3.2rem); line-height: 1.15; }
main { max-width: 900px; margin: auto; padding: 24px 16px; }
.cards { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
article { background: #fff; border-radius: 16px; padding: 20px; box-shadow: 0 6px 24px rgba(11,31,68,.08); }
article b { color: var(--accent); }
.btn { display: inline-block; margin-top: 16px; padding: 14px 22px; border-radius: 999px; background: #fff; color: var(--accent); font-weight: 700; text-decoration: none; }
footer { text-align: center; padding: 24px 16px; color: #5b6b8c; }
`;

const TEMPLATES = {
  boutique: {
    accent: "#155eef", intro: "Décrivez ici ce que vous vendez et où vous livrez.", action: "Commander sur WhatsApp", title: "Nos produits",
    cards: [["Produit 1", "Courte description du produit.", "0 FCFA"], ["Produit 2", "Courte description du produit.", "0 FCFA"], ["Produit 3", "Courte description du produit.", "0 FCFA"]],
  },
  portfolio: {
    accent: "#0b1f44", intro: "Présentez votre métier en une phrase.", action: "Me contacter", title: "Mes réalisations",
    cards: [["Projet 1", "Ce que vous avez fait et pour qui.", ""], ["Projet 2", "Ce que vous avez fait et pour qui.", ""], ["Projet 3", "Ce que vous avez fait et pour qui.", ""]],
  },
  restaurant: {
    accent: "#b4471f", intro: "Indiquez votre quartier et vos horaires.", action: "Réserver sur WhatsApp", title: "Notre menu",
    cards: [["Plat 1", "Ingrédients principaux.", "0 FCFA"], ["Plat 2", "Ingrédients principaux.", "0 FCFA"], ["Boisson", "Fraîche du jour.", "0 FCFA"]],
  },
};

export function templateFiles(key, name) {
  if (!Object.hasOwn(TEMPLATES, key)) return null;
  const t = TEMPLATES[key];
  const title = String(name).replace(/[<>&"]/g, "");
  const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${title} : ${t.title.toLowerCase()} et contact.">
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <header>
    <h1>${title}</h1>
    <p>${t.intro}</p>
    <!-- Remplacez 22700000000 par votre numéro WhatsApp, avec l'indicatif du pays. -->
    <a class="btn" href="https://wa.me/22700000000">${t.action}</a>
  </header>
  <main>
    <h2>${t.title}</h2>
    <div class="cards">
${t.cards.map(([a, b, c]) => `      <article><h3>${a}</h3><p>${b}</p>${c ? `<b>${c}</b>` : ""}</article>`).join("\n")}
    </div>
  </main>
  <footer>© ${title}</footer>
  <script src="app.js"></script>
</body>
</html>
`;
  return { "index.html": html, "style.css": CSS.replace("color: #0b1f44;", `--accent: ${t.accent}; color: #0b1f44;`) };
}
