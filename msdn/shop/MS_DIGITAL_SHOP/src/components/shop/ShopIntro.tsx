import type { ReactElement } from "react";
import { AFRICAN_COUNTRIES, countrySlug, flagOf } from "@/lib/africa";
import { MobileMoneyLogos } from "./PaymentMeans";

// Readable content served with the very first response, before the account check finishes:
// visitors on a slow connection and search engines get the real presentation of MS CHOP and
// links to every public page, instead of an empty waiting screen.
const DEPARTMENTS: Array<[string, string, string]> = [
  ["ebooks", "E-books", "Guides et livres PDF reçus par e-mail"],
  ["formations", "Formations", "Apprendre en ligne, à votre rythme"],
  ["numerique", "Produits numériques", "Fichiers et modèles à télécharger"],
  ["services", "Services", "Prestations sur mesure"],
  ["produits", "Produits livrés", "Colis suivi étape par étape"],
];

const PROMISES: Array<[string, string]> = [
  ["Paiement protégé", "Le vendeur n’est payé qu’après la livraison ou votre confirmation."],
  ["Mobile Money", "MTN MoMo, Moov, Airtel, Orange, Wave, Mixx by Yas. MyNITA et AmanaTa au Niger (+227)."],
  ["Toute l’Afrique", "54 pays, prix en FCFA, boutiques vérifiées."],
  ["Vendez en 5 minutes", "Ouvrez votre boutique, publiez, partagez votre lien."],
];

export function ShopIntro(): ReactElement {
  return (
    <section aria-labelledby="shop-intro-title" className="mx-auto w-full max-w-5xl px-4 pb-16 text-left">
      <div className="hero-aurora relative overflow-hidden rounded-3xl bg-brand p-6 text-primary-foreground sm:p-10">
        <p className="text-xs font-bold uppercase tracking-[0.2em] opacity-80">MS CHOP · MS Digital Network</p>
        <h1 id="shop-intro-title" className="mt-3 font-display text-3xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">
          La marketplace de toute l’Afrique.
        </h1>
        <p className="mt-2 font-display text-lg font-bold text-gold sm:text-2xl">Achetez malin. Vendez partout.</p>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed opacity-90 sm:text-base">
          E-books, formations, services et produits vendus par des boutiques africaines. Vous payez par
          Mobile Money, vous suivez votre commande étape par étape, et le vendeur n’est payé qu’après la
          livraison.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a href="/shop/catalogue" className="inline-flex h-12 items-center rounded-full bg-gold px-6 text-sm font-extrabold text-gold-foreground">
            Voir le catalogue
          </a>
          <a href="/shop/afrique" className="inline-flex h-12 items-center rounded-full border border-white/40 px-6 text-sm font-bold">
            Choisir mon pays
          </a>
        </div>
      </div>

      <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {PROMISES.map(([title, text]) => (
          <li key={title} className="rounded-2xl border border-border bg-card p-4">
            <p className="font-display text-base font-extrabold text-foreground">{title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{text}</p>
          </li>
        ))}
      </ul>

      <MobileMoneyLogos withNiger className="mt-4 sm:grid-cols-8" />

      <h2 className="mt-10 font-display text-xl font-extrabold text-foreground sm:text-2xl">Les rayons</h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {DEPARTMENTS.map(([slug, label, hint]) => (
          <li key={slug}>
            <a href={`/shop/rayon/${slug}`} className="block h-full rounded-2xl border border-border bg-card p-4 transition-colors hover:border-primary">
              <span className="block font-bold text-foreground">{label}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>
            </a>
          </li>
        ))}
      </ul>

      <h2 className="mt-10 font-display text-xl font-extrabold text-foreground sm:text-2xl">MS CHOP dans votre pays</h2>
      <ul className="mt-3 flex flex-wrap gap-2">
        {AFRICAN_COUNTRIES.map((country) => (
          <li key={country.code}>
            <a
              href={`/shop/pays/${countrySlug(country)}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:border-primary"
            >
              <span aria-hidden>{flagOf(country.code)}</span> {country.name}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
