import { describe, expect, it } from "vitest";
import {
  INSTRUMENT_PRESETS,
  PRESET_BY_SYMBOL,
  isOnTick,
  pointValue,
  chartSnapshotOf,
  relatedContracts,
  resolveInstruments,
  roundToTick,
} from "./instruments";

const EXPECTED: [string, number, number][] = [
  ["ES", 0.25, 12.5],
  ["MES", 0.25, 1.25],
  ["NQ", 0.25, 5],
  ["MNQ", 0.25, 0.5],
  ["YM", 1, 5],
  ["MYM", 1, 0.5],
  ["RTY", 0.1, 5],
  ["M2K", 0.1, 0.5],
  ["CL", 0.01, 10],
  ["MCL", 0.01, 1],
  ["NG", 0.001, 10],
  ["GC", 0.1, 10],
  ["MGC", 0.1, 1],
  ["SI", 0.005, 25],
  ["SIL", 0.005, 5],
  ["HG", 0.0005, 12.5],
  ["MHG", 0.0005, 1.25],
  ["ZB", 0.03125, 31.25],
  ["ZN", 0.015625, 15.625],
  ["ZF", 0.0078125, 7.8125],
  ["ZT", 0.00390625, 7.8125],
  ["6E", 0.00005, 6.25],
  ["M6E", 0.0001, 1.25],
  ["6B", 0.0001, 6.25],
  ["6J", 0.0000005, 6.25],
  ["6A", 0.00005, 5],
  ["6C", 0.00005, 5],
  ["BTC", 5, 25],
  ["MBT", 5, 0.5],
  ["ZC", 0.25, 12.5],
  ["ZS", 0.25, 12.5],
  ["ZW", 0.25, 12.5],
];

describe("instrument presets", () => {
  it("contains exactly the specified presets", () => {
    expect(INSTRUMENT_PRESETS).toHaveLength(EXPECTED.length);
  });

  it.each(EXPECTED)("%s has tick size %s and tick value %s", (symbol, tickSize, tickValue) => {
    const spec = PRESET_BY_SYMBOL.get(symbol)!;
    expect(spec).toBeDefined();
    expect(spec.tickSize).toBe(tickSize);
    expect(spec.tickValue).toBe(tickValue);
    expect(spec.isCustom).toBe(false);
  });

  it("derives point value", () => {
    expect(pointValue(PRESET_BY_SYMBOL.get("ES")!)).toBe(50);
    expect(pointValue(PRESET_BY_SYMBOL.get("NQ")!)).toBe(20);
    expect(pointValue(PRESET_BY_SYMBOL.get("CL")!)).toBeCloseTo(1000, 6);
  });

  it("uses default commissions: standard 4.50, micro 1.30", () => {
    expect(PRESET_BY_SYMBOL.get("ES")!.defaultCommissionRT).toBe(4.5);
    expect(PRESET_BY_SYMBOL.get("MES")!.defaultCommissionRT).toBe(1.3);
    expect(PRESET_BY_SYMBOL.get("MBT")!.isMicro).toBe(true);
  });

  it("checks tick multiples and rounds to tick", () => {
    expect(isOnTick(5000.25, 0.25)).toBe(true);
    expect(isOnTick(5000.1, 0.25)).toBe(false);
    expect(isOnTick(1.0005, 0.0005)).toBe(true);
    expect(roundToTick(5000.13, 0.25)).toBe(5000.25);
  });

  it("defines Micro Copper (MHG)", () => {
    const mhg = PRESET_BY_SYMBOL.get("MHG")!;
    expect(mhg.tickSize).toBe(0.0005);
    expect(mhg.tickValue).toBe(1.25);
    expect(mhg.isMicro).toBe(true);
    expect(mhg.defaultCommissionRT).toBe(1.3);
    expect(mhg.family).toBe("copper");
  });

  it("assigns the preset families", () => {
    const families: Record<string, string[]> = {
      sp500: ["ES", "MES"],
      nasdaq100: ["NQ", "MNQ"],
      dow: ["YM", "MYM"],
      russell2000: ["RTY", "M2K"],
      crude: ["CL", "MCL"],
      gold: ["GC", "MGC"],
      silver: ["SI", "SIL"],
      copper: ["HG", "MHG"],
      euro: ["6E", "M6E"],
      bitcoin: ["BTC", "MBT"],
    };
    for (const [family, symbols] of Object.entries(families)) {
      for (const s of symbols) expect(PRESET_BY_SYMBOL.get(s)!.family, s).toBe(family);
    }
    expect(PRESET_BY_SYMBOL.get("NG")!.family).toBeUndefined();
  });

  it("lists related contracts in the same family", () => {
    expect(relatedContracts("GC", INSTRUMENT_PRESETS)).toEqual(["MGC"]);
    expect(relatedContracts("MGC", INSTRUMENT_PRESETS)).toEqual(["GC"]);
    expect(relatedContracts("NG", INSTRUMENT_PRESETS)).toEqual([]);
    expect(relatedContracts("UNKNOWN", INSTRUMENT_PRESETS)).toEqual([]);
    const custom = resolveInstruments([
      { symbol: "XYZ", name: "Custom", exchange: "CME", category: "other", tickSize: 1, tickValue: 2, isMicro: false, defaultCommissionRT: 3, isCustom: true, family: "gold" },
    ]);
    expect(relatedContracts("GC", custom).sort()).toEqual(["MGC", "XYZ"]);
  });

  it("builds a frozen chart snapshot", () => {
    expect(chartSnapshotOf(PRESET_BY_SYMBOL.get("GC")!)).toEqual({ tickSize: 0.1, tickValue: 10, commissionRT: 4.5 });
  });

  it("merges custom instruments and commission overrides", () => {
    const list = resolveInstruments(
      [{ symbol: "XYZ", name: "Custom", exchange: "CME", category: "other", tickSize: 1, tickValue: 2, isMicro: false, defaultCommissionRT: 3, isCustom: true }],
      { ES: 2 },
    );
    expect(list.find((i) => i.symbol === "XYZ")?.isCustom).toBe(true);
    expect(list.find((i) => i.symbol === "ES")?.defaultCommissionRT).toBe(2);
    expect(list.find((i) => i.symbol === "NQ")?.defaultCommissionRT).toBe(4.5);
  });
});
