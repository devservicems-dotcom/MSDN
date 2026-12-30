import type { ReactElement } from "react";
import { readStores } from "@/lib/shop-records";
import { useEffect, useState } from "react";
import { onValue, ref } from "firebase/database";
import {
  ArrowRight,
  BadgeCheck,
  Check,
  Smartphone,
  Mail,
  MessageSquareWarning,
  PlayCircle,
  ShieldCheck,
  Sparkles,
  Store,
  Truck,
} from "lucide-react";
import heroPhoto from "@/assets/landing-hero.webp";
import deliveryPhoto from "@/assets/landing-delivery.webp";
import ebookPhoto from "@/assets/landing-ebook.webp";
import sellerPhoto from "@/assets/landing-seller.webp";
import { bestProducts } from "@/lib/order-tracking";
import { PresentationVideo } from "./PresentationVideo";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { db, MSDN_URL, SHOP_ROOT } from "@/lib/firebase";
import { hasVerifiedBadge } from "@/lib/shop-logic";
import { LOGO_URL } from "./brand";
import { InstallApp } from "./InstallApp";
import { MobileMoneyLogos } from "./PaymentMeans";
import { ProductCard } from "./Catalog";
import { EcosystemSection } from "./Ecosystem";
import { Reveal } from "./Reveal";
import { useProducts } from "./useProducts";
import { useShop } from "./ShopContext";
import type { StoreInfo } from "./SellerSpace";

export function PresentationPage({
  onLogin,
  onOpenProduct,
  onOpenStores,
}: {
  onLogin: () => void;
  onOpenProduct: (id: string) => void;
  onOpenStores: () => void;
}): ReactElement {
  const { products } = useProducts();
  const { badges, user } = useShop();
  const [stores, setStores] = useState<Array<StoreInfo>>([]);
  const [brokenLogos, setBrokenLogos] = useState<Set<string>>(new Set());

  useEffect(() => {
    return onValue(
      ref(db(), `${SHOP_ROOT}/stores`),
      (s) => {
        setStores(
          readStores(s)
            .filter((x) => x.status === "published")
            .slice(0, 6),
        );
      },
      () => {
        setStores([]);
      },
    );
  }, []);

  const verified = new Set(
    Object.entries(badges)
      .filter(([, badge]) => hasVerifiedBadge(badge))
      .map(([uid]) => uid),
  );
  // Page de présentation : seulement les meilleurs produits, jamais tout le catalogue.
  const featured = bestProducts(products, verified, 4);

  return (
    <div className="space-y-16 pb-10 sm:space-y-24">
      <section className="relative px-2 pt-6 text-center sm:pt-10">
        <div className="hero-rise mx-auto flex max-w-3xl flex-col items-center gap-5">
          <div className="splash-logo-ring soft-float rounded-full p-1.5">
            <img
              src={LOGO_URL}
              alt="MS Digital Shop"
              width={112}
              height={112}
              className="app-logo h-20 w-20 rounded-full object-cover sm:h-24 sm:w-24"
            />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1 text-xs font-semibold text-primary">
            <Sparkles className="h-3.5 w-3.5" /> MS CHOP · Marketplace digitale partout en
            Afrique
          </span>
          <h1 className="font-display text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-6xl lg:text-7xl">
            Achetez, vendez et lancez votre{" "}
            <span className="text-gradient-brand">boutique digitale</span>.
          </h1>
          <p className="font-display text-lg font-bold text-primary sm:text-2xl">
            Achetez malin. Vendez partout.
          </p>
          <p className="max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-lg">
            Ebooks, formations, services et produits des membres MS Digital Network. Paiement
            protégé, livraison suivie étape par étape et assistant intelligent pour vous guider.
          </p>
          <div className="flex w-full flex-col items-stretch gap-3 sm:w-auto sm:flex-row sm:justify-center">
            <Button
              size="lg"
              onClick={onLogin}
              className="h-12 rounded-full bg-brand px-6 text-primary-foreground shadow-glow"
            >
              {user ? "Ouvrir ma boutique" : "Se connecter avec MSDN"} <ArrowRight className="h-4 w-4" />
            </Button>
            <InstallApp large />
            <Button
              size="lg"
              variant="outline"
              onClick={onOpenStores}
              className="h-12 rounded-full px-6"
            >
              <Store className="h-4 w-4" /> Découvrir les boutiques
            </Button>
          </div>
        </div>

        {/* Mosaïque de photos */}
        <div className="mx-auto mt-10 grid max-w-5xl gap-3 text-left sm:mt-14 sm:grid-cols-[1.15fr_1fr] sm:gap-4">
          <figure className="photo-tile photo-zoom relative min-h-[26rem] sm:min-h-[34rem]">
            <video
              src="/shop/media/shop.mp4"
              poster={heroPhoto}
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
              aria-label="Une vendeuse prépare une commande dans sa boutique"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-x-0 bottom-0 bg-photo-scrim p-5 pt-24 text-primary-foreground sm:p-7 sm:pt-28">
              <p className="font-display text-2xl font-extrabold leading-tight sm:text-3xl">
                Votre boutique dans la poche.
              </p>
              <p className="mt-1 text-sm opacity-85">
                Publiez, vendez et encaissez depuis votre téléphone.
              </p>
            </div>
            <div className="glass-chip absolute left-4 top-4 flex items-center gap-2 sm:left-6 sm:top-6">
              <ShieldCheck className="h-4 w-4 text-primary" />
              <span>Paiement protégé</span>
            </div>
          </figure>
          <div className="grid gap-3 sm:gap-4">
            <figure className="photo-tile photo-zoom relative min-h-56">
              <img
                src={deliveryPhoto}
                alt="Livreur remettant un colis à une cliente"
                width={1200}
                height={900}
                loading="lazy"
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="glass-chip absolute bottom-4 left-4 flex items-center gap-2">
                <Truck className="h-4 w-4 text-primary" />
                <span>Colis suivi jusqu’à votre porte</span>
              </div>
            </figure>
            <figure className="photo-tile photo-zoom relative min-h-56">
              <img
                src={ebookPhoto}
                alt="Lecteur consultant un ebook sur sa tablette"
                width={1200}
                height={900}
                loading="lazy"
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="glass-chip absolute bottom-4 left-4 flex items-center gap-2">
                <Mail className="h-4 w-4 text-primary" />
                <span>Ebook reçu par e-mail en un instant</span>
              </div>
            </figure>
          </div>
        </div>
      </section>

      {/* Chiffres et confiance */}
      <Reveal>
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["24 h/24", "Achat et téléchargement"],
            ["0 F", "Frais cachés"],
            ["100 %", "Paiements vérifiés"],
            ["14 j", "Pour faire une réclamation"],
          ].map(([v, l]) => (
            <div
              key={l}
              className="rounded-2xl border border-border bg-card/80 p-4 text-center backdrop-blur"
            >
              <p className="font-display text-2xl font-extrabold text-primary sm:text-3xl">{v}</p>
              <p className="text-xs text-muted-foreground">{l}</p>
            </div>
          ))}
        </section>
      </Reveal>

      {/* Règles de confiance visibles dès la présentation publique */}
      <Reveal>
        <section className="grid gap-3 rounded-3xl border border-border bg-card p-4 sm:grid-cols-4 sm:p-5" aria-label="Règles d’accès et de protection MS CHOP">
          {[
            ["Gratuit", "Inscription et première boutique à 0 FCFA"],
            ["Toute l’Afrique", "Boutiques ouvertes aux visiteurs"],
            ["Paiement protégé", "Séquestre de 3 jours pour les produits numériques et 7 jours pour les colis"],
            ["E-books sans compte", "Achat invité avec une adresse e-mail"],
          ].map(([title, detail]) => (
            <div key={title} className="min-w-0 space-y-1">
              <p className="font-bold text-primary">{title}</p>
              <p className="text-xs leading-5 text-muted-foreground">{detail}</p>
            </div>
          ))}
        </section>
      </Reveal>

      {/* Livraison suivie */}
      <Reveal>
        <PresentationVideo />

        <section className="grid items-center gap-8 lg:grid-cols-2 lg:gap-14">
          <div className="space-y-4">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">
              Livraison et réclamations
            </p>
            <h2 className="text-3xl font-extrabold leading-tight sm:text-4xl">
              Vous savez toujours où est votre commande.
            </h2>
            <p className="text-muted-foreground">
              Chaque étape apparaît dans « Mes achats » et vous prévient : préparation, expédition,
              acheminement, livraison. Un souci ? Une réclamation suspend le paiement du vendeur
              jusqu’à la décision de MS Digital Shop.
            </p>
            <ol className="space-y-0">
              {[
                ["Paiement confirmé", true],
                ["Préparation du colis", true],
                ["Colis expédié · numéro de suivi", true],
                ["En cours de livraison", false],
                ["Commande reçue", false],
              ].map(([label, done], index, all) => (
                <li key={String(label)} className="relative flex gap-3 pb-4 last:pb-0">
                  {index < all.length - 1 && (
                    <span
                      aria-hidden
                      className={`absolute left-[11px] top-6 h-[calc(100%-1.25rem)] w-0.5 ${done === true ? "bg-primary" : "bg-border"}`}
                    />
                  )}
                  <span
                    className={`z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${done === true ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`}
                  >
                    {done === true && <Check className="h-3.5 w-3.5" />}
                  </span>
                  <span
                    className={`text-sm ${done === true ? "font-semibold" : "text-muted-foreground"}`}
                  >
                    {label}
                  </span>
                </li>
              ))}
            </ol>
          </div>
          <figure className="photo-tile photo-zoom relative aspect-[4/3]">
            <img
              src={deliveryPhoto}
              alt="Remise d’un colis suivi à une cliente"
              width={1200}
              height={900}
              loading="lazy"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="glass-chip absolute right-4 top-4 flex items-center gap-2">
              <MessageSquareWarning className="h-4 w-4 text-primary" />
              <span>Réclamation en 1 minute</span>
            </div>
          </figure>
        </section>
      </Reveal>

      {/* Vendeurs + IA */}
      <Reveal>
        <div className="space-y-6">
          <section aria-labelledby="seller-opening-price-title" className="rounded-3xl border border-border bg-card p-5 shadow-glow sm:p-7">
            <div className="mb-4 space-y-2">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">Tarifs vendeurs · ouverture transparente</p>
              <h2 id="seller-opening-price-title" className="text-2xl font-extrabold sm:text-3xl">Ouvrez votre boutique sans frais cachés.</h2>
              <p className="text-sm text-muted-foreground">La première boutique est accessible à tous les membres inscrits. Aucun Pass VIP n’est nécessaire pour l’ouverture.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <article className="rounded-2xl border border-primary/30 bg-primary/[0.045] p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-primary">Boutique #1</p>
                <p className="mt-1 text-3xl font-extrabold">0 FCFA</p>
                <p className="mt-1 text-sm text-muted-foreground">Première boutique 100 % gratuite pour chaque membre inscrit.</p>
              </article>
              <article className="rounded-2xl border border-border bg-secondary/40 p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Boutique #2</p>
                <p className="mt-1 text-3xl font-extrabold">2 000 FCFA</p>
                <p className="mt-1 text-sm text-muted-foreground">Paiement unique pour l’ouverture d’une deuxième boutique.</p>
              </article>
            </div>
            <p className="mt-4 rounded-xl border border-border bg-background p-3 text-xs leading-5 text-muted-foreground">Retraits vendeurs : minimum 1 000 FCFA, frais de retrait de 10 %. Les fonds numériques sont libérés après 3 jours ; les fonds des produits physiques, 7 jours après expédition. Une confirmation de réception plus tôt peut libérer les fonds, tandis qu’une réclamation ouverte les bloque jusqu’à décision.</p>
          </section>
          <section className="grid items-center gap-8 lg:grid-cols-2 lg:gap-14">
          <figure className="photo-tile photo-zoom relative order-last aspect-[4/3] lg:order-first">
            <img
              src={sellerPhoto}
              alt="Vendeuse préparant les commandes de sa boutique"
              width={1200}
              height={900}
              loading="lazy"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="glass-chip absolute bottom-4 left-4 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              <span>Description rédigée par l’IA</span>
            </div>
          </figure>
          <div className="space-y-4">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">
              Pour les vendeurs
            </p>
            <h2 className="text-3xl font-extrabold leading-tight sm:text-4xl">
              Ouvrez votre boutique, l’intelligence artificielle vous aide.
            </h2>
            <p className="text-muted-foreground">
              Logo, vidéo de présentation, produits numériques ou physiques : tout se gère depuis
              votre téléphone. L’assistant rédige vos descriptions et répond aux questions de vos
              clients, jour et nuit.
            </p>
            <ul className="space-y-2 text-sm">
              {[
                "Descriptions de produits rédigées en un clic",
                "Suivi des colis mis à jour en un geste",
                "Paiements Mobile Money, MyNITA et AmanaTa, retraits sécurisés",
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> {item}
                </li>
              ))}
            </ul>
            <Button
              onClick={onLogin}
              className="h-11 rounded-full bg-brand px-6 text-primary-foreground"
            >
              Créer ma boutique <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
          </section>
        </div>
      </Reveal>

      {/* Ce qui rend la boutique unique */}
      <Reveal>
        <section className="space-y-5">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">
              Pourquoi MS Digital Shop
            </p>
            <h2 className="text-2xl font-extrabold sm:text-4xl">
              Tout ce qu’il faut pour acheter et vendre sereinement.
            </h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: ShieldCheck,
                t: "Paiement protégé (séquestre)",
                d: "Votre argent reste sous le contrôle de MS Digital Shop. Le vendeur n’est payé qu’après la livraison ou votre confirmation.",
              },
              {
                icon: Mail,
                t: "Ebook livré dans votre e-mail",
                d: "Dès le paiement confirmé, vous recevez un reçu professionnel et votre fichier, aussi disponible dans votre bibliothèque.",
              },
              {
                icon: Truck,
                t: "Livraison avec suivi",
                d: "Frais de livraison affichés avant de payer, numéro de suivi envoyé par e-mail dès l’expédition du colis.",
              },
              {
                icon: Smartphone,
                t: "Mobile Money, MyNITA, AmanaTa",
                d: "MTN MoMo, Moov, Airtel, Orange, Wave, Mixx by Yas, MyNITA et AmanaTa, sur une page de paiement claire.",
              },
              {
                icon: Sparkles,
                t: "Assistant intelligent",
                d: "Une intelligence artificielle vous conseille un produit, explique un paiement ou vous guide pour une réclamation.",
              },
              {
                icon: MessageSquareWarning,
                t: "Réclamation simple",
                d: "Colis non reçu ou produit non conforme : signalez-le depuis « Mes achats », le paiement du vendeur est suspendu.",
              },
            ].map((f) => (
              <div
                key={f.t}
                className="group space-y-2.5 rounded-2xl border border-border bg-card p-6 transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-glow"
              >
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-primary-foreground">
                  <f.icon className="h-5 w-5" />
                </span>
                <h3 className="text-lg font-bold">{f.t}</h3>
                <p className="text-sm text-muted-foreground">{f.d}</p>
              </div>
            ))}
          </div>
          <div className="mt-6 rounded-2xl border border-border bg-card p-5">
            <h3 className="text-base font-bold">Payez avec le moyen que vous utilisez déjà</h3>
            <p className="mb-3 mt-1 text-sm text-muted-foreground">
              Mobile Money dans toute l’Afrique. MyNITA et AmanaTa pour les numéros du Niger (+227).
            </p>
            <MobileMoneyLogos withNiger className="sm:grid-cols-8" />
          </div>
        </section>
      </Reveal>

      {/* Comment ça marche */}
      <Reveal>
        <section className="rounded-3xl bg-brand p-6 text-primary-foreground sm:p-10">
          <h2 className="text-2xl font-extrabold sm:text-3xl">Comment ça marche</h2>
          <ol className="mt-6 grid gap-4 sm:grid-cols-4">
            {[
              "Connectez-vous avec votre compte MSDN.",
              "Choisissez vos produits et payez en toute sécurité.",
              "Recevez votre reçu, votre ebook ou votre numéro de suivi par e-mail.",
              "Confirmez la réception : le vendeur est payé.",
            ].map((t, i) => (
              <li key={t} className="rounded-2xl bg-primary-foreground/10 p-4 backdrop-blur">
                <span className="font-display text-3xl font-extrabold opacity-70">0{i + 1}</span>
                <p className="mt-2 text-sm">{t}</p>
              </li>
            ))}
          </ol>
        </section>
      </Reveal>

      {/* Featured Stores with presentation video indicator */}
      {stores.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold sm:text-2xl">Boutiques à la une</h2>
              <p className="text-sm text-muted-foreground">
                Des vendeurs vérifiés de l’écosystème MS Digital Network.
              </p>
            </div>
            <Button variant="ghost" onClick={onOpenStores}>
              Tout voir <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {stores.map((s) => (
              <button
                key={s.ownerUid}
                onClick={onOpenStores}
                className="flex items-start gap-3.5 rounded-2xl border border-border bg-card p-4 text-left transition hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-glow"
              >
                {s.logo !== undefined && s.logo !== "" && !brokenLogos.has(s.ownerUid) ? (
                  <img
                    src={s.logo}
                    alt={`Logo de la boutique ${s.name}`}
                    loading="lazy"
                    className="store-logo h-14 w-14 shrink-0"
                    onError={() => {
                      setBrokenLogos((previous) => new Set(previous).add(s.ownerUid));
                    }}
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                    <Store className="h-6 w-6" />
                  </div>
                )}
                <div className="min-w-0 space-y-1">
                  <p className="flex items-center gap-1 font-semibold">
                    <span className="truncate">{s.name}</span>
                    {hasVerifiedBadge(badges[s.ownerUid]) && (
                      <BadgeCheck className="h-4 w-4 shrink-0 text-primary" />
                    )}
                  </p>
                  <p className="line-clamp-2 text-xs text-muted-foreground">
                    {s.description || "Boutique officielle MSDN"}
                  </p>
                  {s.presentationVideo !== undefined && s.presentationVideo !== "" && (
                    <Badge variant="secondary" className="mt-1 gap-1 text-[11px]">
                      <PlayCircle className="h-3 w-3 text-primary" /> Vidéo de présentation
                    </Badge>
                  )}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Meilleurs produits */}
      {featured.length > 0 && (
        <section className="space-y-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">Sélection</p>
            <h2 className="text-2xl font-extrabold sm:text-3xl">
              Les meilleurs produits du moment
            </h2>
            <p className="text-sm text-muted-foreground">
              Connectez-vous pour découvrir tout le catalogue et ajouter au panier.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {featured.map((p) => (
              <ProductCard
                key={p.id}
                p={p}
                onOpen={() => {
                  onOpenProduct(p.id);
                }}
              />
            ))}
          </div>
          <div className="text-center">
            <Button variant="outline" className="rounded-full" onClick={onLogin}>
              Voir tout le catalogue <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </section>
      )}

      {/* Questions fréquentes */}
      <Reveal>
        <section className="mx-auto max-w-3xl space-y-3">
          <h2 className="text-center text-2xl font-extrabold sm:text-3xl">Questions fréquentes</h2>
          {[
            [
              "Quand le vendeur reçoit-il mon argent ?",
              "Les fonds restent sous séquestre : libération après 3 jours pour un produit numérique et 7 jours après l’expédition d’un produit physique, ou plus tôt si l’acheteur confirme la réception. Une réclamation ouverte suspend la libération jusqu’à la décision de l’équipe.",
            ],
            [
              "Comment je reçois mon ebook ?",
              "Par e-mail juste après la confirmation du paiement, avec votre reçu. Il reste téléchargeable à tout moment dans « Mes achats ».",
            ],
            [
              "Comment suivre ma livraison ?",
              "Le vendeur ajoute le transporteur et le numéro de suivi : vous les recevez par e-mail et dans « Mes achats ».",
            ],
            [
              "Comment faire une réclamation ?",
              "Dans « Mes achats », ouvrez la commande et touchez « Faire une réclamation » dans les 14 jours suivant le paiement. Le vendeur peut répondre, puis MS Digital Shop tranche.",
            ],
            [
              "Puis-je ouvrir ma boutique ?",
              "Oui, l'ouverture de votre première boutique est 100 % gratuite (0 FCFA) pour tous les membres inscrits. L'ouverture d'une deuxième boutique coûte 2 000 FCFA en paiement unique.",
            ],
            [
              "Quel est le minimum de retrait vendeur et quels sont les frais ?",
              "Le retrait vendeur MS CHOP est possible à partir de 1 000 FCFA de fonds libérés. Les frais de retrait sont de 10 % du montant demandé ; le montant net estimé est affiché avant l’envoi de la demande. Chaque demande est vérifiée par l’équipe.",
            ],
          ].map(([q, r]) => (
            <details
              key={q}
              className="group rounded-2xl border border-border bg-card p-4 open:shadow-glow"
            >
              <summary className="cursor-pointer list-none font-semibold">{q}</summary>
              <p className="mt-2 text-sm text-muted-foreground">{r}</p>
            </details>
          ))}
        </section>
      </Reveal>

      <Reveal>
        <EcosystemSection />
      </Reveal>

      {/* Final CTA */}
      <Reveal>
        <section className="rounded-3xl border border-border bg-card p-8 text-center shadow-glow sm:p-12">
          <h2 className="font-display text-2xl font-extrabold sm:text-3xl">
            Prêt à rejoindre MS Digital Shop ?
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">
            Connectez-vous avec votre compte MS Digital Network pour accéder au catalogue complet,
            gérer vos achats ou publier votre propre boutique.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button size="lg" onClick={onLogin} className="bg-brand text-primary-foreground">
              Se connecter maintenant
            </Button>
            <Button size="lg" variant="outline" asChild>
              <a href={MSDN_URL} target="_blank" rel="noopener noreferrer">
                Ouvrir MS Digital Network
              </a>
            </Button>
          </div>
        </section>
      </Reveal>
    </div>
  );
}
