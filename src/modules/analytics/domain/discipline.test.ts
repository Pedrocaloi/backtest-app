import { describe, expect, it } from "vitest";
import { applyPlanOnSave } from "@/modules/trades/domain/plan";
import type { ExitReason, PostExit, Trade } from "@/modules/trades/domain/types";
import { analyze, makeTrade } from "@/test/fixtures";
import { breakdown, DIMENSION_BY_ID } from "./breakdowns";
import { computeDiscipline } from "./discipline";

const LOGGED = "2025-03-10T14:45:00.000Z"; // 10:45 New York

/**
 * A closed live-logged long: planned 5000 / 4995 / 5010 x1. The entry time decides whether it was logged on time
 * (the plan is logged at 10:45 New York).
 */
function live(id: string, exit: number, over: Partial<Trade> = {}, exitReason: ExitReason = "target", postExit?: PostExit): Trade {
  const stored = applyPlanOnSave(makeTrade({ id, takeProfit: 5010, exits: [] }), undefined, LOGGED);
  return {
    ...stored,
    entryTime: "2025-03-10T10:45",
    exits: [{ price: exit, contracts: stored.contracts, time: "2025-03-10T11:10", reason: exitReason }],
    exitReason,
    ...(postExit ? { postExit } : {}),
    ...over,
  };
}

const sample = (): Trade[] => [
  live("followed", 5010), // +2R
  live("widened", 4993, { stopLoss: 4993 }, "stop"), // -1R on the final stop
  live("early-target", 5003, {}, "manual", "reached-target"), // +0.6R vs +2R -> -1.4
  live("early-stop", 4998, {}, "manual", "reached-stop"), // -0.4R vs -1R -> +0.6
  live("early-unknown", 5002, {}, "manual", "neither"), // +0.4R, excluded from the impact
  live("late", 5005, { entryTime: "2025-03-10T09:00" }), // +1R, logged 1h45 after entry
  makeTrade({ id: "legacy", takeProfit: 5010, exits: [{ price: 5005, contracts: 1, time: "2025-03-10T10:30" }] }), // +1R, never live-logged
];

describe("computeDiscipline", () => {
  const stats = computeDiscipline(analyze(sample()));

  it("counts live-logged trades and their share of the closed trades", () => {
    expect(stats.closed).toBe(7);
    expect(stats.liveLogged).toBe(6);
    expect(stats.liveLoggedPct).toBeCloseTo(6 / 7);
  });

  it("measures every flag over the live-logged trades", () => {
    expect(stats.loggedOnTime).toMatchObject({ hit: 5, of: 6 });
    expect(stats.stopWidened).toMatchObject({ hit: 1, of: 6 });
    expect(stats.stopWidened.pct).toBeCloseTo(1 / 6);
    expect(stats.stopTightened).toMatchObject({ hit: 0, of: 6 });
    expect(stats.sizeIncreased).toMatchObject({ hit: 0, of: 6 });
    expect(stats.earlyExit).toMatchObject({ hit: 3, of: 6 });
    expect(stats.followedPlan).toMatchObject({ hit: 1, of: 6 });
  });

  it("sums the early-exit R impact over known outcomes and reports the excluded ones", () => {
    expect(stats.earlyExitImpact.netR).toBeCloseTo(-1.4 + 0.6);
    expect(stats.earlyExitImpact.counted).toBe(2);
    expect(stats.earlyExitImpact.excluded).toBe(1);
  });

  it("compares expectancy of trades that followed the plan with the rest of the live-logged ones", () => {
    expect(stats.expectancy.followed).toEqual({ n: 1, expectancyR: expect.closeTo(2, 6) });
    expect(stats.expectancy.notFollowed.n).toBe(5);
    expect(stats.expectancy.notFollowed.expectancyR).toBeCloseTo((-1 + 0.6 - 0.4 + 0.4 + 1) / 5);
  });

  it("sums R on planned risk minus R over stop-widened and size-increased trades", () => {
    // widened: -350 net over a 5-point plan risk ($250) = -1.4R on plan vs -1R on the final stop
    expect(stats.beyondPlan.counted).toBe(1);
    expect(stats.beyondPlan.netR).toBeCloseTo(-0.4, 6);
    const sized = computeDiscipline(analyze([live("sized", 4995, { contracts: 2, exits: [{ price: 4995, contracts: 2, time: "2025-03-10T11:10" }] }, "stop")]));
    // 2 contracts stopped at -5pts = -500 net; plan risk is 1 contract x 5pts = 250 -> -2R on plan, -1R on the final size
    expect(sized.beyondPlan.counted).toBe(1);
    expect(sized.beyondPlan.netR).toBeCloseTo(-1, 6);
  });

  it("is empty and null-safe without live-logged trades", () => {
    const empty = computeDiscipline(analyze([sample()[6]]));
    expect(empty.liveLogged).toBe(0);
    expect(empty.liveLoggedPct).toBe(0);
    expect(empty.followedPlan.pct).toBeNull();
    expect(empty.expectancy.followed).toEqual({ n: 0, expectancyR: null });
    expect(empty.beyondPlan).toEqual({ netR: 0, counted: 0 });
    expect(computeDiscipline([]).liveLoggedPct).toBeNull();
  });
});

describe("Discipline breakdown dimension", () => {
  const rows = analyze(sample());
  const def = DIMENSION_BY_ID.get("discipline")!;

  it("assigns every trade exactly one category", () => {
    for (const r of rows) expect(def.keys(r)).toHaveLength(1);
    expect(breakdown(rows, "discipline").reduce((s, r) => s + r.count, 0)).toBe(rows.length);
  });

  it("picks the first matching category in priority order and lists them in that order", () => {
    const byKey = Object.fromEntries(rows.map((r) => [r.trade.id, def.keys(r)[0]]));
    expect(byKey).toEqual({
      followed: "followed-plan",
      widened: "stop-widened",
      "early-target": "early-exit",
      "early-stop": "early-exit",
      "early-unknown": "early-exit",
      late: "logged-late",
      legacy: "not-live-logged",
    });
    expect(breakdown(rows, "discipline").map((r) => r.label)).toEqual(["Not live-logged", "Stop widened", "Early exit", "Logged late", "Kept plan"]);
  });

  it("lets a trade that is both widened and an early exit fall in the earlier category", () => {
    const both = analyze([live("both", 4999, { stopLoss: 4993 }, "manual")]);
    expect(def.keys(both[0])).toEqual(["stop-widened"]);
    const sized = analyze([live("sized", 5010, { contracts: 2, exits: [{ price: 5010, contracts: 2, time: "2025-03-10T11:10" }] })]);
    expect(def.keys(sized[0])).toEqual(["size-increased"]);
  });
});
