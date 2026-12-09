"use client";

import * as React from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Badge, Select } from "@/components/ui/controls";
import { cn } from "@/lib/utils";
import { Signed } from "@/shared/ui/primitives";
import { formatCurrency, formatNumber, formatPercent, formatR, formatRatio } from "@/shared/lib/format";
import type { AnalyzedTrade } from "../domain/analyzed";
import { breakdown, DIMENSIONS, DIMENSION_BY_ID, LOW_SAMPLE, mistakesCost, type BreakdownRow, type Dimension } from "../domain/breakdowns";
import { computeSideSplit, type Metrics } from "../domain/metrics";

type SortKey = "label" | "count" | "winRate" | "netPnl" | "expectancy" | "expectancyR" | "totalR" | "maxR" | "minR" | "profitFactor" | "avgMaeR" | "avgMfeR";

const COLUMNS: { key: SortKey; label: string; align?: "right" }[] = [
  { key: "label", label: "Bucket" },
  { key: "count", label: "Trades", align: "right" },
  { key: "winRate", label: "Win rate", align: "right" },
  { key: "netPnl", label: "Net P&L", align: "right" },
  { key: "expectancy", label: "Exp. $", align: "right" },
  { key: "expectancyR", label: "Exp. R", align: "right" },
  { key: "totalR", label: "Total R", align: "right" },
  { key: "maxR", label: "RR max", align: "right" },
  { key: "minR", label: "RR min", align: "right" },
  { key: "profitFactor", label: "PF", align: "right" },
  { key: "avgMaeR", label: "Avg MAE R", align: "right" },
  { key: "avgMfeR", label: "Avg MFE R", align: "right" },
];

function sortValue(r: BreakdownRow, k: SortKey): number | string {
  const v = r[k];
  if (v === null || v === undefined) return -Infinity;
  return v as number | string;
}

export function BreakdownExplorer({ rows }: { rows: readonly AnalyzedTrade[] }) {
  const [dim, setDim] = React.useState<Dimension>("setup");
  const [sort, setSort] = React.useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const def = DIMENSION_BY_ID.get(dim)!;
  const data = React.useMemo(() => breakdown(rows, dim), [rows, dim]);
  const sorted = React.useMemo(() => {
    if (!sort) return data;
    return [...data].sort((a, b) => {
      const x = sortValue(a, sort.key);
      const y = sortValue(b, sort.key);
      const c = typeof x === "string" && typeof y === "string" ? x.localeCompare(y) : (x as number) - (y as number);
      return c * sort.dir || 0;
    });
  }, [data, sort]);
  const maxAbs = Math.max(1, ...data.map((d) => Math.abs(d.netPnl)));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Group by</span>
          <Select className="w-56" value={dim} onChange={(e) => { setDim(e.target.value as Dimension); setSort(null); }}>
            {DIMENSIONS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
                {d.multi ? " *" : ""}
              </option>
            ))}
          </Select>
        </label>
        {def.multi && (
          <p className="text-xs text-muted-foreground">Multi-valued field: a trade counts in every value it has, so rows overlap and counts add up to more than the number of trades.</p>
        )}
      </div>
      {data.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No trades in the current filter.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[64rem] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                {COLUMNS.map((c) => (
                  <th key={c.key} scope="col" aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className={cn("px-2 py-1.5 font-medium", c.align === "right" ? "text-right" : "text-left")}>
                    <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort((s) => (s?.key === c.key ? (s.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 }))}>
                      {c.label}
                      {sort?.key === c.key && (sort.dir === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.key} className="border-t border-border hover:bg-muted/30">
                  <td className="px-2 py-1.5">
                    <span className="flex items-center gap-2">
                      {r.label}
                      {r.lowSample && <Badge tone="warn" title={`Fewer than ${LOW_SAMPLE} trades`}>Low sample</Badge>}
                    </span>
                  </td>
                  <td className="px-2 py-1.5 text-right tabular">{r.count}</td>
                  <td className="px-2 py-1.5 text-right tabular">{formatPercent(r.winRate)}</td>
                  <td className="px-2 py-1.5">
                    <div className="flex items-center justify-end gap-2">
                      <span aria-hidden="true" className="relative hidden h-1.5 w-20 rounded-full bg-muted sm:block">
                        <span
                          className={cn("absolute top-0 h-full rounded-full", r.netPnl >= 0 ? "left-1/2 bg-pos-fill" : "right-1/2 bg-neg-fill")}
                          style={{ width: `${(Math.abs(r.netPnl) / maxAbs) * 50}%` }}
                        />
                      </span>
                      <Signed value={r.netPnl} format={(v) => formatCurrency(v)} />
                    </div>
                  </td>
                  <td className="px-2 py-1.5 text-right"><Signed value={r.expectancy} format={(v) => formatCurrency(v)} /></td>
                  <td className="px-2 py-1.5 text-right"><Signed value={r.expectancyR} format={(v) => formatR(v)} /></td>
                  <td className="px-2 py-1.5 text-right"><Signed value={r.totalR} format={(v) => formatR(v)} /></td>
                  <td className="px-2 py-1.5 text-right"><Signed value={r.maxR} format={(v) => formatR(v)} /></td>
                  <td className="px-2 py-1.5 text-right"><Signed value={r.minR} format={(v) => formatR(v)} /></td>
                  <td className="px-2 py-1.5 text-right tabular">{formatRatio(r.profitFactor)}</td>
                  <td className="px-2 py-1.5 text-right tabular">{formatR(r.avgMaeR, { sign: false })}</td>
                  <td className="px-2 py-1.5 text-right tabular">{formatR(r.avgMfeR, { sign: false })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function MistakesTable({ rows }: { rows: readonly AnalyzedTrade[] }) {
  const data = React.useMemo(() => mistakesCost(rows), [rows]);
  if (data.length === 0) {
    return <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No mistakes tagged in the current filter. Tag mistakes on trades to see what they cost.</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-2 py-1.5 text-left font-medium">Mistake</th>
              <th className="px-2 py-1.5 text-right font-medium">Trades</th>
              <th className="px-2 py-1.5 text-right font-medium">Net P&L</th>
              <th className="px-2 py-1.5 text-right font-medium">Total R</th>
              <th className="px-2 py-1.5 text-right font-medium">Net P&L if skipped</th>
            </tr>
          </thead>
          <tbody>
            {data.map((m) => (
              <tr key={m.key} className="border-t border-border hover:bg-muted/30">
                <td className="px-2 py-1.5">{m.label}</td>
                <td className="px-2 py-1.5 text-right tabular">{m.count}</td>
                <td className="px-2 py-1.5 text-right"><Signed value={m.netPnl} format={(v) => formatCurrency(v)} /></td>
                <td className="px-2 py-1.5 text-right"><Signed value={m.totalR} format={(v) => formatR(v)} /></td>
                <td className="px-2 py-1.5 text-right"><Signed value={m.netPnlIfSkipped} format={(v) => formatCurrency(v)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">A trade with several mistakes appears in each row, so rows overlap. &quot;If skipped&quot; is the sample&apos;s total net P&amp;L without the trades carrying that mistake.</p>
    </div>
  );
}

const SIDE_ROWS: { label: string; get: (m: Metrics) => React.ReactNode }[] = [
  { label: "Trades", get: (m) => m.n },
  { label: "Win rate", get: (m) => formatPercent(m.winRate) },
  { label: "Net P&L", get: (m) => <Signed value={m.netPnl} format={(v) => formatCurrency(v)} /> },
  { label: "Profit factor", get: (m) => formatRatio(m.profitFactor) },
  { label: "Expectancy", get: (m) => <Signed value={m.expectancy} format={(v) => formatCurrency(v)} /> },
  { label: "Expectancy R", get: (m) => <Signed value={m.expectancyR} format={(v) => formatR(v)} /> },
  { label: "Total R", get: (m) => <Signed value={m.totalR} format={(v) => formatR(v)} /> },
  { label: "Average win", get: (m) => formatCurrency(m.avgWin, { sign: false }) },
  { label: "Average loss", get: (m) => formatCurrency(m.avgLoss) },
  { label: "Payoff ratio", get: (m) => formatNumber(m.payoffRatio, 2) },
  { label: "Max drawdown", get: (m) => formatCurrency(m.maxDrawdown, { sign: false }) },
];

export function LongShortTable({ rows, startingBalance }: { rows: readonly AnalyzedTrade[]; startingBalance: number }) {
  const split = React.useMemo(() => computeSideSplit(rows, { startingBalance }), [rows, startingBalance]);
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="px-2 py-1.5 text-left font-medium">Metric</th>
            <th className="px-2 py-1.5 text-right font-medium">Long</th>
            <th className="px-2 py-1.5 text-right font-medium">Short</th>
          </tr>
        </thead>
        <tbody>
          {SIDE_ROWS.map((r) => (
            <tr key={r.label} className="border-t border-border">
              <td className="px-2 py-1.5 text-muted-foreground">{r.label}</td>
              <td className="px-2 py-1.5 text-right tabular">{r.get(split.long)}</td>
              <td className="px-2 py-1.5 text-right tabular">{r.get(split.short)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
