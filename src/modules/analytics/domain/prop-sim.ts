import { mulberry32 } from "@/shared/lib/prng";
import { median } from "@/shared/lib/stats";
import type { PropRules } from "@/modules/sessions/domain/types";
import type { AnalyzedTrade } from "./analyzed";

export type PropStatus = "passed" | "failed" | "in-progress";

export interface PropPathPoint {
  /** 0 = start, then one point per trade. */
  index: number;
  date: string;
  balance: number;
  threshold: number;
}

export interface PropEvaluation {
  status: PropStatus;
  reason: string;
  /** 1-based trade index where the event happened (0 when none). */
  eventTradeIndex: number;
  eventDay: number;
  eventDate: string;
  daysTraded: number;
  finalBalance: number;
  target: number;
  path: PropPathPoint[];
}

export interface DayInput {
  date: string;
  pnls: number[];
}

/** Group closed trades into trading days (ascending). */
export function toDays(rows: readonly AnalyzedTrade[]): DayInput[] {
  const map = new Map<string, number[]>();
  for (const r of rows) {
    const list = map.get(r.m.tradingDate) ?? [];
    list.push(r.m.netPnl);
    map.set(r.m.tradingDate, list);
  }
  return [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, pnls]) => ({ date, pnls }));
}

const EPS = 1e-9;

/**
 * Walk trades by trading day, tracking balance, high-water mark and the trailing threshold.
 * Fail when balance <= threshold or the day's P&L <= -dailyLossLimit (checked after every trade).
 * Pass at a day close when balance >= accountSize + profitTarget, min days and consistency are satisfied.
 */
export function evaluateDays(days: readonly DayInput[], rules: PropRules, opts: { recordPath?: boolean } = {}): PropEvaluation {
  const recordPath = opts.recordPath ?? true;
  const target = rules.accountSize + rules.profitTarget;
  let balance = rules.accountSize;
  let hwm = rules.accountSize;
  const thresholdOf = () => {
    const t = hwm - rules.maxTrailingDrawdown;
    return rules.lockAtStartingBalance ? Math.min(t, rules.accountSize) : t;
  };
  const path: PropPathPoint[] = recordPath ? [{ index: 0, date: "", balance, threshold: thresholdOf() }] : [];
  let tradeIdx = 0;
  const dayTotals: number[] = [];

  const result = (status: PropStatus, reason: string, day: number, date: string): PropEvaluation => ({
    status,
    reason,
    eventTradeIndex: status === "in-progress" ? 0 : tradeIdx,
    eventDay: status === "in-progress" ? 0 : day,
    eventDate: status === "in-progress" ? "" : date,
    daysTraded: dayTotals.length,
    finalBalance: balance,
    target,
    path,
  });

  for (let d = 0; d < days.length; d++) {
    const day = days[d];
    let dayPnl = 0;
    for (const pnl of day.pnls) {
      tradeIdx += 1;
      balance += pnl;
      dayPnl += pnl;
      if (rules.trailingMode === "per-trade" && balance > hwm) hwm = balance;
      const threshold = thresholdOf();
      if (recordPath) path.push({ index: tradeIdx, date: day.date, balance, threshold });
      if (balance <= threshold + EPS) {
        dayTotals.push(dayPnl);
        return result("failed", "Trailing drawdown breached", d + 1, day.date);
      }
      if (rules.dailyLossLimit !== undefined && dayPnl <= -rules.dailyLossLimit + EPS) {
        dayTotals.push(dayPnl);
        return result("failed", "Daily loss limit hit", d + 1, day.date);
      }
    }
    dayTotals.push(dayPnl);
    if (rules.trailingMode === "end-of-day" && balance > hwm) hwm = balance;

    if (balance >= target - EPS) {
      const minDaysOk = rules.minTradingDays === undefined || dayTotals.length >= rules.minTradingDays;
      const totalProfit = balance - rules.accountSize;
      const bestDay = Math.max(...dayTotals);
      const consistencyOk =
        rules.consistencyMaxDayPct === undefined || bestDay <= (rules.consistencyMaxDayPct / 100) * totalProfit + EPS;
      if (minDaysOk && consistencyOk) return result("passed", "Profit target reached", d + 1, day.date);
    }
  }
  return result("in-progress", "Target not reached yet", 0, "");
}

export function simulatePropEvaluation(rows: readonly AnalyzedTrade[], rules: PropRules): PropEvaluation {
  return evaluateDays(toDays(rows), rules);
}

export interface PropMonteCarloResult {
  runs: number;
  maxDays: number;
  passPct: number;
  failPct: number;
  unresolvedPct: number;
  medianDaysToPass: number | null;
}

/** Resample whole trading days with replacement; each run is capped at `maxDays` days. */
export function simulatePropMonteCarlo(
  rows: readonly AnalyzedTrade[],
  rules: PropRules,
  opts: { runs?: number; maxDays?: number; seed: number },
): PropMonteCarloResult | null {
  const days = toDays(rows);
  if (days.length === 0) return null;
  const runs = Math.max(1, opts.runs ?? 1000);
  const maxDays = Math.max(1, opts.maxDays ?? 60);
  const rng = mulberry32(opts.seed);
  let pass = 0;
  let fail = 0;
  const passDays: number[] = [];
  for (let r = 0; r < runs; r++) {
    const sample: DayInput[] = [];
    for (let i = 0; i < maxDays; i++) sample.push(days[Math.floor(rng() * days.length)]);
    const res = evaluateDays(sample, rules, { recordPath: false });
    if (res.status === "passed") {
      pass += 1;
      passDays.push(res.eventDay);
    } else if (res.status === "failed") fail += 1;
  }
  return {
    runs,
    maxDays,
    passPct: pass / runs,
    failPct: fail / runs,
    unresolvedPct: (runs - pass - fail) / runs,
    medianDaysToPass: median(passDays),
  };
}
