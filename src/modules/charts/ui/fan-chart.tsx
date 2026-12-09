"use client";

import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import type { MonteCarloResult } from "@/modules/analytics/domain/monte-carlo";
import { formatCompactCurrency, formatCurrency } from "@/shared/lib/format";
import { ChartCard } from "./chart-card";
import { AXIS, AXIS_TICK, ChartLegend, GRID, INK2, SERIES, SURFACE, crosshairTip } from "./chart-kit";

export function FanChartCard({
  result,
  startingBalance,
  title = "Monte Carlo fan chart",
  height = 300,
  className,
}: {
  result: MonteCarloResult | null;
  startingBalance: number;
  title?: string;
  height?: number;
  className?: string;
}) {
  const data = result
    ? result.bands.p50.map((_, i) => ({
        step: i,
        outer: [result.bands.p5[i], result.bands.p95[i]] as [number, number],
        inner: [result.bands.p25[i], result.bands.p75[i]] as [number, number],
        p5: result.bands.p5[i],
        p25: result.bands.p25[i],
        p50: result.bands.p50[i],
        p75: result.bands.p75[i],
        p95: result.bands.p95[i],
      }))
    : [];
  const step = Math.max(1, Math.ceil(data.length / 60));
  const table = {
    columns: ["Trade", "p5", "p25", "p50", "p75", "p95"],
    rows: data.filter((d) => d.step % step === 0 || d.step === data.length - 1).map((d) => [d.step, d.p5, d.p25, d.p50, d.p75, d.p95].map((v, i) => (i === 0 ? v : Math.round(v)))),
  };

  return (
    <ChartCard
      title={title}
      className={className}
      howToRead="Each band shows where equity landed across resampled runs: the median line, the middle 50% and the 5th-95th percentile range."
      table={table}
      height={height}
      empty={!result}
      emptyMessage="Needs at least one closed trade to resample."
      toolbar={
        <ChartLegend
          items={[
            { label: "Median", color: SERIES[0], kind: "line" },
            { label: "25th-75th percentile", color: SERIES[0], kind: "rect" },
            { label: "5th-95th percentile", color: SERIES[0], kind: "rect" },
          ]}
        />
      }
    >
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 4 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="" vertical={false} />
          <XAxis dataKey="step" type="number" domain={["dataMin", "dataMax"]} tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: AXIS }} minTickGap={32} />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={58} tickFormatter={(v) => formatCompactCurrency(v as number)} domain={["auto", "auto"]} />
          <ReferenceLine y={startingBalance} stroke={AXIS} label={{ value: "Start", position: "insideTopRight", fill: INK2, fontSize: 11 }} />
          {crosshairTip((p) => {
            const d = p.payload?.[0]?.payload;
            if (!d) return null;
            const c = (k: string) => formatCurrency(d[k] as number, { sign: false, decimals: 0 });
            return {
              title: `After ${d.step as number} trades`,
              rows: [
                { color: SERIES[0], label: "95th pct", value: c("p95"), kind: "rect" },
                { color: SERIES[0], label: "75th pct", value: c("p75"), kind: "rect" },
                { color: SERIES[0], label: "Median", value: c("p50") },
                { color: SERIES[0], label: "25th pct", value: c("p25"), kind: "rect" },
                { color: SERIES[0], label: "5th pct", value: c("p5"), kind: "rect" },
              ],
            };
          })}
          <Area dataKey="outer" stroke="none" fill={SERIES[0]} fillOpacity={0.1} isAnimationActive={false} activeDot={false} />
          <Area dataKey="inner" stroke="none" fill={SERIES[0]} fillOpacity={0.22} isAnimationActive={false} activeDot={false} />
          <Line dataKey="p50" stroke={SERIES[0]} strokeWidth={2} strokeLinecap="round" dot={false} activeDot={{ r: 4, stroke: SURFACE, strokeWidth: 2, fill: SERIES[0] }} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
