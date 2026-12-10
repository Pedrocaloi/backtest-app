import { describe, expect, it } from "vitest";
import { makeSession } from "@/test/fixtures";
import { rTrade } from "@/test/r-trades";
import type { Trade } from "@/modules/trades/domain/types";
import { analyzeTrades } from "./analyzed";
import {
  MIN_FORWARD_TRADES,
  buildComparison,
  comparableStrategies,
  compareSetups,
  cumulativeRSeries,
  forwardConfidenceInterval,
  tCritical95,
  normalizeStrategyName,
  rDistributionShares,
  sideStats,
  verdictOf,
} from "./compare";
import { R_BINS, rBinOf, rHistogram } from "./r-histogram";

const bt = makeSession({ id: "bt", name: "BT", strategyName: "Order Block" });
const slow = makeSession({ id: "slow", name: "Slow", strategyName: "Order Block", slippageTicksPerSide: 0.5 });
const legacy = makeSession({ id: "old", name: "Old", strategyName: "  Order   Block " });
const fw = makeSession({ id: "fw", name: "FW", strategyName: "Order Block", kind: "forward", forward: { accountType: "sim" }, slippageTicksPerSide: 0 });
const other = makeSession({ id: "solo", name: "Solo", strategyName: "Only backtested" });
const sessions = [bt, legacy, fw, other, slow];

/** One trade per minute-slot of a day: R values in order, all on the same session. */
function tradesOf(sessionId: string, rs: number[], startDay: number, setup = "ORB", over: Partial<Trade> = {}): Trade[] {
  return rs.map((r, i) =>
    rTrade(`${sessionId}-${startDay}-${i}`, `2025-03-${String(startDay + Math.floor(i / 3)).padStart(2, "0")}T${String(9 + (i % 3)).padStart(2, "0")}:30`, r, { sessionId, tradeNumber: i + 1, setup, ...over }),
  );
}

describe("normalizeStrategyName", () => {
  it("trims, lowercases and collapses spaces", () => {
    expect(normalizeStrategyName("  Order   Block ")).toBe("order block");
  });
});

describe("comparableStrategies", () => {
  it("lists only strategies with closed trades on both sides; legacy sessions count as backtests", () => {
    const trades = [...tradesOf("old", [1, -1], 3), ...tradesOf("fw", [1], 10), ...tradesOf("solo", [1], 3)];
    const rows = analyzeTrades(trades, sessions);
    expect(comparableStrategies(rows, sessions)).toEqual([{ key: "order block", label: "Order Block", backtestTrades: 2, forwardTrades: 1 }]);
  });

  it("is empty with no forward trades and ignores open trades", () => {
    const open = rTrade("x", "2025-03-12T09:30", 1, { sessionId: "fw", exits: [] });
    const rows = analyzeTrades([...tradesOf("bt", [1], 3), open], sessions);
    expect(comparableStrategies(rows, sessions)).toEqual([]);
  });
});

describe("sideStats on a known fixture", () => {
  // R: +2, -1, +1, -1, 0.05 (breakeven)
  const rows = analyzeTrades(tradesOf("bt", [2, -1, 1, -1, 0.05], 3, "ORB", { mistakes: [] }).map((t, i) => (i < 2 ? { ...t, mistakes: ["fomo"] } : t)), sessions);
  const s = sideStats(rows, sessions, "backtest");

  it("computes the R metrics", () => {
    expect(s.n).toBe(5);
    expect(s.winRate).toBeCloseTo(0.5, 9); // 2 wins / (2 wins + 2 losses), breakeven excluded
    expect(s.avgWinR).toBeCloseTo(1.5, 9);
    expect(s.avgLossR).toBeCloseTo(-1, 9);
    expect(s.expectancyR).toBeCloseTo(1.05 / 5, 9);
    expect(s.profitFactor).toBeCloseTo(3.05 / 2, 9);
    expect(s.maxDrawdownR).toBeCloseTo(1, 9);
    expect(s.mistakeShare).toBeCloseTo(0.4, 9);
  });

  it("measures trades per active trading day", () => {
    expect(s.tradingDays).toBe(2);
    expect(s.tradesPerDay).toBeCloseTo(2.5, 9);
  });

  it("uses the assumed session slippage for backtests", () => {
    expect(s.slippage).toEqual({ value: 0, source: "assumed", measuredTrades: 0 });
    const slowRows = analyzeTrades(tradesOf("slow", [1], 3), sessions);
    expect(sideStats(slowRows, sessions, "backtest").slippage).toEqual({ value: 0.5, source: "assumed", measuredTrades: 0 });
  });

  it("has an infinite profit factor with no losers and null with no trades", () => {
    expect(sideStats(analyzeTrades(tradesOf("bt", [1, 2], 3), sessions), sessions, "backtest").profitFactor).toBe(Infinity);
    expect(sideStats([], sessions, "backtest").profitFactor).toBeNull();
    expect(sideStats([], sessions, "backtest").expectancyR).toBeNull();
  });
});

describe("forward slippage", () => {
  it("shows the measured average when fills can be measured", () => {
    const t = [
      // long ES, tick 0.25: entry fills 2 ticks late, stop fills 4 ticks late => (2 + 4) / 2 = 3 per side
      rTrade("a", "2025-03-10T09:30", -1, { sessionId: "fw", plannedEntryPrice: 4999.5, entryPrice: 5000, exits: [{ price: 4994, contracts: 1, reason: "stop" }] }),
      // entry only, 1 tick
      rTrade("b", "2025-03-11T09:30", 1, { sessionId: "fw", plannedEntryPrice: 4999.75, entryPrice: 5000 }),
      // nothing measurable
      rTrade("c", "2025-03-12T09:30", 1, { sessionId: "fw" }),
    ];
    const s = sideStats(analyzeTrades(t, sessions), sessions, "forward");
    expect(s.slippage.source).toBe("measured");
    expect(s.slippage.measuredTrades).toBe(2);
    expect(s.slippage.value).toBeCloseTo((3 + 1) / 2, 9);
  });

  it("falls back to the assumed value, marked as assumed, when nothing was measured", () => {
    const s = sideStats(analyzeTrades(tradesOf("fw", [1, -1], 3), sessions), sessions, "forward");
    expect(s.slippage).toEqual({ value: 0, source: "assumed", measuredTrades: 0 });
  });

  it("honors a per-trade slippage override as the assumed value", () => {
    const s = sideStats(analyzeTrades(tradesOf("bt", [1], 3, "ORB", { slippageTicks: 6 }), sessions), sessions, "backtest");
    expect(s.slippage.value).toBe(3);
  });
});

describe("verdictOf", () => {
  const v = (forwardN: number, b: number | null, f: number | null) => verdictOf({ forwardN, backtestExpectancyR: b, forwardExpectancyR: f });

  it("needs at least 30 forward trades, whatever the numbers say", () => {
    expect(MIN_FORWARD_TRADES).toBe(30);
    expect(v(29, 0.5, 0.5).kind).toBe("too-few");
    expect(v(29, 0.5, 0.5).label).toBe("Too few forward trades to judge (n < 30)");
    expect(v(29, -1, -1).kind).toBe("too-few");
    expect(v(30, 0.5, 0.5).kind).not.toBe("too-few");
  });

  it("is in line from a ratio of 0.8", () => {
    expect(v(30, 0.5, 0.4).kind).toBe("in-line"); // exactly 0.8
    expect(v(30, 0.5, 0.9).kind).toBe("in-line");
    expect(v(30, 0.5, 0.4).label).toBe("In line with the backtest");
  });

  it("is degraded between 0.5 (inclusive) and 0.8", () => {
    expect(v(30, 0.5, 0.39).kind).toBe("degraded");
    expect(v(30, 0.5, 0.25).kind).toBe("degraded"); // exactly 0.5
    expect(v(30, 0.5, 0.35).label).toBe("Degraded");
    expect(v(30, 0.5, 0.35).ratio).toBeCloseTo(0.7, 9);
  });

  it("is diverging below 0.5 or when the forward expectancy is not positive", () => {
    expect(v(30, 0.5, 0.24).kind).toBe("diverging");
    expect(v(30, 0.5, 0).kind).toBe("diverging");
    expect(v(30, 0.5, -0.2).kind).toBe("diverging");
    expect(v(30, 0.5, null).kind).toBe("diverging");
  });

  it("has nothing to compare against without a positive backtest expectancy", () => {
    expect(v(30, 0, 0.3).kind).toBe("no-edge");
    expect(v(30, -0.1, 0.3).kind).toBe("no-edge");
    expect(v(30, null, 0.3).kind).toBe("no-edge");
    expect(v(30, 0, 0.3).ratio).toBeNull();
  });
});

describe("forwardConfidenceInterval", () => {
  // mean 0.5, sample sd 1
  const rs = [1.5, -0.5, 1.5, -0.5];
  it("is mean +/- t(n-1) sd / sqrt(n), Student's t", () => {
    const ci = forwardConfidenceInterval(rs, 0.2)!;
    const sd = Math.sqrt((1 + 1 + 1 + 1) / 3);
    expect(ci.mean).toBeCloseTo(0.5, 9);
    expect(ci.sd).toBeCloseTo(sd, 9);
    const t3 = 3.1824; // df = 3
    expect(ci.lower).toBeCloseTo(0.5 - (t3 * sd) / 2, 9);
    expect(ci.upper).toBeCloseTo(0.5 + (t3 * sd) / 2, 9);
  });

  it("uses t = 2.0452 for n = 30 (df 29), wider than z = 1.96", () => {
    const xs = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 1 : -1));
    const ci = forwardConfidenceInterval(xs, null)!;
    const half = (2.0452 * ci.sd) / Math.sqrt(30);
    expect(ci.upper - ci.mean).toBeCloseTo(half, 9);
    expect(ci.upper - ci.mean).toBeGreaterThan((1.96 * ci.sd) / Math.sqrt(30));
  });

  it("tCritical95 matches reference values and tends to 1.96", () => {
    expect(tCritical95(1)).toBeCloseTo(12.7062, 4);
    expect(tCritical95(29)).toBeCloseTo(2.0452, 4);
    expect(tCritical95(30)).toBeCloseTo(2.0423, 4);
    expect(tCritical95(40)).toBeCloseTo(2.0211, 3);
    expect(tCritical95(60)).toBeCloseTo(2.0003, 3);
    expect(tCritical95(120)).toBeCloseTo(1.9799, 3);
    expect(tCritical95(100000)).toBeCloseTo(1.96, 3);
  });

  it("says whether the backtest expectancy falls inside, bounds included", () => {
    const ci = forwardConfidenceInterval(rs, 0.2)!;
    expect(ci.containsBacktest).toBe(true);
    expect(forwardConfidenceInterval(rs, 3)!.containsBacktest).toBe(false);
    expect(forwardConfidenceInterval(rs, -3)!.containsBacktest).toBe(false);
    expect(forwardConfidenceInterval(rs, ci.upper)!.containsBacktest).toBe(true);
    expect(forwardConfidenceInterval(rs, null)!.containsBacktest).toBeNull();
  });

  it("needs two trades", () => {
    expect(forwardConfidenceInterval([1], 0.2)).toBeNull();
    expect(forwardConfidenceInterval([], 0.2)).toBeNull();
  });
});

describe("compareSetups", () => {
  it("keeps setups on both sides only, sorted by absolute delta, matching names loosely", () => {
    const b = analyzeTrades([...tradesOf("bt", [2, 2], 3, "ORB"), ...tradesOf("bt", [1, 1], 5, "Fade"), ...tradesOf("bt", [1], 7, "Backtest only")], sessions);
    const f = analyzeTrades([...tradesOf("fw", [0, 0], 10, " orb "), ...tradesOf("fw", [1.5], 12, "Fade"), ...tradesOf("fw", [3], 14, "Forward only")], sessions);
    const out = compareSetups(b, f);
    expect(out.map((o) => o.setup)).toEqual(["ORB", "Fade"]);
    expect(out[0]).toMatchObject({ backtestTrades: 2, forwardTrades: 2 });
    expect(out[0].delta).toBeCloseTo(-2, 9);
    expect(out[1].delta).toBeCloseTo(0.5, 9);
  });
});

describe("chart data", () => {
  it("merges cumulative R by trade number, with the shorter side ending early", () => {
    expect(cumulativeRSeries([1, -0.5, 2], [0.5])).toEqual([
      { x: 0, backtest: 0, forward: 0 },
      { x: 1, backtest: 1, forward: 0.5 },
      { x: 2, backtest: 0.5 },
      { x: 3, backtest: 2.5 },
    ]);
  });

  it("uses the buckets of the R histogram, normalized per side", () => {
    expect(R_BINS).toHaveLength(17);
    expect(rBinOf(9)).toBe(5);
    expect(rBinOf(-7)).toBe(-3);
    expect(rBinOf(-0.1)).toBe(0);
    expect(rBinOf(1.3)).toBe(1.5);
    const h = rHistogram([-1, -1, 2, 7]);
    expect(h[R_BINS.indexOf(-1)]).toBe(2);
    expect(h[R_BINS.indexOf(5)]).toBe(1);
    const s = rDistributionShares([-1, -1, 2, 7], [1]);
    expect(s.backtest[R_BINS.indexOf(-1)]).toBeCloseTo(0.5, 9);
    expect(s.forward[R_BINS.indexOf(1)]).toBe(1);
    expect(s.backtest.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  });
});

describe("buildComparison", () => {
  it("combines all backtest sessions of the strategy and returns the verdict", () => {
    const trades = [...tradesOf("bt", [2, -1, 2, -1], 3), ...tradesOf("old", [2, -1], 20), ...tradesOf("fw", [1, -1, 1], 10), ...tradesOf("solo", [5], 3)];
    const rows = analyzeTrades(trades, sessions);
    const c = buildComparison(rows, sessions, "order block")!;
    expect(c.strategyLabel).toBe("Order Block");
    expect(c.backtest.n).toBe(6);
    expect(c.forward.n).toBe(3);
    expect(c.verdict.kind).toBe("too-few");
    expect(c.cumulative).toHaveLength(7);
    expect(c.interval?.n).toBe(3);
    expect(buildComparison(rows, sessions, "only backtested")).toBeNull();
    expect(buildComparison(rows, sessions, "nope")).toBeNull();
  });

  it("reaches a full verdict with 30 forward trades", () => {
    const backtestRs = Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? 2 : -1)); // expectancy 0.5
    const forwardRs = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 1.7 : -1)); // expectancy 0.35 => ratio 0.7
    const rows = analyzeTrades([...tradesOf("bt", backtestRs, 3), ...tradesOf("fw", forwardRs, 3)], sessions);
    const c = buildComparison(rows, sessions, "order block")!;
    expect(c.backtest.expectancyR).toBeCloseTo(0.5, 9);
    expect(c.forward.expectancyR).toBeCloseTo(0.35, 9);
    expect(c.verdict.kind).toBe("degraded");
    expect(c.verdict.ratio).toBeCloseTo(0.7, 9);
    expect(c.interval!.containsBacktest).toBe(true);
  });
});
