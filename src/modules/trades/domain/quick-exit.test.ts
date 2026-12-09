import { describe, expect, it } from "vitest";
import { buildQuickExit, quickExitBlocker } from "./quick-exit";

const base = { stopLoss: 4995, takeProfit: 5010, contracts: 3 };

describe("buildQuickExit", () => {
  it("stopped out: one full-size leg at the stop with reason stop", () => {
    expect(buildQuickExit({ ...base, kind: "stop", exits: [] })).toEqual([{ price: 4995, contracts: 3, reason: "stop" }]);
  });

  it("target hit: one full-size leg at the target with reason target", () => {
    expect(buildQuickExit({ ...base, kind: "target", exits: [] })).toEqual([{ price: 5010, contracts: 3, reason: "target" }]);
  });

  it("works for short trades (stop above, target below)", () => {
    const short = { stopLoss: 5005, takeProfit: 4990, contracts: 2 };
    expect(buildQuickExit({ ...short, kind: "stop", exits: [] })?.[0].price).toBe(5005);
    expect(buildQuickExit({ ...short, kind: "target", exits: [] })?.[0].price).toBe(4990);
  });

  it("replaces multiple legs and keeps the first leg time", () => {
    const exits = [
      { price: 5001, contracts: 1, time: "2025-03-10T10:05", reason: "partial-target" as const },
      { price: 5004, contracts: 2, time: "2025-03-10T10:20" },
    ];
    const legs = buildQuickExit({ ...base, kind: "target", exits });
    expect(legs).toEqual([{ price: 5010, contracts: 3, reason: "target", time: "2025-03-10T10:05" }]);
  });

  it("leaves time out when the first leg has none", () => {
    const legs = buildQuickExit({ ...base, kind: "stop", exits: [{ price: NaN, contracts: NaN }] });
    expect(legs).toEqual([{ price: 4995, contracts: 3, reason: "stop" }]);
    expect(legs?.[0]).not.toHaveProperty("time");
  });

  it("returns null when inputs are missing or invalid", () => {
    expect(buildQuickExit({ ...base, kind: "target", takeProfit: undefined, exits: [] })).toBeNull();
    expect(buildQuickExit({ ...base, kind: "stop", stopLoss: NaN, exits: [] })).toBeNull();
    expect(buildQuickExit({ ...base, kind: "stop", contracts: NaN, exits: [] })).toBeNull();
    expect(buildQuickExit({ ...base, kind: "stop", contracts: undefined, exits: [] })).toBeNull();
  });
});

describe("quickExitBlocker", () => {
  it("explains what is missing", () => {
    expect(quickExitBlocker({ ...base, kind: "stop" })).toBeNull();
    expect(quickExitBlocker({ ...base, kind: "stop", stopLoss: NaN })).toMatch(/stop loss/);
    expect(quickExitBlocker({ ...base, kind: "target", takeProfit: undefined })).toMatch(/take profit/);
    expect(quickExitBlocker({ ...base, kind: "target", contracts: NaN })).toMatch(/contracts/);
  });
});
