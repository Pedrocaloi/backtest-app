import { describe, expect, it } from "vitest";
import { makeTrade } from "@/test/fixtures";
import {
  LOG_ON_TIME_MINUTES,
  PLAN_GRACE_MINUTES,
  applyPlanOnSave,
  describeLogTiming,
  describePlanChange,
  disciplineCategory,
  earlyExitContribution,
  isOpenTrade,
  minutesOpen,
  planFlags,
  planFromTrade,
  planNudges,
  plannedGrossR,
  deriveMainExitReason,
  planR,
  plannedRiskDollars,
  suggestLegReason,
} from "./plan";
import { isoToMarketTime, marketTimeToIso } from "./market-time";
import type { ExitReason, Trade } from "./types";

const T0 = "2025-03-10T14:45:00.000Z"; // 10:45 New York (EDT started 2025-03-09)
const at = (secondsAfter: number) => new Date(Date.parse(T0) + secondsAfter * 1000).toISOString();

/** An open long: entry 5000, stop 4995, target 5010, 2 contracts. */
const openTrade = (over: Partial<Trade> = {}) => makeTrade({ contracts: 2, takeProfit: 5010, exits: [], ...over });
const closedExit = (price = 5010, contracts = 2) => [{ price, contracts, time: "2025-03-10T10:10", reason: "target" as ExitReason }];

describe("applyPlanOnSave without freezing (duplicates)", () => {
  it("gives an open copy no plan, planChanges or loggedLive and resets an unset exit reason", () => {
    const planned = applyPlanOnSave(openTrade(), undefined, T0);
    expect(planned.exitReason).toBe("unset");
    const copy = applyPlanOnSave({ ...planned, id: "copy" }, undefined, at(3600), { freezePlan: false });
    expect(copy.plan).toBeUndefined();
    expect(copy.planChanges).toBeUndefined();
    expect("loggedLive" in copy).toBe(false);
    expect(copy.exitReason).toBe("manual");
  });

  it("does not freeze a plan for a legacy open trade or keep a closed trade's reason", () => {
    const legacy = applyPlanOnSave(openTrade({ exitReason: "manual" }), undefined, T0, { freezePlan: false });
    expect(legacy.plan).toBeUndefined();
    expect(legacy.exitReason).toBe("manual");
    const closed = applyPlanOnSave(makeTrade({ exits: closedExit(), exitReason: "target" }), undefined, T0, { freezePlan: false });
    expect(closed.exitReason).toBe("target");
    expect(closed.plan).toBeUndefined();
  });

  it("still freezes a plan on a normal first save", () => {
    expect(applyPlanOnSave(openTrade(), undefined, T0).plan).toBeDefined();
  });
});

describe("market time conversion", () => {
  it("converts an instant to naive exchange-local time and back", () => {
    expect(isoToMarketTime(T0)).toBe("2025-03-10T10:45");
    expect(marketTimeToIso("2025-03-10T10:45")).toBe(T0);
    expect(isoToMarketTime("2025-01-15T15:00:00.000Z")).toBe("2025-01-15T10:00"); // winter: UTC-5
    expect(marketTimeToIso("2025-01-15T10:00")).toBe("2025-01-15T15:00:00.000Z");
    expect(marketTimeToIso("not a time")).toBeNull();
  });

  it("maps the repeated autumn hour to its first occurrence (EDT) and round-trips the rest of that day", () => {
    expect(marketTimeToIso("2026-11-01T01:30")).toBe("2026-11-01T05:30:00.000Z"); // 01:30 EDT, not 01:30 EST
    expect(marketTimeToIso("2026-11-01T00:59")).toBe("2026-11-01T04:59:00.000Z");
    expect(marketTimeToIso("2026-11-01T02:00")).toBe("2026-11-01T07:00:00.000Z"); // EST again
    expect(isoToMarketTime("2026-11-01T07:00:00.000Z")).toBe("2026-11-01T02:00");
  });

  it("shifts a nonexistent spring-forward time forward by the gap", () => {
    expect(marketTimeToIso("2026-03-08T02:30")).toBe("2026-03-08T07:30:00.000Z"); // = 03:30 EDT
    expect(isoToMarketTime("2026-03-08T07:30:00.000Z")).toBe("2026-03-08T03:30");
    expect(marketTimeToIso("2026-03-08T01:59")).toBe("2026-03-08T06:59:00.000Z"); // still EST
    expect(marketTimeToIso("2026-03-08T03:00")).toBe("2026-03-08T07:00:00.000Z");
  });

  it("converts an ordinary summer time", () => {
    expect(marketTimeToIso("2026-07-15T09:30")).toBe("2026-07-15T13:30:00.000Z");
  });
});

describe("plan freezing", () => {
  it("freezes a plan and loggedLive when a new trade is saved open", () => {
    const saved = applyPlanOnSave(openTrade(), undefined, T0);
    expect(saved.loggedLive).toBe(true);
    expect(saved.plan).toEqual({ entryPrice: 5000, stopLoss: 4995, takeProfit: 5010, contracts: 2, loggedAt: T0, loggedAtMarket: "2025-03-10T10:45" });
    expect(saved.planChanges).toBeUndefined();
  });

  it("gives a plan without a target when the trade has none", () => {
    const saved = applyPlanOnSave(openTrade({ takeProfit: undefined }), undefined, T0);
    expect(saved.plan && "takeProfit" in saved.plan).toBe(false);
  });

  it("gives no plan to a trade created already closed, and strips a copied one", () => {
    const fresh = applyPlanOnSave(makeTrade({ exits: closedExit() , contracts: 2 }), undefined, T0);
    expect(fresh.plan).toBeUndefined();
    expect(fresh.loggedLive).toBeUndefined();
    const copy = applyPlanOnSave({ ...makeTrade({ exits: closedExit(), contracts: 2 }), plan: planFromTrade(openTrade(), T0), loggedLive: true, planChanges: [] }, undefined, T0);
    expect("plan" in copy || "loggedLive" in copy || "planChanges" in copy).toBe(false);
  });

  it("never adds a plan when editing a legacy trade, even one that is open", () => {
    const legacy = openTrade();
    const edited = applyPlanOnSave({ ...legacy, stopLoss: 4990, exits: closedExit() }, legacy, at(3600));
    expect(edited.plan).toBeUndefined();
    expect(edited.loggedLive).toBeUndefined();
    expect(edited.planChanges).toBeUndefined();
  });

  it("keeps plan, changes and loggedLive from the stored trade, not from the draft", () => {
    const stored = applyPlanOnSave(openTrade(), undefined, T0);
    const tampered: Trade = { ...stored, plan: { ...stored.plan!, stopLoss: 1 }, loggedLive: false };
    const saved = applyPlanOnSave(tampered, stored, at(3600));
    expect(saved.plan).toEqual(stored.plan);
    expect(saved.loggedLive).toBe(true);
  });
});

describe("grace window", () => {
  const stored = applyPlanOnSave(openTrade(), undefined, T0);

  it("is two minutes", () => expect(PLAN_GRACE_MINUTES).toBe(2));

  it("rewrites the plan for an edit at 1m59s and records nothing", () => {
    const saved = applyPlanOnSave({ ...stored, stopLoss: 4994, contracts: 3 }, stored, at(119));
    expect(saved.plan).toMatchObject({ stopLoss: 4994, contracts: 3, loggedAt: T0, loggedAtMarket: "2025-03-10T10:45" });
    expect(saved.planChanges).toBeUndefined();
  });

  it("appends a change for an edit at 2m01s and leaves the plan alone", () => {
    const saved = applyPlanOnSave({ ...stored, stopLoss: 4994 }, stored, at(121));
    expect(saved.plan).toEqual(stored.plan);
    expect(saved.planChanges).toEqual([{ field: "stopLoss", from: 4995, to: 4994, at: at(121), atMarket: isoToMarketTime(at(121)) }]);
  });

  it("treats exactly two minutes as still inside the window", () => {
    const saved = applyPlanOnSave({ ...stored, stopLoss: 4994 }, stored, at(120));
    expect(saved.plan?.stopLoss).toBe(4994);
    expect(saved.planChanges).toBeUndefined();
  });
});

describe("change log", () => {
  const stored = applyPlanOnSave(openTrade(), undefined, T0);
  const later = at(3600);

  it("writes one entry per changed field and none for unchanged ones", () => {
    const saved = applyPlanOnSave({ ...stored, entryPrice: 5001, stopLoss: 4993, takeProfit: 5012, contracts: 3 }, stored, later);
    expect(saved.planChanges?.map((c) => [c.field, c.from, c.to])).toEqual([
      ["entryPrice", 5000, 5001],
      ["stopLoss", 4995, 4993],
      ["takeProfit", 5010, 5012],
      ["contracts", 2, 3],
    ]);
    expect(applyPlanOnSave({ ...stored, setup: "other" }, stored, later).planChanges).toBeUndefined();
  });

  it("compares with the previously stored values, so a second edit logs only its own delta", () => {
    const first = applyPlanOnSave({ ...stored, stopLoss: 4993 }, stored, later);
    const second = applyPlanOnSave({ ...first, stopLoss: 4992 }, first, at(7200));
    expect(second.planChanges?.map((c) => [c.from, c.to])).toEqual([[4995, 4993], [4993, 4992]]);
    expect(second.plan).toEqual(stored.plan);
    const untouched = applyPlanOnSave({ ...second, notes: "x" }, second, at(9000));
    expect(untouched.planChanges).toHaveLength(2);
  });

  it("omits from / to when the target is set or removed", () => {
    const noTarget = applyPlanOnSave(openTrade({ takeProfit: undefined }), undefined, T0);
    const set = applyPlanOnSave({ ...noTarget, takeProfit: 5010 }, noTarget, later);
    expect(set.planChanges?.[0]).toEqual({ field: "takeProfit", to: 5010, at: later, atMarket: isoToMarketTime(later) });
    const removed = applyPlanOnSave({ ...stored, takeProfit: undefined }, stored, later);
    expect(removed.planChanges?.[0]).toEqual({ field: "takeProfit", from: 5010, at: later, atMarket: isoToMarketTime(later) });
  });
});

describe("derived flags", () => {
  const live = (over: Partial<Trade> = {}, nowIso = T0) => {
    const stored = applyPlanOnSave(openTrade(), undefined, nowIso);
    return { ...stored, entryTime: "2025-03-10T10:45", ...over } as Trade;
  };

  it("flags a widened and a tightened stop for a long", () => {
    expect(planFlags(live({ stopLoss: 4993 }))).toMatchObject({ stopWidened: true, stopTightened: false });
    expect(planFlags(live({ stopLoss: 4997 }))).toMatchObject({ stopWidened: false, stopTightened: true });
    expect(planFlags(live())).toMatchObject({ stopWidened: false, stopTightened: false });
  });

  it("flags a widened and a tightened stop for a short", () => {
    const short = (stopLoss: number) => {
      const stored = applyPlanOnSave(openTrade({ direction: "short", stopLoss: 5005, takeProfit: 4990 }), undefined, T0);
      return { ...stored, entryTime: "2025-03-10T10:45", stopLoss } as Trade;
    };
    expect(planFlags(short(5008))).toMatchObject({ stopWidened: true, stopTightened: false });
    expect(planFlags(short(5003))).toMatchObject({ stopWidened: false, stopTightened: true });
  });

  it("flags a moved target and an increased size", () => {
    expect(planFlags(live({ takeProfit: 5020 })).targetMoved).toBe(true);
    expect(planFlags(live({ takeProfit: undefined })).targetMoved).toBe(true);
    expect(planFlags(live()).targetMoved).toBe(false);
    expect(planFlags(live({ contracts: 3 })).sizeIncreased).toBe(true);
    expect(planFlags(live({ contracts: 1 })).sizeIncreased).toBe(false);
    expect(planFlags(live({ contracts: 2 })).sizeIncreased).toBe(false);
  });

  it("flags an early exit only for a closed trade whose main exit reason is manual", () => {
    const reasons: ExitReason[] = ["target", "stop", "breakeven-stop", "trailing-stop", "partial-target", "manual", "time-exit", "end-of-session", "invalidation"];
    for (const exitReason of reasons) {
      expect(planFlags(live({ exitReason, exits: closedExit() })).earlyExit, exitReason).toBe(exitReason === "manual");
    }
    expect(planFlags(live({ exitReason: "manual", exits: [] })).earlyExit).toBe(false); // still open
    const legacy = makeTrade({ exitReason: "manual", exits: closedExit(), contracts: 2 });
    expect(planFlags(legacy).earlyExit).toBe(false); // no plan
  });

  it("has no flags without a plan", () => {
    const f = planFlags(makeTrade({ exits: closedExit(), contracts: 2 }));
    expect(f).toMatchObject({ hasPlan: false, liveLogged: false, followedPlan: false, loggedOnTime: false, loggedOffsetMinutes: null });
  });

  it("follows the plan only when live-logged, on time and without widening, growing or an early exit", () => {
    const base = { exits: closedExit(), exitReason: "target" as ExitReason };
    expect(planFlags(live(base)).followedPlan).toBe(true);
    expect(planFlags(live({ ...base, stopLoss: 4997 })).followedPlan).toBe(true); // trailing is fine
    expect(planFlags(live({ ...base, stopLoss: 4993 })).followedPlan).toBe(false);
    expect(planFlags(live({ ...base, contracts: 3 })).followedPlan).toBe(false);
    expect(planFlags(live({ ...base, exitReason: "manual" })).followedPlan).toBe(false);
    expect(planFlags(live({ ...base, entryTime: "2025-03-10T10:00" })).followedPlan).toBe(false); // logged 45 min late
    expect(planFlags({ ...live(base), loggedLive: undefined }).followedPlan).toBe(false);
  });
});

describe("logged on time", () => {
  const withLog = (entryTime: string, loggedAtMarket: string) =>
    ({ ...makeTrade({ entryTime }), plan: { entryPrice: 5000, stopLoss: 4995, contracts: 1, loggedAt: T0, loggedAtMarket }, loggedLive: true }) as Trade;

  it("uses a five minute tolerance", () => expect(LOG_ON_TIME_MINUTES).toBe(5));

  it("accepts exactly five minutes either side and rejects six", () => {
    expect(planFlags(withLog("2025-03-10T10:45", "2025-03-10T10:50")).loggedOnTime).toBe(true);
    expect(planFlags(withLog("2025-03-10T10:45", "2025-03-10T10:40")).loggedOnTime).toBe(true);
    expect(planFlags(withLog("2025-03-10T10:45", "2025-03-10T10:51")).loggedOnTime).toBe(false);
    expect(planFlags(withLog("2025-03-10T10:45", "2025-03-10T10:39")).loggedOnTime).toBe(false);
  });

  it("reports late and early logging with a signed offset", () => {
    expect(planFlags(withLog("2025-03-10T10:45", "2025-03-10T11:15")).loggedOffsetMinutes).toBe(30);
    expect(planFlags(withLog("2025-03-10T10:45", "2025-03-10T10:30")).loggedOffsetMinutes).toBe(-15);
    expect(describeLogTiming(0)).toBe("Logged at entry");
    expect(describeLogTiming(5)).toBe("Logged at entry");
    expect(describeLogTiming(12)).toBe("Logged 12 min after entry");
    expect(describeLogTiming(-9)).toBe("Logged 9 min before entry");
  });

  it("works across midnight", () => {
    expect(planFlags(withLog("2025-03-10T23:58", "2025-03-11T00:02")).loggedOnTime).toBe(true);
    expect(planFlags(withLog("2025-03-11T00:02", "2025-03-10T23:58")).loggedOnTime).toBe(true);
    expect(planFlags(withLog("2025-03-10T23:58", "2025-03-11T00:20")).loggedOnTime).toBe(false);
    expect(planFlags(withLog("2025-03-10T23:58", "2025-03-11T00:02")).loggedOffsetMinutes).toBe(4);
  });
});

describe("early-exit R impact", () => {
  const early = (over: Partial<Trade> = {}): Trade => {
    const stored = applyPlanOnSave(openTrade(), undefined, T0); // plan 5000 / 4995 / 5010 -> 2R
    return { ...stored, entryTime: "2025-03-10T10:45", exits: closedExit(5003), exitReason: "manual", ...over } as Trade;
  };

  it("computes the plan's gross R from the plan for longs and shorts", () => {
    expect(plannedGrossR({ entryPrice: 5000, stopLoss: 4995, takeProfit: 5010 }, "long")).toBe(2);
    expect(plannedGrossR({ entryPrice: 5000, stopLoss: 5005, takeProfit: 4992.5 }, "short")).toBe(1.5);
    expect(plannedGrossR({ entryPrice: 5000, stopLoss: 4995 }, "long")).toBeNull();
    expect(plannedGrossR({ entryPrice: 5000, stopLoss: 5005, takeProfit: 5010 }, "long")).toBeNull(); // stop on the wrong side
  });

  it("reached-target: actual R minus the plan's gross R", () => {
    expect(earlyExitContribution(early({ postExit: "reached-target" }), 0.6)).toBeCloseTo(0.6 - 2);
  });

  it("reached-stop: actual R minus -1R", () => {
    expect(earlyExitContribution(early({ postExit: "reached-stop" }), -0.4)).toBeCloseTo(0.6);
    expect(earlyExitContribution(early({ postExit: "reached-stop" }), 0.3)).toBeCloseTo(1.3);
  });

  it("excludes neither, not-checked, missing answers, trades without a planned target and non-early exits", () => {
    expect(earlyExitContribution(early({ postExit: "neither" }), 0.6)).toBeNull();
    expect(earlyExitContribution(early({ postExit: "not-checked" }), 0.6)).toBeNull();
    expect(earlyExitContribution(early({ postExit: undefined }), 0.6)).toBeNull();
    expect(earlyExitContribution(early({ postExit: "reached-target", plan: { ...early().plan!, takeProfit: undefined } }), 0.6)).toBeNull();
    expect(earlyExitContribution(early({ postExit: "reached-target", exitReason: "target" }), 0.6)).toBeNull();
    expect(earlyExitContribution(early({ postExit: "reached-target" }), null)).toBeNull();
  });

  it("uses the plan, not the final target, even after the target moved", () => {
    expect(earlyExitContribution(early({ postExit: "reached-target", takeProfit: 5030 }), 0.5)).toBeCloseTo(0.5 - 2);
  });
});

describe("discipline category priority", () => {
  const live = (over: Partial<Trade>) => {
    const stored = applyPlanOnSave(openTrade(), undefined, T0);
    return { ...stored, entryTime: "2025-03-10T10:45", exits: closedExit(5010, over.contracts ?? 2), exitReason: "target", ...over } as Trade;
  };

  it("checks not live-logged, stop widened, early exit, size increased, logged late, then followed", () => {
    expect(disciplineCategory(makeTrade({ exits: closedExit(), contracts: 2 }))).toBe("not-live-logged");
    expect(disciplineCategory(live({ stopLoss: 4990, exitReason: "manual", contracts: 5, entryTime: "2025-03-10T08:00" }))).toBe("stop-widened");
    expect(disciplineCategory(live({ exitReason: "manual", contracts: 5, entryTime: "2025-03-10T08:00" }))).toBe("early-exit");
    expect(disciplineCategory(live({ contracts: 5, entryTime: "2025-03-10T08:00" }))).toBe("size-increased");
    expect(disciplineCategory(live({ entryTime: "2025-03-10T08:00" }))).toBe("logged-late");
    expect(disciplineCategory(live({}))).toBe("followed-plan");
  });
});

describe("wording and nudges", () => {
  it("describes plan changes with direction-aware labels and a time", () => {
    const stop = { field: "stopLoss" as const, from: 4095, to: 4092, at: T0, atMarket: "2025-03-10T10:42" };
    expect(describePlanChange(stop, "long", 0.1, "2025-03-10T10:30")).toBe("Stop widened 4095.0 → 4092.0 · 10:42");
    expect(describePlanChange({ ...stop, from: 4092, to: 4095 }, "long", 0.1, "2025-03-10T10:30")).toBe("Stop tightened 4092.0 → 4095.0 · 10:42");
    expect(describePlanChange({ ...stop, from: 4092, to: 4095 }, "short", 0.1, "2025-03-10T10:30")).toBe("Stop widened 4092.0 → 4095.0 · 10:42");
    expect(describePlanChange({ ...stop, atMarket: "2025-03-11T01:05" }, "long", 0.1, "2025-03-10T10:30")).toBe("Stop widened 4095.0 → 4092.0 · 2025-03-11 01:05");
    expect(describePlanChange({ field: "takeProfit", from: 4100, to: 4110, at: T0, atMarket: "2025-03-10T10:42" }, "long", 0.1, "2025-03-10T10:30")).toBe("Target moved 4100.0 → 4110.0 · 10:42");
    expect(describePlanChange({ field: "takeProfit", to: 4110, at: T0, atMarket: "2025-03-10T10:42" }, "long", 0.1, "2025-03-10T10:30")).toBe("Target set to 4110.0 · 10:42");
    expect(describePlanChange({ field: "contracts", from: 2, to: 3, at: T0, atMarket: "2025-03-10T10:42" }, "long", 0.1, "2025-03-10T10:30")).toBe("Size increased 2 → 3 · 10:42");
  });

  const plan = { entryPrice: 4100, stopLoss: 4095, contracts: 1, loggedAt: T0, loggedAtMarket: "2025-03-10T10:45" };
  const input = { plan, direction: "long" as const, stopLoss: 4095, exitReason: "target" as ExitReason, closed: true, tickSize: 0.1, nowIso: at(3600) };

  it("nudges about a widened stop with the exact wording, and about a manual close", () => {
    expect(planNudges(input)).toEqual([]);
    expect(planNudges({ ...input, stopLoss: 4092 })).toEqual(["This widens your stop from the plan (4095.0 → 4092.0). It will be recorded."]);
    expect(planNudges({ ...input, exitReason: "manual" })).toEqual([
      "Closing before your stop or target. It will be recorded as an early exit. Come back later and set what price did after you exited.",
    ]);
    expect(planNudges({ ...input, exitReason: "manual", closed: false })).toEqual([]);
  });

  it("stays silent without a plan and about the stop inside the grace window", () => {
    expect(planNudges({ ...input, plan: undefined, stopLoss: 4092, exitReason: "manual" })).toEqual([]);
    expect(planNudges({ ...input, stopLoss: 4092, nowIso: at(60) })).toEqual([]);
  });

  it("nudges to set the main exit reason while it is still unset, and only then", () => {
    expect(planNudges({ ...input, exitReason: "unset" })).toEqual(["Set the main exit reason so the discipline stats stay accurate."]);
    expect(planNudges({ ...input, exitReason: "unset", closed: false })).toEqual([]);
    expect(planNudges({ ...input, exitReason: "stop" })).toEqual([]);
  });

  it("computes the time open from naive times and never goes negative", () => {
    expect(minutesOpen("2025-03-10T09:30", "2025-03-10T11:44")).toBe(134);
    expect(minutesOpen("2025-03-10T09:30", "2025-03-13T13:30")).toBe(3 * 1440 + 240);
    expect(minutesOpen("2025-03-10T09:30", "2025-03-10T09:00")).toBe(0);
    expect(isOpenTrade(makeTrade({ contracts: 2, exits: [] }))).toBe(true);
    expect(isOpenTrade(makeTrade({ contracts: 2, exits: closedExit() }))).toBe(false);
  });
});

describe("exit reasons of planned trades", () => {
  it("saves a new open trade with its main exit reason unset, so a forgotten reason never reads as an early exit", () => {
    const saved = applyPlanOnSave(openTrade({ exitReason: "manual" }), undefined, T0);
    expect(saved.exitReason).toBe("unset");
    const closed = { ...saved, exits: closedExit(5003) };
    expect(planFlags(closed).earlyExit).toBe(false);
    expect(planFlags({ ...closed, exitReason: "manual" }).earlyExit).toBe(true);
    // a trade saved closed has no plan and keeps whatever reason it was given
    expect(applyPlanOnSave(makeTrade({ exitReason: "manual", exits: closedExit(5003, 1) }), undefined, T0).exitReason).toBe("manual");
  });

  it("suggests stop / target when a leg price equals the current stop / target", () => {
    expect(suggestLegReason(4995, 4995, 5010)).toBe("stop");
    expect(suggestLegReason(5010, 4995, 5010)).toBe("target");
    expect(suggestLegReason(5003, 4995, 5010)).toBeUndefined();
    expect(suggestLegReason(5010, 4995, undefined)).toBeUndefined();
    expect(suggestLegReason(NaN, 4995, 5010)).toBeUndefined();
  });

  it("uses the reason every leg shares as the main reason, only while the main reason is unset", () => {
    const legs = (...reasons: (ExitReason | undefined)[]) => reasons.map((reason) => ({ reason }));
    expect(deriveMainExitReason("unset", legs("target", "target"))).toBe("target");
    expect(deriveMainExitReason("unset", legs("stop"))).toBe("stop");
    expect(deriveMainExitReason("unset", legs("partial-target", "target"))).toBe("unset");
    expect(deriveMainExitReason("unset", legs("target", undefined))).toBe("unset");
    expect(deriveMainExitReason("unset", legs(undefined))).toBe("unset");
    expect(deriveMainExitReason("unset", [])).toBe("unset");
    expect(deriveMainExitReason("manual", legs("target", "target"))).toBe("manual");
  });
});

describe("planR (R on planned risk)", () => {
  const PV = 50; // ES: 12.5 / 0.25 dollars per point
  const plan = (over: Partial<NonNullable<Trade["plan"]>> = {}) => ({ entryPrice: 5000, stopLoss: 4995, contracts: 1, loggedAt: T0, loggedAtMarket: "2025-03-10T10:45", ...over });

  it("is net P&L over |entry - stop| x contracts x point value of the plan", () => {
    expect(plannedRiskDollars(plan(), PV)).toBe(250);
    expect(plannedRiskDollars(plan({ contracts: 2 }), PV)).toBe(500);
    expect(plannedRiskDollars(plan({ stopLoss: 5000 }), PV)).toBeNull();
  });

  it("reads a long loss on a widened stop as more than -1R", () => {
    // stop moved 4995 -> 4993 and hit: -7 points = -350 net. R on the final stop is -1, on the plan -1.4.
    expect(planR(plan(), -350, PV)).toBeCloseTo(-1.4, 9);
  });

  it("works for shorts (the plan stop is above the entry)", () => {
    expect(planR(plan({ stopLoss: 5005 }), -750, PV)).toBeCloseTo(-3, 9); // stopped 15 points against a 5-point plan
    expect(planR(plan({ stopLoss: 5005 }), 500, PV)).toBeCloseTo(2, 9);
  });

  it("reads a bigger size as more risk taken than planned", () => {
    // 2 contracts stopped at -5 points = -500 net; the plan risked 1 contract (250): -2R on plan, -1R on the final size
    expect(planR(plan(), -500, PV)).toBeCloseTo(-2, 9);
  });

  it("is null without a plan", () => {
    expect(planR(undefined, -350, PV)).toBeNull();
  });
});
