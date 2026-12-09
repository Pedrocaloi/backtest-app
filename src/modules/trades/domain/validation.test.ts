import { describe, expect, it } from "vitest";
import { makeTrade } from "@/test/fixtures";
import { tradeWarnings, validateTrade } from "./validation";

describe("validateTrade", () => {
  it("accepts a valid closed trade and a valid open trade", () => {
    expect(validateTrade(makeTrade({ exits: [{ price: 5005, contracts: 1 }] })).ok).toBe(true);
    expect(validateTrade(makeTrade()).ok).toBe(true);
  });

  it("long: stop must be below entry; target above", () => {
    const r = validateTrade(makeTrade({ stopLoss: 5001, takeProfit: 4999 }));
    expect(r.ok).toBe(false);
    expect(r.errors.stopLoss).toMatch(/below entry/);
    expect(r.errors.takeProfit).toMatch(/above entry/);
  });

  it("short: stop must be above entry; target below", () => {
    const r = validateTrade(makeTrade({ direction: "short", stopLoss: 4995, takeProfit: 5005 }));
    expect(r.errors.stopLoss).toMatch(/above entry/);
    expect(r.errors.takeProfit).toMatch(/below entry/);
    expect(validateTrade(makeTrade({ direction: "short", stopLoss: 5005, takeProfit: 4990 })).ok).toBe(true);
  });

  it("stop equal to entry is invalid (zero risk)", () => {
    expect(validateTrade(makeTrade({ stopLoss: 5000 })).ok).toBe(false);
  });

  it("exit contracts must sum to the position size", () => {
    const r = validateTrade(makeTrade({ contracts: 3, exits: [{ price: 5005, contracts: 1 }, { price: 5006, contracts: 1 }] }));
    expect(r.ok).toBe(false);
    expect(r.errors.exits).toMatch(/must equal position size/);
    expect(validateTrade(makeTrade({ contracts: 3, exits: [{ price: 5005, contracts: 1 }, { price: 5006, contracts: 2 }] })).ok).toBe(true);
  });

  it("MAE/MFE must be physically possible for a long", () => {
    const base = { exits: [{ price: 5005, contracts: 1 }] };
    expect(validateTrade(makeTrade({ ...base, maePrice: 4998, mfePrice: 5008 })).ok).toBe(true);
    expect(validateTrade(makeTrade({ ...base, maePrice: 5001 })).errors.maePrice).toBeDefined();
    expect(validateTrade(makeTrade({ ...base, maePrice: 5006 })).errors.maePrice).toBeDefined();
    expect(validateTrade(makeTrade({ ...base, mfePrice: 4999 })).errors.mfePrice).toBeDefined();
    expect(validateTrade(makeTrade({ ...base, mfePrice: 5004 })).errors.mfePrice).toBeDefined();
  });

  it("MAE/MFE mirror for a short", () => {
    const base = { direction: "short" as const, stopLoss: 5005, exits: [{ price: 4995, contracts: 1 }] };
    expect(validateTrade(makeTrade({ ...base, maePrice: 5003, mfePrice: 4992 })).ok).toBe(true);
    expect(validateTrade(makeTrade({ ...base, maePrice: 4999 })).errors.maePrice).toBeDefined();
    expect(validateTrade(makeTrade({ ...base, mfePrice: 4996 })).errors.mfePrice).toBeDefined();
    expect(validateTrade(makeTrade({ ...base, mfePrice: 5001 })).errors.mfePrice).toBeDefined();
  });

  it("exit time must not precede entry time", () => {
    const r = validateTrade(makeTrade({ exitTime: "2025-03-10T09:00", exits: [{ price: 5005, contracts: 1 }] }));
    expect(r.errors.exitTime).toBeDefined();
    const leg = validateTrade(makeTrade({ exits: [{ price: 5005, contracts: 1, time: "2025-03-10T09:00" }] }));
    expect(leg.errors["exits.0.time"]).toBeDefined();
  });

  it("rejects malformed market times and non-integer contracts", () => {
    expect(validateTrade(makeTrade({ entryTime: "2025-03-10 09:45" })).errors.entryTime).toBeDefined();
    expect(validateTrade(makeTrade({ contracts: 1.5 })).errors.contracts).toBeDefined();
  });
});

describe("tradeWarnings", () => {
  it("warns (softly) about prices not on a tick multiple", () => {
    const w = tradeWarnings(makeTrade({ entryPrice: 5000.1, exits: [{ price: 5005.25, contracts: 1 }] }));
    expect(w.map((x) => x.field)).toEqual(["entryPrice"]);
  });
  it("is silent when everything is on tick", () => {
    expect(tradeWarnings(makeTrade({ takeProfit: 5010.5 }))).toEqual([]);
  });
});
