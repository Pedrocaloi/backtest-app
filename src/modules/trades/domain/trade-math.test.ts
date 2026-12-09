import { describe, expect, it } from "vitest";
import { makeSession, makeTrade } from "@/test/fixtures";
import { classifyOutcome, computeTradeMetrics, isCrossTraded, suggestPositionSize, toAnalyzedBasis } from "./trade-math";

const session = makeSession();

describe("computeTradeMetrics", () => {
  it("long winner: points, ticks, gross, R, planned R:R", () => {
    const t = makeTrade({ takeProfit: 5010, exits: [{ price: 5010, contracts: 1, time: "2025-03-10T10:05" }] });
    const m = computeTradeMetrics(t, session);
    expect(m.isClosed).toBe(true);
    expect(m.avgExitPrice).toBe(5010);
    expect(m.pointsPnl).toBe(10);
    expect(m.ticksPnl).toBe(40);
    expect(m.grossPnl).toBe(500);
    expect(m.riskPoints).toBe(5);
    expect(m.riskTicks).toBe(20);
    expect(m.riskDollars).toBe(250);
    expect(m.rMultiple).toBe(2);
    expect(m.grossR).toBe(2);
    expect(m.plannedRR).toBe(2);
    expect(m.outcome).toBe("win");
    expect(m.durationMinutes).toBe(20);
  });

  it("short trade mirrors the signs", () => {
    const t = makeTrade({
      direction: "short",
      entryPrice: 5000,
      stopLoss: 5005,
      takeProfit: 4990,
      exits: [{ price: 5005, contracts: 2 }],
      contracts: 2,
    });
    const m = computeTradeMetrics(t, session);
    expect(m.grossPnl).toBe(-500);
    expect(m.pointsPnl).toBe(-5);
    expect(m.riskDollars).toBe(500);
    expect(m.rMultiple).toBe(-1);
    expect(m.plannedRR).toBe(2);
    expect(m.outcome).toBe("loss");
  });

  it("partial exits use weighted average and per-leg gross", () => {
    const t = makeTrade({
      contracts: 3,
      exits: [
        { price: 5005, contracts: 1 },
        { price: 5010, contracts: 2 },
      ],
    });
    const m = computeTradeMetrics(t, session);
    expect(m.avgExitPrice).toBeCloseTo(5008.333333, 5);
    expect(m.grossPnl).toBe(5 * 50 + 2 * 10 * 50);
    expect(m.pointsPnl).toBeCloseTo(8.333333, 5);
  });

  it("open or partially filled exits are not closed", () => {
    expect(computeTradeMetrics(makeTrade(), session).isClosed).toBe(false);
    const partial = makeTrade({ contracts: 2, exits: [{ price: 5005, contracts: 1 }] });
    expect(computeTradeMetrics(partial, session).isClosed).toBe(false);
    expect(computeTradeMetrics(partial, session).outcome).toBeNull();
  });

  it("applies session costs, and trade overrides win", () => {
    const costly = makeSession({ commissionPerContractRT: 4.5, slippageTicksPerSide: 0.5 });
    const t = makeTrade({ contracts: 2, exits: [{ price: 5005, contracts: 2 }] });
    const m = computeTradeMetrics(t, costly);
    expect(m.commission).toBe(9);
    // 0.5 ticks * 2 sides * $12.50 * 2 contracts
    expect(m.slippageCost).toBe(25);
    expect(m.grossPnl).toBe(500);
    expect(m.netPnl).toBe(466);
    expect(m.rMultiple).toBeCloseTo(466 / 500, 10);

    const o = computeTradeMetrics({ ...t, commission: 3, slippageTicks: 1 }, costly);
    expect(o.commission).toBe(3);
    expect(o.slippageCost).toBe(25);
    expect(computeTradeMetrics({ ...t, commission: 0, slippageTicks: 0 }, costly).netPnl).toBe(500);
  });

  it("R includes costs (conservative) while grossR does not", () => {
    const costly = makeSession({ commissionPerContractRT: 5 });
    const t = makeTrade({ exits: [{ price: 5005, contracts: 1 }] });
    const m = computeTradeMetrics(t, costly);
    expect(m.grossR).toBe(1);
    expect(m.rMultiple).toBeCloseTo((250 - 5) / 250, 10);
  });

  it("classifies breakeven by |R| below the threshold", () => {
    expect(classifyOutcome(0.05, 10, 0.1)).toBe("breakeven");
    expect(classifyOutcome(-0.09, -10, 0.1)).toBe("breakeven");
    expect(classifyOutcome(0.1, 10, 0.1)).toBe("win");
    expect(classifyOutcome(-0.1, -10, 0.1)).toBe("loss");
    expect(classifyOutcome(null, 5, 0.1)).toBe("win");
    expect(classifyOutcome(null, 0, 0.1)).toBe("breakeven");
    const t = makeTrade({ exits: [{ price: 5000.25, contracts: 1 }] }); // +0.0125R
    expect(computeTradeMetrics(t, session).outcome).toBe("breakeven");
  });

  it("MAE / MFE / exit efficiency / stop heat for a long", () => {
    const t = makeTrade({
      takeProfit: 5010,
      maePrice: 4997,
      mfePrice: 5012,
      exits: [{ price: 5008, contracts: 1 }],
    });
    const m = computeTradeMetrics(t, session);
    expect(m.maePoints).toBe(3);
    expect(m.maeTicks).toBe(12);
    expect(m.maeR).toBeCloseTo(0.6, 10);
    expect(m.mfePoints).toBe(12);
    expect(m.mfeTicks).toBe(48);
    expect(m.mfeR).toBeCloseTo(2.4, 10);
    expect(m.exitEfficiency).toBeCloseTo(8 / 12, 10);
    expect(m.stopHeat).toBeCloseTo(0.6, 10);
    expect(m.targetReached).toBe(true);
  });

  it("MAE / MFE for a short and stop heat above 1", () => {
    const t = makeTrade({
      direction: "short",
      stopLoss: 5005,
      takeProfit: 4990,
      maePrice: 5007,
      mfePrice: 4994,
      exits: [{ price: 5007, contracts: 1 }],
    });
    const m = computeTradeMetrics(t, session);
    expect(m.maePoints).toBe(7);
    expect(m.mfePoints).toBe(6);
    expect(m.stopHeat).toBeCloseTo(1.4, 10);
    expect(m.targetReached).toBe(false);
  });

  it("exit efficiency may be negative and is null without MFE", () => {
    const t = makeTrade({ mfePrice: 5004, exits: [{ price: 4997, contracts: 1 }] });
    expect(computeTradeMetrics(t, session).exitEfficiency).toBeCloseTo(-0.75, 10);
    expect(computeTradeMetrics(makeTrade({ exits: [{ price: 4997, contracts: 1 }] }), session).exitEfficiency).toBeNull();
  });

  it("duration uses exitTime or the last leg time; null when neither", () => {
    const base = makeTrade({ entryTime: "2025-03-10T23:50", exits: [{ price: 5001, contracts: 1, time: "2025-03-11T00:20" }] });
    expect(computeTradeMetrics(base, session).durationMinutes).toBe(30);
    expect(computeTradeMetrics({ ...base, exitTime: "2025-03-11T01:00" }, session).durationMinutes).toBe(70);
    expect(computeTradeMetrics({ ...base, exits: [{ price: 5001, contracts: 1 }] }, session).durationMinutes).toBeNull();
  });

  it("derives context fields from the entry time", () => {
    const m = computeTradeMetrics(makeTrade({ entryTime: "2025-03-10T19:15", htfBias: "bearish" }), session);
    expect(m.tradingDate).toBe("2025-03-11");
    expect(m.hour).toBe(19);
    expect(m.weekday).toBe(1);
    expect(m.isRTH).toBe(false);
    expect(m.month).toBe("2025-03");
    expect(m.htfAlignment).toBe("against");
    expect(computeTradeMetrics(makeTrade({ htfBias: "bullish" }), session).htfAlignment).toBe("with");
    expect(computeTradeMetrics(makeTrade(), session).htfAlignment).toBe("neutral");
  });

  it("scores the checklist", () => {
    const s = makeSession({ checklist: ["a", "b", "c", "d"] });
    expect(computeTradeMetrics(makeTrade({ checklistMet: ["a", "b", "c"] }), s).checklistScore).toBe(0.75);
    expect(computeTradeMetrics(makeTrade(), session).checklistScore).toBeNull();
  });
});

describe("suggestPositionSize", () => {
  const input = { entryPrice: 5000, stopLoss: 4995, instrumentSnapshot: { tickSize: 0.25, tickValue: 12.5 } };
  it("fixed dollar: floors budget / (risk ticks * tick value)", () => {
    expect(suggestPositionSize(input, { riskModel: "fixed-dollar", riskValue: 600 })).toBe(2);
    expect(suggestPositionSize(input, { riskModel: "fixed-dollar", riskValue: 249 })).toBe(0);
    expect(suggestPositionSize(input, { riskModel: "fixed-dollar", riskValue: 500 })).toBe(2);
  });
  it("percent of equity uses the equity passed in", () => {
    expect(suggestPositionSize(input, { riskModel: "percent-equity", riskValue: 1 }, 50000)).toBe(2);
    expect(suggestPositionSize(input, { riskModel: "percent-equity", riskValue: 1 })).toBeNull();
  });
  it("fixed contracts returns the configured number", () => {
    expect(suggestPositionSize(input, { riskModel: "fixed-contracts", riskValue: 3 })).toBe(3);
  });
  it("returns null when risk is zero", () => {
    expect(suggestPositionSize({ ...input, stopLoss: 5000 }, { riskModel: "fixed-dollar", riskValue: 600 })).toBeNull();
  });
  it("survives floating point noise on non-binary ticks", () => {
    const cl = { entryPrice: 70.3, stopLoss: 70.1, instrumentSnapshot: { tickSize: 0.01, tickValue: 10 } };
    expect(suggestPositionSize(cl, { riskModel: "fixed-dollar", riskValue: 400 })).toBe(2);
  });
});

describe("analyzed contract basis (cross-trading)", () => {
  // MES executed from the ES chart: same price, 1/10th of the tick value.
  const costly = makeSession({ commissionPerContractRT: 1.3, slippageTicksPerSide: 0.5 });
  const cross = makeTrade({
    symbol: "MES",
    instrumentSnapshot: { tickSize: 0.25, tickValue: 1.25 },
    chartSymbol: "ES",
    chartInstrumentSnapshot: { tickSize: 0.25, tickValue: 12.5, commissionRT: 4.5 },
    contracts: 2,
    exits: [{ price: 5010, contracts: 2 }],
  });

  it("detects cross-traded trades", () => {
    expect(isCrossTraded(cross)).toBe(true);
    expect(isCrossTraded(makeTrade())).toBe(false);
    expect(isCrossTraded(makeTrade({ chartSymbol: "ES" }))).toBe(false); // same as symbol
  });

  it("executed basis uses the executed contract tick value and commission", () => {
    const m = computeTradeMetrics(cross, costly);
    expect(m.grossPnl).toBe(100);
    expect(m.commission).toBeCloseTo(2.6, 10);
    expect(m.slippageCost).toBeCloseTo(2.5, 10); // 1 tick x 1.25 x 2 contracts
    expect(m.netPnl).toBeCloseTo(94.9, 10);
    expect(m.riskDollars).toBe(50);
    expect(m.rMultiple).toBeCloseTo(1.898, 10);
  });

  it("analyzed basis recomputes with the chart snapshot, same quantity and tick count", () => {
    const m = computeTradeMetrics(cross, costly, { basis: "analyzed" });
    expect(m.grossPnl).toBe(1000);
    expect(m.commission).toBe(9); // commissionRT 4.5 x 2 contracts
    expect(m.slippageCost).toBe(25); // same 1 tick x 12.5 x 2 contracts
    expect(m.netPnl).toBe(966);
    expect(m.riskDollars).toBe(500);
    expect(m.rMultiple).toBeCloseTo(1.932, 10);
  });

  it("overrides the executed commission with the analyzed contract commission", () => {
    const m = computeTradeMetrics({ ...cross, commission: 7 }, costly, { basis: "analyzed" });
    expect(m.commission).toBe(9);
  });

  it("leaves non-cross-traded trades and trades without a snapshot untouched", () => {
    const plain = makeTrade({ exits: [{ price: 5010, contracts: 1 }] });
    expect(computeTradeMetrics(plain, costly, { basis: "analyzed" })).toEqual(computeTradeMetrics(plain, costly));
    const noSnap = { ...cross, chartInstrumentSnapshot: undefined };
    expect(computeTradeMetrics(noSnap, costly, { basis: "analyzed" }).netPnl).toBe(computeTradeMetrics(noSnap, costly).netPnl);
    expect(toAnalyzedBasis(plain)).toBe(plain);
  });
});
