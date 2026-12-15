import { describe, expect, it } from "vitest";
import { analyze } from "@/test/fixtures";
import { rTrade } from "@/test/r-trades";
import { breakdown, mistakesCost, plannedRRBucket, riskSizeBucket } from "./breakdowns";

describe("breakdown", () => {
  const rows = analyze([
    rTrade("1", "2025-03-10T10:00", 2, { tradeNumber: 1, setup: "ORB", keyLevels: ["PDH", "VWAP"], mistakes: [], tags: ["a"] }),
    rTrade("2", "2025-03-10T11:00", -1, { tradeNumber: 2, setup: "ORB", keyLevels: ["PDH"], mistakes: ["fomo", "chased"], followedPlan: false }),
    rTrade("3", "2025-03-11T10:00", 1, { tradeNumber: 3, setup: "Fade", keyLevels: [], mistakes: ["fomo"], followedPlan: false }),
  ]);

  it("groups single-valued dimensions", () => {
    const r = breakdown(rows, "setup");
    const orb = r.find((x) => x.key === "ORB")!;
    expect(orb.count).toBe(2);
    expect(orb.wins).toBe(1);
    expect(orb.losses).toBe(1);
    expect(orb.winRate).toBe(0.5);
    expect(orb.netPnl).toBe(250);
    expect(orb.expectancy).toBe(125);
    expect(orb.expectancyR).toBe(0.5);
    expect(orb.totalR).toBe(1);
    expect(orb.profitFactor).toBe(2);
    expect(orb.lowSample).toBe(true);
    expect(r.find((x) => x.key === "Fade")!.profitFactor).toBe(Infinity);
  });

  it("counts a trade in every value of a multi-valued dimension; empty -> (none)", () => {
    const r = breakdown(rows, "keyLevels");
    expect(r.find((x) => x.key === "PDH")!.count).toBe(2);
    expect(r.find((x) => x.key === "VWAP")!.count).toBe(1);
    const none = r.find((x) => x.key === "(none)")!;
    expect(none.count).toBe(1);
    expect(r[r.length - 1].key).toBe("(none)");
    const total = r.reduce((s, x) => s + x.count, 0);
    expect(total).toBeGreaterThan(rows.length); // rows overlap
  });

  it("orders time dimensions naturally", () => {
    const wd = breakdown(rows, "weekday");
    expect(wd.map((x) => x.label)).toEqual(["Monday", "Tuesday"]);
    expect(breakdown(rows, "hour").map((x) => x.key)).toEqual(["10", "11"]);
  });

  it("buckets planned R:R and risk size", () => {
    expect(plannedRRBucket(null)).toBe("none");
    expect(plannedRRBucket(0.9)).toBe("<1");
    expect(plannedRRBucket(1)).toBe("1–2");
    expect(plannedRRBucket(2)).toBe("2–3");
    expect(plannedRRBucket(3)).toBe("3+");
    expect(riskSizeBucket(4)).toBe("≤4");
    expect(riskSizeBucket(5)).toBe("5–8");
    expect(riskSizeBucket(16)).toBe("9–16");
    expect(riskSizeBucket(17)).toBe("17–32");
    expect(riskSizeBucket(33)).toBe(">32");
    const r = breakdown(rows, "riskSize");
    expect(r).toHaveLength(1);
    expect(r[0].key).toBe("17–32"); // 20 ticks
    expect(breakdown(rows, "plannedRR")[0].key).toBe("none");
  });

  it("derives followedPlan and htf labels", () => {
    const f = breakdown(rows, "followedPlan");
    expect(f.map((x) => x.label)).toEqual(["Followed my rules", "Broke my rules"]);
  });
});

describe("mistakesCost", () => {
  it("reports per-mistake cost and net P&L if skipped", () => {
    const rows = analyze([
      rTrade("1", "2025-03-10T10:00", 2, { tradeNumber: 1 }),
      rTrade("2", "2025-03-10T11:00", -1, { tradeNumber: 2, mistakes: ["fomo", "chased"] }),
      rTrade("3", "2025-03-11T10:00", 1, { tradeNumber: 3, mistakes: ["fomo"] }),
    ]);
    const cost = mistakesCost(rows);
    const fomo = cost.find((c) => c.key === "fomo")!;
    expect(fomo.count).toBe(2);
    expect(fomo.netPnl).toBe(0);
    expect(fomo.netPnlIfSkipped).toBe(500);
    const chased = cost.find((c) => c.key === "chased")!;
    expect(chased.netPnl).toBe(-250);
    expect(chased.netPnlIfSkipped).toBe(750);
    expect(chased.totalR).toBe(-1);
    expect(cost[0].key).toBe("chased"); // worst first
  });
});

describe("breakdown: iteration 2 fields", () => {
  const cross = { symbol: "MGC", chartSymbol: "GC", chartInstrumentSnapshot: { tickSize: 0.25, tickValue: 12.5, commissionRT: 4.5 } };
  const rows = analyze([
    rTrade("1", "2025-03-10T10:00", 2, { tradeNumber: 1, ...cross, newsType: "cpi", emotionalState: "calm", postExit: "reached-target" }),
    rTrade("2", "2025-03-10T11:00", -1, { tradeNumber: 2, ...cross, newsType: "cpi", emotionalState: "anxious", postExit: "neither" }),
    rTrade("3", "2025-03-11T10:00", 1, { tradeNumber: 3 }), // not cross-traded, legacy trade without the new fields
    rTrade("4", "2025-03-11T11:00", -1, { tradeNumber: 4, emotionalState: "anxious" }),
  ]);

  it("reports the best and worst R per bucket", () => {
    const r = breakdown(rows, "emotionalState");
    const anxious = r.find((x) => x.key === "anxious")!;
    expect(anxious.maxR).toBe(-1);
    expect(anxious.minR).toBe(-1);
    const all = breakdown(rows, "setup");
    expect(all[0].maxR).toBe(2);
    expect(all[0].minR).toBe(-1);
  });

  it("chartSymbol falls back to the executed symbol", () => {
    const r = breakdown(rows, "chartSymbol");
    expect(r.find((x) => x.key === "GC")!.count).toBe(2);
    expect(r.find((x) => x.key === "ES")!.count).toBe(2); // legacy trades: the fixture symbol is ES
    expect(r.find((x) => x.key === "(none)")).toBeUndefined();
  });

  it("crossPair only exists for cross-traded trades", () => {
    const r = breakdown(rows, "crossPair");
    expect(r.find((x) => x.key === "GC → MGC")!.count).toBe(2);
    expect(r.find((x) => x.key === "(none)")!.count).toBe(2);
  });

  it("buckets missing optional fields as (none)", () => {
    const news = breakdown(rows, "newsType");
    expect(news.find((x) => x.key === "cpi")!.label).toBe("CPI");
    expect(news.find((x) => x.key === "(none)")!.count).toBe(2);
    const emo = breakdown(rows, "emotionalState");
    expect(emo.map((x) => x.label)).toEqual(["Calm", "Anxious", "(none)"]);
    const post = breakdown(rows, "postExit");
    expect(post.find((x) => x.key === "reached-target")!.label).toBe("Reached my original target");
    expect(post.find((x) => x.key === "(none)")!.count).toBe(2);
  });
});
