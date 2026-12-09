"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/controls";
import { Segmented } from "@/components/ui/tabs";
import { EmptyState, PageHeader, PageSkeleton, Signed, ConfirmDialog } from "@/shared/ui/primitives";
import { LinkButton } from "@/shared/ui/link-button";
import { LoadDemoButton } from "@/modules/data-transfer/ui/demo-actions";
import { analyzeTrades } from "@/modules/analytics/domain/analyzed";
import { computeMetrics, type Metrics } from "@/modules/analytics/domain/metrics";
import { useTrades } from "@/modules/trades/infrastructure/trades.repo";
import { formatCurrency, formatPercent, formatR } from "@/shared/lib/format";
import { deleteSession, duplicateSession, setSessionStatus, useSessions } from "../infrastructure/sessions.repo";
import { SESSION_STATUS_LABELS, crossPairLabel, type BacktestSession, type SessionStatus } from "../domain/types";

type StatusFilter = "all" | SessionStatus;

export function statusTone(s: SessionStatus): "pos" | "info" | "neutral" {
  return s === "active" ? "pos" : s === "completed" ? "info" : "neutral";
}

export function SessionsList() {
  const router = useRouter();
  const sessions = useSessions();
  const trades = useTrades();
  const [filter, setFilter] = React.useState<StatusFilter>("all");
  const [removing, setRemoving] = React.useState<BacktestSession | null>(null);

  const stats = React.useMemo(() => {
    const map = new Map<string, { total: number; metrics: Metrics }>();
    if (!sessions || !trades) return map;
    const analyzed = analyzeTrades(trades, sessions);
    for (const s of sessions) {
      const rows = analyzed.filter((a) => a.trade.sessionId === s.id);
      map.set(s.id, {
        total: trades.filter((t) => t.sessionId === s.id).length,
        metrics: computeMetrics(rows, { startingBalance: s.startingBalance }),
      });
    }
    return map;
  }, [sessions, trades]);

  if (!sessions || !trades) return <PageSkeleton />;

  const visible = sessions.filter((s) => filter === "all" || s.status === filter);

  return (
    <div>
      <PageHeader
        title="Sessions"
        description="One session is one strategy test over one block of historical data."
        actions={
          <LinkButton href="/sessions/new">
            <Plus data-icon="inline-start" />
            New session
          </LinkButton>
        }
      />
      {sessions.length === 0 ? (
        <EmptyState
          title="No sessions yet"
          description="Create a session to define the strategy, instruments, risk model and costs, then log trades into it."
          actions={
            <>
              <LinkButton href="/sessions/new">
                <Plus data-icon="inline-start" />
                Create session
              </LinkButton>
              <LoadDemoButton />
            </>
          }
        />
      ) : (
        <>
          <Segmented
            label="Filter by status"
            className="mb-3"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All" },
              { value: "active", label: "Active" },
              { value: "completed", label: "Completed" },
              { value: "archived", label: "Archived" },
            ]}
          />
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[60rem] text-sm">
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Session</th>
                  <th className="px-3 py-2 text-left font-medium">Status</th>
                  <th className="px-3 py-2 text-left font-medium">Instruments</th>
                  <th className="px-3 py-2 text-right font-medium">Trades</th>
                  <th className="px-3 py-2 text-right font-medium">Net P&amp;L</th>
                  <th className="px-3 py-2 text-right font-medium">Return %</th>
                  <th className="px-3 py-2 text-right font-medium">Win rate</th>
                  <th className="px-3 py-2 text-right font-medium">Expectancy</th>
                  <th className="px-3 py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((s) => {
                  const st = stats.get(s.id);
                  const m = st?.metrics;
                  const hasClosed = !!m && m.n > 0;
                  return (
                    <tr key={s.id} className="border-t border-border hover:bg-muted/40">
                      <td className="px-3 py-2">
                        <Link href={`/sessions/${s.id}`} className="font-medium hover:underline">
                          {s.name}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          {s.strategyName}
                          {s.strategyVersion ? ` ${s.strategyVersion}` : ""}
                          {s.isDemo && " · demo"}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={statusTone(s.status)}>{SESSION_STATUS_LABELS[s.status]}</Badge>
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {s.instruments.join(", ")}
                        {crossPairLabel(s) && <div className="text-xs">{crossPairLabel(s)}</div>}
                      </td>
                      <td className="px-3 py-2 text-right tabular">{st?.total ?? 0}</td>
                      <td className="px-3 py-2 text-right">{hasClosed ? <Signed value={m.netPnl} format={(v) => formatCurrency(v)} /> : "—"}</td>
                      <td className="px-3 py-2 text-right">{hasClosed ? <Signed value={m.returnPct} format={(v) => formatPercent(v, 2, true)} /> : "—"}</td>
                      <td className="px-3 py-2 text-right tabular">{hasClosed ? formatPercent(m.winRate) : "—"}</td>
                      <td className="px-3 py-2 text-right">{hasClosed ? <Signed value={m.expectancyR} format={(v) => formatR(v)} /> : "—"}</td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-0.5">
                          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${s.name}`} onClick={() => router.push(`/sessions/${s.id}/edit`)}>
                            <Pencil />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Duplicate ${s.name}`}
                            onClick={async () => {
                              const id = await duplicateSession(s.id);
                              if (id) router.push(`/sessions/${id}/edit`);
                            }}
                          >
                            <Copy />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={s.status === "archived" ? `Restore ${s.name}` : `Archive ${s.name}`}
                            onClick={() => setSessionStatus(s.id, s.status === "archived" ? "active" : "archived")}
                          >
                            {s.status === "archived" ? <ArchiveRestore /> : <Archive />}
                          </Button>
                          <Button variant="ghost" size="icon-sm" aria-label={`Delete ${s.name}`} onClick={() => setRemoving(s)}>
                            <Trash2 />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-3 py-8 text-center text-muted-foreground">
                      No sessions with this status.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
      <DeleteSessionDialog session={removing} tradeCount={removing ? (stats.get(removing.id)?.total ?? 0) : 0} onClose={() => setRemoving(null)} />
    </div>
  );
}

export function DeleteSessionDialog({
  session,
  tradeCount,
  onClose,
  onDeleted,
}: {
  session: BacktestSession | null;
  tradeCount: number;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  return (
    <ConfirmDialog
      open={!!session}
      title={`Delete "${session?.name ?? ""}"?`}
      description={`This permanently deletes the session, its ${tradeCount} trade${tradeCount === 1 ? "" : "s"} and their screenshots. It cannot be undone. Consider archiving instead.`}
      confirmLabel="Delete session"
      onCancel={onClose}
      onConfirm={async () => {
        if (session) await deleteSession(session.id);
        onClose();
        onDeleted?.();
      }}
    />
  );
}
