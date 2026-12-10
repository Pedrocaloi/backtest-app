import { describe, expect, it } from "vitest";
import { analyze, closedTrade, makeSession } from "@/test/fixtures";
import { analyzeTrades } from "./analyzed";
import { breakdown } from "./breakdowns";
import { EMPTY_FILTERS, applyFilters, filtersFromParams, filtersToParams, isFiltered } from "./filters";

const rows = analyze([
  closedTrade("a", "2025-03-10T09:45", 5010, { setup: "ORB", direction: "long", tags: ["x"] }),
  closedTrade("b", "2025-03-11T10:00", 4990, { setup: "VWAP", direction: "long", followedPlan: false }),
  closedTrade("c", "2025-03-12T18:30", 4990, { setup: "ORB", direction: "short", stopLoss: 5005, symbol: "NQ" }),
]);

describe("applyFilters", () => {
  it("returns everything for empty filters", () => {
    expect(applyFilters(rows, EMPTY_FILTERS)).toHaveLength(3);
  });

  it("filters by setup, direction and plan adherence", () => {
    expect(applyFilters(rows, { ...EMPTY_FILTERS, setups: ["ORB"] })).toHaveLength(2);
    expect(applyFilters(rows, { ...EMPTY_FILTERS, direction: "short" })).toHaveLength(1);
    expect(applyFilters(rows, { ...EMPTY_FILTERS, followedPlan: "no" }).map((r) => r.trade.id)).toEqual(["b"]);
  });

  it("filters by outcome and tag", () => {
    expect(applyFilters(rows, { ...EMPTY_FILTERS, outcome: "win" }).map((r) => r.trade.id)).toEqual(["a", "c"]);
    expect(applyFilters(rows, { ...EMPTY_FILTERS, tags: ["x"] }).map((r) => r.trade.id)).toEqual(["a"]);
  });

  it("uses the trading date, which rolls over at 18:00", () => {
    // c enters 2025-03-12 18:30 so its trading date is 2025-03-13
    expect(applyFilters(rows, { ...EMPTY_FILTERS, dateFrom: "2025-03-13" }).map((r) => r.trade.id)).toEqual(["c"]);
    expect(applyFilters(rows, { ...EMPTY_FILTERS, dateTo: "2025-03-12" }).map((r) => r.trade.id)).toEqual(["a", "b"]);
  });
});

describe("analyzed contract filter and P&L basis", () => {
  const cross = { symbol: "MGC", chartSymbol: "GC" };
  const mixed = analyze([
    closedTrade("x", "2025-03-10T09:45", 5010, { ...cross }),
    closedTrade("y", "2025-03-11T09:45", 5010, {}), // not cross-traded: analyzed contract is the symbol (ES)
  ]);

  it("filters by analyzed contract with a fallback to the executed symbol", () => {
    expect(applyFilters(mixed, { ...EMPTY_FILTERS, chartSymbols: ["GC"] }).map((r) => r.trade.id)).toEqual(["x"]);
    expect(applyFilters(mixed, { ...EMPTY_FILTERS, chartSymbols: ["ES"] }).map((r) => r.trade.id)).toEqual(["y"]);
  });

  it("syncs the basis and the analyzed filter with the URL", () => {
    const f = { ...EMPTY_FILTERS, basis: "analyzed" as const, chartSymbols: ["GC"] };
    const params = filtersToParams(f);
    expect(params.get("basis")).toBe("analyzed");
    expect(params.get("chart")).toBe("GC");
    expect(filtersFromParams(params)).toEqual(f);
    expect(filtersToParams(EMPTY_FILTERS).has("basis")).toBe(false);
    expect(filtersFromParams(new URLSearchParams("basis=bogus")).basis).toBe("executed");
  });

  it("does not count the basis as an active row filter", () => {
    expect(isFiltered({ ...EMPTY_FILTERS, basis: "analyzed" })).toBe(false);
    expect(isFiltered({ ...EMPTY_FILTERS, basis: "analyzed", chartSymbols: ["GC"] })).toBe(true);
  });
});

describe("filters <-> URL params", () => {
  it("round-trips", () => {
    const f = { ...EMPTY_FILTERS, sessionIds: ["s1", "s2"], dateFrom: "2025-01-01", direction: "long" as const, outcome: "loss" as const, tags: ["a", "b"] };
    expect(filtersFromParams(filtersToParams(f))).toEqual(f);
  });

  it("ignores invalid enum values", () => {
    const f = filtersFromParams(new URLSearchParams("dir=up&outcome=maybe&plan=idk"));
    expect(f).toEqual(EMPTY_FILTERS);
    expect(isFiltered(f)).toBe(false);
  });
});

describe("session type filter", () => {
  const legacy = makeSession({ id: "legacy", name: "Legacy" }); // no kind
  const bt = makeSession({ id: "bt", name: "BT", kind: "backtest" });
  const fw = makeSession({ id: "fw", name: "FW", kind: "forward", forward: { accountType: "sim" } });
  const sessions = [legacy, bt, fw];
  const trades = [
    closedTrade("l", "2025-03-10T09:45", 5010, { sessionId: "legacy" }),
    closedTrade("b", "2025-03-11T09:45", 5010, { sessionId: "bt" }),
    closedTrade("f", "2025-03-12T09:45", 5010, { sessionId: "fw" }),
  ];
  const all = analyzeTrades(trades, sessions);

  it("All keeps every session", () => {
    expect(applyFilters(all, EMPTY_FILTERS)).toHaveLength(3);
  });

  it("Backtest includes legacy sessions without kind", () => {
    expect(applyFilters(all, { ...EMPTY_FILTERS, sessionType: "backtest" }).map((r) => r.trade.id)).toEqual(["l", "b"]);
  });

  it("Forward keeps only forward sessions", () => {
    expect(applyFilters(all, { ...EMPTY_FILTERS, sessionType: "forward" }).map((r) => r.trade.id)).toEqual(["f"]);
  });

  it("round-trips through the URL as ?type= and counts as an active filter", () => {
    const f = { ...EMPTY_FILTERS, sessionType: "forward" as const };
    expect(filtersToParams(f).get("type")).toBe("forward");
    expect(filtersFromParams(new URLSearchParams("type=forward")).sessionType).toBe("forward");
    expect(filtersFromParams(new URLSearchParams("type=bogus")).sessionType).toBe("all");
    expect(filtersToParams(EMPTY_FILTERS).has("type")).toBe(false);
    expect(isFiltered(f)).toBe(true);
  });

  it("adds a Session type breakdown dimension", () => {
    const rows = breakdown(all, "sessionType");
    expect(rows.map((r) => [r.label, r.count])).toEqual([["Backtest", 2], ["Forward test", 1]]);
  });
});
