import { mean, ratio, std, sum } from "@/shared/lib/stats";
import { dirSign } from "@/modules/trades/domain/trade-math";
import { rOf, type AnalyzedTrade } from "./analyzed";
import { dailySeries, equityCurve, maxDrawdownDurationTrades } from "./equity";

export interface MetricsContext {
  startingBalance: number;
}

export interface SqnBand {
  label: string;
  note?: string;
}

/** Van Tharp SQN bands. */
export function sqnBand(sqn: number | null): SqnBand | null {
  if (sqn === null || !Number.isFinite(sqn)) return null;
  if (sqn < 1.6) return { label: "Poor" };
  if (sqn < 2) return { label: "Below average" };
  if (sqn < 2.5) return { label: "Average" };
  if (sqn < 3) return { label: "Good" };
  if (sqn < 5) return { label: "Excellent" };
  if (sqn < 7) return { label: "Superb" };
  return { label: "Holy grail", note: "Check for errors" };
}

export interface Metrics {
  // Performance
  n: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRate: number | null;
  winRateInclBE: number | null;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  payoffRatio: number | null;
  largestWin: number | null;
  largestLoss: number | null;
  expectancy: number | null;
  expectancyR: number | null;
  totalR: number;
  avgWinR: number | null;
  avgLossR: number | null;
  returnPct: number | null;
  // Risk
  maxDrawdown: number;
  maxDrawdownPct: number;
  maxDrawdownR: number;
  maxDrawdownDurationTrades: number;
  currentDrawdown: number;
  recoveryFactor: number | null;
  stopViolationPct: number | null;
  kellyPct: number | null;
  halfKellyPct: number | null;
  /** Initial risk / equity before the trade, averaged over trades (fraction, 0.01 = 1%). */
  avgRiskPct: number | null;
  maxRiskPct: number | null;
  /** Net P&L / equity before the trade, averaged over trades. */
  avgProfitPct: number | null;
  // Consistency
  stdR: number | null;
  sqn: number | null;
  sqnBand: SqnBand | null;
  sharpePerTrade: number | null;
  sortinoPerTrade: number | null;
  tradingDays: number;
  greenDaysPct: number | null;
  avgDailyPnl: number | null;
  bestDay: number | null;
  worstDay: number | null;
  dailySharpeAnnualized: number | null;
  maxConsecWins: number;
  maxConsecLosses: number;
  /** Positive = current winning streak, negative = losing streak, 0 = last trade breakeven. */
  currentStreak: number;
  // Execution
  planAdherencePct: number | null;
  followedPlan: { n: number; expectancyR: number | null; netPnl: number };
  brokePlan: { n: number; expectancyR: number | null; netPnl: number };
  avgExitEfficiency: number | null;
  avgMaeRWinners: number | null;
  avgMfeRLosers: number | null;
  targetHitRate: number | null;
  avgPlannedRR: number | null;
  avgDurationWin: number | null;
  avgDurationLoss: number | null;
  totalCommissions: number;
  totalSlippage: number;
  costPerTrade: number | null;
  costsToGrossProfitPct: number | null;
  avgChecklistScore: number | null;
  /** Losses whose price later reached the original target / losses with a recorded post-exit answer. */
  stoppedThenTarget: RatioStat;
  /** Wins that exited short of the target and price then reached it / such wins with a recorded post-exit answer. */
  earlyExitThenTarget: RatioStat;
  /** Losses whose MFE reached at least +1R / losses with an MFE recorded. */
  losersPlusOneR: RatioStat;
}

/** A share with its numerator and denominator so the sample size stays visible. */
export interface RatioStat {
  hit: number;
  of: number;
  pct: number | null;
}

const ratioStat = (hit: number, of: number): RatioStat => ({ hit, of, pct: of > 0 ? hit / of : null });

/** postExit answered (anything but unset / "not-checked"). */
const hasPostExit = (r: AnalyzedTrade): boolean => r.trade.postExit !== undefined && r.trade.postExit !== "not-checked";

function groupExpectancy(rows: AnalyzedTrade[]): { n: number; expectancyR: number | null; netPnl: number } {
  return {
    n: rows.length,
    expectancyR: mean(rows.map(rOf)),
    netPnl: sum(rows.map((r) => r.m.netPnl)),
  };
}

function nums(xs: (number | null)[]): number[] {
  return xs.filter((x): x is number => x !== null && Number.isFinite(x));
}

export function computeMetrics(rows: readonly AnalyzedTrade[], ctx: MetricsContext): Metrics {
  const n = rows.length;
  const pnl = rows.map((r) => r.m.netPnl);
  const rs = rows.map(rOf);
  const winsRows = rows.filter((r) => r.m.outcome === "win");
  const lossRows = rows.filter((r) => r.m.outcome === "loss");
  const beRows = rows.filter((r) => r.m.outcome === "breakeven");
  const wins = winsRows.length;
  const losses = lossRows.length;

  const netPnl = sum(pnl);
  const grossProfit = sum(pnl.filter((x) => x > 0));
  const grossLoss = sum(pnl.filter((x) => x < 0)); // negative number
  const profitFactor = grossLoss < 0 ? grossProfit / Math.abs(grossLoss) : grossProfit > 0 ? Infinity : null;

  const avgWin = mean(winsRows.map((r) => r.m.netPnl));
  const avgLoss = mean(lossRows.map((r) => r.m.netPnl));
  const payoffRatio = avgWin !== null && avgLoss !== null && avgLoss !== 0 ? avgWin / Math.abs(avgLoss) : null;
  const winRate = ratio(wins, wins + losses);

  // Equity-based risk metrics
  const curve = equityCurve(rows, ctx.startingBalance);
  const last = curve[curve.length - 1];
  let maxDd = 0;
  let maxDdPct = 0;
  let maxDdR = 0;
  for (const p of curve) {
    maxDd = Math.max(maxDd, p.drawdown);
    maxDdPct = Math.max(maxDdPct, p.drawdownPct);
    maxDdR = Math.max(maxDdR, p.drawdownR);
  }

  // Consistency
  const stdR = std(rs);
  const meanR = mean(rs);
  const sqn = n >= 2 && stdR !== null && stdR > 0 && meanR !== null ? Math.sqrt(Math.min(n, 100)) * (meanR / stdR) : null;
  const stdNet = std(pnl);
  const meanNet = mean(pnl);
  const sharpePerTrade = stdNet !== null && stdNet > 0 && meanNet !== null ? meanNet / stdNet : null;
  const downside = n > 0 ? Math.sqrt(sum(pnl.map((x) => Math.min(0, x) ** 2)) / n) : 0;
  const sortinoPerTrade = downside > 0 && meanNet !== null ? meanNet / downside : null;

  const days = dailySeries(rows);
  const dayPnl = days.map((d) => d.pnl);
  const dayStd = std(dayPnl);
  const dayMean = mean(dayPnl);

  // Streaks (breakeven breaks a streak)
  let maxW = 0;
  let maxL = 0;
  let curW = 0;
  let curL = 0;
  for (const r of rows) {
    if (r.m.outcome === "win") {
      curW += 1;
      curL = 0;
    } else if (r.m.outcome === "loss") {
      curL += 1;
      curW = 0;
    } else {
      curW = 0;
      curL = 0;
    }
    maxW = Math.max(maxW, curW);
    maxL = Math.max(maxL, curL);
  }
  const currentStreak = curW > 0 ? curW : curL > 0 ? -curL : 0;

  // Execution
  const followed = rows.filter((r) => r.trade.followedPlan);
  const broke = rows.filter((r) => !r.trade.followedPlan);
  const withTp = rows.filter((r) => r.trade.takeProfit !== undefined && r.m.targetReached !== null);
  const totalCommissions = sum(rows.map((r) => r.m.commission));
  const totalSlippage = sum(rows.map((r) => r.m.slippageCost));
  const grossSum = sum(rows.map((r) => r.m.grossPnl));
  const grossProfitBeforeCosts = sum(rows.map((r) => r.m.grossPnl).filter((x) => x > 0));
  void grossSum;

  const riskPcts = nums(rows.map((r) => r.riskPct));
  const lossesWithPostExit = lossRows.filter(hasPostExit);
  const earlyExitWins = winsRows.filter(
    (r) =>
      r.trade.takeProfit !== undefined &&
      r.m.avgExitPrice !== null &&
      dirSign(r.trade.direction) * (r.m.avgExitPrice - r.trade.takeProfit) < -1e-9 &&
      hasPostExit(r),
  );
  const lossesWithMfe = lossRows.filter((r) => r.m.mfeR !== null);

  const kelly = winRate !== null && payoffRatio !== null && payoffRatio > 0 ? winRate - (1 - winRate) / payoffRatio : null;

  return {
    n,
    wins,
    losses,
    breakevens: beRows.length,
    winRate,
    winRateInclBE: ratio(wins, n),
    netPnl,
    grossProfit,
    grossLoss,
    profitFactor,
    avgWin,
    avgLoss,
    payoffRatio,
    largestWin: n > 0 ? Math.max(...pnl) : null,
    largestLoss: n > 0 ? Math.min(...pnl) : null,
    expectancy: n > 0 ? netPnl / n : null,
    expectancyR: meanR,
    totalR: sum(rs),
    avgWinR: mean(winsRows.map(rOf)),
    avgLossR: mean(lossRows.map(rOf)),
    returnPct: ctx.startingBalance > 0 ? netPnl / ctx.startingBalance : null,

    maxDrawdown: maxDd,
    maxDrawdownPct: maxDdPct,
    maxDrawdownR: maxDdR,
    maxDrawdownDurationTrades: maxDrawdownDurationTrades(curve.map((p) => p.equity)),
    currentDrawdown: last.drawdown,
    recoveryFactor: maxDd > 0 ? netPnl / maxDd : null,
    stopViolationPct: n > 0 ? rs.filter((r) => r < -1.1).length / n : null,
    kellyPct: kelly,
    halfKellyPct: kelly === null ? null : kelly / 2,
    avgRiskPct: mean(riskPcts),
    maxRiskPct: riskPcts.length > 0 ? Math.max(...riskPcts) : null,
    avgProfitPct: mean(nums(rows.map((r) => r.profitPct))),

    stdR,
    sqn,
    sqnBand: sqnBand(sqn),
    sharpePerTrade,
    sortinoPerTrade,
    tradingDays: days.length,
    greenDaysPct: days.length > 0 ? days.filter((d) => d.pnl > 0).length / days.length : null,
    avgDailyPnl: dayMean,
    bestDay: days.length > 0 ? Math.max(...dayPnl) : null,
    worstDay: days.length > 0 ? Math.min(...dayPnl) : null,
    dailySharpeAnnualized: dayStd !== null && dayStd > 0 && dayMean !== null ? (dayMean / dayStd) * Math.sqrt(252) : null,
    maxConsecWins: maxW,
    maxConsecLosses: maxL,
    currentStreak,

    planAdherencePct: n > 0 ? followed.length / n : null,
    followedPlan: groupExpectancy(followed),
    brokePlan: groupExpectancy(broke),
    // Winners only: a loser's gain/MFE ratio explodes toward -∞ when MFE is tiny, which makes the average meaningless.
    avgExitEfficiency: mean(nums(winsRows.map((r) => r.m.exitEfficiency))),
    avgMaeRWinners: mean(nums(winsRows.map((r) => r.m.maeR))),
    avgMfeRLosers: mean(nums(lossRows.map((r) => r.m.mfeR))),
    targetHitRate: withTp.length > 0 ? withTp.filter((r) => r.m.targetReached).length / withTp.length : null,
    avgPlannedRR: mean(nums(rows.map((r) => r.m.plannedRR))),
    avgDurationWin: mean(nums(winsRows.map((r) => r.m.durationMinutes))),
    avgDurationLoss: mean(nums(lossRows.map((r) => r.m.durationMinutes))),
    totalCommissions,
    totalSlippage,
    costPerTrade: n > 0 ? (totalCommissions + totalSlippage) / n : null,
    costsToGrossProfitPct:
      grossProfitBeforeCosts > 0 ? (totalCommissions + totalSlippage) / grossProfitBeforeCosts : null,
    avgChecklistScore: mean(nums(rows.map((r) => r.m.checklistScore))),
    stoppedThenTarget: ratioStat(lossesWithPostExit.filter((r) => r.trade.postExit === "reached-target").length, lossesWithPostExit.length),
    earlyExitThenTarget: ratioStat(earlyExitWins.filter((r) => r.trade.postExit === "reached-target").length, earlyExitWins.length),
    losersPlusOneR: ratioStat(lossesWithMfe.filter((r) => (r.m.mfeR ?? 0) >= 1 - 1e-9).length, lossesWithMfe.length),
  };
}

export interface SideSplit {
  long: Metrics;
  short: Metrics;
}

export function computeSideSplit(rows: readonly AnalyzedTrade[], ctx: MetricsContext): SideSplit {
  return {
    long: computeMetrics(rows.filter((r) => r.trade.direction === "long"), ctx),
    short: computeMetrics(rows.filter((r) => r.trade.direction === "short"), ctx),
  };
}
