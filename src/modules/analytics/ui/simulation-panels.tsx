"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, CircleDashed, Star, XCircle } from "lucide-react";
import { Checkbox, Label, Select } from "@/components/ui/controls";
import { NumberInput } from "@/components/ui/number-input";
import { Badge } from "@/components/ui/controls";
import { PROP_TEMPLATES, type PropRules } from "@/modules/sessions/domain/types";
import { FanChartCard } from "@/modules/charts/ui/fan-chart";
import { ChartCard } from "@/modules/charts/ui/chart-card";
import { ChartLegend, DivergingScale, LinesChart, SERIES, divergingColor } from "@/modules/charts/ui/chart-kit";
import { StatTile } from "@/shared/ui/primitives";
import { formatCompactCurrency, formatCurrency, formatPercent, formatR, MINUS } from "@/shared/lib/format";
import type { AnalyzedTrade } from "../domain/analyzed";
import { rOf } from "../domain/analyzed";
import { runMonteCarlo, type MonteCarloMode } from "../domain/monte-carlo";
import { OPTIMIZER_MIN_TRADES, optimizeStopTarget } from "../domain/optimizer";
import { simulatePropEvaluation, simulatePropMonteCarlo } from "../domain/prop-sim";

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="min-w-0">
      <Label>{label}</Label>
      {children}
      {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Monte Carlo                                                                */
/* -------------------------------------------------------------------------- */
export function MonteCarloPanel({ rows, startingBalance }: { rows: readonly AnalyzedTrade[]; startingBalance: number }) {
  const [mode, setMode] = React.useState<MonteCarloMode>("dollar");
  const [runs, setRuns] = React.useState<number | undefined>(1000);
  const [tradesPerRun, setTradesPerRun] = React.useState<number | undefined>(undefined);
  const [riskPct, setRiskPct] = React.useState<number | undefined>(1);
  const [ddPct, setDdPct] = React.useState<number | undefined>(10);
  const [ruinPct, setRuinPct] = React.useState<number | undefined>(30);
  const [seed, setSeed] = React.useState<number | undefined>(42);

  const result = React.useMemo(() => {
    if (rows.length === 0) return null;
    return runMonteCarlo({
      values: mode === "dollar" ? rows.map((r) => r.m.netPnl) : rows.map(rOf),
      mode,
      runs: Math.min(5000, Math.max(100, runs ?? 1000)),
      tradesPerRun: Math.min(2000, Math.max(1, tradesPerRun ?? rows.length)),
      startingBalance,
      riskPct: riskPct ?? 1,
      ddThresholdPct: ddPct ?? 10,
      ruinThresholdPct: ruinPct ?? 30,
      seed: seed ?? 42,
    });
  }, [rows, mode, runs, tradesPerRun, riskPct, ddPct, ruinPct, seed, startingBalance]);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Resamples your closed trades with replacement to show the range of outcomes the same edge could have produced. It assumes trades are independent and the future resembles the sample.
      </p>
      {rows.length < 30 && (
        <p className="flex items-center gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
          <AlertTriangle className="size-4 shrink-0 text-warn" aria-hidden="true" />
          Only {rows.length} closed trades: treat these percentiles as rough. 30+ is the usual minimum, 100+ is better.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Field label="Resample">
          <Select value={mode} onChange={(e) => setMode(e.target.value as MonteCarloMode)}>
            <option value="dollar">Net P&L in dollars</option>
            <option value="r-fixed-fraction">R multiples, fixed fraction</option>
          </Select>
        </Field>
        <Field label="Runs">
          <NumberInput value={runs} onValue={setRuns} />
        </Field>
        <Field label="Trades per run" hint={`Default ${rows.length}`}>
          <NumberInput value={tradesPerRun} onValue={setTradesPerRun} placeholder={String(rows.length)} />
        </Field>
        <Field label="Risk per trade %" hint={mode === "r-fixed-fraction" ? "Of current equity" : "Only for R mode"}>
          <NumberInput value={riskPct} onValue={setRiskPct} disabled={mode === "dollar"} />
        </Field>
        <Field label="Drawdown threshold %">
          <NumberInput value={ddPct} onValue={setDdPct} />
        </Field>
        <Field label="Ruin threshold %" hint="Loss from start">
          <NumberInput value={ruinPct} onValue={setRuinPct} />
        </Field>
        <Field label="Seed" hint="Same seed, same result">
          <NumberInput value={seed} onValue={setSeed} />
        </Field>
      </div>
      {result && (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-5">
          <StatTile label="Median final equity" value={formatCurrency(result.finalEquity.p50, { sign: false, decimals: 0 })} note={`5th ${formatCompactCurrency(result.finalEquity.p5)} · 95th ${formatCompactCurrency(result.finalEquity.p95)}`} />
          <StatTile label="Max drawdown (median)" value={formatCurrency(result.maxDrawdown.p50, { sign: false, decimals: 0 })} note={`${formatPercent(result.maxDrawdownPct.p50)} of peak`} />
          <StatTile label="Max drawdown (95th pct)" value={formatCurrency(result.maxDrawdown.p95, { sign: false, decimals: 0 })} note={`Worst ${formatCompactCurrency(result.maxDrawdown.worst)}`} />
          <StatTile label="Probability of a loss" hint="Share of runs that ended below the starting balance." value={formatPercent(result.probLoss)} />
          <StatTile label={`Drawdown over ${ddPct ?? 10}%`} hint="Share of runs whose max drawdown reached the threshold." value={formatPercent(result.probDdOverThreshold)} />
          <StatTile label="Risk of ruin" hint={`Share of runs where equity ever fell ${ruinPct ?? 30}% or more below the start.`} value={formatPercent(result.riskOfRuin)} />
        </div>
      )}
      <FanChartCard result={result} startingBalance={startingBalance} className="lg:col-span-2" />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Stop / target optimizer                                                    */
/* -------------------------------------------------------------------------- */
export function OptimizerPanel({ rows }: { rows: readonly AnalyzedTrade[] }) {
  const result = React.useMemo(() => optimizeStopTarget(rows), [rows]);
  const maxAbs = Math.max(0.2, ...result.cells.map((c) => Math.abs(c.expectancyR ?? 0)));
  const cell = (s: number, t: number) => result.cells.find((c) => c.stop === s && c.target === t);
  const same = (a: { stop: number; target: number } | null, s: number, t: number) => a !== null && a.stop === s && a.target === t;

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm" role="note">
        <p className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />
          <span>
            <strong>Read with care.</strong> This is an approximation: the order of price moves inside a trade is unknown, so when both the stop and the target were reachable the stop is assumed to hit first. Optimizing on the same sample you measure on overfits, so treat the best cell as a hypothesis to test on new data, not a setting to adopt.
          </span>
        </p>
        {result.n < OPTIMIZER_MIN_TRADES && (
          <p className="mt-1.5 pl-6">
            Only {result.n} trades have both MAE and MFE logged; with fewer than {OPTIMIZER_MIN_TRADES} the grid is mostly noise.
          </p>
        )}
      </div>
      {result.n === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Log MAE and MFE prices on your trades to unlock the optimizer.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1"><span className="inline-block size-3 rounded-sm border-2 border-foreground" aria-hidden="true" /> Current setup (stop 1R, target near your average planned R:R)</span>
              <span className="inline-flex items-center gap-1"><Star className="size-3" aria-hidden="true" /> Best cell</span>
            </span>
            <DivergingScale min={-maxAbs} max={maxAbs} format={(v) => formatR(v)} />
          </div>
          <div className="overflow-x-auto">
            <div role="grid" aria-label="Expectancy in R by stop and target" className="grid min-w-[40rem] gap-1" style={{ gridTemplateColumns: `4.5rem repeat(${result.grid.targets.length}, minmax(0, 1fr))` }}>
              <div className="text-[11px] text-muted-foreground">Stop \ Target</div>
              {result.grid.targets.map((t) => (
                <div key={t} className="text-center text-[11px] text-muted-foreground tabular">{t.toFixed(1)}R</div>
              ))}
              {result.grid.stops.map((s) => (
                <React.Fragment key={s}>
                  <div className="flex items-center text-[11px] text-muted-foreground tabular">{s.toFixed(1)}R</div>
                  {result.grid.targets.map((t) => {
                    const c = cell(s, t);
                    const v = c?.expectancyR ?? null;
                    const col = v === null ? { background: "var(--div-mid)", strong: false } : divergingColor(v, maxAbs);
                    const isCur = same(result.current, s, t);
                    const isBest = same(result.best, s, t);
                    return (
                      <div
                        key={t}
                        role="gridcell"
                        tabIndex={0}
                        aria-label={`Stop ${s.toFixed(1)}R, target ${t.toFixed(1)}R: expectancy ${formatR(v)}, win rate ${formatPercent(c?.winRate ?? null, 0)}`}
                        className="group relative flex h-9 items-center justify-center gap-0.5 rounded-md text-[11px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        style={{
                          background: col.background,
                          color: col.strong ? "#ffffff" : "var(--viz-ink)",
                          boxShadow: isCur ? "inset 0 0 0 2px var(--foreground)" : undefined,
                        }}
                      >
                        {isBest && <Star className="size-3 shrink-0" aria-hidden="true" />}
                        {v === null ? "—" : `${v > 0 ? "+" : v < 0 ? MINUS : ""}${Math.abs(v).toFixed(2)}`}
                        <span role="tooltip" className="pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-1 w-max -translate-x-1/2 rounded-md border border-border bg-popover px-2 py-1.5 text-left text-xs font-normal text-popover-foreground opacity-0 shadow-lg group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100">
                          <span className="block text-muted-foreground">Stop {s.toFixed(1)}R, target {t.toFixed(1)}R</span>
                          <span className="block font-semibold">{formatR(v)} per trade</span>
                          <span className="block text-muted-foreground">Win rate {formatPercent(c?.winRate ?? null, 0)} · {c?.n ?? 0} trades</span>
                          {isCur && <span className="block">Current setup</span>}
                          {isBest && <span className="block">Best cell</span>}
                        </span>
                      </div>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <StatTile label="Trades used" value={String(result.n)} />
            <StatTile
              label="Current setup"
              value={result.current ? formatR(result.current.expectancyR) : "—"}
              note={result.current ? `Stop ${result.current.stop.toFixed(1)}R · target ${result.current.target.toFixed(1)}R` : "Needs planned targets"}
            />
            <StatTile
              label="Best cell"
              value={result.best ? formatR(result.best.expectancyR) : "—"}
              note={result.best ? `Stop ${result.best.stop.toFixed(1)}R · target ${result.best.target.toFixed(1)}R · win ${formatPercent(result.best.winRate, 0)}` : undefined}
            />
          </div>
        </>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Prop evaluation simulator                                                  */
/* -------------------------------------------------------------------------- */
export function PropSimPanel({ rows, initialRules }: { rows: readonly AnalyzedTrade[]; initialRules?: PropRules }) {
  const [rules, setRules] = React.useState<PropRules>(initialRules ?? PROP_TEMPLATES[0].rules);
  const [seed, setSeed] = React.useState<number | undefined>(7);
  const patch = (p: Partial<PropRules>) => setRules((r) => ({ ...r, ...p }));
  const valid = rules.accountSize > 0 && rules.profitTarget > 0 && rules.maxTrailingDrawdown > 0;

  const evaluation = React.useMemo(() => (valid && rows.length > 0 ? simulatePropEvaluation(rows, rules) : null), [rows, rules, valid]);
  const mc = React.useMemo(
    () => (valid && rows.length > 0 ? simulatePropMonteCarlo(rows, rules, { seed: seed ?? 7, runs: 1000, maxDays: 60 }) : null),
    [rows, rules, valid, seed],
  );
  const path = React.useMemo(() => evaluation?.path.map((p) => ({ ...p })) ?? [], [evaluation]);

  const StatusIcon = evaluation?.status === "passed" ? CheckCircle2 : evaluation?.status === "failed" ? XCircle : CircleDashed;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Replays your trades, in order, against a generic evaluation: a profit target, a trailing drawdown, and optional daily loss, consistency and minimum-day rules. Templates are generic and not tied to any firm: always check your own rules.
      </p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Field label="Template">
          <Select
            value=""
            onChange={(e) => {
              const t = PROP_TEMPLATES[Number(e.target.value)];
              if (t) setRules({ ...t.rules });
            }}
          >
            <option value="" disabled>
              Choose a template...
            </option>
            {PROP_TEMPLATES.map((t, i) => (
              <option key={t.label} value={i}>
                {t.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Account size $">
          <NumberInput value={rules.accountSize} onValue={(v) => patch({ accountSize: v ?? 0 })} />
        </Field>
        <Field label="Profit target $">
          <NumberInput value={rules.profitTarget} onValue={(v) => patch({ profitTarget: v ?? 0 })} />
        </Field>
        <Field label="Max trailing drawdown $">
          <NumberInput value={rules.maxTrailingDrawdown} onValue={(v) => patch({ maxTrailingDrawdown: v ?? 0 })} />
        </Field>
        <Field label="Trailing mode">
          <Select value={rules.trailingMode} onChange={(e) => patch({ trailingMode: e.target.value as PropRules["trailingMode"] })}>
            <option value="end-of-day">End of day</option>
            <option value="per-trade">After every trade</option>
          </Select>
        </Field>
        <Field label="Daily loss limit $" hint="Blank = none">
          <NumberInput value={rules.dailyLossLimit} onValue={(v) => patch({ dailyLossLimit: v })} />
        </Field>
        <Field label="Best day max % of profit" hint="Blank = none">
          <NumberInput value={rules.consistencyMaxDayPct} onValue={(v) => patch({ consistencyMaxDayPct: v })} />
        </Field>
        <Field label="Minimum trading days" hint="Blank = none">
          <NumberInput value={rules.minTradingDays} onValue={(v) => patch({ minTradingDays: v })} />
        </Field>
        <Field label="Simulation seed">
          <NumberInput value={seed} onValue={setSeed} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-1.5 text-sm">
          <Checkbox checked={rules.lockAtStartingBalance} onChange={(e) => patch({ lockAtStartingBalance: e.target.checked })} />
          Lock threshold at starting balance
        </label>
      </div>
      {!valid && <p className="text-sm text-destructive">Account size, profit target and trailing drawdown must be greater than zero.</p>}
      {evaluation && (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-5">
            <StatTile
              label="Result on your trades"
              value={
                <span className="inline-flex items-center gap-1.5">
                  <StatusIcon className={evaluation.status === "passed" ? "size-5 text-pos" : evaluation.status === "failed" ? "size-5 text-neg" : "size-5 text-muted-foreground"} aria-hidden="true" />
                  {evaluation.status === "passed" ? "Passed" : evaluation.status === "failed" ? "Failed" : "In progress"}
                </span>
              }
              note={
                evaluation.status === "in-progress"
                  ? `${evaluation.reason} · ${formatCurrency(evaluation.target - evaluation.finalBalance, { sign: false, decimals: 0 })} to go`
                  : `${evaluation.reason} · day ${evaluation.eventDay}, trade ${evaluation.eventTradeIndex} (${evaluation.eventDate})`
              }
            />
            <StatTile label="Final balance" value={formatCurrency(evaluation.finalBalance, { sign: false, decimals: 0 })} note={`${evaluation.daysTraded} trading days`} />
            {mc && (
              <>
                <StatTile label="Pass probability" hint={`Resamples whole trading days with replacement: ${mc.runs} runs of up to ${mc.maxDays} days.`} value={formatPercent(mc.passPct, 0)} note={`Median ${mc.medianDaysToPass === null ? "—" : mc.medianDaysToPass + " days"} to pass`} />
                <StatTile label="Fail probability" value={formatPercent(mc.failPct, 0)} />
                <StatTile label="Unresolved" hint="Runs that neither passed nor failed within the day cap." value={formatPercent(mc.unresolvedPct, 0)} />
              </>
            )}
          </div>
          <ChartCard
            title="Balance and trailing threshold"
            howToRead="Account balance after each trade against the drawdown threshold that trails it. The evaluation fails if balance touches the threshold, and passes at the target."
            height={280}
            toolbar={<ChartLegend items={[{ label: "Balance", color: SERIES[0] }, { label: "Drawdown threshold", color: SERIES[1] }]} />}
            table={{ columns: ["Trade #", "Date", "Balance", "Threshold"], rows: path.map((p) => [p.index, p.date || "Start", Math.round(p.balance), Math.round(p.threshold)]) }}
          >
            <LinesChart
              data={path}
              xKey="index"
              numericX
              series={[
                { key: "balance", label: "Balance", color: SERIES[0] },
                { key: "threshold", label: "Drawdown threshold", color: SERIES[1] },
              ]}
              yFormat={formatCompactCurrency}
              xTipTitle={(p) => (p.index === 0 ? "Start" : `Trade ${p.index as number} · ${p.date as string}`)}
              refLines={[{ y: evaluation.target, label: "Target" }]}
              yDomain={["auto", "auto"]}
              yWidth={62}
              step
            />
          </ChartCard>
        </>
      )}
      {rows.length === 0 && <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No closed trades in the current filter.</p>}
      <Badge className="self-start">Generic template, not affiliated with any firm</Badge>
    </div>
  );
}
