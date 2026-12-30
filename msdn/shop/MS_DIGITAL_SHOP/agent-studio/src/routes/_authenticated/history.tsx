import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, History as HistoryIcon, Search } from "lucide-react";
import { db } from "@/integrations/cloudflare/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, fmtDate, PageHeader, StatusPill } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/history")({
  head: () => ({
    meta: [
      { title: "Historique — MS AGENT STUDIO" },
      { name: "description", content: "Toutes vos conversations et toutes vos tâches." },
      { property: "og:title", content: "Historique — MS AGENT STUDIO" },
      { property: "og:description", content: "Conversations et tâches." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HistoryPage,
});
const PAGE = 25;

function HistoryPage() {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [tpage, setTpage] = useState(0);
  const { data: agents } = useQuery({
    queryKey: ["agents", "names"],
    queryFn: async () =>
      new Map(
        ((await db.from("agents").select("id,name,avatar")).data ?? []).map((a) => [
          a.id,
          `${a.avatar} ${a.name}`,
        ]),
      ),
  });
  const { data: convs } = useQuery({
    queryKey: ["history-convs", q, page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let query = db
        .from("conversations")
        .select("id,title,agent_id,updated_at", { count: "exact" })
        .order("updated_at", { ascending: false })
        .order("id")
        .range(page * PAGE, page * PAGE + PAGE - 1);
      if (q.trim()) query = query.ilike("title", `%${q.trim().replace(/[%_]/g, "")}%`);
      const { data, count } = await query;
      return { rows: data ?? [], count: count ?? 0 };
    },
  });
  const { data: tasks } = useQuery({
    queryKey: ["history-tasks", tpage],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, count } = await db
        .from("tasks")
        .select(
          "id,title,status,agent_id,conversation_id,started_at,finished_at,model_used,error",
          { count: "exact" },
        )
        .order("started_at", { ascending: false })
        .order("id")
        .range(tpage * PAGE, tpage * PAGE + PAGE - 1);
      return { rows: data ?? [], count: count ?? 0 };
    },
  });
  const pager = (p: number, set: (n: number) => void, total: number) => (
    <div className="mt-4 flex items-center justify-center gap-3 text-sm">
      <Button
        variant="outline"
        size="icon"
        disabled={p === 0}
        onClick={() => set(p - 1)}
        aria-label="Page précédente"
      >
        <ChevronLeft />
      </Button>
      <span className="tabular-nums text-muted-foreground">
        Page {p + 1} / {Math.max(1, Math.ceil(total / PAGE))}
      </span>
      <Button
        variant="outline"
        size="icon"
        disabled={(p + 1) * PAGE >= total}
        onClick={() => set(p + 1)}
        aria-label="Page suivante"
      >
        <ChevronRight />
      </Button>
    </div>
  );
  return (
    <>
      <PageHeader
        eyebrow="Suivi"
        title="Historique"
        description="Retrouvez vos conversations et l'issue réelle de chaque tâche."
      />
      <Tabs defaultValue="convs">
        <TabsList>
          <TabsTrigger value="convs">Conversations ({convs?.count ?? 0})</TabsTrigger>
          <TabsTrigger value="tasks">Tâches ({tasks?.count ?? 0})</TabsTrigger>
        </TabsList>
        <TabsContent value="convs" className="mt-4">
          <div className="relative mb-3 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Rechercher une conversation"
              placeholder="Rechercher par titre…"
              className="pl-9"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(0);
              }}
            />
          </div>
          {!convs?.rows.length ? (
            <EmptyState
              icon={HistoryIcon}
              title="Aucune conversation"
              text="Vos conversations avec vos agents apparaîtront ici."
            />
          ) : (
            <>
              <ul className="glass divide-y divide-border rounded-2xl">
                {convs.rows.map((c) => (
                  <li key={c.id}>
                    <Link
                      to="/chat/$conversationId"
                      params={{ conversationId: c.id }}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 hover:bg-accent/40"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm">{c.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {agents?.get(c.agent_id) ?? "Agent"}
                        </span>
                      </span>
                      <span className="text-xs text-muted-foreground">{fmtDate(c.updated_at)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {pager(page, setPage, convs.count)}
            </>
          )}
        </TabsContent>
        <TabsContent value="tasks" className="mt-4">
          {!tasks?.rows.length ? (
            <EmptyState
              icon={HistoryIcon}
              title="Aucune tâche"
              text="Chaque mission confiée à un agent crée une tâche suivie ici."
            />
          ) : (
            <>
              <ul className="glass divide-y divide-border rounded-2xl">
                {tasks.rows.map((t) => (
                  <li key={t.id}>
                    <Link
                      to="/chat/$conversationId"
                      params={{ conversationId: t.conversation_id }}
                      className="block px-4 py-3 hover:bg-accent/40"
                    >
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                        <span className="truncate text-sm">{t.title || "Tâche"}</span>
                        <StatusPill status={t.status} />
                      </div>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {t.agent_id ? (agents?.get(t.agent_id) ?? "Agent") : "Agent supprimé"} ·{" "}
                        {fmtDate(t.started_at)}
                        {t.model_used ? ` · ${t.model_used}` : ""}
                      </p>
                      {t.error && (
                        <p className="mt-1 line-clamp-2 text-xs text-destructive">{t.error}</p>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
              {pager(tpage, setTpage, tasks.count)}
            </>
          )}
        </TabsContent>
      </Tabs>
    </>
  );
}
