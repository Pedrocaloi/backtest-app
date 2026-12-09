"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/tabs";
import { rOf, type AnalyzedTrade } from "@/modules/analytics/domain/analyzed";
import { dailySeries, equityCurve } from "@/modules/analytics/domain/equity";
import { mean, median } from "@/shared/lib/stats";
import { formatCompactCurrency, formatCurrency, formatNumber, formatPercent, formatR, MINUS } from "@/shared/lib/format";
import { ChartCard } from "./chart-card";
import {
  BarsChart,
  ChartLegend,
  DivergingScale,
  LinesChart,
  NEG,
  NEUTRAL,
  POS,
  SERIES,
  ScatterPlot,
  divergingColor,
  type BarDatum,
  type ScatterSeries,
} from "./chart-kit";

type Rows = readonly AnalyzedTrade[];

const rAxis = (v: number) => `${v < 0 ? MINUS : ""}${Math.abs(v).toFixed(Math.abs(v) < 10 && v % 1 !== 0 ? 1 : 0)}R`;
const money0 = (v: number) => formatCurrency(v, { decimals: 0 });

/* -------------------------------------------------------------------------- */
/* 1 + 2. Equity curve and underwater drawdown (shared x)                      */
/* -------------------------------------------------------------------------- */
export function EquityPair({ rows, startingBalance }: { rows: Rows; startingBalance: number }) {
  const [unit, setUnit] = React.useState<"$" | "R">("$");
  const [xMode, setXMode] = React.useState<"trade" | "date">("trade");
  const curve = React.useMemo(() => equityCurve(rows, startingBalance), [rows, startingBalance]);
  const data = React.useMemo(
    () =>
      curve.map((p) => ({
        ...p,
        x: xMode === "trade" ? p.index : p.index === 0 ? "Start" : p.tradingDate,
        value: unit === "$" ? p.equity : p.cumR,
        dd: unit === "$" ? -p.drawdown : -p.drawdownR,
      })),
    [curve, unit, xMode],
  );
  const yFmt = unit === "$" ? formatCompactCurrency : rAxis;
  const full = unit === "$" ? (v: number) => formatCurrency(v, { sign: false }) : (v: number) => formatR(v);
  const title = (pt: Record<string, unknown>) =>
    pt.index === 0 ? "Starting point" : `Trade ${pt.index as number} · ${pt.tradingDate as string}`;

  const toolbar = (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      <Segmented label="Unit" value={unit} onChange={setUnit} options={[{ value: "$", label: "$" }, { value: "R", label: "R" }]} />
      <Segmented label="X axis" value={xMode} onChange={setXMode} options={[{ value: "trade", label: "Trade #" }, { value: "date", label: "Date" }]} />
    </div>
  );
  const empty = rows.length === 0;
  return (
    <div className="grid gap-3 lg:col-span-2">
      <ChartCard
        title="Equity curve"
        howToRead={unit === "$" ? "Account equity after each trade, starting from the starting balance." : "Cumulative R after each trade, starting from zero."}
        toolbar={toolbar}
        empty={empty}
        height={280}
        table={{
          columns: ["Trade #", "Trading date", unit === "$" ? "Equity" : "Cumulative R", "Net P&L"],
          rows: curve.map((p) => [p.index, p.tradingDate || "Start", unit === "$" ? Math.round(p.equity * 100) / 100 : Math.round(p.cumR * 100) / 100, Math.round(p.netPnl * 100) / 100]),
        }}
      >
        <LinesChart
          data={data}
          xKey="x"
          numericX={xMode === "trade"}
          series={[{ key: "value", label: unit === "$" ? "Equity" : "Cumulative R", color: SERIES[0], area: true }]}
          yFormat={yFmt}
          xFormat={(v) => String(v)}
          xTipTitle={title}
          refLines={[{ y: unit === "$" ? startingBalance : 0 }]}
          yDomain={unit === "$" ? ["auto", "auto"] : undefined}
          yWidth={unit === "$" ? 62 : 48}
        />
      </ChartCard>
      <ChartCard
        title="Underwater drawdown"
        howToRead={`How far ${unit === "$" ? "equity" : "cumulative R"} sits below its previous peak; zero means a new high.`}
        empty={empty}
        height={180}
        table={{
          columns: ["Trade #", "Trading date", unit === "$" ? "Drawdown $" : "Drawdown R"],
          rows: curve.map((p) => [p.index, p.tradingDate || "Start", Math.round((unit === "$" ? p.drawdown : p.drawdownR) * 100) / 100]),
        }}
      >
        <LinesChart
          data={data}
          xKey="x"
          numericX={xMode === "trade"}
          series={[{ key: "dd", label: unit === "$" ? "Drawdown" : "Drawdown R", color: NEG, area: true }]}
          yFormat={(v) => (unit === "$" ? formatCompactCurrency(v) : rAxis(v))}
          xFormat={(v) => String(v)}
          xTipTitle={title}
          yWidth={unit === "$" ? 62 : 48}
        />
      </ChartCard>
      <span className="sr-only">Values shown: {full(curve[curve.length - 1]?.equity ?? 0)}</span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. Daily P&L bars + calendar                                               */
/* -------------------------------------------------------------------------- */
export function DailyPnlChart({ rows }: { rows: Rows }) {
  const days = React.useMemo(() => dailySeries(rows), [rows]);
  const data: BarDatum[] = days.map((d) => ({
    key: d.date,
    label: d.date.slice(5),
    value: d.pnl,
    tip: [
      { label: "Trades", value: String(d.trades) },
      { label: "Net R", value: formatR(d.r) },
    ],
  }));
  return (
    <ChartCard
      title="Daily P&L"
      howToRead="Net P&L per trading day (the futures day starts at 18:00 ET). Bars below the line are red days."
      empty={days.length === 0}
      table={{ columns: ["Trading date", "Net P&L", "Net R", "Trades"], rows: days.map((d) => [d.date, Math.round(d.pnl * 100) / 100, Math.round(d.r * 100) / 100, d.trades]) }}
    >
      <BarsChart data={data} valueFormat={(v) => formatCurrency(v, { decimals: 0 })} tickFormat={formatCompactCurrency} valueLabel="Net P&L" tipTitle={(d) => d.key} />
    </ChartCard>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function PnlCalendar({ rows }: { rows: Rows }) {
  const days = React.useMemo(() => dailySeries(rows), [rows]);
  const months = React.useMemo(() => [...new Set(days.map((d) => d.date.slice(0, 7)))].sort(), [days]);
  const [monthIdx, setMonthIdx] = React.useState<number | null>(null);
  const [selected, setSelected] = React.useState<string | null>(null);
  const idx = monthIdx === null ? months.length - 1 : Math.min(monthIdx, months.length - 1);
  const month = months[idx];
  const byDate = React.useMemo(() => new Map(days.map((d) => [d.date, d])), [days]);

  const cells = React.useMemo(() => {
    if (!month) return [] as { date: string | null }[];
    const [y, m] = month.split("-").map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const lead = (first.getUTCDay() + 6) % 7; // Monday first
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const out: { date: string | null }[] = Array.from({ length: lead }, () => ({ date: null }));
    for (let d = 1; d <= count; d++) out.push({ date: `${month}-${String(d).padStart(2, "0")}` });
    return out;
  }, [month]);

  const maxAbs = Math.max(1, ...days.filter((d) => d.date.startsWith(month ?? "")).map((d) => Math.abs(d.pnl)));
  const dayTrades = selected ? rows.filter((r) => r.m.tradingDate === selected) : [];
  const monthTotal = days.filter((d) => d.date.startsWith(month ?? "")).reduce((s, d) => s + d.pnl, 0);

  return (
    <ChartCard
      title="P&L calendar"
      className="lg:col-span-2"
      howToRead="One cell per trading day: blue shades are profitable days, red shades losing days, with the signed amount printed in each cell. Click a day for its trades."
      height={selected ? 520 : 360}
      empty={days.length === 0}
      table={{ columns: ["Trading date", "Net P&L", "Trades"], rows: days.map((d) => [d.date, Math.round(d.pnl * 100) / 100, d.trades]) }}
      toolbar={
        month ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon-sm" aria-label="Previous month" disabled={idx <= 0} onClick={() => setMonthIdx(idx - 1)}>
                <ChevronLeft />
              </Button>
              <span className="min-w-36 text-center text-sm font-medium">
                {MONTHS[Number(month.slice(5)) - 1]} {month.slice(0, 4)}
              </span>
              <Button variant="outline" size="icon-sm" aria-label="Next month" disabled={idx >= months.length - 1} onClick={() => setMonthIdx(idx + 1)}>
                <ChevronRight />
              </Button>
            </div>
            <span className="text-xs text-muted-foreground">
              Month total <span className="tabular font-semibold text-foreground">{formatCurrency(monthTotal)}</span>
            </span>
            <DivergingScale min={-maxAbs} max={maxAbs} format={money0} />
          </div>
        ) : null
      }
    >
      <div className="flex h-full flex-col gap-2 overflow-auto">
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-muted-foreground">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d}>{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((c, i) => {
            if (!c.date) return <div key={`b${i}`} />;
            const d = byDate.get(c.date);
            const col = d ? divergingColor(d.pnl, maxAbs) : null;
            const isSel = selected === c.date;
            return (
              <button
                key={c.date}
                type="button"
                disabled={!d}
                onClick={() => setSelected(isSel ? null : c.date)}
                aria-pressed={isSel}
                aria-label={d ? `${c.date}: ${formatCurrency(d.pnl)} from ${d.trades} trades` : `${c.date}: no trades`}
                title={d ? `${c.date} · ${formatCurrency(d.pnl)} · ${d.trades} trade${d.trades === 1 ? "" : "s"}` : undefined}
                className="flex h-14 flex-col items-start justify-between rounded-md border border-transparent p-1 text-left transition-[filter] enabled:hover:brightness-125 disabled:opacity-60 aria-pressed:border-foreground"
                style={{ background: col?.background ?? "transparent", color: col?.strong ? "#ffffff" : "var(--viz-ink)" }}
              >
                <span className="text-[10px] opacity-80">{Number(c.date.slice(8))}</span>
                {d && <span className="tabular w-full text-center text-[11px] font-semibold">{formatCurrency(d.pnl, { decimals: 0 })}</span>}
              </button>
            );
          })}
        </div>
        {selected && (
          <div className="rounded-lg border border-border p-2 text-xs">
            <div className="mb-1 font-medium">{selected}</div>
            <ul className="flex flex-col gap-0.5">
              {dayTrades.map((r) => (
                <li key={r.trade.id}>
                  <Link href={`/trades/${r.trade.id}`} className="flex items-center justify-between gap-2 rounded px-1 py-0.5 hover:bg-muted">
                    <span>
                      #{r.trade.tradeNumber} {r.trade.symbol} {r.trade.direction === "long" ? "Long" : "Short"} &middot; {r.trade.setup}
                    </span>
                    <span className="tabular">
                      {formatCurrency(r.m.netPnl)} &middot; {formatR(r.m.rMultiple)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </ChartCard>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. R distribution                                                          */
/* -------------------------------------------------------------------------- */
const R_BINS = Array.from({ length: 17 }, (_, i) => -3 + i * 0.5);
const rBinLabel = (c: number) => (c <= -3 ? "≤−3" : c >= 5 ? "≥+5" : c === 0 ? "0" : `${c < 0 ? MINUS : "+"}${Math.abs(c)}`);

export function RDistributionChart({ rows }: { rows: Rows }) {
  const rs = React.useMemo(() => rows.map(rOf), [rows]);
  const counts = React.useMemo(() => {
    const m = new Map<number, number>(R_BINS.map((b) => [b, 0]));
    for (const r of rs) {
      const c = Math.min(5, Math.max(-3, Math.round(r * 2) / 2));
      m.set(c, (m.get(c) ?? 0) + 1);
    }
    return m;
  }, [rs]);
  const avg = mean(rs);
  const med = median(rs);
  const nearest = (v: number) => rBinLabel(Math.min(5, Math.max(-3, Math.round(v * 2) / 2)));
  const data: BarDatum[] = R_BINS.map((b) => ({
    key: String(b),
    label: rBinLabel(b),
    value: counts.get(b) ?? 0,
    tip: [{ label: "Share", value: formatPercent((counts.get(b) ?? 0) / Math.max(1, rs.length)) }],
  }));
  return (
    <ChartCard
      title="R-multiple distribution"
      howToRead="How many trades ended in each 0.5R bucket (the tails collect everything beyond -3R and +5R). Reference lines mark the mean and median."
      empty={rs.length === 0}
      table={{ columns: ["R bucket", "Trades"], rows: data.map((d) => [d.label, d.value]) }}
    >
      <BarsChart
        data={data}
        signed={false}
        valueFormat={(v) => String(v)}
        valueLabel="Trades"
        tipTitle={(d) => `${d.label}R`}
        refLinesX={
          avg !== null && med !== null
            ? [
                { label: nearest(avg), text: `Mean ${formatR(avg)}` },
                { label: nearest(med), text: `Median ${formatR(med)}` },
              ]
            : []
        }
      />
    </ChartCard>
  );
}

/* -------------------------------------------------------------------------- */
/* 8. Exit efficiency histogram                                               */
/* -------------------------------------------------------------------------- */
export function ExitEfficiencyChart({ rows }: { rows: Rows }) {
  // Winners only: a loser's gain/MFE ratio is not a measure of exit quality (see avgExitEfficiency).
  const vals = React.useMemo(
    () =>
      rows
        .filter((r) => r.m.outcome === "win")
        .map((r) => r.m.exitEfficiency)
        .filter((v): v is number => v !== null),
    [rows],
  );
  const labels = Array.from({ length: 10 }, (_, i) => `${i * 10}–${i * 10 + 10}%`);
  const counts = new Array<number>(10).fill(0);
  for (const v of vals) counts[Math.min(9, Math.max(0, Math.floor(v * 10)))] += 1;
  const data: BarDatum[] = labels.map((l, i) => ({ key: l, label: l, value: counts[i] }));
  return (
    <ChartCard
      title="Exit efficiency (winners)"
      howToRead="Share of the favorable move (MFE) each winning trade kept at exit. 100% means you exited at the best price; a pile-up on the left means you give back most of the move."
      empty={vals.length === 0}
      emptyMessage="Log MFE prices on your winning trades to see exit efficiency."
      table={{ columns: ["Efficiency bucket", "Trades"], rows: data.map((d) => [d.label, d.value]) }}
    >
      <BarsChart data={data} signed={false} valueFormat={(v) => String(v)} valueLabel="Trades" tipTitle={(d) => d.label} />
    </ChartCard>
  );
}

/* -------------------------------------------------------------------------- */
/* Scatter helpers                                                            */
/* -------------------------------------------------------------------------- */
function pointTitle(r: AnalyzedTrade): string {
  return `#${r.trade.tradeNumber} ${r.trade.symbol} ${r.trade.direction === "long" ? "Long" : "Short"} · ${r.trade.entryTime.replace("T", " ")}`;
}

const OUTCOME_COLOR = { win: POS, loss: NEG, breakeven: NEUTRAL } as const;

function byOutcome(rows: Rows, xy: (r: AnalyzedTrade) => { x: number; y: number; tip: { label: string; value: string }[] } | null): ScatterSeries[] {
  const groups: Record<"win" | "loss" | "breakeven", ScatterSeries> = {
    win: { name: "Win", color: OUTCOME_COLOR.win, points: [] },
    loss: { name: "Loss", color: OUTCOME_COLOR.loss, points: [] },
    breakeven: { name: "Breakeven", color: OUTCOME_COLOR.breakeven, points: [] },
  };
  for (const r of rows) {
    const p = xy(r);
    if (!p) continue;
    groups[r.m.outcome ?? "breakeven"].points.push({ ...p, title: pointTitle(r) });
  }
  return [groups.win, groups.loss, groups.breakeven].filter((s) => s.points.length > 0);
}

const outcomeLegend = [
  { label: "Win", color: POS, kind: "dot" as const },
  { label: "Loss", color: NEG, kind: "dot" as const },
  { label: "Breakeven", color: NEUTRAL, kind: "dot" as const },
];

function tableOf(rows: Rows, cols: [string, (r: AnalyzedTrade) => number | null][]) {
  return {
    columns: ["Trade", ...cols.map((c) => c[0])],
    rows: rows.map((r) => [`#${r.trade.tradeNumber}`, ...cols.map(([, f]) => { const v = f(r); return v === null ? null : Math.round(v * 100) / 100; })]),
  };
}

/* 5. MAE vs final R */
export function MaeVsRChart({ rows }: { rows: Rows }) {
  const usable = rows.filter((r) => r.m.maeR !== null);
  const series = byOutcome(usable, (r) => ({ x: r.m.maeR as number, y: rOf(r), tip: [{ label: "MAE", value: formatR(r.m.maeR, { sign: false }) }, { label: "Final R", value: formatR(rOf(r)) }] }));
  return (
    <ChartCard title="MAE vs final R" howToRead="Winners that survived deep heat sit right of center. Dots past the 1R line went beyond the planned stop (stop moved or ignored)." empty={usable.length === 0} emptyMessage="Log MAE prices to see this chart." toolbar={<ChartLegend items={outcomeLegend} />} table={tableOf(usable, [["MAE R", (r) => r.m.maeR], ["Final R", rOf]])}>
      <ScatterPlot series={series} xLabel="MAE (R)" yLabel="Final R" xFormat={rAxis} yFormat={rAxis} refLines={[{ axis: "x", value: 1, label: "Planned stop" }, { axis: "y", value: 0 }]} />
    </ChartCard>
  );
}

/* 6. MFE vs final R */
export function MfeVsRChart({ rows }: { rows: Rows }) {
  const usable = rows.filter((r) => r.m.mfeR !== null);
  const series = byOutcome(usable, (r) => ({ x: r.m.mfeR as number, y: rOf(r), tip: [{ label: "MFE", value: formatR(r.m.mfeR, { sign: false }) }, { label: "Final R", value: formatR(rOf(r)) }] }));
  const max = Math.ceil(Math.max(1, ...usable.map((r) => r.m.mfeR ?? 0)));
  return (
    <ChartCard title="MFE vs final R" howToRead="Distance below the diagonal is money left on the table: on the line you exited at the best price of the trade." empty={usable.length === 0} emptyMessage="Log MFE prices to see this chart." toolbar={<ChartLegend items={outcomeLegend} />} table={tableOf(usable, [["MFE R", (r) => r.m.mfeR], ["Final R", rOf]])}>
      <ScatterPlot series={series} xLabel="MFE (R)" yLabel="Final R" xFormat={rAxis} yFormat={rAxis} diagonal={{ from: -1, to: max, label: "Perfect capture" }} refLines={[{ axis: "y", value: 0 }]} />
    </ChartCard>
  );
}

/* 7. MAE vs MFE by outcome */
export function MaeVsMfeChart({ rows }: { rows: Rows }) {
  const usable = rows.filter((r) => r.m.maeR !== null && r.m.mfeR !== null);
  const series = byOutcome(usable, (r) => ({ x: r.m.maeR as number, y: r.m.mfeR as number, tip: [{ label: "MAE", value: formatR(r.m.maeR, { sign: false }) }, { label: "MFE", value: formatR(r.m.mfeR, { sign: false }) }, { label: "Final R", value: formatR(rOf(r)) }] }));
  return (
    <ChartCard title="MAE vs MFE" howToRead="Each trade's worst and best excursion. Winners should cluster at low MAE and high MFE; losers that first moved far in your favor point to exit problems." empty={usable.length === 0} emptyMessage="Log both MAE and MFE prices to see this chart." toolbar={<ChartLegend items={outcomeLegend} />} table={tableOf(usable, [["MAE R", (r) => r.m.maeR], ["MFE R", (r) => r.m.mfeR], ["Final R", rOf]])}>
      <ScatterPlot series={series} xLabel="MAE (R)" yLabel="MFE (R)" xFormat={rAxis} yFormat={rAxis} refLines={[{ axis: "x", value: 1, label: "Planned stop" }]} />
    </ChartCard>
  );
}

/* 16. Duration vs R */
export function DurationVsRChart({ rows }: { rows: Rows }) {
  const usable = rows.filter((r) => r.m.durationMinutes !== null);
  const series: ScatterSeries[] = [
    {
      name: "Trades",
      color: SERIES[0],
      points: usable.map((r) => ({ x: r.m.durationMinutes as number, y: rOf(r), title: pointTitle(r), tip: [{ label: "Duration", value: `${r.m.durationMinutes} min` }, { label: "R", value: formatR(rOf(r)) }] })),
    },
  ];
  return (
    <ChartCard title="Duration vs R" howToRead="Do trades that last longer pay more (or less)? Each dot is one trade." empty={usable.length === 0} emptyMessage="Add exit times to see durations." table={tableOf(usable, [["Minutes", (r) => r.m.durationMinutes], ["R", rOf]])}>
      <ScatterPlot series={series} xLabel="Duration (minutes)" yLabel="R" xFormat={(v) => `${Math.round(v)}m`} yFormat={rAxis} refLines={[{ axis: "y", value: 0 }]} />
    </ChartCard>
  );
}

/* 18. Risk size vs R */
export function RiskSizeVsRChart({ rows }: { rows: Rows }) {
  const series: ScatterSeries[] = [
    { name: "Trades", color: SERIES[0], points: rows.map((r) => ({ x: r.m.riskTicks, y: rOf(r), title: pointTitle(r), tip: [{ label: "Risk", value: `${formatNumber(r.m.riskTicks, 1)} ticks` }, { label: "R", value: formatR(rOf(r)) }] })) },
  ];
  return (
    <ChartCard title="Risk size vs R" howToRead="Stop distance in ticks against the R achieved: shows whether tight or wide stops work better." empty={rows.length === 0} table={tableOf(rows, [["Risk ticks", (r) => r.m.riskTicks], ["R", rOf]])}>
      <ScatterPlot series={series} xLabel="Risk (ticks)" yLabel="R" xFormat={(v) => String(Math.round(v))} yFormat={rAxis} refLines={[{ axis: "y", value: 0 }]} />
    </ChartCard>
  );
}

/* 19. Planned R:R vs realized R */
export function PlannedVsRealizedChart({ rows }: { rows: Rows }) {
  const usable = rows.filter((r) => r.m.plannedRR !== null);
  const series: ScatterSeries[] = [
    { name: "Trades", color: SERIES[0], points: usable.map((r) => ({ x: r.m.plannedRR as number, y: rOf(r), title: pointTitle(r), tip: [{ label: "Planned R:R", value: formatNumber(r.m.plannedRR, 2) }, { label: "Realized", value: formatR(rOf(r)) }] })) },
  ];
  const max = Math.ceil(Math.max(1, ...usable.map((r) => r.m.plannedRR ?? 0)));
  return (
    <ChartCard title="Planned R:R vs realized R" howToRead="Dots on the diagonal hit exactly the planned reward; trades at -1R were stopped out whatever the plan was." empty={usable.length === 0} emptyMessage="Set targets on your trades to see planned R:R." table={tableOf(usable, [["Planned R:R", (r) => r.m.plannedRR], ["Realized R", rOf]])}>
      <ScatterPlot series={series} xLabel="Planned R:R" yLabel="Realized R" xFormat={(v) => formatNumber(v, 1)} yFormat={rAxis} diagonal={{ from: 0, to: max, label: "Realized = planned" }} refLines={[{ axis: "y", value: 0 }]} />
    </ChartCard>
  );
}
