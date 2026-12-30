import type { ReactElement } from "react";
import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, Check, Copy, Link2, Loader2, RefreshCw, Share2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fcfa } from "@/lib/shop-logic";
import { loadAffiliateDashboard, requestAffiliatePayout } from "@/lib/shop-affiliate-client";
import { copyPublicUrl, productPublicUrl, sharePublicProduct } from "@/lib/product-share";
import { isListed, useProducts, usePublishedStores } from "./useProducts";
import { useWithdrawalMethods } from "./useWithdrawalMethods";
import type { AffiliateDashboard } from "@/lib/shop-affiliate-client";

const STATUS = new Map<string, string>([["pending", "En attente de livraison / libération"], ["available", "Disponible"]]);
const WITHDRAWAL_STATUS = new Map<string, string>([["pending", "En attente"], ["approved", "Approuvé"], ["paid", "Versé"], ["rejected", "Refusé"]]);

export function AffiliateCenter(): ReactElement {
  const [data, setData] = useState<AffiliateDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [amount, setAmount] = useState("");
  const [methodId, setMethodId] = useState("");
  const [recipient, setRecipient] = useState("");
  const { products, loading: productsLoading } = useProducts();
  const { ids: publishedStoreIds } = usePublishedStores();
  const { methods: configuredMethods, loading: payoutMethodsLoading } = useWithdrawalMethods();
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    try {
      setData(await loadAffiliateDashboard());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Affiliation indisponible.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (data && !configuredMethods.some((method) => method.id === methodId)) {
      setMethodId(configuredMethods[0]?.id ?? "");
    }
  }, [data, configuredMethods, methodId]);

  async function copyLink() {
    if (!data) return;
    try {
      await copyPublicUrl(data.referralUrl);
      setCopied(true);
      toast.success("Lien affilié copié.");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Copie impossible. Sélectionnez le lien pour le copier.");
    }
  }

  async function shareLink() {
    if (!data) return;
    if (navigator.share) {
      try { await navigator.share({ title: "MS DIGITAL SHOP", text: "Découvrez les produits sur MS CHOP.", url: data.referralUrl }); }
      catch { /* The share sheet was closed by the user. */ }
    } else {
      await copyLink();
    }
  }

  const payoutGross = Math.floor(Number(amount) || 0);
  const payoutFee = payoutGross > 0 ? Math.floor((payoutGross * 10 + 99) / 100) : 0;
  const payoutNet = Math.max(0, payoutGross - payoutFee);

  async function askPayout() {
    const value = Math.floor(Number(amount));
    if (!Number.isSafeInteger(value) || value < 1000) {
      toast.error("Le retrait minimum affilié est de 1 000 FCFA.");
      return;
    }
    if (!methodId || recipient.trim().length < 6) {
      toast.error("Choisissez un moyen de retrait et indiquez votre numéro de réception.");
      return;
    }
    setSubmitting(true);
    try {
      const message = await requestAffiliatePayout({ amount: value, methodId, recipient: recipient.trim() });
      toast.success(message);
      setAmount("");
      setRecipient("");
      await refresh(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Demande non envoyée.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <div className="grid min-h-64 place-items-center text-muted-foreground"><Loader2 className="h-7 w-7 animate-spin" /></div>;
  if (!data) return <section className="mx-auto max-w-xl space-y-3 rounded-2xl border border-border bg-card p-5"><h1 className="text-xl font-bold">Programme d’affiliation</h1><p className="text-sm text-muted-foreground">Impossible de charger les informations.</p><Button onClick={() => void refresh()}><RefreshCw className="mr-2 h-4 w-4" /> Réessayer</Button></section>;
  const eligibleProducts = publishedStoreIds === null ? [] : products.filter((product) => product.affiliateEnabled === true && (product.affiliateRate ?? 0) > 0 && isListed(product, publishedStoreIds));
  const selectedMethod = configuredMethods.find((method) => method.id === methodId);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#071b43] via-[#0752a7] to-[#1688e8] p-5 text-white shadow-lg sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <div><span className="rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em]">MS DIGITAL NETWORK</span><h1 className="mt-4 text-2xl font-black sm:text-3xl">Espace affiliation</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-blue-100">Partagez les produits des vendeurs qui autorisent l’affiliation. Les commissions sont suivies automatiquement après les commandes validées.</p></div>
          <Button variant="secondary" size="icon" aria-label="Actualiser" disabled={refreshing} onClick={() => void refresh(true)}><RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} /></Button>
        </div>
        <div className="mt-6 rounded-2xl border border-white/20 bg-black/10 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-100">Votre code affilié</p>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-3"><span className="font-mono text-2xl font-black tracking-[0.12em]">{data.code}</span><span className="rounded-full bg-white/15 px-3 py-1 text-xs">Attribution : 30 jours</span></div>
          <div className="mt-3 break-all rounded-xl bg-black/15 px-3 py-2 text-sm text-blue-50">{data.referralUrl}</div>
          <div className="mt-3 flex flex-wrap gap-2"><Button onClick={() => void copyLink()} className="bg-white text-blue-900 hover:bg-blue-50">{copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}{copied ? "Copié" : "Copier le lien"}</Button><Button variant="outline" className="border-white/40 bg-white/10 text-white hover:bg-white/20" onClick={() => void shareLink()}><Share2 className="mr-2 h-4 w-4" />Partager</Button></div>
        </div>
      </header>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Metric label="Ouvertures du lien" value={data.totals.clicks.toLocaleString("fr-FR")} detail="Une ouverture par session navigateur" />
        <Metric label="Commissions générées" value={fcfa(data.totals.earned)} detail="Commandes attribuées" />
        <Metric label="En attente" value={fcfa(data.totals.pending)} detail="Livraison ou délai de sécurité" />
        <Metric label="Commissions libérées" value={fcfa(data.totals.released)} detail="Avant retraits déjà demandés" />
        <Metric label="Disponible au retrait" value={fcfa(data.totals.available)} detail="Minimum : 1 000 FCFA · frais 10 %" accent />
      </section>

      <section className="grid gap-4 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
          <div className="flex items-center gap-2"><Wallet className="h-5 w-5 text-primary" /><h2 className="font-bold">Demander un retrait</h2></div>
          <p className="text-sm text-muted-foreground">Minimum 1 000 FCFA. Chaque retrait comporte 10 % de frais plateforme, déduits du montant demandé. Les demandes sont vérifiées par l’équipe ; aucun versement n’est marqué effectué avant le paiement réel.</p>
          <div className="space-y-1.5"><Label htmlFor="affiliate-amount">Montant (FCFA)</Label><Input id="affiliate-amount" value={amount} inputMode="numeric" placeholder="Ex. 5000" onChange={(e) => setAmount(e.target.value.replaceAll(/\D/gu, ""))} /></div>
          <div className="space-y-1.5"><Label htmlFor="affiliate-method">Moyen de réception</Label><select id="affiliate-method" value={methodId} onChange={(e) => setMethodId(e.target.value)} disabled={payoutMethodsLoading || configuredMethods.length === 0} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="">Choisir un moyen disponible</option>{configuredMethods.map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}</select></div>
          {payoutGross > 0 && <div className="rounded-xl bg-secondary p-3 text-sm"><p className="flex justify-between gap-3"><span>Montant demandé</span><strong>{fcfa(payoutGross)}</strong></p><p className="mt-1 flex justify-between gap-3"><span>Frais plateforme (10 %)</span><strong>{fcfa(payoutFee)}</strong></p><p className="mt-1 flex justify-between gap-3"><span>Net estimé à recevoir</span><strong className="text-primary">{fcfa(payoutNet)}</strong></p></div>}
          {selectedMethod?.image && <img src={selectedMethod.image} alt="Logo du moyen de retrait" className="h-10 w-10 rounded-lg border border-border bg-white object-contain p-1" />}
          <div className="space-y-1.5"><Label htmlFor="affiliate-recipient">Numéro ou identifiant de réception</Label><Input id="affiliate-recipient" value={recipient} maxLength={50} placeholder="Numéro ou identifiant du bénéficiaire" onChange={(e) => setRecipient(e.target.value)} /></div>
          {configuredMethods.length === 0 && !payoutMethodsLoading && <p className="info-note" data-tone="gold" role="status">Aucun moyen de retrait n’est disponible pour le moment. Les demandes reprendront dès qu’un moyen sera activé par l’équipe MSDN.</p>}
          <Button className="w-full" disabled={submitting || payoutMethodsLoading || data.totals.available < 1000 || payoutGross < 1000 || !amount || !methodId || recipient.trim().length < 6 || configuredMethods.length === 0} onClick={() => void askPayout()}>{submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ArrowUpRight className="mr-2 h-4 w-4" />}Envoyer la demande</Button>
        </div>
        <div className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h2 className="font-bold">Comment gagner une commission ?</h2>
          <ol className="space-y-3 text-sm text-muted-foreground">
            <li className="flex gap-3"><Step n="1" />Copiez votre lien et partagez-le.</li>
            <li className="flex gap-3"><Step n="2" />Un acheteur ouvre le lien et passe commande dans les 30 jours.</li>
            <li className="flex gap-3"><Step n="3" />La commission est calculée seulement pour les produits où le vendeur a activé l’affiliation.</li>
            <li className="flex gap-3"><Step n="4" />La commission reste en attente jusqu’à la libération normale de la commande.</li>
            <li className="flex gap-3"><Step n="5" />Demande le retrait du solde disponible à partir de 1 000 FCFA.</li>
          </ol>
          <p className="rounded-xl bg-secondary p-3 text-xs leading-5">Les commissions sont financées par le vendeur qui active l’affiliation sur son produit. Les acheteurs ne paient pas de frais affilié supplémentaires.</p>
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3"><h2 className="font-bold">Produits à promouvoir</h2><span className="text-xs text-muted-foreground">{productsLoading || publishedStoreIds === null ? "Chargement…" : `${eligibleProducts.length} disponible(s)`}</span></div>
        <p className="text-sm text-muted-foreground">Chaque lien ouvre directement la fiche du produit. Votre code est inclus automatiquement pour attribuer les ventes éligibles à votre compte.</p>
        {productsLoading || publishedStoreIds === null
          ? <p className="rounded-xl bg-secondary p-4 text-center text-sm text-muted-foreground">Chargement des produits affiliables…</p>
          : eligibleProducts.length === 0
            ? <p className="rounded-xl bg-secondary p-4 text-center text-sm text-muted-foreground">Aucun vendeur n’a encore activé l’affiliation sur un produit publié.</p>
            : <div className="grid gap-3 sm:grid-cols-2">{eligibleProducts.map((product) => {
              const url = productPublicUrl(product.id, data.code);
              return <article key={product.id} className="flex min-w-0 gap-3 rounded-xl border border-border p-3">
                {product.image ? <img src={product.image} alt="" className="h-16 w-16 shrink-0 rounded-lg bg-secondary object-cover" /> : <div className="grid h-16 w-16 shrink-0 place-items-center rounded-lg bg-secondary"><Link2 className="h-5 w-5" /></div>}
                <div className="min-w-0 flex-1"><p className="line-clamp-2 text-sm font-semibold">{product.title}</p><p className="mt-1 text-xs text-muted-foreground">Commission vendeur : {product.affiliateRate}%</p><div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => { void copyPublicUrl(url).then(() => toast.success("Lien affilié du produit copié.")).catch(() => toast.error("Copie impossible.")); }}><Copy className="mr-1 h-3.5 w-3.5" />Copier le lien</Button><Button size="sm" onClick={() => { void sharePublicProduct(product.title, url).then((result) => { if (result === "copied") toast.success("Lien affilié copié."); }).catch((error: unknown) => { if (!(error instanceof DOMException && error.name === "AbortError")) toast.error(error instanceof Error ? error.message : "Partage impossible."); }); }}><Share2 className="mr-1 h-3.5 w-3.5" />Partager</Button></div></div>
              </article>;
            })}</div>}
      </section>

      <section className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3"><h2 className="font-bold">Historique des commissions</h2><span className="text-xs text-muted-foreground">{data.commissions.length} ligne(s)</span></div>
        {data.commissions.length === 0 ? <p className="rounded-xl bg-secondary p-5 text-center text-sm text-muted-foreground">Aucune commission pour le moment. Partagez votre lien et présentez les produits qui acceptent l’affiliation.</p> : <div className="space-y-2">{data.commissions.map((row) => <article key={row.id} className="flex flex-col gap-2 rounded-xl border border-border p-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="truncate text-sm font-semibold">{row.productTitles.join(", ") || `Commande ${row.orderId}`}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(row.createdAt).toLocaleDateString("fr-FR")} · Taux {row.rate}% · Commande {row.orderId.slice(0, 12)}</p><p className="mt-1 text-xs text-muted-foreground">{row.status === "available" ? "Libérée" : row.releaseAt ? `Libération estimée : ${new Date(row.releaseAt).toLocaleDateString("fr-FR")}` : "En attente de livraison ou d’expédition"}</p></div><div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end"><strong className="whitespace-nowrap">{fcfa(row.amount)}</strong><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${row.status === "available" ? "bg-emerald-500/10 text-emerald-700" : "bg-amber-500/10 text-amber-700"}`}>{STATUS.get(row.status)}</span></div></article>)}</div>}
      </section>

      <section className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <h2 className="font-bold">Demandes de retrait</h2>
        {data.withdrawals.length === 0 ? <p className="text-sm text-muted-foreground">Aucune demande envoyée.</p> : data.withdrawals.map((row) => <div key={row.id} className="flex items-center justify-between gap-3 rounded-xl border border-border p-3"><div><p className="font-semibold">{fcfa(row.amount)}</p>{row.fee !== undefined && <p className="text-xs text-muted-foreground">Frais : {fcfa(row.fee)} · Net : {fcfa(row.net ?? (row.amount - row.fee))}</p>}<p className="text-xs text-muted-foreground">{new Date(row.createdAt ?? 0).toLocaleDateString("fr-FR")} · {String(row.destinationProvider ?? "Moyen non précisé")} · {String(row.destinationPhone ?? "Bénéficiaire non précisé")}</p></div><span className="rounded-full bg-secondary px-3 py-1 text-xs">{WITHDRAWAL_STATUS.get(row.status) ?? row.status}</span></div>)}
      </section>
      <p className="flex items-center gap-2 text-xs text-muted-foreground"><Link2 className="h-3.5 w-3.5" />Le suivi d’affiliation est rattaché à votre compte MS DIGITAL NETWORK.</p>
    </div>
  );
}

function Metric({ label, value, detail, accent = false }: { label: string; value: string; detail: string; accent?: boolean }): ReactElement {
  return <article className={`rounded-2xl border p-4 ${accent ? "border-primary/30 bg-primary/5" : "border-border bg-card"}`}><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="mt-2 text-xl font-black tabular-nums">{value}</p><p className="mt-1 text-[11px] text-muted-foreground">{detail}</p></article>;
}
function Step({ n }: { n: string }): ReactElement { return <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">{n}</span>; }
