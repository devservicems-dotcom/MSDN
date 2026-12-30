import { useState } from "react";

// Vidéo de présentation sans sous-titres incrustés à l’écran : chargée seulement à la demande (preload="none"),
// avec miniature, texte de remplacement et transcription si la vidéo ne se charge pas.
const SLIDES: ReadonlyArray<readonly [string, string]> = [
  ["MS CHOP", "La marketplace de toute l’Afrique."],
  ["Un seul endroit", "E-books, formations, services et produits."],
  ["Prix clairs", "Prix affichés en FCFA, sans inscription."],
  ["Paiement par Mobile Money", "Argent gardé jusqu’à la réception."],
  ["Achetez. Vendez. Faites-vous livrer.", "msdigitalnetwork.site/shop"],
];
const BASE = "/shop/media";
const JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "VideoObject",
  name: "MS CHOP en 20 secondes",
  description: "Présentation de MS CHOP : e-books, formations, services et produits, prix en FCFA et paiement par Mobile Money.",
  thumbnailUrl: "https://msdigitalnetwork.site/shop/media/shop-presentation-2027-poster.jpg",
  contentUrl: "https://msdigitalnetwork.site/shop/media/shop-presentation-2027.mp4",
  uploadDate: "2026-12-27T00:00:00+01:00",
  duration: "PT20S",
  inLanguage: "fr",
});

export function PresentationVideo() {
  const [failed, setFailed] = useState(false);
  return (
    <section aria-labelledby="presentation-video-title" className="mx-auto w-full max-w-4xl space-y-4 text-center">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">Présentation</p>
      <h2 id="presentation-video-title" className="font-display text-2xl font-extrabold sm:text-3xl">
        MS CHOP en 20 secondes
      </h2>
      <div className="relative aspect-video overflow-hidden rounded-3xl border border-gold/50 bg-night shadow-glow">
        {failed ? (
          <div className="absolute inset-0">
            <img
              src={`${BASE}/shop-presentation-2027-poster.jpg`}
              alt="MS CHOP en 20 secondes"
              width={1280}
              height={720}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
            <p className="absolute inset-x-0 bottom-0 bg-black/75 p-3 text-left text-sm text-white">
              La vidéo ne se charge pas sur cette connexion.{" "}
              <a className="font-bold underline" href={`${BASE}/shop-presentation-2027.mp4`}>
                Ouvrir la vidéo
              </a>{" "}
              ou lisez son texte ci-dessous.
            </p>
          </div>
        ) : (
          <video
            controls
            playsInline
            muted
            preload="none"
            poster={`${BASE}/shop-presentation-2027-poster.jpg`}
            width={1280}
            height={720}
            onError={() => setFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
          >
            <source src={`${BASE}/shop-presentation-2027.mp4`} type="video/mp4" onError={() => setFailed(true)} />
          </video>
        )}
      </div>
      <details className="mx-auto max-w-2xl rounded-xl border border-border bg-card p-3 text-left text-sm">
        <summary className="cursor-pointer font-bold">Lire le texte de la vidéo</summary>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5">
          {SLIDES.map(([heading, text]) => (
            <li key={heading}>
              <strong>{heading}</strong> — {text}
            </li>
          ))}
        </ol>
      </details>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON_LD }} />
    </section>
  );
}
