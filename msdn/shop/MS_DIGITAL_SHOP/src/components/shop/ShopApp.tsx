import type { ReactElement } from "react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { signOut } from "firebase/auth";
import {
  Bell,
  ChevronRight,
  ExternalLink,
  Heart,
  Home,
  Info,
  ArrowLeft,
  LayoutGrid,
  MessageSquare,
  Globe2,
  Sparkles,
  LifeBuoy,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Package,
  Share2,
  ShoppingCart,
  Store,
  Sun,
  UserRound,
  WifiOff,
} from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { usePublishedStores } from "./useProducts";
import { auth } from "@/lib/firebase";
import { AuthScreen } from "./AuthScreen";
import { Catalog } from "./Catalog";
import { CartView } from "./CartView";
import { OrdersView } from "./OrdersView";
import { MyRequests } from "./MyRequests";
import { ProductDetail } from "./ProductDetail";
import { SellerSpace } from "./SellerSpace";
import { ShopProvider, useShop } from "./ShopContext";
import { useUnreadNotices } from "./useNotices";
import { LOGO_URL, PLATFORM_CONTACT } from "./brand";
import { telLink, whatsappLink } from "@/lib/store-contact";
import { ADMIN_UID, textOr } from "@/lib/shop-logic";
import { AccountView } from "./AccountView";
import { viewFromSearch, viewToSearch, type ShopView } from "@/lib/shop-view-url";
import { FavoritesView, StoresView, SupportView } from "./CommunityViews";
import { AdminView } from "./AdminView";
import { NotificationsView } from "./NotificationsView";
import { PresentationPage } from "./PresentationPage";
import { ShopIntro } from "./ShopIntro";
import { InstallApp } from "./InstallApp";
import { AssistantWidget } from "./AssistantWidget";
import { AffiliateCenter } from "./AffiliateCenter";
import { AfricaView, AiModeView, CategoriesView, MessagesView } from "./DiscoverViews";

type View = ShopView;

interface NavItem {
  v: View;
  label: string;
  short?: string;
  icon: LucideIcon;
  badge?: number;
}

const PRIVATE_VIEWS = ["orders", "seller", "account", "favorites", "notifications", "affiliate"];

export function ShopApp(): ReactElement {
  return (
    <ShopProvider>
      <Shell />
    </ShopProvider>
  );
}

function CountBadge({ value }: { value: number | undefined }): ReactElement | null {
  if (value === undefined || value === 0) {
    return null;
  }
  return (
    <span className="absolute -right-1 -top-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-deal px-1 text-[10px] font-bold text-deal-foreground">
      {value > 99 ? "99+" : value}
    </span>
  );
}

function Shell() {
  const { user, ready, cart, seller, clearCart, avatar } = useShop();
  const [view, setView] = useState<View>({ name: "home" });
  const [dark, setDark] = useState(false);
  const [online, setOnline] = useState(true);
  const [menu, setMenu] = useState(false);
  // Keeps the store list warm so the home and the store pages open without a second wait.
  usePublishedStores();
  useEffect(() => {
    const saved = localStorage.getItem("msds-theme") === "dark";
    setDark(saved);
    document.documentElement.classList.toggle("dark", saved);
  }, []);
  useEffect(() => {
    const change = () => {
      setOnline(navigator.onLine);
    };
    change();
    window.addEventListener("online", change);
    window.addEventListener("offline", change);
    return () => {
      window.removeEventListener("online", change);
      window.removeEventListener("offline", change);
    };
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const produit = params.get("produit");
    const boutique = params.get("boutique");
    if (produit !== null && produit !== "") {
      setView({ name: "product", id: produit });
    } else if (boutique !== null && boutique !== "") {
      setView({ name: "stores", id: boutique });
    } else {
      const fromUrl = viewFromSearch(window.location.search);
      if (fromUrl !== null && fromUrl.name !== "admin" && !PRIVATE_VIEWS.includes(fromUrl.name) && fromUrl.name !== "seller") {
        setView(fromUrl);
      }
    }
  }, []);
  useEffect(() => {
    if (!ready || view.name !== "home") {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const vue = params.get("vue");
    const back =
      (params.get("payment") ?? "") !== "" ||
      (params.get("achat") ?? "") !== "" ||
      vue === "achats";
    let target: View | null = null;
    if (back) {
      target = { name: "orders" };
    } else if (vue === "compte") {
      target = { name: "account" };
    } else if (vue === "boutique") {
      target = { name: "seller" };
    } else {
      const fromUrl = viewFromSearch(window.location.search);
      if (fromUrl !== null && PRIVATE_VIEWS.includes(fromUrl.name)) {
        target = fromUrl;
      }
    }
    if (target !== null) {
      // Coming back from a payment page signed out: sign in first, then land on the purchases.
      setView(user ? target : { name: "login", next: target });
    }
  }, [user, ready, view.name]);
  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("msds-theme", next ? "dark" : "light");
  };
  const go = (v: View): void => {
    const needsLogin = PRIVATE_VIEWS.includes(v.name) && !user;
    setMenu(false);
    const next: View = needsLogin ? { name: "login", next: v } : v;
    setView(next);
    const search = viewToSearch(next);
    if (search !== window.location.search) {
      window.history.pushState({ msdnView: next }, "", window.location.pathname + search);
    }
    window.scrollTo({ top: 0 });
  };
  useEffect(() => {
    // Browser Back / Forward: show the screen the address describes.
    const onPop = (e: PopStateEvent) => {
      const state = (e.state as { msdnView?: View } | null)?.msdnView;
      const v = state ?? viewFromSearch(window.location.search) ?? { name: "home" };
      const needsLogin = PRIVATE_VIEWS.includes(v.name) && !user;
      setMenu(false);
      setView(needsLogin ? { name: "login", next: v } : v);
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
    };
  }, [user]);
  const count = cart.reduce((s, c) => s + c.quantity, 0);
  const unread = useUnreadNotices(user?.uid);

  // Bottom bar of the phone: the five destinations used most.
  const primary: Array<NavItem> = [
    { v: { name: "home" }, label: "Accueil", icon: Home },
    { v: { name: "categories" }, label: "Catégories", icon: LayoutGrid },
    { v: { name: "messages" }, label: "Messages", icon: MessageSquare, badge: unread },
    { v: { name: "cart" }, label: "Panier", icon: ShoppingCart, badge: count },
    { v: { name: "account" }, label: "Mon compte", short: "Compte", icon: UserRound },
  ];
  // Tabs under the header, on the discovery screens.
  const topTabs: Array<NavItem> = [
    { v: { name: "ai" }, label: "Mode IA", icon: Sparkles },
    { v: { name: "home" }, label: "Produits", icon: Home },
    { v: { name: "stores" }, label: "Boutiques", icon: Store },
    { v: { name: "africa" }, label: "Afrique", icon: Globe2 },
  ];
  const showTopTabs = ["home", "ai", "stores", "africa", "product"].includes(view.name);
  const buying: Array<NavItem> = [
    { v: { name: "home" }, label: "Accueil", icon: Home },
    { v: { name: "categories" }, label: "Catégories", icon: LayoutGrid },
    { v: { name: "stores" }, label: "Boutiques", icon: Store },
    { v: { name: "africa" }, label: "Afrique", icon: Globe2 },
    { v: { name: "ai" }, label: "Mode IA", icon: Sparkles },
    { v: { name: "cart" }, label: "Panier", icon: ShoppingCart, badge: count },
  ];
  // Rubriques du menu : les entrées privées n'apparaissent qu'une fois connecté.
  const personal: Array<NavItem> = user
    ? [
        { v: { name: "account" }, label: "Mon compte", icon: UserRound },
        { v: { name: "orders" }, label: "Mes achats", icon: Package },
        { v: { name: "favorites" }, label: "Favoris", icon: Heart },
        { v: { name: "messages" }, label: "Messages", icon: MessageSquare, badge: unread },
        { v: { name: "affiliate" }, label: "Parrainage", icon: Share2 },
      ]
    : // Visiteur : « Mes achats » reste visible ; la connexion est demandée puis ramène à la liste des achats.
      [{ v: { name: "orders" }, label: "Mes achats", icon: Package }];
  const selling: Array<NavItem> = user
    ? [{ v: { name: "seller" }, label: seller ? "Ma boutique" : "Créer ma boutique", icon: Store }]
    : [];
  const help: Array<NavItem> = [
    { v: { name: "support" }, label: "Assistance", icon: LifeBuoy },
    { v: { name: "about" }, label: "Comment ça marche", icon: Info },
  ];
  const groups: Array<{ title: string; items: Array<NavItem> }> = [
    { title: "Acheter", items: buying },
    { title: "Mon espace", items: personal },
    { title: "Vendre", items: selling },
    { title: "Aide", items: help },
  ].filter((g) => g.items.length > 0);
  const isActive = (n: NavItem): boolean =>
    view.name === n.v.name || (n.v.name === "home" && view.name === "product");
  async function logout() {
    await signOut(auth());
    clearCart();
    setView({ name: "home" });
    window.history.replaceState(null, "", window.location.pathname);
  }

  if (!ready) {
    return (
      <main className="min-h-[100dvh] bg-background text-center">
        <div className="mx-auto flex min-h-[100dvh] w-full max-w-xs flex-col items-center justify-center px-6">
          <img
            src={LOGO_URL}
            alt="Logo MS CHOP"
            width={96}
            height={96}
            decoding="async"
            className="app-logo h-24 w-24 rounded-2xl object-contain shadow-lg"
          />
          <p className="mt-5 font-display text-lg font-extrabold tracking-tight text-foreground">
            MS CHOP
          </p>
          <p className="mt-1 text-sm text-muted-foreground">Préparation de votre espace sécurisé…</p>
          <div className="mt-6 flex items-center gap-2 text-xs text-muted-foreground" role="status" aria-live="polite">
            <span className="h-2 w-2 animate-pulse rounded-full bg-primary" aria-hidden="true" />
            Connexion en cours
          </div>
        </div>
        <ShopIntro />
      </main>
    );
  }

  const shopParams = new URLSearchParams(window.location.search);
  const embeddedFounder = shopParams.get("embedded") === "founder";
  const legacyAdminRoute = shopParams.get("vue") === "admin" && !embeddedFounder;
  if (embeddedFounder) {
    return (
      <main className="min-h-screen bg-background p-3 text-foreground sm:p-5">
        {user?.uid === ADMIN_UID ? (
          <div className="mx-auto max-w-6xl space-y-3">
            <a
              href="/fondateur/#shop-management"
              className="inline-flex h-10 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden /> Centre Fondateur
            </a>
            <AdminView />
          </div>
        ) : user ? (
          <section className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
            <h1 className="text-xl font-bold">Accès réservé au Fondateur</h1>
            <p className="mt-2 text-sm text-muted-foreground">Connectez-vous avec le compte Fondateur MSDN autorisé à gérer MS CHOP.</p>
            <Button className="mt-4" onClick={() => { void signOut(auth()); window.location.reload(); }}>Changer de compte</Button>
          </section>
        ) : (
          <AuthScreen onDone={() => window.location.reload()} />
        )}
      </main>
    );
  }
  if (legacyAdminRoute || view.name === "admin") {
    return (
      <main className="grid min-h-screen place-items-center bg-background px-5 text-center">
        <section className="max-w-lg rounded-2xl border border-border bg-card p-6 shadow-sm">
          <h1 className="text-xl font-bold">La gestion de MS CHOP a été centralisée</h1>
          <p className="mt-2 text-sm text-muted-foreground">Les outils de gestion de la boutique sont désormais disponibles dans le Centre Fondateur MSDN.</p>
          <Button asChild className="mt-4"><a href="/fondateur/">Ouvrir le Centre Fondateur</a></Button>
        </section>
      </main>
    );
  }
  const initial = textOr(user?.displayName, textOr(user?.email, "M")).charAt(0).toUpperCase();
  const navRow = (n: NavItem): ReactElement => (
    <button
      type="button"
      key={n.label}
      className="drawer-row"
      aria-current={isActive(n) ? "page" : undefined}
      onClick={() => {
        go(n.v);
      }}
    >
      <span className="drawer-row-icon" aria-hidden>
        <n.icon className="h-[18px] w-[18px]" />
      </span>
      <span className="drawer-row-text">
        <span>{n.label}</span>
      </span>
      {n.badge !== undefined && n.badge !== 0 ? (
        <span className="rounded-full bg-deal px-2 py-0.5 text-xs font-bold text-deal-foreground">
          {n.badge > 99 ? "99+" : n.badge}
        </span>
      ) : (
        <span />
      )}
    </button>
  );
  // Services MSDN reliés à MS Shop : chacun sur sa propre ligne, titre + explication.
  const serviceLinks = (
    <div className="space-y-2">
      <a className="drawer-row drawer-service" href="https://msdigitalnetwork.site/utilisateur/" aria-label="Ouvrir l’espace membre MS DIGITAL NETWORK">
        <span className="drawer-row-icon" aria-hidden>
          <ExternalLink className="h-[18px] w-[18px]" />
        </span>
        <span className="drawer-row-text">
          <span>Espace MSDN</span>
          <small>Compte membre MS Digital Network</small>
        </span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
      </a>
      <a className="drawer-row drawer-service" href="/livreur/" aria-label="Ouvrir MSDN DELIVERY, espace livreur partenaire">
        <span className="drawer-row-icon" aria-hidden>
          <ExternalLink className="h-[18px] w-[18px]" />
        </span>
        <span className="drawer-row-text">
          <span>Espace livreur</span>
          <small>Missions et suivi MSDN Delivery</small>
        </span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
      </a>
    </div>
  );

  return (
    <div className="msdn-shop-shell min-h-screen pb-28 lg:pb-10" data-shop-view={view.name}>
      <header className="msdn-shop-topbar sticky top-0 z-30 border-b">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-2 px-3 sm:h-16 sm:px-5">
          <button
            type="button"
            onClick={() => {
              go({ name: "home" });
            }}
            aria-label="MS CHOP, retour à l’accueil"
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <img src={LOGO_URL} alt="" width={38} height={38} className="app-logo h-9 w-9 shrink-0 sm:h-10 sm:w-10" />
            <span className="min-w-0">
              <span className="block truncate font-display text-[15px] font-extrabold leading-tight sm:text-base">
                MS CHOP
              </span>
              <span className="block truncate text-[10px] font-medium leading-tight tracking-wide text-muted-foreground">
                MS DIGITAL NETWORK
              </span>
            </span>
          </button>
          <nav className="ml-6 hidden min-w-0 items-center gap-1 lg:flex" aria-label="Navigation principale">
            {buying.slice(1, 2).map((n) => (
              <Button key={n.label} variant={isActive(n) ? "secondary" : "ghost"} size="sm" onClick={() => go(n.v)}>
                {n.label}
              </Button>
            ))}
            <Button variant={view.name === "support" ? "secondary" : "ghost"} size="sm" onClick={() => go({ name: "support" })}>
              Assistance
            </Button>
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <div className="hidden sm:block">
              <InstallApp compact />
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="hidden sm:inline-flex"
              onClick={toggleTheme}
              title={dark ? "Mode clair" : "Mode sombre"}
              aria-label={dark ? "Mode clair" : "Mode sombre"}
            >
              {dark ? <Sun /> : <Moon />}
            </Button>
            {user && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Notifications MS CHOP, ${unread} non lue(s)`}
                title={`Notifications MS CHOP${unread ? ` · ${unread} non lue(s)` : ""}`}
                className="relative"
                onClick={() => {
                  go({ name: "notifications" });
                }}
              >
                <Bell />
                <CountBadge value={unread} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Panier, ${count} article${count > 1 ? "s" : ""}`}
              className="relative"
              onClick={() => {
                go({ name: "cart" });
              }}
            >
              <ShoppingCart />
              <CountBadge value={count} />
            </Button>
            {!user && (
              <Button
                size="sm"
                className="mx-1 hidden bg-brand text-primary-foreground min-[380px]:inline-flex"
                onClick={() => {
                  go({ name: "login" });
                }}
              >
                Connexion
              </Button>
            )}
            <Button
              variant="outline"
              size="icon"
              className="ml-1"
              aria-label="Ouvrir le menu"
              aria-expanded={menu}
              onClick={() => {
                setMenu(true);
              }}
            >
              <Menu />
            </Button>
          </div>
        </div>
        {showTopTabs && (
          <nav aria-label="Découvrir" className="top-tabs mx-auto max-w-[1440px] px-3 sm:px-5">
            {topTabs.map((n) => (
              <button
                key={n.label}
                type="button"
                className="top-tab"
                aria-current={isActive(n) ? "page" : undefined}
                onClick={() => {
                  go(n.v);
                }}
              >
                {n.label}
              </button>
            ))}
          </nav>
        )}
      </header>

      <Sheet open={menu} onOpenChange={setMenu}>
        <SheetContent side="right" className="shop-drawer flex w-[88vw] max-w-sm flex-col gap-0 overflow-hidden p-0 sm:max-w-sm">
          <div className="night-panel shrink-0 px-5 pb-5 pt-6">
            <SheetTitle className="sr-only">Menu MS CHOP</SheetTitle>
            <SheetDescription className="sr-only">Navigation de la boutique et accès aux services MSDN.</SheetDescription>
            {user ? (
              <button
                type="button"
                onClick={() => {
                  go({ name: "account" });
                }}
                className="flex w-full min-w-0 items-center gap-3 pr-8 text-left"
              >
                <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-gold bg-card font-display text-lg font-bold text-primary">
                  {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : initial}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-display text-base font-bold">
                    {textOr(user.displayName, "Mon compte")}
                  </span>
                  <span className="block truncate text-xs text-night-muted">{textOr(user.email, "Compte MSDN")}</span>
                </span>
              </button>
            ) : (
              <div className="pr-8">
                <p className="font-display text-lg font-bold">Bienvenue sur MS CHOP</p>
                <p className="mt-1 text-sm text-night-muted">
                  Connectez-vous pour suivre vos achats, vos favoris et votre boutique.
                </p>
                <Button
                  className="mt-4 h-11 w-full bg-gold font-bold text-gold-foreground hover:bg-gold/90"
                  onClick={() => {
                    go({ name: "login" });
                  }}
                >
                  <LogIn /> Connexion ou inscription
                </Button>
              </div>
            )}
          </div>
          <nav aria-label="Menu" className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-4">
            {groups.map((g) => (
              <div key={g.title} className="space-y-1">
                <p className="drawer-section-title">{g.title}</p>
                {g.items.map(navRow)}
              </div>
            ))}
            <div className="space-y-2">
              <p className="drawer-section-title">Services MSDN</p>
              {serviceLinks}
            </div>
            <div className="space-y-1">
              <p className="drawer-section-title">Réglages</p>
              <button type="button" className="drawer-row" onClick={toggleTheme}>
                <span className="drawer-row-icon" aria-hidden>
                  {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
                </span>
                <span className="drawer-row-text">
                  <span>{dark ? "Mode clair" : "Mode sombre"}</span>
                </span>
                <span />
              </button>
              {user && (
                <button
                  type="button"
                  className="drawer-row text-destructive"
                  onClick={() => {
                    setMenu(false);
                    void logout();
                  }}
                >
                  <span className="drawer-row-icon" aria-hidden>
                    <LogOut className="h-[18px] w-[18px] text-destructive" />
                  </span>
                  <span className="drawer-row-text">
                    <span>Déconnexion</span>
                  </span>
                  <span />
                </button>
              )}
            </div>
            <div className="px-3 pb-2 sm:hidden">
              <InstallApp compact />
            </div>
          </nav>
        </SheetContent>
      </Sheet>

      {!online && (
        <p role="status" className="flex justify-center gap-2 bg-secondary p-3 text-sm">
          <WifiOff className="h-4 w-4 shrink-0" />
          Hors connexion · vos actions reprendront avec le réseau.
        </p>
      )}
      <div
        className={
          user
            ? "mx-auto grid max-w-[1440px] lg:grid-cols-[248px_minmax(0,1fr)]"
            : "mx-auto max-w-6xl"
        }
      >
        {user && (
          <aside className="msdn-shop-sidebar sticky top-16 hidden h-[calc(100dvh-4rem)] flex-col gap-5 overflow-y-auto border-r px-3 py-5 lg:flex">
            {groups.map((g) => (
              <nav key={g.title} className="space-y-1" aria-label={g.title}>
                <p className="drawer-section-title">{g.title}</p>
                {g.items.map(navRow)}
              </nav>
            ))}
            <div className="mt-auto space-y-2 border-t border-border pt-4">
              <p className="drawer-section-title">Services MSDN</p>
              {serviceLinks}
              <button
                type="button"
                className="drawer-row text-destructive"
                onClick={() => {
                  void logout();
                }}
              >
                <span className="drawer-row-icon" aria-hidden>
                  <LogOut className="h-[18px] w-[18px] text-destructive" />
                </span>
                <span className="drawer-row-text">
                  <span>Déconnexion</span>
                </span>
                <span />
              </button>
            </div>
          </aside>
        )}
        <main className="msdn-shop-content min-w-0 px-3 py-4 sm:px-8 sm:py-6">
          {view.name === "home" && (
            <Catalog
              onOpen={(id) => {
                go({ name: "product", id });
              }}
              onOpenStore={(id) => {
                go({ name: "stores", id });
              }}
              onStores={() => {
                go({ name: "stores" });
              }}
              onLogin={() => {
                go({ name: "login" });
              }}
              onAbout={() => {
                go({ name: "about" });
              }}
              onAfrica={() => {
                go({ name: "africa" });
              }}
              onSell={() => {
                go({ name: "seller" });
              }}
              onCategories={() => {
                go({ name: "categories" });
              }}
            />
          )}
          {view.name === "ai" && (
            <AiModeView
              onOpen={(id) => {
                go({ name: "product", id });
              }}
              onLogin={() => {
                go({ name: "login", next: { name: "ai" } });
              }}
            />
          )}
          {view.name === "categories" && (
            <CategoriesView
              type={view.type}
              onType={(type) => {
                go({ name: "categories", type });
              }}
              onOpen={(id) => {
                go({ name: "product", id });
              }}
            />
          )}
          {view.name === "africa" && (
            <AfricaView
              country={view.country}
              onCountry={(country) => {
                go(country === undefined ? { name: "africa" } : { name: "africa", country });
              }}
              onOpenStore={(id) => {
                go({ name: "stores", id });
              }}
              onOpenProduct={(id) => {
                go({ name: "product", id });
              }}
            />
          )}
          {view.name === "messages" && (
            <MessagesView
              onLogin={() => {
                go({ name: "login", next: { name: "messages" } });
              }}
            />
          )}
          {view.name === "about" && (
            <PresentationPage
              onLogin={() => {
                go(user ? { name: "seller" } : { name: "login" });
              }}
              onOpenProduct={(id) => {
                go({ name: "product", id });
              }}
              onOpenStores={() => {
                go({ name: "stores" });
              }}
            />
          )}
          {view.name === "product" && (
            <ProductDetail
              id={view.id}
              onBack={() => {
                go({ name: "home" });
              }}
              onCart={() => {
                go({ name: "cart" });
              }}
              onStore={(uid, storeId) => {
                go({ name: "stores", id: storeId ?? uid });
              }}
              onLogin={() => {
                go({ name: "login", next: view });
              }}
            />
          )}
          {view.name === "cart" && (
            <CartView
              onLogin={() => {
                go({ name: "login", next: { name: "cart" } });
              }}
              onOrders={() => {
                go({ name: "orders" });
              }}
              onShop={() => {
                go({ name: "home" });
              }}
            />
          )}
          {view.name === "orders" && user && (
            <>
              <OrdersView />
              <MyRequests />
            </>
          )}
          {view.name === "seller" && user && <SellerSpace />}
          {view.name === "affiliate" && user && <AffiliateCenter />}
          {view.name === "stores" && (
            <StoresView
              onOpen={(id) => {
                go({ name: "product", id });
              }}
              onLogin={() => {
                go({ name: "login" });
              }}
              {...(view.id !== undefined && view.id !== "" ? { selected: view.id } : {})}
            />
          )}
          {view.name === "favorites" && user && (
            <FavoritesView
              onOpen={(id) => {
                go({ name: "product", id });
              }}
            />
          )}
          {view.name === "account" && user && (
            <AccountView
              onOpen={(id) => {
                go({ name: "product", id });
              }}
              onCart={() => {
                go({ name: "cart" });
              }}
            />
          )}
          {view.name === "notifications" && user && <NotificationsView />}
          {view.name === "support" && <SupportView />}
          {view.name === "login" && (
            <AuthScreen
              onDone={() => {
                const after: View = view.next ?? { name: "home" };
                setView(after);
                window.history.replaceState({ msdnView: after }, "", window.location.pathname + viewToSearch(after));
              }}
            />
          )}
        </main>
      </div>

      <footer className="mx-auto mt-6 max-w-6xl border-t border-border px-4 pb-6 pt-6 text-center text-xs text-muted-foreground">
        {(PLATFORM_CONTACT.whatsapp || PLATFORM_CONTACT.phone || PLATFORM_CONTACT.email) && (
          <div className="mb-3 flex flex-wrap justify-center gap-4">
            {PLATFORM_CONTACT.whatsapp && (
              <a
                className="inline-flex items-center gap-2 hover:underline"
                href={whatsappLink(PLATFORM_CONTACT.whatsapp)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <img src="/shop/icons/platform-logos/whatsapp.svg" alt="" width={18} height={18} loading="lazy" decoding="async" />
                WhatsApp
              </a>
            )}
            {PLATFORM_CONTACT.phone && (
              <a className="hover:underline" href={telLink(PLATFORM_CONTACT.phone)}>
                {PLATFORM_CONTACT.phone}
              </a>
            )}
            {PLATFORM_CONTACT.email && (
              <a className="hover:underline" href={`mailto:${PLATFORM_CONTACT.email}`}>
                {PLATFORM_CONTACT.email}
              </a>
            )}
          </div>
        )}
        <div className="mb-3 flex flex-wrap justify-center gap-x-5 gap-y-2 font-medium text-foreground">
          <a className="hover:underline" href="https://msdigitalnetwork.site/shop/catalogue">
            Catalogue
          </a>
          <a className="hover:underline" href="https://msdigitalnetwork.site/conseils/">
            Conseils &amp; actualités
          </a>
          <a className="hover:underline" href="https://msdigitalnetwork.site/">
            MS DIGITAL NETWORK
          </a>
        </div>
        © {new Date().getFullYear()} MS CHOP · Une application de l’écosystème MS Digital Network
      </footer>

      {view.name !== "ai" && view.name !== "login" && <AssistantWidget raised={view.name === "product"} />}
      <nav
        aria-label="Navigation mobile"
        className="bottom-dock lg:hidden"
      >
        {primary.map((n) => (
          <button
            type="button"
            key={n.label}
            aria-current={isActive(n) ? "page" : undefined}
            onClick={() => {
              go(n.v);
            }}
            className="bottom-nav-item"
          >
            <span>
              <n.icon className="h-5 w-5" />
              <CountBadge value={n.badge} />
            </span>
            <span className="max-w-full truncate">{n.short ?? n.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
