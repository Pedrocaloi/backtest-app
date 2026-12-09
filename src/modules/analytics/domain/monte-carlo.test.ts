import { describe, expect, it } from "vitest";
import { mulberry32 } from "@/shared/lib/prng";
import { percentile } from "@/shared/lib/stats";
import { runMonteCarlo } from "./monte-carlo";

const values = [200, -100, 300, -100, -100, 150, -100, 250];

describe("mulberry32", () => {
  it("is deterministic and in [0, 1)", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const seqA = Array.from({ length: 5 }, a);
    const seqB = Array.from({ length: 5 }, b);
    expect(seqA).toEqual(seqB);
    expect(seqA.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(mulberry32(43)()).not.toBe(mulberry32(42)());
  });
});

describe("percentile", () => {
  it("interpolates linearly", () => {
    expect(percentile([1, 2, 3, 4], 50)).toBe(2.5);
    expect(percentile([1, 2, 3, 4], 0)).toBe(1);
    expect(percentile([1, 2, 3, 4], 100)).toBe(4);
  });
});

describe("runMonteCarlo", () => {
  const base = { values, mode: "dollar" as const, runs: 400, startingBalance: 1000, seed: 7, ddThresholdPct: 10, ruinThresholdPct: 30 };

  it("returns null without data", () => {
    expect(runMonteCarlo({ ...base, values: [] })).toBeNull();
  });

  it("is deterministic for a given seed and differs across seeds", () => {
    const a = runMonteCarlo(base)!;
    const b = runMonteCarlo(base)!;
    expect(a).toEqual(b);
    const c = runMonteCarlo({ ...base, seed: 8 })!;
    expect(c.finalEquity.p50).not.toBe(a.finalEquity.p50);
  });

  it("produces ordered percentile bands starting at the starting balance", () => {
    const r = runMonteCarlo(base)!;
    expect(r.tradesPerRun).toBe(values.length);
    expect(r.bands.p50).toHaveLength(values.length + 1);
    expect(r.bands.p50[0]).toBe(1000);
    for (let i = 0; i <= values.length; i++) {
      expect(r.bands.p5[i]).toBeLessThanOrEqual(r.bands.p25[i]);
      expect(r.bands.p25[i]).toBeLessThanOrEqual(r.bands.p50[i]);
      expect(r.bands.p50[i]).toBeLessThanOrEqual(r.bands.p75[i]);
      expect(r.bands.p75[i]).toBeLessThanOrEqual(r.bands.p95[i]);
    }
    const f = r.finalEquity;
    expect(f.p5).toBeLessThanOrEqual(f.p50);
    expect(f.p50).toBeLessThanOrEqual(f.p95);
    expect(r.maxDrawdown.p50).toBeLessThanOrEqual(r.maxDrawdown.p95);
    expect(r.maxDrawdown.p95).toBeLessThanOrEqual(r.maxDrawdown.worst);
  });

  it("probabilities are fractions and consistent", () => {
    const r = runMonteCarlo(base)!;
    for (const p of [r.probLoss, r.probDdOverThreshold, r.riskOfRuin]) {
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
    }
  });

  it("an all-winners sample never loses or ruins", () => {
    const r = runMonteCarlo({ ...base, values: [10, 20, 30] })!;
    expect(r.probLoss).toBe(0);
    expect(r.riskOfRuin).toBe(0);
    expect(r.maxDrawdown.worst).toBe(0);
  });

  it("an all-losers sample always loses and eventually ruins", () => {
    const r = runMonteCarlo({ ...base, values: [-200], tradesPerRun: 10 })!;
    expect(r.probLoss).toBe(1);
    expect(r.riskOfRuin).toBe(1);
    expect(r.finalEquity.p50).toBe(-1000);
  });

  it("r-fixed-fraction compounds R multiples on equity", () => {
    const r = runMonteCarlo({ ...base, mode: "r-fixed-fraction", values: [1], riskPct: 1, tradesPerRun: 3 })!;
    expect(r.finalEquity.p50).toBeCloseTo(1000 * 1.01 ** 3, 8);
    const loss = runMonteCarlo({ ...base, mode: "r-fixed-fraction", values: [-1], riskPct: 2, tradesPerRun: 2 })!;
    expect(loss.finalEquity.p50).toBeCloseTo(1000 * 0.98 ** 2, 8);
  });

  it("honours tradesPerRun", () => {
    expect(runMonteCarlo({ ...base, tradesPerRun: 25 })!.bands.p50).toHaveLength(26);
  });
});
