"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { GitCompareArrows, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card, Label, Select } from "@/components/ui/controls";
import { cn } from "@/lib/utils";
import { EmptyState, PageSkeleton } from "@/shared/ui/primitives";
import { LinkButton } from "@/shared/ui/link-button";
import { formatNumber, formatPercent, formatR, formatRatio, MINUS } from "@/shared/lib/format";
import {
  buildComparison,
  comparableStrategies,
  type Comparison,
  type SideStats,
  type VerdictKind,
} from "@/modules/analytics/domain/compare";
import { R_BINS, rBinLabel } from "@/modules/analytics/domain/r-histogram";
import { showAllSessions } from "@/modules/analytics/ui/scope-empty-state";
import { useAnalysisData } from "@/modules/analytics/ui/use-analysis-data";
import { ChartCard } from "@/modules/charts/ui/chart-card";
import { ChartLegend, GroupedBarsChart, LinesChart, SERIES } from "@/modules/charts/ui/chart-kit";
import { HiddenMockState, ShowMockButton } from "@/modules/data-scope/ui/mock-ui";
import { LoadDemoButton } from "@/modules/data-transfer/ui/demo-actions";

const BACKTEST_COLOR = SERIES[0];
const FORWARD_COLOR = SERIES[1];
const LEGEND = [
  { label: "Backtest", color: BACKTEST_COLOR },
  { label: "Forward", color: FORWARD_COLOR },
];

const VERDICT_TONE: Record<VerdictKind, "pos" | "warn" | "neg" | "neutral"> = {
  "in-line": "pos",
  degraded: "warn",
  diverging: "neg",
  "too-few": "neutral",
  "no-edge": "neutral",
};

const rAxis = (v: number) => `${v < 0 ? MINUS : ""}${Math.abs(v).toFixed(Math.abs(v) < 10 && v % 1 !== 0 ? 1 : 0)}R`;
const round2 = (v: number) => Math.round(v * 100) / 100;

function signed(v: number | null, decimals: number, suffix = ""): string {
  if (v === null || !Number.isFinite(v)) return "—";
  const body = formatNumber(Math.abs(v), decimals);
  if (Number(body.replace(/,/g, "")) === 0) return `${body}${suffix}`;
  return `${v < 0 ? MINUS : "+"}${body}${suffix}`;
}

interface MetricRow {
  label: string;
  backtest: React.ReactNode;
  forward: React.ReactNode;
  /** forward - backtest, in the unit shown. */
  delta: number | null;
  deltaText: string;
  /** Which direction is an improvement; null = neither (just informative). */
  better: "up" | "down" | null;
}

function metricRows(b: SideStats, f: SideStats): MetricRow[] {
  const diff = (x: number | null, y: number | null) => (x !== null && y !== null && Number.isFinite(x) && Number.isFinite(y) ? y - x : null);
  const row = (
    label: string,
    bv: number | null,
    fv: number | null,
    fmt: (v: number | null) => string,
    deltaFmt: (d: number | null) => string,
    better: MetricRow["better"],
    extra?: { forward?: React.ReactNode },
  ): MetricRow => {
    const d = diff(bv, fv);
    return { label, backtest: fmt(bv), forward: extra?.forward ?? fmt(fv), delta: d, deltaText: deltaFmt(d), better };
  };
  const pct = (v: number | null) => formatPercent(v);
  const pp = (d: number | null) => (d === null ? "—" : signed(d * 100, 1, " pp"));
  const rFmt = (v: number | null) => formatR(v, { sign: false });
  const rDelta = (d: number | null) => (d === null ? "—" : signed(d, 2, "R"));
  const num2 = (v: number | null) => formatNumber(v, 2);
  const numDelta = (d: number | null) => signed(d, 2);

  const slipText = (s: SideStats["slippage"]) => (s.value === null ? "—" : formatNumber(s.value, 2));
  const slipForward = (
    <span>
      {slipText(f.slippage)}{" "}
      <span className="text-xs text-muted-foreground">
        {f.slippage.source === "measured" ? `measured, ${f.slippage.measuredTrades} trades` : "assumed"}
      </span>
    </span>
  );
  const slipBacktest = (
    <span>
      {slipText(b.slippage)} <span className="text-xs text-muted-foreground">assumed</span>
    </span>
  );

  const slippage = row("Avg slippage (ticks/side)", b.slippage.value, f.slippage.value, num2, numDelta, "down", { forward: slipForward });
  slippage.backtest = slipBacktest;

  return [
    { label: "Closed trades", backtest: b.n, forward: f.n, delta: null, deltaText: "—", better: null },
    row("Win rate", b.winRate, f.winRate, pct, pp, "up"),
    row("Avg win (R)", b.avgWinR, f.avgWinR, rFmt, rDelta, "up"),
    row("Avg loss (R)", b.avgLossR, f.avgLossR, (v) => formatR(v), rDelta, "up"),
    row("Expectancy (R)", b.expectancyR, f.expectancyR, (v) => formatR(v), rDelta, "up"),
    row("Profit factor", b.profitFactor, f.profitFactor, (v) => formatRatio(v), numDelta, "up"),
    row("SQN", b.sqn, f.sqn, num2, numDelta, "up"),
    row("Max drawdown (R)", b.maxDrawdownR, f.maxDrawdownR, rFmt, rDelta, "down"),
    row("Trades per trading day", b.tradesPerDay, f.tradesPerDay, num2, numDelta, null),
    row("Share of trades with mistakes", b.mistakeShare, f.mistakeShare, pct, pp, "down"),
    slippage,
  ];
}

function deltaClass(better: MetricRow["better"], d: number | null): string {
  if (better === null || d === null || Math.abs(d) < 1e-9) return "text-muted-foreground";
  const good = better === "up" ? d > 0 : d < 0;
  return good ? "text-pos" : "text-neg";
}

function MetricsTable({ rows }: { rows: MetricRow[] }) {
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-sm">
          <caption className="sr-only">Backtest and forward metrics side by side, in R</caption>
          <thead className="bg-muted text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-medium">Metric</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Backtest</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Forward</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Δ</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-border">
                <th scope="row" className="px-3 py-1.5 text-left font-normal text-muted-foreground">{r.label}</th>
                <td className="tabular px-3 py-1.5 text-right">{r.backtest}</td>
                <td className="tabular px-3 py-1.5 text-right">{r.forward}</td>
                <td className={cn("tabular px-3 py-1.5 text-right", deltaClass(r.better, r.delta))}>{r.deltaText}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function VerdictCard({ c }: { c: Comparison }) {
  const { verdict, interval, backtest, forward } = c;
  return (
    <Card className="flex flex-col gap-2 p-4" aria-label="Verdict">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={VERDICT_TONE[verdict.kind]} className="h-6 px-2 text-xs">{verdict.label}</Badge>
        {verdict.ratio !== null && (
          <span className="text-sm text-muted-foreground">
            Forward expectancy is {formatNumber(verdict.ratio, 2)}× the backtest ({formatR(forward.expectancyR)} vs {formatR(backtest.expectancyR)})
          </span>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Forward trades: {forward.n}. Rules: fewer than 30 forward trades is too few to judge; otherwise forward ÷ backtest expectancy of at least 0.8 is in line, 0.5 to 0.8 is degraded, and below 0.5 (or not positive) is diverging.
      </p>
      {interval ? (
        <p className="text-sm">
          95% confidence interval for the forward mean R: {formatR(interval.lower)} to {formatR(interval.upper)} (Student&apos;s t, n = {interval.n}).{" "}
          {interval.containsBacktest === null
            ? ""
            : interval.containsBacktest
              ? `The backtest expectancy (${formatR(backtest.expectancyR)}) falls inside this interval, so the forward results are statistically compatible with it.`
              : `The backtest expectancy (${formatR(backtest.expectancyR)}) falls outside this interval.`}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">Not enough forward trades for a confidence interval.</p>
      )}
    </Card>
  );
}

function CumulativeRChart({ c }: { c: Comparison }) {
  return (
    <ChartCard
      title="Cumulative R by trade number"
      howToRead="Running total of R after each trade, for the backtest and the forward test on one R axis. A forward line that bends away from the backtest line is the edge fading."
      height={280}
      toolbar={<ChartLegend items={LEGEND} />}
      table={{
        columns: ["Trade #", "Backtest R", "Forward R"],
        rows: c.cumulative.map((p) => [p.x, p.backtest === undefined ? null : round2(p.backtest), p.forward === undefined ? null : round2(p.forward)]),
      }}
    >
      <LinesChart
        data={c.cumulative as unknown as Record<string, unknown>[]}
        xKey="x"
        numericX
        series={[
          { key: "backtest", label: "Backtest", color: BACKTEST_COLOR },
          { key: "forward", label: "Forward", color: FORWARD_COLOR },
        ]}
        yFormat={rAxis}
        xTipTitle={(p) => (p.x === 0 ? "Starting point" : `Trade ${p.x as number}`)}
        refLines={[{ y: 0 }]}
        yWidth={48}
      />
    </ChartCard>
  );
}

function RDistributionCompareChart({ c }: { c: Comparison }) {
  const data = R_BINS.map((b, i) => ({
    label: rBinLabel(b),
    backtest: c.shares.backtest[i] * 100,
    forward: c.shares.forward[i] * 100,
  }));
  const pct = (v: number) => `${formatNumber(v, v < 10 ? 1 : 0)}%`;
  return (
    <ChartCard
      title="R-multiple distribution"
      howToRead="Share of each side's trades in every 0.5R bucket (tails collect everything beyond -3R and +5R). Each series is a percentage of its own trades, so the two are comparable."
      height={280}
      toolbar={<ChartLegend items={LEGEND.map((l) => ({ ...l, kind: "rect" as const }))} />}
      table={{ columns: ["R bucket", "Backtest %", "Forward %"], rows: data.map((d) => [d.label, round2(d.backtest), round2(d.forward)]) }}
    >
      <GroupedBarsChart
        data={data}
        series={[
          { key: "backtest", label: "Backtest", color: BACKTEST_COLOR },
          { key: "forward", label: "Forward", color: FORWARD_COLOR },
        ]}
        valueFormat={pct}
        tipTitle={(d) => `${d.label}R`}
      />
    </ChartCard>
  );
}

function SetupTable({ c }: { c: Comparison }) {
  if (c.setups.length === 0) {
    return <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">No setup appears on both the backtest and the forward side.</p>;
  }
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm">
          <caption className="sr-only">Expectancy per setup, backtest versus forward</caption>
          <thead className="bg-muted text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-medium">Setup</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Backtest trades</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Backtest expectancy</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Forward trades</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Forward expectancy</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Δ</th>
            </tr>
          </thead>
          <tbody>
            {c.setups.map((s) => (
              <tr key={s.setup} className="border-t border-border">
                <th scope="row" className="px-3 py-1.5 text-left font-medium">{s.setup}</th>
                <td className="tabular px-3 py-1.5 text-right">{s.backtestTrades}</td>
                <td className="tabular px-3 py-1.5 text-right">{formatR(s.backtestExpectancyR)}</td>
                <td className="tabular px-3 py-1.5 text-right">{s.forwardTrades}</td>
                <td className="tabular px-3 py-1.5 text-right">{formatR(s.forwardExpectancyR)}</td>
                <td className={cn("tabular px-3 py-1.5 text-right", deltaClass("up", s.delta))}>{signed(s.delta, 2, "R")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">Sorted by the size of the change. Setups with few trades on either side are noisy: read the trade counts first.</p>
    </Card>
  );
}

/** The Compare page: per strategy, does the forward test match the backtested edge? */
export function CompareView() {
  const data = useAnalysisData();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const options = React.useMemo(() => comparableStrategies(data.analyzed, data.sessions), [data.analyzed, data.sessions]);
  const requested = params.get("strategy");
  const selected = options.find((o) => o.key === requested) ?? options[0];
  const comparison = React.useMemo(
    () => (selected ? buildComparison(data.analyzed, data.sessions, selected.key) : null),
    [data.analyzed, data.sessions, selected],
  );

  /** Where a pair exists when the scope has none: in another session that is allowed, or only in hidden mock data. */
  const pairElsewhere = React.useMemo(() => {
    const scope = data.scope;
    if (!scope || options.length > 0) return null;
    const allowed = new Set(scope.resolved.eligible.map((s) => s.id));
    if (comparableStrategies(scope.allAnalyzed.filter((r) => allowed.has(r.trade.sessionId)), scope.allSessions).length > 0) return "other-sessions";
    return comparableStrategies(scope.allAnalyzed, scope.allSessions).length > 0 ? "mock-only" : null;
  }, [data.scope, options.length]);

  if (data.loading) return <PageSkeleton />;

  if (options.length === 0) {
    if (data.scope?.resolved.onlyHiddenMock) return <HiddenMockState widen />;
    if (pairElsewhere) {
      const mockOnly = pairElsewhere === "mock-only";
      return (
        <EmptyState
          icon={<GitCompareArrows className="size-8" aria-hidden="true" />}
          title="No strategy to compare in the sessions shown"
          description={
            mockOnly
              ? "The only strategy with both a backtest and a forward test is in mock data, which is hidden."
              : "A strategy with both a backtest and a forward test exists in other sessions. Show them to compare it."
          }
          actions={mockOnly ? <ShowMockButton widen /> : <Button onClick={showAllSessions}>Show all sessions</Button>}
        />
      );
    }
    return (
      <EmptyState
        icon={<GitCompareArrows className="size-8" aria-hidden="true" />}
        title="No strategy to compare yet"
        description="Compare needs a backtest session and a forward-test session that share the same strategy name, each with at least one closed trade. Create a forward session, type the exact strategy name of its backtest, and log trades into both. Or load demo data to see an example."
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
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="max-w-md">
        <Label htmlFor="cmp-strategy">Strategy</Label>
        <Select
          id="cmp-strategy"
          value={selected.key}
          onChange={(e) => {
            const next = new URLSearchParams(params.toString());
            next.set("strategy", e.target.value);
            router.replace(`${pathname}?${next.toString()}`, { scroll: false });
          }}
        >
          {options.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label} ({o.backtestTrades} backtest, {o.forwardTrades} forward)
            </option>
          ))}
        </Select>
      </div>
      {comparison && (
        <>
          <VerdictCard c={comparison} />
          <section aria-label="Side-by-side metrics" className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">Side by side (all numbers in R)</h2>
            <MetricsTable rows={metricRows(comparison.backtest, comparison.forward)} />
            <p className="text-xs text-muted-foreground">
              Trades per trading day counts days with at least one trade. Backtest slippage is the assumed session value; forward slippage is measured from fills when planned entries or stop exits allow it.
            </p>
          </section>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <CumulativeRChart c={comparison} />
            <RDistributionCompareChart c={comparison} />
          </div>
          <section aria-label="Per-setup comparison" className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">Which setup is losing its edge?</h2>
            <SetupTable c={comparison} />
          </section>
        </>
      )}
    </div>
  );
}
