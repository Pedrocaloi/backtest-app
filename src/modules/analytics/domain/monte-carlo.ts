import { mulberry32 } from "@/shared/lib/prng";
import { percentileSorted } from "@/shared/lib/stats";

export type MonteCarloMode = "dollar" | "r-fixed-fraction";

export interface MonteCarloInput {
  /** Sample to resample from: net P&L in $ (dollar mode) or R multiples (r-fixed-fraction). */
  values: readonly number[];
  mode: MonteCarloMode;
  runs?: number;
  tradesPerRun?: number;
  startingBalance: number;
  /** Risk per trade in percent of current equity (r-fixed-fraction). */
  riskPct?: number;
  /** Drawdown threshold, percent of the running peak. */
  ddThresholdPct?: number;
  /** Ruin: equity ever <= start * (1 - ruinThresholdPct / 100). */
  ruinThresholdPct?: number;
  seed: number;
}

export interface Bands {
  p5: number[];
  p25: number[];
  p50: number[];
  p75: number[];
  p95: number[];
}

export interface MonteCarloResult {
  runs: number;
  tradesPerRun: number;
  bands: Bands;
  finalEquity: { p5: number; p25: number; p50: number; p75: number; p95: number };
  maxDrawdown: { p50: number; p95: number; worst: number };
  maxDrawdownPct: { p50: number; p95: number; worst: number };
  probLoss: number;
  probDdOverThreshold: number;
  riskOfRuin: number;
}

export function runMonteCarlo(input: MonteCarloInput): MonteCarloResult | null {
  const { values, mode, startingBalance, seed } = input;
  if (values.length === 0) return null;
  const runs = Math.max(1, Math.floor(input.runs ?? 1000));
  const steps = Math.max(1, Math.floor(input.tradesPerRun ?? values.length));
  const riskPct = input.riskPct ?? 1;
  const ddThreshold = (input.ddThresholdPct ?? 20) / 100;
  const ruinLevel = startingBalance * (1 - (input.ruinThresholdPct ?? 50) / 100);
  const rng = mulberry32(seed);

  // matrix[step][run]
  const matrix: Float64Array[] = Array.from({ length: steps + 1 }, () => new Float64Array(runs));
  const maxDd = new Float64Array(runs);
  const maxDdPct = new Float64Array(runs);
  let overThreshold = 0;
  let ruined = 0;
  let losses = 0;

  for (let r = 0; r < runs; r++) {
    let equity = startingBalance;
    let peak = equity;
    let dd = 0;
    let ddPct = 0;
    let ruinedThis = false;
    matrix[0][r] = equity;
    for (let s = 1; s <= steps; s++) {
      const v = values[Math.floor(rng() * values.length)];
      equity += mode === "dollar" ? v : v * equity * (riskPct / 100);
      if (equity > peak) peak = equity;
      dd = Math.max(dd, peak - equity);
      if (peak > 0) ddPct = Math.max(ddPct, (peak - equity) / peak);
      if (equity <= ruinLevel) ruinedThis = true;
      matrix[s][r] = equity;
    }
    maxDd[r] = dd;
    maxDdPct[r] = ddPct;
    if (ddPct >= ddThreshold) overThreshold += 1;
    if (ruinedThis) ruined += 1;
    if (equity < startingBalance) losses += 1;
  }

  const bands: Bands = { p5: [], p25: [], p50: [], p75: [], p95: [] };
  for (let s = 0; s <= steps; s++) {
    const sorted = Array.from(matrix[s]).sort((a, b) => a - b);
    bands.p5.push(percentileSorted(sorted, 5));
    bands.p25.push(percentileSorted(sorted, 25));
    bands.p50.push(percentileSorted(sorted, 50));
    bands.p75.push(percentileSorted(sorted, 75));
    bands.p95.push(percentileSorted(sorted, 95));
  }
  const finalSorted = Array.from(matrix[steps]).sort((a, b) => a - b);
  const ddSorted = Array.from(maxDd).sort((a, b) => a - b);
  const ddPctSorted = Array.from(maxDdPct).sort((a, b) => a - b);

  return {
    runs,
    tradesPerRun: steps,
    bands,
    finalEquity: {
      p5: percentileSorted(finalSorted, 5),
      p25: percentileSorted(finalSorted, 25),
      p50: percentileSorted(finalSorted, 50),
      p75: percentileSorted(finalSorted, 75),
      p95: percentileSorted(finalSorted, 95),
    },
    maxDrawdown: {
      p50: percentileSorted(ddSorted, 50),
      p95: percentileSorted(ddSorted, 95),
      worst: ddSorted[ddSorted.length - 1],
    },
    maxDrawdownPct: {
      p50: percentileSorted(ddPctSorted, 50),
      p95: percentileSorted(ddPctSorted, 95),
      worst: ddPctSorted[ddPctSorted.length - 1],
    },
    probLoss: losses / runs,
    probDdOverThreshold: overThreshold / runs,
    riskOfRuin: ruined / runs,
  };
}
