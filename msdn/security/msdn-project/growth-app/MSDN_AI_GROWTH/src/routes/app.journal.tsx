import { createFileRoute } from "@tanstack/react-router";

import { useAction } from "@/components/growth/hooks";
import { Empty, ErrorNote, Loading, PageHeader, Panel, formatDate } from "@/components/growth/ui";
import type { ActivityLog } from "@/lib/growth/types";

export const Route = createFileRoute("/app/journal")({
  component: JournalPage,
});

function JournalPage() {
  const logs = useAction<Array<ActivityLog>>("logs.list", {}, { refetchInterval: 60_000 });
  return (
    <>
      <PageHeader title="Journal" description="Tout ce qui a été fait : créations, générations, envois confirmés et échecs." />
      <Panel>
        {logs.isLoading ? <Loading /> : null}
        {logs.error ? <ErrorNote error={logs.error} /> : null}
        {logs.data && logs.data.length === 0 ? <Empty title="Aucune activité enregistrée" /> : null}
        <ul className="divide-y divide-border">
          {(logs.data ?? []).map((log) => (
            <li key={log.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 py-3">
              <span className={`mt-1.5 h-2 w-2 rounded-full ${log.level === "error" ? "bg-destructive" : log.level === "success" ? "bg-success" : "bg-accent"}`} />
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{log.action}</p>
                <p className="break-words text-sm text-muted-foreground">{log.detail}</p>
              </div>
              <time className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(log.createdAt)}</time>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
