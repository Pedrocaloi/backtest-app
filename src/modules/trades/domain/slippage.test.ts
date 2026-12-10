import { describe, expect, it } from "vitest";
import { makeTrade } from "@/test/fixtures";
import { measureSlippage, measuredSlippageTicks } from "./slippage";

const gold = { tickSize: 0.1, tickValue: 1 };
const long = (over = {}) => makeTrade({ instrumentSnapshot: gold, direction: "long", entryPrice: 4100, stopLoss: 4095, ...over });
const short = (over = {}) => makeTrade({ instrumentSnapshot: gold, direction: "short", entryPrice: 4100, stopLoss: 4105, ...over });

describe("measured slippage", () => {
  it("long entry fills worse (higher) than planned", () => {
    const t = long({ entryPrice: 4100.3, plannedEntryPrice: 4100 });
    expect(measureSlippage(t).entry).toBeCloseTo(3, 9);
    expect(measuredSlippageTicks(t)).toBeCloseTo(3, 9);
  });

  it("short entry fills worse (lower) than planned; a better fill is negative", () => {
    expect(measureSlippage(short({ entryPrice: 4099.8, plannedEntryPrice: 4100 })).entry).toBeCloseTo(2, 9);
    expect(measureSlippage(short({ entryPrice: 4100.2, plannedEntryPrice: 4100 })).entry).toBeCloseTo(-2, 9);
  });

  it("entry only: stop side is null and the per-side value is the entry slippage", () => {
    const m = measureSlippage(long({ entryPrice: 4100.1, plannedEntryPrice: 4100, exits: [{ price: 4110, contracts: 1, reason: "target" }] }));
    expect(m.stop).toBeNull();
    expect(m.perSide).toBeCloseTo(1, 9);
  });

  it("stop legs only: the spec example (long, stop 4095.0, fill 4094.8, tick 0.1) is +2 ticks", () => {
    const m = measureSlippage(long({ exits: [{ price: 4094.8, contracts: 1, reason: "stop" }] }));
    expect(m.entry).toBeNull();
    expect(m.stop).toBeCloseTo(2, 9);
    expect(m.perSide).toBeCloseTo(2, 9);
  });

  it("short stop exits slip upward", () => {
    expect(measureSlippage(short({ exits: [{ price: 4105.3, contracts: 1, reason: "stop" }] })).stop).toBeCloseTo(3, 9);
  });

  it("combines both sides as their mean (ticks per side)", () => {
    const t = long({ entryPrice: 4100.2, plannedEntryPrice: 4100, exits: [{ price: 4094.6, contracts: 1, reason: "stop" }] });
    expect(measureSlippage(t)).toMatchObject({ entry: expect.closeTo(2, 9), stop: expect.closeTo(4, 9) });
    expect(measuredSlippageTicks(t)).toBeCloseTo(3, 9);
  });

  it("is null when neither side can be measured", () => {
    expect(measuredSlippageTicks(long({ exits: [{ price: 4110, contracts: 1, reason: "target" }] }))).toBeNull();
    expect(measuredSlippageTicks(long())).toBeNull();
  });

  it("ignores non-stop exit reasons such as trailing and breakeven stops", () => {
    const t = long({ exits: [{ price: 4094.0, contracts: 1, reason: "trailing-stop" }, { price: 4094.0, contracts: 1, reason: "breakeven-stop" }], contracts: 2 });
    expect(measureSlippage(t).stop).toBeNull();
  });

  it("averages several stop legs weighted by quantity", () => {
    // 1 lot slips 1 tick, 3 lots slip 5 ticks: (1*1 + 3*5) / 4 = 4
    const t = long({
      contracts: 4,
      exits: [
        { price: 4094.9, contracts: 1, reason: "stop" },
        { price: 4094.5, contracts: 3, reason: "stop" },
      ],
    });
    expect(measureSlippage(t).stop).toBeCloseTo(4, 9);
  });

  it("only counts stop legs when mixed with target legs", () => {
    const t = long({
      contracts: 3,
      exits: [
        { price: 4110, contracts: 1, reason: "partial-target" },
        { price: 4094.8, contracts: 2, reason: "stop" },
      ],
    });
    expect(measureSlippage(t).stop).toBeCloseTo(2, 9);
  });
});
