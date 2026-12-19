"use client";

import * as React from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/controls";
import { DirectionLabel, EmptyState, OutcomeBadge, PageHeader, PageSkeleton, Signed, StatTile } from "@/shared/ui/primitives";
import { LinkButton } from "@/shared/ui/link-button";
import { formatCurrency, formatPercent, formatR, formatRatio } from "@/shared/lib/format";
import { computeMetrics } from "@/modules/analytics/domain/metrics";
import { AnalysisEmptyState, showAllSessions } from "@/modules/analytics/ui/scope-empty-state";
import { resolveStartingBalance, useAnalysisData } from "@/modules/analytics/ui/use-analysis-data";
import { EquityPair } from "@/modules/charts/ui/performance-charts";
import { isMockSession } from "@/modules/data-scope/domain/mock-session";
import { DataScopeBar } from "@/modules/data-scope/ui/data-scope-bar";
import { HiddenMockState, MockBadge } from "@/modules/data-scope/ui/mock-ui";
import { LoadDemoButton } from "@/modules/data-transfer/ui/demo-actions";
import { SESSION_STATUS_LABELS, crossPairLabel } from "@/modules/sessions/domain/types";
import { SessionKindBadge, statusTone } from "@/modules/sessions/ui/sessions-list";
import { useTrades } from "@/modules/trades/infrastructure/trades.repo";
import { isOpenTrade } from "@/modules/trades/domain/plan";
import { OpenTradesPanel } from "@/modules/trades/ui/open-trades-panel";
import { formatMarketTimeDisplay } from "@/modules/trades/ui/trade-detail";

export function DashboardView() {
  const data = useAnalysisData();
  const allTrades = useTrades();

  const startingBalance = resolveStartingBalance(data.sessions, data.settings);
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

  const allSessions = data.scope?.allSessions ?? [];
  if (allSessions.length === 0) {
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

  if (data.scope?.resolved.onlyHiddenMock) {
    return (
      <div>
        <PageHeader title="Dashboard" description="A local-first journal for manual futures backtests and forward tests." />
        <DataScopeBar />
        <HiddenMockState widen />
      </div>
    );
  }

  const hasClosed = metrics.n > 0;
  // Open trades follow the data scope, like every other number on this page.
  const sessionIds = new Set(data.sessions.map((s) => s.id));
  const tradesInView = allTrades.filter((t) => sessionIds.has(t.sessionId));
  // Open trades in real sessions the scope leaves out are easy to miss, so say so.
  const realOutside = new Set(allSessions.filter((s) => !sessionIds.has(s.id) && !isMockSession(s)).map((s) => s.id));
  const openOutside = allTrades.filter((t) => realOutside.has(t.sessionId) && isOpenTrade(t)).length;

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
      <DataScopeBar className="mb-0" />
      {openOutside > 0 && (
        <p role="note" className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
          {openOutside} open trade{openOutside === 1 ? "" : "s"} in sessions that are not shown.
          <Button variant="outline" size="sm" onClick={showAllSessions}>
            Show all sessions
          </Button>
        </p>
      )}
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
        <AnalysisEmptyState
          data={data}
          fallback={<EmptyState title="No closed trades yet" description="Log a trade with exits that add up to the position size and the equity curve will appear here." actions={<LoadDemoButton />} />}
        />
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
                    {isMockSession(session) && <MockBadge />}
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
