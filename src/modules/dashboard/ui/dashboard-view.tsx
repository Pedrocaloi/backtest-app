"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { Badge, Card } from "@/components/ui/controls";
import { Segmented } from "@/components/ui/tabs";
import { DirectionLabel, EmptyState, OutcomeBadge, PageHeader, PageSkeleton, Signed, StatTile } from "@/shared/ui/primitives";
import { LinkButton } from "@/shared/ui/link-button";
import { formatCurrency, formatPercent, formatR, formatRatio } from "@/shared/lib/format";
import { EMPTY_FILTERS, applyFilters, sessionTypeFromParam, type SessionTypeFilter } from "@/modules/analytics/domain/filters";
import { computeMetrics } from "@/modules/analytics/domain/metrics";
import { SESSION_TYPE_OPTIONS } from "@/modules/analytics/ui/filter-bar";
import { resolveStartingBalance, useAnalysisData } from "@/modules/analytics/ui/use-analysis-data";
import { EquityPair } from "@/modules/charts/ui/performance-charts";
import { LoadDemoButton } from "@/modules/data-transfer/ui/demo-actions";
import { SESSION_STATUS_LABELS, crossPairLabel, sessionKind } from "@/modules/sessions/domain/types";
import { SessionKindBadge, statusTone } from "@/modules/sessions/ui/sessions-list";
import { useTrades } from "@/modules/trades/infrastructure/trades.repo";
import { OpenTradesPanel } from "@/modules/trades/ui/open-trades-panel";
import { formatMarketTimeDisplay } from "@/modules/trades/ui/trade-detail";

export function DashboardView() {
  const raw = useAnalysisData();
  const allTrades = useTrades();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const sessionType = sessionTypeFromParam(params.get("type"));
  const setSessionType = (v: SessionTypeFilter) => {
    const next = new URLSearchParams(params.toString());
    if (v === "all") next.delete("type");
    else next.set("type", v);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  // The session type toggle narrows sessions and trades alike; every number below reads the narrowed set.
  const data = React.useMemo(
    () => ({
      ...raw,
      sessions: raw.sessions.filter((s) => sessionType === "all" || sessionKind(s) === sessionType),
      analyzed: applyFilters(raw.analyzed, { ...EMPTY_FILTERS, sessionType }),
    }),
    [raw, sessionType],
  );
  const mixed = sessionType === "all" && raw.sessions.some((s) => sessionKind(s) === "forward") && raw.sessions.some((s) => sessionKind(s) === "backtest");

  const startingBalance = resolveStartingBalance({ sessionIds: [] }, data.sessions, data.settings);
  const metrics = React.useMemo(() => computeMetrics(data.analyzed, { startingBalance }), [data.analyzed, startingBalance]);
  const recent = React.useMemo(() => [...data.analyzed].sort((a, b) => b.trade.entryTime.localeCompare(a.trade.entryTime) || b.trade.tradeNumber - a.trade.tradeNumber).slice(0, 10), [data.analyzed]);
  const perSession = React.useMemo(
    () =>
      data.sessions.map((s) => {
        const rows = data.analyzed.filter((a) => a.trade.sessionId === s.id);
        return { session: s, count: (allTrades ?? []).filter((t) => t.sessionId === s.id).length, m: computeMetrics(rows, { startingBalance: s.startingBalance }) };
      }),
    [data.sessions, data.analyzed, allTrades],
  );

  if (data.loading || !allTrades) return <PageSkeleton />;

  if (raw.sessions.length === 0) {
    return (
      <div>
        <PageHeader title="Dashboard" description="A local-first journal for manual futures backtests and forward tests." />
        <EmptyState
          title="Start your first session"
          description="A session holds one strategy test, a backtest or a forward test: its rules, instruments, risk model and every trade you log. Everything stays in this browser."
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
      </div>
    );
  }

  const hasClosed = metrics.n > 0;
  // Open trades follow the session type toggle, like every other number on this page.
  const sessionIds = new Set(data.sessions.map((s) => s.id));
  const tradesInView = allTrades.filter((t) => sessionIds.has(t.sessionId));

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Dashboard"
        description={`${data.sessions.length} sessions, ${tradesInView.length} trades, ${metrics.n} closed.`}
        actions={
          <LinkButton href="/sessions/new" variant="outline">
            <Plus data-icon="inline-start" />
            New session
          </LinkButton>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs font-medium text-muted-foreground">Session type</span>
        <Segmented<SessionTypeFilter> label="Session type" value={sessionType} onChange={setSessionType} options={SESSION_TYPE_OPTIONS} />
        {mixed && (
          <p role="note" className="text-xs text-muted-foreground">
            Mixing backtest and forward results. Filter by type to separate them.
          </p>
        )}
      </div>
      <OpenTradesPanel trades={tradesInView} sessions={data.sessions} showSession />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile size="lg" label="Net P&L" value={hasClosed ? <Signed value={metrics.netPnl} format={(v) => formatCurrency(v)} /> : "—"} note={hasClosed ? `Return ${formatPercent(metrics.returnPct, 1, true)}` : undefined} />
        <StatTile size="lg" label="Win rate" value={hasClosed ? formatPercent(metrics.winRate) : "—"} note={hasClosed ? `${metrics.wins}W / ${metrics.losses}L / ${metrics.breakevens}BE` : undefined} />
        <StatTile size="lg" label="Profit factor" value={hasClosed ? formatRatio(metrics.profitFactor) : "—"} />
        <StatTile size="lg" label="Expectancy" value={hasClosed ? <Signed value={metrics.expectancyR} format={(v) => formatR(v)} /> : "—"} note={hasClosed ? `${formatCurrency(metrics.expectancy)} per trade` : undefined} />
        <StatTile size="lg" label="Max drawdown" value={hasClosed ? formatCurrency(metrics.maxDrawdown, { sign: false }) : "—"} note={hasClosed ? formatPercent(metrics.maxDrawdownPct) + " of peak" : undefined} />
        <StatTile size="lg" label="Closed trades" value={metrics.n} />
      </div>

      {hasClosed ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <EquityPair rows={data.analyzed} startingBalance={startingBalance} />
        </div>
      ) : (
        <EmptyState title="No closed trades yet" description="Log a trade with exits that add up to the position size and the equity curve will appear here." actions={<LoadDemoButton />} />
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card className="overflow-hidden">
          <h2 className="px-4 pt-3 text-sm font-semibold">Recent trades</h2>
          <div className="overflow-x-auto">
            <table className="mt-2 w-full text-sm">
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-1.5 text-left font-medium">Entry</th>
                  <th className="px-3 py-1.5 text-left font-medium">Trade</th>
                  <th className="px-3 py-1.5 text-left font-medium">Setup</th>
                  <th className="px-3 py-1.5 text-right font-medium">R</th>
                  <th className="px-3 py-1.5 text-right font-medium">Net P&amp;L</th>
                  <th className="px-3 py-1.5 text-left font-medium">Outcome</th>
                </tr>
              </thead>
              <tbody>
                {recent.map(({ trade, m }) => (
                  <tr key={trade.id} className="border-t border-border hover:bg-muted/40">
                    <td className="whitespace-nowrap px-3 py-1.5 tabular text-muted-foreground">{formatMarketTimeDisplay(trade.entryTime)}</td>
                    <td className="px-3 py-1.5">
                      <Link href={`/trades/${trade.id}`} className="font-medium hover:underline">
                        #{trade.tradeNumber} {trade.symbol}
                      </Link>{" "}
                      <DirectionLabel direction={trade.direction} className="text-xs text-muted-foreground" />
                      {trade.chartSymbol && trade.chartSymbol !== trade.symbol && <span className="ml-1 text-xs text-muted-foreground">({trade.chartSymbol} → {trade.symbol})</span>}
                    </td>
                    <td className="px-3 py-1.5 text-muted-foreground">{trade.setup || "—"}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Signed value={m.rMultiple} format={(v) => formatR(v)} />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <Signed value={m.netPnl} format={(v) => formatCurrency(v)} />
                    </td>
                    <td className="px-3 py-1.5">
                      <OutcomeBadge outcome={m.outcome} />
                    </td>
                  </tr>
                ))}
                {recent.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                      No closed trades yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Sessions</h2>
            <Link href="/sessions" className="text-xs text-muted-foreground hover:text-foreground hover:underline">
              View all
            </Link>
          </div>
          <ul className="flex flex-col divide-y divide-border">
            {perSession.slice(0, 6).map(({ session, count, m }) => (
              <li key={session.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <Link href={`/sessions/${session.id}`} className="block truncate text-sm font-medium hover:underline">
                    {session.name}
                  </Link>
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <SessionKindBadge session={session} />
                    <Badge tone={statusTone(session.status)}>{SESSION_STATUS_LABELS[session.status]}</Badge>
                    {count} trades
                    {crossPairLabel(session) && <span>· {crossPairLabel(session)}</span>}
                  </div>
                </div>
                <div className="text-right text-sm">{m.n > 0 ? <Signed value={m.netPnl} format={(v) => formatCurrency(v)} /> : "—"}</div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
