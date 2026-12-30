import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Boxes, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { CAPABILITY_LABELS, getProvider } from "@/lib/core/providers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState, fmtDate, PageHeader, Pill } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/models")({
  head: () => ({
    meta: [
      { title: "Catalogue des modèles — MS AGENT STUDIO" },
      {
        name: "description",
        content:
          "Les modèles réellement accessibles avec vos connexions : capacités, limites, tarifs connus.",
      },
      { property: "og:title", content: "Catalogue des modèles — MS AGENT STUDIO" },
      { property: "og:description", content: "Vos modèles accessibles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Models,
});

const PAGE = 30;

function Models() {
  const [q, setQ] = useState("");
  const [cap, setCap] = useState("all");
  const [conn, setConn] = useState("all");
  const [price, setPrice] = useState("all");
  const [page, setPage] = useState(0);
  const { data: conns } = useQuery({
    queryKey: ["connections", "min"],
    queryFn: async () =>
      (await db.from("provider_connections").select("id,name,provider,billing_mode").order("name"))
        .data ?? [],
  });
  const { data, isLoading } = useQuery({
    queryKey: ["models", q, cap, conn, price, page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let query = db
        .from("provider_models")
        .select("*", { count: "exact" })
        .order("model_id")
        .order("id")
        .range(page * PAGE, page * PAGE + PAGE - 1);
      if (q.trim()) query = query.ilike("model_id", `%${q.trim().replace(/[%_]/g, "")}%`);
      if (cap !== "all") query = query.contains("capabilities", [cap]);
      if (conn !== "all") query = query.eq("connection_id", conn);
      if (price === "free") query = query.eq("is_free", true);
      if (price === "paid") query = query.eq("is_free", false);
      if (price === "unknown") query = query.is("is_free", null);
      const { data: rows, count, error } = await query;
      if (error) throw error;
      return { rows, count: count ?? 0 };
    },
  });
  const connById = new Map((conns ?? []).map((c) => [c.id, c]));
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(0);
    };
  const pages = Math.max(1, Math.ceil((data?.count ?? 0) / PAGE));

  return (
    <>
      <PageHeader
        eyebrow="Capacités"
        title="Catalogue des modèles"
        description="Uniquement les modèles renvoyés par vos fournisseurs lors du dernier test de vos connexions. Rien n'est inventé : une information absente est affichée comme telle."
      />
      <div className="glass mb-4 grid gap-2 rounded-2xl p-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Rechercher un modèle"
            placeholder="Rechercher un modèle…"
            className="pl-9"
            value={q}
            onChange={(e) => reset(setQ)(e.target.value)}
          />
        </div>
        <Select value={cap} onValueChange={reset(setCap)}>
          <SelectTrigger aria-label="Capacité">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toutes les capacités</SelectItem>
            {Object.entries(CAPABILITY_LABELS).map(([k, v]) => (
              <SelectItem key={k} value={k}>
                {v}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={conn} onValueChange={reset(setConn)}>
          <SelectTrigger aria-label="Connexion">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toutes les connexions</SelectItem>
            {(conns ?? []).map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={price} onValueChange={reset(setPrice)}>
          <SelectTrigger aria-label="Tarif">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les tarifs</SelectItem>
            <SelectItem value="free">Gratuit (confirmé par l'API)</SelectItem>
            <SelectItem value="paid">Payant (tarif connu)</SelectItem>
            <SelectItem value="unknown">Tarif non communiqué</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="skeleton-shimmer h-64 rounded-2xl" />
      ) : !data?.rows.length ? (
        <EmptyState
          icon={Boxes}
          title="Aucun modèle"
          text={
            conns?.length
              ? "Aucun modèle ne correspond à ces filtres, ou vos connexions n'ont pas encore été testées."
              : "Ajoutez une connexion puis lancez « Tester et découvrir les modèles »."
          }
          action={
            <Button asChild variant="outline">
              <Link to="/providers">Aller aux fournisseurs</Link>
            </Button>
          }
        />
      ) : (
        <>
          <p className="mb-2 text-xs text-muted-foreground">{data.count} modèle(s)</p>
          <ul className="grid gap-3 lg:grid-cols-2">
            {data.rows.map((m) => {
              const c = connById.get(m.connection_id);
              const pr =
                typeof m.pricing === "object" && m.pricing !== null && !Array.isArray(m.pricing)
                  ? m.pricing
                  : null;
              return (
                <li key={m.id} className="glass rounded-2xl p-4">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-sm font-medium" title={m.model_id}>
                        {m.model_id}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {m.display_name ? `${m.display_name} · ` : ""}
                        {getProvider(c?.provider ?? "")?.name ?? "?"} ·{" "}
                        {c?.name ?? "connexion supprimée"}
                      </p>
                    </div>
                    {m.available ? (
                      <Pill tone="ok">Disponible</Pill>
                    ) : (
                      <Pill tone="error">Indisponible</Pill>
                    )}
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {m.capabilities.length ? (
                      m.capabilities.map((k: string) => (
                        <Pill key={k} tone="info">
                          {CAPABILITY_LABELS[k] ?? k}
                        </Pill>
                      ))
                    ) : (
                      <Pill>Capacités non communiquées</Pill>
                    )}
                    {m.capabilities_source === "inferred" && <Pill tone="warn">Déduit du nom</Pill>}
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
                    <div>
                      <dt className="text-muted-foreground">Contexte</dt>
                      <dd className="tabular-nums">
                        {m.context_length
                          ? `${m.context_length.toLocaleString("fr-FR")} jetons`
                          : "non communiqué"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Sortie max.</dt>
                      <dd className="tabular-nums">
                        {m.max_output ? m.max_output.toLocaleString("fr-FR") : "non communiqué"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Tarif</dt>
                      <dd>
                        {m.is_free === true ? (
                          <span className="text-success">Gratuit (API)</span>
                        ) : pr ? (
                          `${Number(pr["prompt"]).toFixed(2)} / ${Number(pr["completion"]).toFixed(2)} USD par M`
                        ) : c?.billing_mode === "free_tier" ? (
                          "Offre gratuite déclarée"
                        ) : (
                          "non communiqué"
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Dernier test</dt>
                      <dd>{fmtDate(m.last_checked_at)}</dd>
                    </div>
                  </dl>
                  {m.last_error && <p className="mt-2 text-xs text-destructive">{m.last_error}</p>}
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex items-center justify-center gap-3 text-sm">
            <Button
              variant="outline"
              size="icon"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
              aria-label="Page précédente"
            >
              <ChevronLeft />
            </Button>
            <span className="tabular-nums text-muted-foreground">
              Page {page + 1} / {pages}
            </span>
            <Button
              variant="outline"
              size="icon"
              disabled={page + 1 >= pages}
              onClick={() => setPage(page + 1)}
              aria-label="Page suivante"
            >
              <ChevronRight />
            </Button>
          </div>
        </>
      )}
    </>
  );
}
