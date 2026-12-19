"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/controls";
import { TabBar } from "@/components/ui/tabs";
import { useFailure } from "@/shared/ui/failure-dialog";
import { LinkButton } from "@/shared/ui/link-button";
import { NotFound, PageHeader, PageSkeleton, Signed, StatTile } from "@/shared/ui/primitives";
import { formatCurrency, formatNumber, formatPercent, formatR, formatRatio } from "@/shared/lib/format";
import { analyzeTrades } from "@/modules/analytics/domain/analyzed";
import { EMPTY_FILTERS, type AnalyticsFilters } from "@/modules/analytics/domain/filters";
import { computeMetrics } from "@/modules/analytics/domain/metrics";
import { AnalyticsView, Section } from "@/modules/analytics/ui/analytics-view";
import { DisciplineKpis } from "@/modules/analytics/ui/discipline-section";
import { computeDiscipline } from "@/modules/analytics/domain/discipline";
import { ChartsView } from "@/modules/charts/ui/charts-view";
import { isMockSession } from "@/modules/data-scope/domain/mock-session";
import { MockBadge } from "@/modules/data-scope/ui/mock-ui";
import { OpenTradesPanel } from "@/modules/trades/ui/open-trades-panel";
import { TradesTable } from "@/modules/trades/ui/trades-table";
import { useTrades } from "@/modules/trades/infrastructure/trades.repo";
import { optionLabel } from "@/modules/trades/domain/constants";
import { duplicateSession, setSessionStatus, useSession } from "../infrastructure/sessions.repo";
import { ACCOUNT_TYPE_LABELS, RISK_MODEL_LABELS, type BacktestSession, SESSION_STATUS_LABELS, crossPairLabel, logTradeHref, riskValueUnit, sessionKind } from "../domain/types";
import { DeleteSessionDialog, SessionKindBadge, statusTone } from "./sessions-list";

type Tab = "trades" | "analytics" | "charts" | "rules";

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  if (!children) return null;
  return (
    <Card className="p-4">
      <h3 className="mb-1 text-sm font-semibold">{title}</h3>
      <div className="whitespace-pre-wrap text-sm text-muted-foreground">{children}</div>
    </Card>
  );
}

/** " · ATAS + Rithmic · Sim A · 2025-03-01 to 2025-04-25" for forward sessions, otherwise empty. */
function forwardLine(session: BacktestSession): string {
  const f = session.forward;
  if (sessionKind(session) !== "forward" || !f) return "";
  const range = f.startedOn || f.endedOn ? `${f.startedOn ?? "…"} to ${f.endedOn ?? "ongoing"}` : "";
  return ["", f.broker, f.accountLabel, range].filter((x, i) => i === 0 || !!x).join(" · ");
}

export function SessionDetail({ sessionId }: { sessionId: string }) {
  const router = useRouter();
  const failure = useFailure();
  const session = useSession(sessionId);
  const trades = useTrades({ sessionId });
  const [tab, setTab] = React.useState<Tab>("trades");
  const [analyticsFilters, setAnalyticsFilters] = React.useState<AnalyticsFilters>(EMPTY_FILTERS);
  const [chartFilters, setChartFilters] = React.useState<AnalyticsFilters>(EMPTY_FILTERS);
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  const analyzed = React.useMemo(() => (session && trades ? analyzeTrades(trades, [session]) : null), [session, trades]);
  const metrics = React.useMemo(() => (session && analyzed ? computeMetrics(analyzed, { startingBalance: session.startingBalance }) : null), [session, analyzed]);
  const discipline = React.useMemo(() => (analyzed ? computeDiscipline(analyzed) : null), [analyzed]);

  if (session === null) return <NotFound what="Session" backHref="/sessions" backLabel="Back to sessions" />;
  if (!session || !trades || !metrics) return <PageSkeleton />;

  const closed = metrics.n > 0;
  const open = trades.length - metrics.n;

  return (
    <div>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {session.name} <Badge tone={statusTone(session.status)}>{SESSION_STATUS_LABELS[session.status]}</Badge>
            <SessionKindBadge session={session} />
            {isMockSession(session) && <MockBadge />}
          </span>
        }
        description={`${session.strategyName}${session.strategyVersion ? ` ${session.strategyVersion}` : ""} · ${session.instruments.join(", ")}${crossPairLabel(session) ? ` (${crossPairLabel(session)})` : ""} · ${trades.length} trades${open > 0 ? ` (${open} open)` : ""}${forwardLine(session)}`}
        actions={
          <>
            <LinkButton href={logTradeHref(session)}>
              <Plus data-icon="inline-start" />
              Log trade
            </LinkButton>
            <LinkButton href={`/sessions/${session.id}/edit`} variant="outline">
              <Pencil data-icon="inline-start" />
              Edit
            </LinkButton>
            <Button
              variant="outline"
              onClick={async () => {
                const r = await failure.guard("duplicating the session", () => duplicateSession(session.id));
                if (r.ok) router.push(`/sessions/${r.value}`);
              }}
            >
              <Copy data-icon="inline-start" />
              Duplicate
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                void failure.guard(session.status === "archived" ? "restoring the session" : "archiving the session", () =>
                  setSessionStatus(session.id, session.status === "archived" ? "active" : "archived"),
                )
              }
            >
              {session.status === "archived" ? <ArchiveRestore data-icon="inline-start" /> : <Archive data-icon="inline-start" />}
              {session.status === "archived" ? "Restore" : "Archive"}
            </Button>
            <Button variant="outline" onClick={() => setConfirmDelete(true)}>
              <Trash2 data-icon="inline-start" />
              Delete
            </Button>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <StatTile label="Closed trades" value={metrics.n} note={open > 0 ? `${open} open` : undefined} />
        <StatTile label="Net P&L" value={closed ? <Signed value={metrics.netPnl} format={(v) => formatCurrency(v)} /> : "—"} note={closed ? `Return ${formatPercent(metrics.returnPct, 1, true)}` : undefined} />
        <StatTile label="Win rate" value={closed ? formatPercent(metrics.winRate) : "—"} note={closed ? `${metrics.wins}W / ${metrics.losses}L / ${metrics.breakevens}BE` : undefined} />
        <StatTile label="Profit factor" value={closed ? formatRatio(metrics.profitFactor) : "—"} />
        <StatTile label="Expectancy" value={closed ? <Signed value={metrics.expectancyR} format={(v) => formatR(v)} /> : "—"} note={closed ? `${formatCurrency(metrics.expectancy)} per trade` : undefined} />
        <StatTile label="Max drawdown" value={closed ? formatCurrency(metrics.maxDrawdown, { sign: false }) : "—"} note={closed ? formatPercent(metrics.maxDrawdownPct) + " of peak" : undefined} />
        <StatTile label="Starting balance" value={formatCurrency(session.startingBalance, { sign: false, decimals: 0 })} note={`Risk ${formatNumber(session.riskValue, 2)}${riskValueUnit(session.riskModel) === "$" ? " $" : riskValueUnit(session.riskModel) === "%" ? " %" : " contracts"}`} />
      </div>

      <OpenTradesPanel trades={trades} sessions={[session]} className="mb-4" />

      <TabBar
        label="Session sections"
        value={tab}
        onChange={setTab}
        className="mb-4"
        tabs={[
          { value: "trades", label: `Trades (${trades.length})` },
          { value: "analytics", label: "Analytics" },
          { value: "charts", label: "Charts" },
          { value: "rules", label: "Rules & notes" },
        ]}
      />

      {tab === "trades" && discipline && discipline.liveLogged > 0 && (
        <div className="mb-4">
          <Section id="discipline" title="Discipline" description="Whether the live-logging habit holds in this session: logged at the click, no widened stops, no early exits.">
            <DisciplineKpis stats={discipline} />
          </Section>
        </div>
      )}
      {tab === "trades" && <TradesTable session={session} trades={trades} />}
      {tab === "analytics" && <AnalyticsView filters={analyticsFilters} onChange={setAnalyticsFilters} scopeSessionId={session.id} />}
      {tab === "charts" && <ChartsView filters={chartFilters} onChange={setChartFilters} scopeSessionId={session.id} />}
      {tab === "rules" && (
        <div className="grid gap-3 md:grid-cols-2">
          <Block title="Hypothesis">{session.hypothesis}</Block>
          <Block title="Entry rules">{session.entryRules}</Block>
          <Block title="Exit rules">{session.exitRules}</Block>
          <Block title="Checklist">{session.checklist.length > 0 ? session.checklist.map((c) => `• ${c}`).join("\n") : undefined}</Block>
          <Block title="Notes">{session.notes}</Block>
          <Card className="p-4">
            <h3 className="mb-1 text-sm font-semibold">Setup</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Risk model</dt>
              <dd>
                {RISK_MODEL_LABELS[session.riskModel]}: {session.riskValue} {riskValueUnit(session.riskModel)}
              </dd>
              {crossPairLabel(session) && (
                <>
                  <dt className="text-muted-foreground">Cross-trading</dt>
                  <dd>Analyzed on {session.crossTrading?.chartSymbol}, executed on {session.crossTrading?.executionSymbol}</dd>
                </>
              )}
              <dt className="text-muted-foreground">Costs</dt>
              <dd>
                ${session.commissionPerContractRT} per contract RT, {session.slippageTicksPerSide} ticks slippage per side
              </dd>
              <dt className="text-muted-foreground">Breakeven band</dt>
              <dd>|R| below {session.breakevenThresholdR}</dd>
              <dt className="text-muted-foreground">Timeframes</dt>
              <dd>{session.timeframes.join(", ") || "—"}</dd>
              <dt className="text-muted-foreground">Chart / platform</dt>
              <dd>
                {session.chartType ? optionLabel("chartType", session.chartType) : "—"} / {session.platform ?? "—"}
              </dd>
              {sessionKind(session) === "forward" && session.forward ? (
                <>
                  <dt className="text-muted-foreground">Forward test</dt>
                  <dd>
                    {ACCOUNT_TYPE_LABELS[session.forward.accountType]}
                    {session.forward.broker ? `, ${session.forward.broker}` : ""}
                    {session.forward.accountLabel ? `, ${session.forward.accountLabel}` : ""}
                  </dd>
                  <dt className="text-muted-foreground">Period</dt>
                  <dd>
                    {session.forward.startedOn ?? "—"} to {session.forward.endedOn ?? "ongoing"}
                  </dd>
                </>
              ) : (
                <>
                  <dt className="text-muted-foreground">Data range</dt>
                  <dd>
                    {session.dataFrom ?? "—"} to {session.dataTo ?? "—"}
                  </dd>
                </>
              )}
              {session.tags.length > 0 && (
                <>
                  <dt className="text-muted-foreground">Tags</dt>
                  <dd>{session.tags.join(", ")}</dd>
                </>
              )}
              {session.propRules && (
                <>
                  <dt className="text-muted-foreground">Prop rules</dt>
                  <dd>
                    {formatCurrency(session.propRules.accountSize, { sign: false, decimals: 0 })} account, target {formatCurrency(session.propRules.profitTarget, { sign: false, decimals: 0 })}, trailing {formatCurrency(session.propRules.maxTrailingDrawdown, { sign: false, decimals: 0 })} ({session.propRules.trailingMode})
                  </dd>
                </>
              )}
            </dl>
          </Card>
        </div>
      )}

      <DeleteSessionDialog session={confirmDelete ? session : null} tradeCount={trades.length} onClose={() => setConfirmDelete(false)} onDeleted={() => router.push("/sessions")} />
    </div>
  );
}
