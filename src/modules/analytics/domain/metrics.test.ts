import { describe, expect, it } from "vitest";
import { analyze, makeSession } from "@/test/fixtures";
import { fromRs, rTrade } from "@/test/r-trades";
import { dailySeries, equityCurve } from "./equity";
import { computeMetrics, computeSideSplit, sqnBand } from "./metrics";

const ctx = { startingBalance: 10000 };

describe("computeMetrics", () => {
  it("returns nulls (not NaN) for an empty sample", () => {
    const m = computeMetrics([], ctx);
    expect(m.n).toBe(0);
    expect(m.winRate).toBeNull();
    expect(m.profitFactor).toBeNull();
    expect(m.expectancy).toBeNull();
    expect(m.sqn).toBeNull();
    expect(m.payoffRatio).toBeNull();
    expect(m.maxDrawdown).toBe(0);
    expect(m.tradingDays).toBe(0);
  });

  it("basic performance numbers", () => {
    const m = computeMetrics(fromRs([1, -1, 2, -1]), ctx);
    expect(m.n).toBe(4);
    expect(m.wins).toBe(2);
    expect(m.losses).toBe(2);
    expect(m.winRate).toBe(0.5);
    expect(m.netPnl).toBe(250);
    expect(m.grossProfit).toBe(750);
    expect(m.grossLoss).toBe(-500);
    expect(m.profitFactor).toBe(1.5);
    expect(m.avgWin).toBe(375);
    expect(m.avgLoss).toBe(-250);
    expect(m.payoffRatio).toBe(1.5);
    expect(m.expectancy).toBe(62.5);
    expect(m.expectancyR).toBe(0.25);
    expect(m.totalR).toBe(1);
    expect(m.avgWinR).toBe(1.5);
    expect(m.avgLossR).toBe(-1);
    expect(m.largestWin).toBe(500);
    expect(m.largestLoss).toBe(-250);
    expect(m.returnPct).toBeCloseTo(0.025, 10);
  });

  it("profit factor: Infinity with profit and no losses, null with nothing", () => {
    expect(computeMetrics(fromRs([1, 2]), ctx).profitFactor).toBe(Infinity);
    expect(computeMetrics(fromRs([0.05]), ctx).profitFactor).toBe(Infinity); // tiny win is still profit
    expect(computeMetrics(fromRs([-1]), ctx).profitFactor).toBe(0);
    expect(computeMetrics(fromRs([0]), ctx).profitFactor).toBeNull();
  });

  it("win rate excludes breakevens; win rate incl. BE includes them", () => {
    const m = computeMetrics(fromRs([1, -1, 0.05, 0]), ctx);
    expect(m.breakevens).toBe(2);
    expect(m.winRate).toBe(0.5);
    expect(m.winRateInclBE).toBe(0.25);
  });

  it("drawdown includes the starting balance as the first peak", () => {
    const m = computeMetrics(fromRs([-1, -1, 1]), ctx);
    expect(m.maxDrawdown).toBe(500);
    expect(m.maxDrawdownPct).toBeCloseTo(0.05, 10);
    expect(m.currentDrawdown).toBe(250);
    expect(m.maxDrawdownR).toBe(2);
    expect(m.maxDrawdownDurationTrades).toBe(3);
    expect(m.recoveryFactor).toBeCloseTo(-250 / 500, 10);
  });

  it("drawdown from a later peak and recovery", () => {
    const m = computeMetrics(fromRs([2, -1, -1, 3]), ctx);
    expect(m.maxDrawdown).toBe(500);
    expect(m.currentDrawdown).toBe(0);
    expect(m.maxDrawdownDurationTrades).toBe(2);
    expect(m.recoveryFactor).toBeCloseTo(750 / 500, 10);
  });

  it("streaks: breakeven breaks a streak", () => {
    const m = computeMetrics(fromRs([1, 1, 0, 1, -1, -1]), ctx);
    expect(m.maxConsecWins).toBe(2);
    expect(m.maxConsecLosses).toBe(2);
    expect(m.currentStreak).toBe(-2);
    expect(computeMetrics(fromRs([-1, 1, 1, 1]), ctx).currentStreak).toBe(3);
    expect(computeMetrics(fromRs([1, 0]), ctx).currentStreak).toBe(0);
  });

  it("SQN uses sqrt(min(n, 100)) * mean R / sample std R", () => {
    const m = computeMetrics(fromRs([1, -1, 2, -1]), ctx);
    expect(m.stdR).toBeCloseTo(1.5, 10);
    expect(m.sqn).toBeCloseTo(2 * (0.25 / 1.5), 10);
    expect(computeMetrics(fromRs([1]), ctx).sqn).toBeNull();
    expect(computeMetrics(fromRs([1, 1, 1]), ctx).sqn).toBeNull(); // zero variance
  });

  it("SQN bands follow Van Tharp", () => {
    expect(sqnBand(1.5)?.label).toBe("Poor");
    expect(sqnBand(1.8)?.label).toBe("Below average");
    expect(sqnBand(2.2)?.label).toBe("Average");
    expect(sqnBand(2.7)?.label).toBe("Good");
    expect(sqnBand(4)?.label).toBe("Excellent");
    expect(sqnBand(6)?.label).toBe("Superb");
    expect(sqnBand(8)?.label).toBe("Holy grail");
    expect(sqnBand(8)?.note).toMatch(/errors/);
    expect(sqnBand(null)).toBeNull();
  });

  it("Sharpe and Sortino per trade", () => {
    const m = computeMetrics(fromRs([1, -1, 2, -1]), ctx);
    expect(m.sharpePerTrade).toBeCloseTo(62.5 / 375, 10);
    // downside dev = sqrt((250^2 + 250^2) / 4)
    expect(m.sortinoPerTrade).toBeCloseTo(62.5 / Math.sqrt((2 * 250 ** 2) / 4), 10);
  });

  it("stop violations count R < -1.1", () => {
    const m = computeMetrics(fromRs([-1.2, -1, 1, 1]), ctx);
    expect(m.stopViolationPct).toBe(0.25);
  });

  it("groups daily stats by trading date (18:00 rollover)", () => {
    const trades = [
      rTrade("a", "2025-03-10T10:00", 2, { tradeNumber: 1 }),
      rTrade("b", "2025-03-10T11:00", -1, { tradeNumber: 2 }),
      rTrade("c", "2025-03-10T19:00", -1, { tradeNumber: 3 }), // trading date 03-11
      rTrade("d", "2025-03-11T10:00", -1, { tradeNumber: 4 }),
    ];
    const rows = analyze(trades);
    const days = dailySeries(rows);
    expect(days.map((d) => [d.date, d.pnl, d.trades])).toEqual([
      ["2025-03-10", 250, 2],
      ["2025-03-11", -500, 2],
    ]);
    const m = computeMetrics(rows, ctx);
    expect(m.tradingDays).toBe(2);
    expect(m.greenDaysPct).toBe(0.5);
    expect(m.bestDay).toBe(250);
    expect(m.worstDay).toBe(-500);
    expect(m.avgDailyPnl).toBe(-125);
    const mean = -125;
    const std = Math.sqrt(((250 - mean) ** 2 + (-500 - mean) ** 2) / 1);
    expect(m.dailySharpeAnnualized).toBeCloseTo((mean / std) * Math.sqrt(252), 8);
  });

  it("execution metrics: plan adherence, exit efficiency, MAE of winners, MFE of losers", () => {
    const rows = analyze([
      rTrade("a", "2025-03-10T10:00", 2, { tradeNumber: 1, maePrice: 4998, mfePrice: 5012, takeProfit: 5010 }),
      rTrade("b", "2025-03-10T11:00", -1, { tradeNumber: 2, followedPlan: false, maePrice: 4995, mfePrice: 5003, takeProfit: 5010 }),
    ]);
    const m = computeMetrics(rows, ctx);
    expect(m.planAdherencePct).toBe(0.5);
    expect(m.followedPlan.n).toBe(1);
    expect(m.followedPlan.expectancyR).toBe(2);
    expect(m.brokePlan.expectancyR).toBe(-1);
    expect(m.avgMaeRWinners).toBeCloseTo(0.4, 10);
    expect(m.avgMfeRLosers).toBeCloseTo(0.6, 10);
    expect(m.targetHitRate).toBe(0.5);
    expect(m.avgPlannedRR).toBe(2);
    // Winners only: the loser's -5/3 ratio is excluded.
    expect(m.avgExitEfficiency).toBeCloseTo(10 / 12, 10);
  });

  it("costs and Kelly", () => {
    const session = makeSession({ commissionPerContractRT: 5 });
    const rows = analyze([rTrade("a", "2025-03-10T10:00", 2), rTrade("b", "2025-03-10T11:00", -1, { tradeNumber: 2 })], session);
    const m = computeMetrics(rows, ctx);
    expect(m.totalCommissions).toBe(10);
    expect(m.totalSlippage).toBe(0);
    expect(m.costPerTrade).toBe(5);
    expect(m.costsToGrossProfitPct).toBeCloseTo(10 / 500, 10);
    const w = 0.5;
    const payoff = m.payoffRatio as number;
    expect(m.kellyPct).toBeCloseTo(w - (1 - w) / payoff, 10);
    expect(m.halfKellyPct).toBeCloseTo((w - (1 - w) / payoff) / 2, 10);
  });

  it("splits long and short", () => {
    const rows = analyze([
      rTrade("a", "2025-03-10T10:00", 1, { tradeNumber: 1 }),
      { ...rTrade("b", "2025-03-10T11:00", -1, { tradeNumber: 2 }), direction: "short", stopLoss: 5005, exits: [{ price: 5005, contracts: 1 }] },
    ]);
    const s = computeSideSplit(rows, ctx);
    expect(s.long.n).toBe(1);
    expect(s.long.netPnl).toBe(250);
    expect(s.short.n).toBe(1);
    expect(s.short.netPnl).toBe(-250);
  });
});

describe("equityCurve", () => {
  it("starts at the starting balance", () => {
    const c = equityCurve(fromRs([1, -2]), 1000);
    expect(c.map((p) => p.equity)).toEqual([1000, 1250, 750]);
    expect(c.map((p) => p.cumR)).toEqual([0, 1, -1]);
    expect(c[2].drawdown).toBe(500);
  });
});

describe("post-exit KPIs", () => {
  // closedTrade exits at 5000 + r*5 on a 5 point stop. takeProfit 5010 = +2R.
  const base = { takeProfit: 5010 };

  it("stopped, then target hit: losses that later reached the target / losses answered", () => {
    const rows = analyze([
      rTrade("1", "2025-03-10T10:00", -1, { tradeNumber: 1, postExit: "reached-target" }),
      rTrade("2", "2025-03-10T11:00", -1, { tradeNumber: 2, postExit: "neither" }),
      rTrade("3", "2025-03-10T12:00", -1, { tradeNumber: 3, postExit: "not-checked" }), // excluded from the denominator
      rTrade("4", "2025-03-10T13:00", -1, { tradeNumber: 4 }), // legacy trade: no answer
      rTrade("5", "2025-03-10T14:00", 2, { tradeNumber: 5, postExit: "reached-target" }), // winner: ignored
    ]);
    const m = computeMetrics(rows, { startingBalance: 10000 });
    expect(m.stoppedThenTarget).toEqual({ hit: 1, of: 2, pct: 0.5 });
  });

  it("early exits that would have hit the target: wins that exited short of the target", () => {
    const rows = analyze([
      rTrade("1", "2025-03-10T10:00", 1, { tradeNumber: 1, ...base, postExit: "reached-target" }), // exited at +1R, target +2R
      rTrade("2", "2025-03-10T11:00", 1, { tradeNumber: 2, ...base, postExit: "neither" }),
      rTrade("3", "2025-03-10T12:00", 2, { tradeNumber: 3, ...base, postExit: "reached-target" }), // exited at the target: not an early exit
      rTrade("4", "2025-03-10T13:00", 1, { tradeNumber: 4, ...base }), // no answer
    ]);
    const m = computeMetrics(rows, { startingBalance: 10000 });
    expect(m.earlyExitThenTarget).toEqual({ hit: 1, of: 2, pct: 0.5 });
  });

  it("losers that were +1R first uses MFE and needs no input", () => {
    const rows = analyze([
      rTrade("1", "2025-03-10T10:00", -1, { tradeNumber: 1, mfePrice: 5006 }), // +1.2R
      rTrade("2", "2025-03-10T11:00", -1, { tradeNumber: 2, mfePrice: 5002 }), // +0.4R
      rTrade("3", "2025-03-10T12:00", -1, { tradeNumber: 3 }), // no MFE: excluded
      rTrade("4", "2025-03-10T13:00", 2, { tradeNumber: 4, mfePrice: 5020 }), // winner: ignored
    ]);
    const m = computeMetrics(rows, { startingBalance: 10000 });
    expect(m.losersPlusOneR).toEqual({ hit: 1, of: 2, pct: 0.5 });
  });

  it("returns null shares when nothing qualifies", () => {
    const m = computeMetrics(analyze([rTrade("1", "2025-03-10T10:00", 2, { tradeNumber: 1 })]), { startingBalance: 10000 });
    expect(m.stoppedThenTarget.pct).toBeNull();
    expect(m.earlyExitThenTarget.pct).toBeNull();
    expect(m.losersPlusOneR.pct).toBeNull();
  });
});
