import { describe, expect, it } from "vitest";
import { analyze, makeSession } from "@/test/fixtures";
import { rTrade } from "@/test/r-trades";
import { DEFAULT_GRID, optimizeStopTarget, simulateTrade } from "./optimizer";

describe("simulateTrade", () => {
  it("stops out first when MAE reached the new stop (conservative)", () => {
    expect(simulateTrade(1.0, 3, 2, 0, 1, 2)).toBe(-1);
    expect(simulateTrade(0.6, 3, 2, 0, 0.5, 2)).toBe(-0.5);
  });
  it("takes the target when MFE reached it and the stop was not touched", () => {
    expect(simulateTrade(0.4, 2.5, 0.5, 0, 1, 2)).toBe(2);
  });
  it("otherwise uses the original gross R clamped to (-S, T)", () => {
    expect(simulateTrade(0.4, 1.0, 0.7, 0, 1, 2)).toBe(0.7);
    expect(simulateTrade(0.4, 1.0, 5, 0, 1, 2)).toBe(2);
    expect(simulateTrade(0.4, 1.0, -3, 0, 1.5, 2)).toBe(-1.5);
  });
  it("subtracts costs in R", () => {
    expect(simulateTrade(0.4, 2.5, 0.5, 0.1, 1, 2)).toBeCloseTo(1.9, 10);
    expect(simulateTrade(1, 3, 2, 0.1, 1, 2)).toBeCloseTo(-1.1, 10);
  });
});

describe("optimizeStopTarget", () => {
  it("builds the default grid (11 stops x 10 targets)", () => {
    expect(DEFAULT_GRID.stops).toHaveLength(11);
    expect(DEFAULT_GRID.stops[0]).toBe(0.5);
    expect(DEFAULT_GRID.stops[10]).toBe(1.5);
    expect(DEFAULT_GRID.targets).toHaveLength(10);
    expect(DEFAULT_GRID.targets[9]).toBe(5);
  });

  it("only uses trades with both MAE and MFE", () => {
    const rows = analyze([
      rTrade("1", "2025-03-10T10:00", 2, { tradeNumber: 1, maePrice: 4999, mfePrice: 5012 }),
      rTrade("2", "2025-03-10T11:00", 1, { tradeNumber: 2 }),
    ]);
    const r = optimizeStopTarget(rows);
    expect(r.n).toBe(1);
    expect(r.cells).toHaveLength(110);
    expect(r.lowSample).toBe(true);
  });

  it("computes cell expectancy, win rate and finds the best cell", () => {
    // winner: mae 0.2R, mfe 2.4R, final +2R ; loser: mae 1R, mfe 0.4R, final -1R
    const rows = analyze([
      rTrade("1", "2025-03-10T10:00", 2, { tradeNumber: 1, maePrice: 4999, mfePrice: 5012, takeProfit: 5010 }),
      rTrade("2", "2025-03-10T11:00", -1, { tradeNumber: 2, maePrice: 4995, mfePrice: 5002, takeProfit: 5010 }),
    ]);
    const r = optimizeStopTarget(rows);
    const cell = (s: number, t: number) => r.cells.find((c) => c.stop === s && c.target === t)!;
    // S=1, T=2: winner -> +2 (mfe 2.4 >= 2), loser -> -1  => mean 0.5
    expect(cell(1, 2).expectancyR).toBeCloseTo(0.5, 10);
    expect(cell(1, 2).winRate).toBe(0.5);
    expect(cell(1, 2).n).toBe(2);
    // S=0.5, T=1: winner mae 0.2 < 0.5 and mfe >= 1 -> +1 ; loser mae 1 >= .5 -> -0.5 => 0.25
    expect(cell(0.5, 1).expectancyR).toBeCloseTo(0.25, 10);
    expect(r.best).not.toBeNull();
    expect(r.best!.expectancyR).toBeGreaterThanOrEqual(cell(1, 2).expectancyR as number);
    // tightest stop (loser loses only 0.5R) with a target the winner still reaches
    expect(r.best!.stop).toBe(0.5);
    expect(r.best!.target).toBe(2);
    expect(r.best!.expectancyR).toBeCloseTo(0.75, 10);
  });

  it("marks the current cell at S=1 and the target closest to the average planned R:R", () => {
    const rows = analyze(
      [1, 2, 3].map((k) =>
        rTrade(String(k), `2025-03-10T1${k}:00`, 1, { tradeNumber: k, maePrice: 4999, mfePrice: 5006, takeProfit: 5010 }),
      ),
    );
    const r = optimizeStopTarget(rows);
    expect(r.current).not.toBeNull();
    expect(r.current!.stop).toBe(1);
    expect(r.current!.target).toBe(2);
  });

  it("charges costs in R", () => {
    const costly = makeSession({ commissionPerContractRT: 25 }); // 0.1R on $250 risk
    const rows = analyze([rTrade("1", "2025-03-10T10:00", 2, { tradeNumber: 1, maePrice: 4999, mfePrice: 5012 })], costly);
    const r = optimizeStopTarget(rows);
    expect(r.cells.find((c) => c.stop === 1 && c.target === 2)!.expectancyR).toBeCloseTo(1.9, 10);
  });

  it("handles an empty sample", () => {
    const r = optimizeStopTarget([]);
    expect(r.n).toBe(0);
    expect(r.best).toBeNull();
    expect(r.cells[0].expectancyR).toBeNull();
  });
});
