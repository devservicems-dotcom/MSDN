import { useState } from "react";

// Vidéo de présentation sans sous-titres automatiques : chargée seulement à la demande (preload="none"),
// avec miniature, texte de remplacement et transcription si la vidéo ne se charge pas.
const SLIDES: ReadonlyArray<readonly [string, string]> = [
  ["Vos agents IA, sous votre contrôle", "Un projet de MS Digital Network."],
  ["Une mission, un agent", "Donnez un rôle et des consignes : l’agent rédige, analyse et répond."],
  ["Décrivez. Il construit.", "Sites, applications et scripts créés à partir d’une description."],
  ["De l’idée à la vidéo", "Scripts, storyboards, visuels et voix pour vos réseaux."],
  ["Fini le travail répétitif", "Programmez vos tâches et reliez vos services."],
  ["Rien sans votre accord", "Plafond de dépense à zéro par défaut. Vos clés restent chiffrées."],
  ["Votre premier agent vous attend", "Connectez-vous avec votre compte MS Digital Network."],
];
const BASE = "/media";
const JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "VideoObject",
  name: "MS AGENT STUDIO en 25 secondes",
  description: "Présentation de MS AGENT STUDIO : agents IA, MS Code, studio de création et automatisation, sous le contrôle de l’utilisateur.",
  thumbnailUrl: "https://ms-agent-studio.msdigitalnetwork.workers.dev/media/studio-presentation-poster.jpg",
  contentUrl: "https://ms-agent-studio.msdigitalnetwork.workers.dev/media/studio-presentation.mp4",
  uploadDate: "2026-12-22T00:00:00+01:00",
  duration: "PT25S",
  inLanguage: "fr",
});

export function PresentationVideo() {
  const [failed, setFailed] = useState(false);
  return (
    <section aria-labelledby="presentation-video-title" className="mx-auto w-full max-w-4xl space-y-4 text-center">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-gold">Présentation</p>
      <h2 id="presentation-video-title" className="font-display text-2xl font-extrabold sm:text-3xl">
        MS AGENT STUDIO en 25 secondes
      </h2>
      <div className="relative aspect-video overflow-hidden rounded-3xl border border-gold/50 bg-card shadow-glow">
        {failed ? (
          <div className="absolute inset-0">
            <img
              src={`${BASE}/studio-presentation-poster.jpg`}
              alt="MS AGENT STUDIO en 25 secondes"
              width={1280}
              height={720}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
            <p className="absolute inset-x-0 bottom-0 bg-black/75 p-3 text-left text-sm text-white">
              La vidéo ne se charge pas sur cette connexion.{" "}
              <a className="font-bold underline" href={`${BASE}/studio-presentation.mp4`}>
                Ouvrir la vidéo
              </a>{" "}
              ou lisez son texte ci-dessous.
            </p>
          </div>
        ) : (
          <video
            controls
            playsInline
            preload="none"
            poster={`${BASE}/studio-presentation-poster.jpg`}
            width={1280}
            height={720}
            onError={() => setFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
          >
            <source src={`${BASE}/studio-presentation.mp4`} type="video/mp4" onError={() => setFailed(true)} />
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
