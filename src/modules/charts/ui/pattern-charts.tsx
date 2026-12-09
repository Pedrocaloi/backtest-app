"use client";

import * as React from "react";
import { rOf, type AnalyzedTrade } from "@/modules/analytics/domain/analyzed";
import { breakdown, type BreakdownRow, type Dimension } from "@/modules/analytics/domain/breakdowns";
import { rolling } from "@/modules/analytics/domain/equity";
import { computeSideSplit } from "@/modules/analytics/domain/metrics";
import { mean } from "@/shared/lib/stats";
import { formatCompactCurrency, formatCurrency, formatPercent, formatR, formatRatio, MINUS } from "@/shared/lib/format";
import { ChartCard } from "./chart-card";
import {
  BarsChart,
  ChartLegend,
  DivergingScale,
  LinesChart,
  NEUTRAL,
  SERIES,
  ScatterPlot,
  divergingColor,
  type BarDatum,
  type ScatterSeries,
} from "./chart-kit";

type Rows = readonly AnalyzedTrade[];

const r1 = (v: number) => `${v < 0 ? MINUS : ""}${Math.abs(v).toFixed(1)}R`;
const round2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

function expectancyBars(rowsOf: BreakdownRow[]): BarDatum[] {
  return rowsOf.map((b) => ({
    key: b.key,
    label: b.label,
    value: b.expectancyR,
    tip: [
      { label: "Trades", value: String(b.count) },
      { label: "Win rate", value: formatPercent(b.winRate) },
      { label: "Net P&L", value: formatCurrency(b.netPnl) },
    ],
  }));
}

const breakdownTable = (b: BreakdownRow[]) => ({
  columns: ["Bucket", "Trades", "Win rate", "Expectancy R", "Net P&L"],
  rows: b.map((x) => [x.label, x.count, x.winRate === null ? null : Math.round(x.winRate * 1000) / 10, round2(x.expectancyR), Math.round(x.netPnl * 100) / 100]),
});

/* 9. Expectancy by hour */
export function ExpectancyByHourChart({ rows }: { rows: Rows }) {
  const b = React.useMemo(() => breakdown(rows, "hour"), [rows]);
  return (
    <ChartCard title="Expectancy R by hour of day" howToRead="Average R per trade by entry hour (ET). Hover a column for the number of trades behind it." empty={b.length === 0} table={breakdownTable(b)}>
      <BarsChart data={expectancyBars(b)} valueFormat={(v) => formatR(v)} tickFormat={r1} valueLabel="Expectancy" tipTitle={(d) => `${d.label} ET`} />
    </ChartCard>
  );
}

/* 10. Expectancy by weekday */
export function ExpectancyByWeekdayChart({ rows }: { rows: Rows }) {
  const b = React.useMemo(() => breakdown(rows, "weekday"), [rows]);
  return (
    <ChartCard title="Expectancy R by weekday" howToRead="Average R per trade by the weekday of entry." empty={b.length === 0} table={breakdownTable(b)}>
      <BarsChart data={expectancyBars(b)} valueFormat={(v) => formatR(v)} tickFormat={r1} valueLabel="Expectancy" />
    </ChartCard>
  );
}

/* 11. Hour x weekday heatmap */
export function HourWeekdayHeatmap({ rows }: { rows: Rows }) {
  const cells = React.useMemo(() => {
    const map = new Map<string, { sum: number; n: number }>();
    for (const r of rows) {
      const k = `${r.m.weekday}-${r.m.hour}`;
      const c = map.get(k) ?? { sum: 0, n: 0 };
      c.sum += rOf(r);
      c.n += 1;
      map.set(k, c);
    }
    return map;
  }, [rows]);
  const hours = React.useMemo(() => {
    const hs = [...new Set(rows.map((r) => r.m.hour))].sort((a, b) => a - b);
    if (hs.length === 0) return [] as number[];
    const out: number[] = [];
    for (let h = hs[0]; h <= hs[hs.length - 1]; h++) out.push(h);
    return out;
  }, [rows]);
  const weekdays = React.useMemo(() => [1, 2, 3, 4, 5, 6, 0].filter((d) => rows.some((r) => r.m.weekday === d)), [rows]);
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const maxAbs = Math.max(0.25, ...[...cells.values()].map((c) => Math.abs(c.sum / c.n)));
  const tableRows: (string | number | null)[][] = [];
  for (const d of weekdays) for (const h of hours) {
    const c = cells.get(`${d}-${h}`);
    if (c) tableRows.push([names[d], `${String(h).padStart(2, "0")}:00`, c.n, round2(c.sum / c.n)]);
  }
  return (
    <ChartCard
      title="Hour x weekday heatmap"
      className="lg:col-span-2"
      howToRead="Expectancy R for each entry hour and weekday: blue cells earn, red cells lose, gray is near zero. Empty cells have no trades."
      height={weekdays.length * 38 + 70}
      empty={rows.length === 0}
      table={{ columns: ["Weekday", "Hour (ET)", "Trades", "Expectancy R"], rows: tableRows }}
      toolbar={<DivergingScale min={-maxAbs} max={maxAbs} format={r1} />}
    >
      <div className="overflow-auto">
        <div className="grid gap-1" style={{ gridTemplateColumns: `3rem repeat(${hours.length}, minmax(2.25rem, 1fr))` }}>
          <div />
          {hours.map((h) => (
            <div key={h} className="text-center text-[11px] text-muted-foreground">
              {String(h).padStart(2, "0")}
            </div>
          ))}
          {weekdays.map((d) => (
            <React.Fragment key={d}>
              <div className="flex items-center text-xs text-muted-foreground">{names[d]}</div>
              {hours.map((h) => {
                const c = cells.get(`${d}-${h}`);
                if (!c) return <div key={h} className="h-8 rounded-md border border-dashed border-border/60" aria-hidden="true" />;
                const v = c.sum / c.n;
                const col = divergingColor(v, maxAbs);
                return (
                  <div
                    key={h}
                    tabIndex={0}
                    className="group relative flex h-8 items-center justify-center rounded-md text-[10px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    style={{ background: col.background, color: col.strong ? "#ffffff" : "var(--viz-ink)" }}
                    aria-label={`${names[d]} ${String(h).padStart(2, "0")}:00: expectancy ${formatR(v)} over ${c.n} trades`}
                  >
                    {v > 0 ? "+" : v < 0 ? MINUS : ""}
                    {Math.abs(v).toFixed(1)}
                    <span
                      role="tooltip"
                      className="pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-1 w-max -translate-x-1/2 rounded-md border border-border bg-popover px-2 py-1.5 text-xs font-normal text-popover-foreground opacity-0 shadow-lg group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100"
                    >
                      <span className="block text-muted-foreground">
                        {names[d]} {String(h).padStart(2, "0")}:00 ET
                      </span>
                      <span className="block font-semibold">{formatR(v)} per trade</span>
                      <span className="block text-muted-foreground">{c.n} trades</span>
                    </span>
                  </div>
                );
              })}
            </React.Fragment>
          ))}
        </div>
      </div>
    </ChartCard>
  );
}

/* 12a. Net P&L by setup */
export function NetPnlBySetupChart({ rows }: { rows: Rows }) {
  const b = React.useMemo(() => breakdown(rows, "setup").sort((x, y) => y.netPnl - x.netPnl).slice(0, 15), [rows]);
  const data: BarDatum[] = b.map((x) => ({
    key: x.key,
    label: x.label,
    value: x.netPnl,
    tip: [{ label: "Trades", value: String(x.count) }, { label: "Win rate", value: formatPercent(x.winRate) }, { label: "Expectancy", value: formatR(x.expectancyR) }],
  }));
  return (
    <ChartCard title="Net P&L by setup" howToRead="Total net P&L of each setup, best first. A big bar built from few trades is weaker evidence than a smaller one with many." empty={b.length === 0} height={Math.max(220, b.length * 30 + 40)} table={breakdownTable(b)}>
      <BarsChart data={data} horizontal valueFormat={(v) => formatCurrency(v, { decimals: 0 })} tickFormat={formatCompactCurrency} valueLabel="Net P&L" labelWidth={140} />
    </ChartCard>
  );
}

/* 12b. Edge map */
export function EdgeMapChart({ rows }: { rows: Rows }) {
  const b = React.useMemo(() => breakdown(rows, "setup").filter((x) => x.winRate !== null && x.expectancyR !== null), [rows]);
  const maxN = Math.max(1, ...b.map((x) => x.count));
  const series: ScatterSeries[] = [
    {
      name: "Setups",
      color: SERIES[0],
      points: b.map((x) => ({
        x: (x.winRate as number) * 100,
        y: x.expectancyR as number,
        r: 5 + Math.sqrt(x.count / maxN) * 11,
        title: x.label,
        tip: [{ label: "Win rate", value: formatPercent(x.winRate) }, { label: "Expectancy", value: formatR(x.expectancyR) }, { label: "Trades", value: String(x.count) }],
      })),
    },
  ];
  return (
    <ChartCard title="Edge map" howToRead="Each bubble is a setup: right means it wins more often, up means it pays more per trade, bigger means more trades. Aim for the upper right with large bubbles." empty={b.length === 0} table={breakdownTable(b)}>
      <ScatterPlot series={series} xLabel="Win rate (%)" yLabel="Expectancy R" xFormat={(v) => `${Math.round(v)}%`} yFormat={r1} refLines={[{ axis: "y", value: 0 }]} />
    </ChartCard>
  );
}

/* 13. Cumulative R by setup */
export function CumulativeRBySetupChart({ rows }: { rows: Rows }) {
  const { data, series } = React.useMemo(() => {
    const b = breakdown(rows, "setup").sort((x, y) => y.count - x.count);
    const top = b.slice(0, 6).map((x) => x.key);
    const keys = [...top, ...(b.length > 6 ? ["__other"] : [])];
    const cum: Record<string, number> = Object.fromEntries(keys.map((k) => [k, 0]));
    const points: Record<string, unknown>[] = [{ n: 0, ...cum }];
    rows.forEach((r, i) => {
      const k = top.includes(r.trade.setup) ? r.trade.setup : "__other";
      if (k in cum) cum[k] += rOf(r);
      points.push({ n: i + 1, ...cum });
    });
    const s = keys.map((k, i) => ({
      key: k,
      label: k === "__other" ? "Other" : k,
      color: k === "__other" ? NEUTRAL : SERIES[i],
      muted: k === "__other",
    }));
    return { data: points, series: s };
  }, [rows]);
  return (
    <ChartCard
      title="Cumulative R by setup"
      className="lg:col-span-2"
      howToRead="Each line adds up the R earned by one setup as the sample grows; the top six setups by trade count are shown, the rest are grouped as Other."
      empty={rows.length === 0}
      toolbar={<ChartLegend items={series.map((s) => ({ label: s.label, color: s.color }))} />}
      table={{
        columns: ["Trade #", ...series.map((s) => s.label)],
        rows: data.map((d) => [d.n as number, ...series.map((s) => round2(d[s.key] as number))]),
      }}
    >
      <LinesChart data={data} xKey="n" numericX series={series} yFormat={r1} xTipTitle={(p) => `After ${p.n as number} trades`} yWidth={48} refLines={[{ y: 0 }]} />
    </ChartCard>
  );
}

/* 14. Rolling 20 */
export function RollingCharts({ rows }: { rows: Rows }) {
  const win = 20;
  const wr = React.useMemo(
    () =>
      rolling(rows, win, (w) => {
        const wins = w.filter((r) => r.m.outcome === "win").length;
        const losses = w.filter((r) => r.m.outcome === "loss").length;
        return wins + losses > 0 ? (wins / (wins + losses)) * 100 : null;
      }).map((p) => ({ n: p.index, wr: p.value })),
    [rows],
  );
  const ex = React.useMemo(() => rolling(rows, win, (w) => mean(w.map(rOf))).map((p) => ({ n: p.index, ex: p.value })), [rows]);
  const empty = rows.length < win;
  return (
    <>
      <ChartCard title="Rolling 20-trade win rate" howToRead="Win rate over the latest 20 trades, recomputed after every trade; watch for drift away from your long-run average." empty={empty} emptyMessage="Needs at least 20 closed trades." height={220} table={{ columns: ["Trade #", "Win rate %"], rows: wr.map((p) => [p.n, p.wr === null ? null : Math.round(p.wr * 10) / 10]) }}>
        <LinesChart data={wr} xKey="n" numericX series={[{ key: "wr", label: "Win rate", color: SERIES[0] }]} yFormat={(v) => `${Math.round(v)}%`} xTipTitle={(p) => `Trades ${(p.n as number) - win + 1}–${p.n as number}`} yDomain={[0, 100]} yWidth={44} />
      </ChartCard>
      <ChartCard title="Rolling 20-trade expectancy R" howToRead="Average R over the latest 20 trades; above zero means the recent stretch has had an edge." empty={empty} emptyMessage="Needs at least 20 closed trades." height={220} table={{ columns: ["Trade #", "Expectancy R"], rows: ex.map((p) => [p.n, round2(p.ex)]) }}>
        <LinesChart data={ex} xKey="n" numericX series={[{ key: "ex", label: "Expectancy R", color: SERIES[0] }]} yFormat={r1} xTipTitle={(p) => `Trades ${(p.n as number) - win + 1}–${p.n as number}`} refLines={[{ y: 0 }]} yWidth={48} />
      </ChartCard>
    </>
  );
}

/* 15. Small multiples */
const MULTIPLES: { dim: Dimension; title: string }[] = [
  { dim: "marketSession", title: "Market session" },
  { dim: "htfAlignment", title: "HTF alignment" },
  { dim: "locationVsValue", title: "Location vs value" },
  { dim: "dayType", title: "Day type" },
  { dim: "openType", title: "Open type" },
];

export function SmallMultiples({ rows }: { rows: Rows }) {
  const sets = React.useMemo(() => MULTIPLES.map((m) => ({ ...m, b: breakdown(rows, m.dim) })), [rows]);
  return (
    <ChartCard
      title="Expectancy R by context"
      className="lg:col-span-2"
      howToRead="The same measure (average R per trade) split by five market-context fields, one small chart each. Bars are sorted in their natural order."
      height={620}
      empty={rows.length === 0}
      table={{
        columns: ["Context", "Bucket", "Trades", "Expectancy R"],
        rows: sets.flatMap((s) => s.b.map((x) => [s.title, x.label, x.count, round2(x.expectancyR)])),
      }}
    >
      <div className="grid h-full grid-cols-1 gap-3 overflow-auto md:grid-cols-2">
        {sets.map((s) => (
          <div key={s.dim} className="flex min-h-48 flex-col rounded-lg border border-border p-2">
            <div className="mb-1 text-xs font-medium">{s.title}</div>
            <div className="min-h-0 flex-1">
              {s.b.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">No data</div>
              ) : (
                <BarsChart data={expectancyBars(s.b)} valueFormat={(v) => formatR(v)} tickFormat={r1} valueLabel="Expectancy" />
              )}
            </div>
          </div>
        ))}
      </div>
    </ChartCard>
  );
}

/* 17. Long vs short */
export function LongVsShortCharts({ rows, startingBalance }: { rows: Rows; startingBalance: number }) {
  const split = React.useMemo(() => computeSideSplit(rows, { startingBalance }), [rows, startingBalance]);
  const L = split.long;
  const S = split.short;
  const mk = (l: number | null, s: number | null, fmt: (v: number) => string): BarDatum[] => [
    { key: "long", label: "Long", value: l, fill: SERIES[0], tip: [{ label: "Trades", value: String(L.n) }] },
    { key: "short", label: "Short", value: s, fill: SERIES[1], tip: [{ label: "Trades", value: String(S.n) }] },
  ].map((d) => ({ ...d, tip: [...d.tip, { label: "Value", value: d.value === null ? "—" : fmt(d.value) }] }));
  const legend = <ChartLegend items={[{ label: "Long", color: SERIES[0], kind: "rect" }, { label: "Short", color: SERIES[1], kind: "rect" }]} />;
  const empty = rows.length === 0;
  const table = {
    columns: ["Side", "Trades", "Win rate %", "Expectancy R", "Profit factor"],
    rows: [
      ["Long", L.n, L.winRate === null ? null : Math.round(L.winRate * 1000) / 10, round2(L.expectancyR), L.profitFactor === Infinity ? "∞" : round2(L.profitFactor)],
      ["Short", S.n, S.winRate === null ? null : Math.round(S.winRate * 1000) / 10, round2(S.expectancyR), S.profitFactor === Infinity ? "∞" : round2(S.profitFactor)],
    ],
  };
  return (
    <>
      <ChartCard title="Long vs short: win rate" howToRead="Share of decided trades that won, by direction." empty={empty} height={200} toolbar={legend} table={table}>
        <BarsChart data={mk(L.winRate, S.winRate, (v) => formatPercent(v))} signed={false} valueFormat={(v) => formatPercent(v, 0)} valueLabel="Win rate" zeroLine />
      </ChartCard>
      <ChartCard title="Long vs short: expectancy R" howToRead="Average R per trade by direction." empty={empty} height={200} toolbar={legend} table={table}>
        <BarsChart data={mk(L.expectancyR, S.expectancyR, (v) => formatR(v))} signed={false} valueFormat={(v) => formatR(v)} tickFormat={r1} valueLabel="Expectancy" />
      </ChartCard>
      <ChartCard title="Long vs short: profit factor" howToRead="Gross profit divided by gross loss by direction; above 1 is profitable." empty={empty} height={200} toolbar={legend} table={table}>
        <BarsChart
          data={mk(L.profitFactor === Infinity ? null : L.profitFactor, S.profitFactor === Infinity ? null : S.profitFactor, (v) => formatRatio(v))}
          signed={false}
          valueFormat={(v) => formatRatio(v)}
          valueLabel="Profit factor"
        />
      </ChartCard>
    </>
  );
}
