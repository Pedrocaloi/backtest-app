import { mean, std, sum } from "@/shared/lib/stats";
import { sessionKind, type BacktestSession } from "@/modules/sessions/domain/types";
import { measuredSlippageTicks } from "@/modules/trades/domain/slippage";
import { compareTrades, rOf, type AnalyzedTrade } from "./analyzed";
import { computeMetrics } from "./metrics";
import { rHistogram } from "./r-histogram";

/** Forward trades needed before a verdict is given. */
export const MIN_FORWARD_TRADES = 30;

/** "  Order  Block+Fibo " -> "order block+fibo". Strategies are matched on this key. */
export function normalizeStrategyName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export interface StrategyOption {
  key: string;
  label: string;
  backtestTrades: number;
  forwardTrades: number;
}

/** Strategies with at least one closed trade in a backtest session and one in a forward session. */
export function comparableStrategies(rows: readonly AnalyzedTrade[], sessions: readonly BacktestSession[]): StrategyOption[] {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const map = new Map<string, StrategyOption>();
  for (const r of rows) {
    const s = byId.get(r.trade.sessionId);
    if (!s) continue;
    const key = normalizeStrategyName(s.strategyName);
    if (!key) continue;
    let o = map.get(key);
    if (!o) {
      o = { key, label: s.strategyName.trim().replace(/\s+/g, " "), backtestTrades: 0, forwardTrades: 0 };
      map.set(key, o);
    }
    if (sessionKind(s) === "forward") o.forwardTrades += 1;
    else o.backtestTrades += 1;
  }
  return [...map.values()]
    .filter((o) => o.backtestTrades > 0 && o.forwardTrades > 0)
    .sort((a, b) => b.forwardTrades - a.forwardTrades || a.label.localeCompare(b.label));
}

export interface SlippageStat {
  /** Ticks per side; null when there are no trades. */
  value: number | null;
  /** Backtests always use the assumed session value. Forward uses measured fills when any exist. */
  source: "assumed" | "measured";
  /** Trades whose slippage could be measured (forward only). */
  measuredTrades: number;
}

export interface SideStats {
  n: number;
  winRate: number | null;
  avgWinR: number | null;
  avgLossR: number | null;
  expectancyR: number | null;
  /** Sum of winning R / sum of losing R (R basis). Infinity with no losers, null with no trades. */
  profitFactor: number | null;
  sqn: number | null;
  maxDrawdownR: number;
  tradesPerDay: number | null;
  tradingDays: number;
  mistakeShare: number | null;
  slippage: SlippageStat;
}

function assumedSlippagePerSide(r: AnalyzedTrade, session: BacktestSession | undefined): number {
  if (r.trade.slippageTicks !== undefined) return r.trade.slippageTicks / 2;
  return session?.slippageTicksPerSide ?? 0;
}

export function sideStats(rows: readonly AnalyzedTrade[], sessions: readonly BacktestSession[], side: "backtest" | "forward"): SideStats {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const m = computeMetrics(rows, { startingBalance: 1 });
  const rs = rows.map(rOf);
  const gp = sum(rs.filter((x) => x > 0));
  const gl = sum(rs.filter((x) => x < 0));
  const n = rows.length;

  const assumed = mean(rows.map((r) => assumedSlippagePerSide(r, byId.get(r.trade.sessionId))));
  let slippage: SlippageStat = { value: assumed, source: "assumed", measuredTrades: 0 };
  if (side === "forward") {
    const measured = rows.map((r) => measuredSlippageTicks(r.trade)).filter((x): x is number => x !== null);
    if (measured.length > 0) slippage = { value: mean(measured), source: "measured", measuredTrades: measured.length };
  }

  return {
    n,
    winRate: m.winRate,
    avgWinR: m.avgWinR,
    avgLossR: m.avgLossR,
    expectancyR: m.expectancyR,
    profitFactor: n === 0 ? null : gl < 0 ? gp / Math.abs(gl) : gp > 0 ? Infinity : null,
    sqn: m.sqn,
    maxDrawdownR: m.maxDrawdownR,
    tradesPerDay: m.tradingDays > 0 ? n / m.tradingDays : null,
    tradingDays: m.tradingDays,
    mistakeShare: n > 0 ? rows.filter((r) => r.trade.mistakes.length > 0).length / n : null,
    slippage,
  };
}

export type VerdictKind = "too-few" | "in-line" | "degraded" | "diverging" | "no-edge";

export interface Verdict {
  kind: VerdictKind;
  label: string;
  /** forward / backtest expectancy, when the backtest expectancy is positive. */
  ratio: number | null;
}

export const VERDICT_LABELS: Record<VerdictKind, string> = {
  "too-few": `Too few forward trades to judge (n < ${MIN_FORWARD_TRADES})`,
  "in-line": "In line with the backtest",
  degraded: "Degraded",
  diverging: "Diverging",
  "no-edge": "No backtested edge to compare against",
};

export function verdictOf(input: { forwardN: number; backtestExpectancyR: number | null; forwardExpectancyR: number | null }): Verdict {
  const { forwardN, backtestExpectancyR: bt, forwardExpectancyR: fw } = input;
  const make = (kind: VerdictKind, ratio: number | null): Verdict => ({ kind, label: VERDICT_LABELS[kind], ratio });
  const ratio = bt !== null && bt > 0 && fw !== null ? fw / bt : null;
  if (forwardN < MIN_FORWARD_TRADES) return make("too-few", ratio);
  if (bt === null || bt <= 0) return make("no-edge", null);
  if (fw === null || fw <= 0) return make("diverging", ratio);
  const q = fw / bt;
  if (q >= 0.8) return make("in-line", q);
  if (q >= 0.5) return make("degraded", q);
  return make("diverging", q);
}

export interface ConfidenceInterval {
  n: number;
  mean: number;
  sd: number;
  lower: number;
  upper: number;
  /** Does the backtest expectancy fall inside [lower, upper]? */
  containsBacktest: boolean | null;
}

// Two-sided 95% (97.5th percentile) Student's t critical values for df 1..30.
const T_975 = [
  12.7062, 4.3027, 3.1824, 2.7764, 2.5706, 2.4469, 2.3646, 2.306, 2.2622, 2.2281, 2.201, 2.1788, 2.1604, 2.1448, 2.1315, 2.1199, 2.1098, 2.1009, 2.0930, 2.0860,
  2.0796, 2.0739, 2.0687, 2.0639, 2.0595, 2.0555, 2.0518, 2.0484, 2.0452, 2.0423,
];

/** Two-sided 95% Student's t critical value for `df` degrees of freedom (table to 30, Cornish-Fisher expansion above). */
export function tCritical95(df: number): number {
  if (df < 1) return NaN;
  const d = Math.floor(df);
  if (d <= T_975.length) return T_975[d - 1];
  const z = 1.959964;
  const z3 = z ** 3;
  const z5 = z ** 5;
  const z7 = z ** 7;
  return z + (z3 + z) / (4 * d) + (5 * z5 + 16 * z3 + 3 * z) / (96 * d * d) + (3 * z7 + 19 * z5 + 17 * z3 - 15 * z) / (384 * d ** 3);
}

/** 95% interval for the forward mean R: mean +/- t(n-1) x sd / sqrt(n), Student's t. Null below two trades. */
export function forwardConfidenceInterval(forwardRs: readonly number[], backtestExpectancyR: number | null): ConfidenceInterval | null {
  const n = forwardRs.length;
  const mu = mean(forwardRs);
  const sd = std(forwardRs);
  if (n < 2 || mu === null || sd === null) return null;
  const half = (tCritical95(n - 1) * sd) / Math.sqrt(n);
  const lower = mu - half;
  const upper = mu + half;
  return {
    n,
    mean: mu,
    sd,
    lower,
    upper,
    containsBacktest: backtestExpectancyR === null ? null : backtestExpectancyR >= lower && backtestExpectancyR <= upper,
  };
}

export interface SetupComparison {
  setup: string;
  backtestTrades: number;
  backtestExpectancyR: number;
  forwardTrades: number;
  forwardExpectancyR: number;
  delta: number;
}

const setupKey = normalizeStrategyName;

/** Setups present on both sides, biggest absolute expectancy change first. */
export function compareSetups(backtest: readonly AnalyzedTrade[], forward: readonly AnalyzedTrade[]): SetupComparison[] {
  const group = (rows: readonly AnalyzedTrade[]) => {
    const g = new Map<string, { label: string; rs: number[] }>();
    for (const r of rows) {
      const label = r.trade.setup.trim();
      if (!label) continue;
      const k = setupKey(label);
      const e = g.get(k) ?? { label, rs: [] };
      e.rs.push(rOf(r));
      g.set(k, e);
    }
    return g;
  };
  const b = group(backtest);
  const f = group(forward);
  const out: SetupComparison[] = [];
  for (const [k, bv] of b) {
    const fv = f.get(k);
    if (!fv) continue;
    const be = mean(bv.rs) ?? 0;
    const fe = mean(fv.rs) ?? 0;
    out.push({ setup: bv.label, backtestTrades: bv.rs.length, backtestExpectancyR: be, forwardTrades: fv.rs.length, forwardExpectancyR: fe, delta: fe - be });
  }
  return out.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || x.setup.localeCompare(y.setup));
}

export interface CumulativeRPoint {
  /** Trade number (0 = start). */
  x: number;
  backtest?: number;
  forward?: number;
}

/** Cumulative R of each side by trade number, merged on one x axis. */
export function cumulativeRSeries(backtestRs: readonly number[], forwardRs: readonly number[]): CumulativeRPoint[] {
  const cum = (rs: readonly number[]) => {
    let c = 0;
    return [0, ...rs.map((r) => (c += r))];
  };
  const b = cum(backtestRs);
  const f = cum(forwardRs);
  const len = Math.max(b.length, f.length);
  return Array.from({ length: len }, (_, i) => ({ x: i, ...(i < b.length ? { backtest: b[i] } : {}), ...(i < f.length ? { forward: f[i] } : {}) }));
}

/** Share of each side's trades per R bucket (same buckets as the R distribution chart), in R_BINS order. */
export function rDistributionShares(backtestRs: readonly number[], forwardRs: readonly number[]): { backtest: number[]; forward: number[] } {
  const share = (rs: readonly number[]) => rHistogram(rs).map((c) => (rs.length > 0 ? c / rs.length : 0));
  return { backtest: share(backtestRs), forward: share(forwardRs) };
}

export interface Comparison {
  strategyKey: string;
  strategyLabel: string;
  backtest: SideStats;
  forward: SideStats;
  verdict: Verdict;
  interval: ConfidenceInterval | null;
  setups: SetupComparison[];
  backtestRs: number[];
  forwardRs: number[];
  shares: { backtest: number[]; forward: number[] };
  cumulative: CumulativeRPoint[];
}

/** Everything the Compare page shows for one strategy. Rows must be closed trades (analyzeTrades output). */
export function buildComparison(rows: readonly AnalyzedTrade[], sessions: readonly BacktestSession[], strategyKey: string): Comparison | null {
  const options = comparableStrategies(rows, sessions);
  const option = options.find((o) => o.key === strategyKey);
  if (!option) return null;
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const mine = rows.filter((r) => {
    const s = byId.get(r.trade.sessionId);
    return s !== undefined && normalizeStrategyName(s.strategyName) === strategyKey;
  });
  const backtest = mine.filter((r) => sessionKind(byId.get(r.trade.sessionId)) === "backtest").sort(compareTrades);
  const forward = mine.filter((r) => sessionKind(byId.get(r.trade.sessionId)) === "forward").sort(compareTrades);
  const bs = sideStats(backtest, sessions, "backtest");
  const fs = sideStats(forward, sessions, "forward");
  const backtestRs = backtest.map(rOf);
  const forwardRs = forward.map(rOf);
  return {
    strategyKey,
    strategyLabel: option.label,
    backtest: bs,
    forward: fs,
    verdict: verdictOf({ forwardN: fs.n, backtestExpectancyR: bs.expectancyR, forwardExpectancyR: fs.expectancyR }),
    interval: forwardConfidenceInterval(forwardRs, bs.expectancyR),
    setups: compareSetups(backtest, forward),
    backtestRs,
    forwardRs,
    shares: rDistributionShares(backtestRs, forwardRs),
    cumulative: cumulativeRSeries(backtestRs, forwardRs),
  };
}
