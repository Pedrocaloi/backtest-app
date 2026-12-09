import { mean } from "@/shared/lib/stats";
import type { AnalyzedTrade } from "./analyzed";

export interface OptimizerGrid {
  stops: number[];
  targets: number[];
}

export interface OptimizerCell {
  stop: number;
  target: number;
  expectancyR: number | null;
  winRate: number | null;
  n: number;
}

export interface OptimizerResult {
  grid: OptimizerGrid;
  cells: OptimizerCell[];
  /** Trades that carry both MAE and MFE. */
  n: number;
  best: OptimizerCell | null;
  /** Closest grid cell to the current setup: stop = 1R, target = average planned R:R. */
  current: OptimizerCell | null;
  lowSample: boolean;
}

export const OPTIMIZER_MIN_TRADES = 30;

const range = (from: number, to: number, step: number): number[] => {
  const out: number[] = [];
  const count = Math.round((to - from) / step);
  for (let i = 0; i <= count; i++) out.push(Math.round((from + i * step) * 1e6) / 1e6);
  return out;
};

/** Stops 0.5R..1.5R in 0.1R steps; targets 0.5R..5R in 0.5R steps. */
export const DEFAULT_GRID: OptimizerGrid = { stops: range(0.5, 1.5, 0.1), targets: range(0.5, 5, 0.5) };

/**
 * Re-simulate every trade under a different stop (S) and target (T), both in units of ORIGINAL risk.
 * Conservative: when both were reachable the stop is assumed to hit first. Intrabar order is unknown.
 */
export function simulateTrade(maeR: number, mfeR: number, grossR: number, costR: number, S: number, T: number): number {
  let r: number;
  if (maeR >= S) r = -S;
  else if (mfeR >= T) r = T;
  else r = Math.min(T, Math.max(-S, grossR));
  return r - costR;
}

export function optimizeStopTarget(rows: readonly AnalyzedTrade[], grid: OptimizerGrid = DEFAULT_GRID): OptimizerResult {
  const usable = rows.filter((r) => r.m.maeR !== null && r.m.mfeR !== null && r.m.grossR !== null && r.m.riskDollars > 0);
  const cells: OptimizerCell[] = [];
  for (const S of grid.stops) {
    for (const T of grid.targets) {
      const rs = usable.map((r) =>
        simulateTrade(
          r.m.maeR as number,
          r.m.mfeR as number,
          r.m.grossR as number,
          (r.m.commission + r.m.slippageCost) / r.m.riskDollars,
          S,
          T,
        ),
      );
      cells.push({
        stop: S,
        target: T,
        expectancyR: mean(rs),
        winRate: rs.length > 0 ? rs.filter((x) => x > 0).length / rs.length : null,
        n: rs.length,
      });
    }
  }
  let best: OptimizerCell | null = null;
  for (const c of cells) {
    if (c.expectancyR !== null && (best === null || (c.expectancyR as number) > (best.expectancyR as number))) best = c;
  }
  const rrs = rows.map((r) => r.m.plannedRR).filter((x): x is number => x !== null);
  const avgRR = mean(rrs);
  let current: OptimizerCell | null = null;
  if (cells.length > 0 && avgRR !== null) {
    const nearestStop = grid.stops.reduce((a, b) => (Math.abs(b - 1) < Math.abs(a - 1) ? b : a));
    const nearestTarget = grid.targets.reduce((a, b) => (Math.abs(b - avgRR) < Math.abs(a - avgRR) ? b : a));
    current = cells.find((c) => c.stop === nearestStop && c.target === nearestTarget) ?? null;
  }
  return { grid, cells, n: usable.length, best, current, lowSample: usable.length < OPTIMIZER_MIN_TRADES };
}
