import { describe, expect, it } from "vitest";
import { analyzeTrades } from "@/modules/analytics/domain/analyzed";
import { computeDiscipline } from "@/modules/analytics/domain/discipline";
import { buildComparison, comparableStrategies, normalizeStrategyName } from "@/modules/analytics/domain/compare";
import { PRESET_BY_SYMBOL } from "@/modules/instruments/domain/instruments";
import { effectiveLogMode, logTradeHref } from "@/modules/sessions/domain/types";
import { applyPlanOnSave, planFlags } from "@/modules/trades/domain/plan";
import { marketTimeToIso } from "@/modules/trades/domain/market-time";
import { computeTradeMetrics } from "@/modules/trades/domain/trade-math";
import { validateTrade } from "@/modules/trades/domain/validation";
import type { Trade } from "@/modules/trades/domain/types";
import { makeSession, makeTrade, NOW } from "@/test/fixtures";
import { buildBackup, parseBackup, serializeBackup } from "./backup";
import { CSV_COLUMNS, PLAN_CSV_COLUMNS, parseTradesCsv, tradesToCsv, type CsvImportContext } from "./csv";
import { DEMO_SESSION_IDS, generateDemoData } from "./demo";

function ctx(): CsvImportContext {
  let n = 0;
  return { session: makeSession({ timeframes: ["5m"] }), getInstrument: (s) => PRESET_BY_SYMBOL.get(s), startTradeNumber: 1, newId: () => `new-${++n}`, nowIso: NOW };
}

const LOGGED = "2025-03-10T14:45:00.000Z"; // 10:45 New York

function liveTrade(over: Partial<Trade> = {}): Trade {
  const open = makeTrade({ id: "live1", contracts: 2, takeProfit: 5010, entryTime: "2025-03-10T10:45", exits: [], ...over });
  const stored = applyPlanOnSave(open, undefined, LOGGED);
  return { ...stored, exits: [{ price: 5003, contracts: 2, time: "2025-03-10T11:10", reason: "manual" }], exitReason: "manual", postExit: "reached-target" };
}

describe("CSV with live-logging columns", () => {
  it("round-trips the plan through plannedStop / plannedTarget / plannedContracts / loggedAt", () => {
    const original = liveTrade();
    const csv = tradesToCsv([original]);
    const header = csv.split("\n")[0].split(",");
    for (const c of PLAN_CSV_COLUMNS) expect(header).toContain(c);
    expect(header.slice(0, CSV_COLUMNS.length)).toEqual([...CSV_COLUMNS]);
    const r = parseTradesCsv(csv, ctx());
    expect(r.errors).toEqual([]);
    const t = r.trades[0];
    expect(t.loggedLive).toBe(true);
    expect(t.plan).toEqual({
      entryPrice: 5000, // the planned entry is the entry price
      stopLoss: 4995,
      takeProfit: 5010,
      contracts: 2,
      loggedAt: marketTimeToIso("2025-03-10T10:45"),
      loggedAtMarket: "2025-03-10T10:45",
    });
    expect(t.planChanges).toBeUndefined(); // changes live in the backup only
    expect(planFlags(t).loggedOnTime).toBe(true);
  });

  it("writes loggedAt as naive exchange-local time", () => {
    const csv = tradesToCsv([liveTrade()]);
    const [header, row] = csv.split("\n");
    const cols = header.split(",");
    expect(row.split(",")[cols.indexOf("loggedAt")]).toBe("2025-03-10T10:45");
  });

  it("keeps the exact legacy shape when no trade has a plan, and imports it without one", () => {
    const legacy = makeTrade({ exits: [{ price: 5010, contracts: 1, time: "2025-03-10T10:10", reason: "target" }] });
    const csv = tradesToCsv([legacy]);
    expect(csv.split("\n")[0].split(",")).toEqual([...CSV_COLUMNS]);
    const t = parseTradesCsv(csv, ctx()).trades[0];
    expect(t.plan).toBeUndefined();
    expect("loggedLive" in t).toBe(false);
  });

  it("defaults the exit reason to unset only for an open row that builds a plan", () => {
    const head = "symbol,direction,entryTime,entryPrice,contracts,stopLoss,takeProfit,loggedLive,plannedStop,plannedTarget,plannedContracts,loggedAt,exitPrice,exitReason";
    const r = parseTradesCsv(
      `${head}\nES,long,2025-03-10T10:45,5000,2,4995,5010,true,4995,5010,2,2025-03-10T10:45,,\nES,long,2025-03-10T10:45,5000,2,4995,5010,false,,,,,,\nES,long,2025-03-10T10:45,5000,2,4995,5010,false,,,,,,unset\nES,long,2025-03-10T10:45,5000,2,4995,5010,true,4995,5010,2,2025-03-10T10:45,5010,unset`,
      ctx(),
    );
    expect(r.errors).toEqual([]);
    expect(r.trades.map((t) => t.exitReason)).toEqual(["unset", "manual", "manual", "target"]);
    expect(r.trades[0].plan).toBeDefined();
    expect(r.trades[2].plan).toBeUndefined();
  });

  it("exports mixed data with empty plan cells for legacy rows", () => {
    const legacy = makeTrade({ id: "old", exits: [{ price: 5010, contracts: 1, time: "2025-03-10T10:10", reason: "target" }] });
    const r = parseTradesCsv(tradesToCsv([liveTrade(), legacy]), ctx());
    expect(r.errors).toEqual([]);
    expect(r.trades.map((t) => t.plan !== undefined)).toEqual([true, false]);
  });

  it("does not build a plan from a row that is not live-logged or lacks planned columns, and reports a bad loggedAt", () => {
    const head = "symbol,direction,entryTime,entryPrice,contracts,stopLoss,takeProfit,loggedLive,plannedStop,plannedTarget,plannedContracts,loggedAt";
    const ok = parseTradesCsv(`${head}\nES,long,2025-03-10T10:45,5000,2,4995,5010,false,4995,5010,2,2025-03-10T10:45\nES,long,2025-03-10T10:45,5000,2,4995,5010,true,,,,\nES,long,2025-03-10T10:45,5000,2,4995,5010,true,4994,,2,2025-03-10 10:46`, ctx());
    expect(ok.errors).toEqual([]);
    expect(ok.trades.map((t) => t.plan !== undefined)).toEqual([false, false, true]);
    expect(ok.trades[2].plan).toMatchObject({ stopLoss: 4994, contracts: 2, loggedAtMarket: "2025-03-10T10:46" });
    expect(ok.trades[2].plan && "takeProfit" in ok.trades[2].plan).toBe(false);
    const bad = parseTradesCsv(`${head}\nES,long,2025-03-10T10:45,5000,2,4995,5010,true,4995,5010,2,soon`, ctx());
    expect(bad.trades).toHaveLength(0);
    expect(bad.errors[0].messages.join(" ")).toContain("loggedAt");
  });
});

describe("backup with live-logging data", () => {
  it("carries plan, planChanges, loggedLive, defaultLogMode and the attachment stage", () => {
    const stored = liveTrade();
    const changed = applyPlanOnSave({ ...stored, stopLoss: 4993 }, stored, "2025-03-10T16:00:00.000Z");
    expect(changed.planChanges).toHaveLength(1);
    const session = makeSession({ id: "s1", defaultLogMode: "quick" });
    const text = serializeBackup(
      buildBackup({
        exportedAt: NOW,
        sessions: [session],
        trades: [changed],
        customInstruments: [],
        settings: null,
        attachments: [{ id: "a1", tradeId: changed.id, mimeType: "image/png", dataBase64: "AAEC", stage: "result" }, { id: "a2", tradeId: changed.id, mimeType: "image/png", dataBase64: "AAEC" }],
      }),
    );
    const parsed = parseBackup(text);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.backup.trades[0].plan).toEqual(changed.plan);
    expect(parsed.backup.trades[0].planChanges).toEqual(changed.planChanges);
    expect(parsed.backup.trades[0].loggedLive).toBe(true);
    expect(parsed.backup.sessions[0].defaultLogMode).toBe("quick");
    expect(parsed.backup.attachments.map((a) => a.stage)).toEqual(["result", undefined]);
  });

  it("imports old backups with none of the new fields", () => {
    const text = serializeBackup(buildBackup({ exportedAt: NOW, sessions: [makeSession()], trades: [makeTrade()], customInstruments: [], settings: null, attachments: [{ id: "a", tradeId: "t1", mimeType: "image/png", dataBase64: "AAEC" }] }));
    const parsed = parseBackup(text);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.backup.trades[0].plan).toBeUndefined();
    expect(parsed.backup.sessions[0].defaultLogMode).toBeUndefined();
    expect(parsed.backup.attachments[0].stage).toBeUndefined();
  });

  it("rejects a malformed plan", () => {
    const bad = JSON.parse(serializeBackup(buildBackup({ exportedAt: NOW, sessions: [makeSession()], trades: [liveTrade()], customInstruments: [], settings: null, attachments: [] })));
    bad.trades[0].plan.loggedAtMarket = "yesterday";
    expect(parseBackup(JSON.stringify(bad)).ok).toBe(false);
  });
});

describe("session log mode", () => {
  it("defaults to quick for forward sessions and full for backtests, unless the session says otherwise", () => {
    expect(effectiveLogMode(makeSession({ kind: "forward" }))).toBe("quick");
    expect(effectiveLogMode(makeSession({ kind: "backtest" }))).toBe("full");
    expect(effectiveLogMode(makeSession())).toBe("full");
    expect(effectiveLogMode(makeSession({ kind: "forward", defaultLogMode: "full" }))).toBe("full");
    expect(effectiveLogMode(makeSession({ defaultLogMode: "quick" }))).toBe("quick");
    expect(effectiveLogMode(undefined)).toBe("full");
  });

  it("builds the Log trade route for the effective mode", () => {
    expect(logTradeHref(makeSession({ id: "abc", kind: "forward" }))).toBe("/sessions/abc/trades/new?mode=quick");
    expect(logTradeHref(makeSession({ id: "abc" }))).toBe("/sessions/abc/trades/new");
  });
});

/**
 * R multiple and net P&L of the 43 closed forward demo trades for end date 2025-06-13, taken from the generator
 * BEFORE the live-logging discipline was added (trade number, R, net P&L). They must never move.
 */
const FORWARD_BASELINE: [number, number, number][] = [[1,-1.055,-316.5],[2,-1.0325,-247.8],[3,-1.055,-316.5],[4,-1.11,-199.8],[5,1.423171,350.1],[6,-0.56625,-135.9],[7,-0.025,-6.9],[8,1.98375,476.1],[9,-1.076667,-193.8],[10,1.939437,550.8],[11,-1.038333,-311.5],[12,-1.0325,-247.8],[13,2.478333,743.5],[14,-1.02875,-246.9],[15,1.981429,554.8],[16,-0.0075,-1.8],[17,1.333962,424.2],[18,1.481429,414.8],[19,-1.043333,-187.8],[20,-1.025,-282.9],[21,-1.01625,-243.9],[22,-1.018571,-285.2],[23,1.095,328.5],[24,-1.0575,-253.8],[25,-1.018571,-285.2],[26,1.956667,352.2],[27,-1.01831,-289.2],[28,1.481429,414.8],[29,-1.0575,-253.8],[30,1.724,517.2],[31,-0.846,-253.8],[32,1.575806,488.5],[33,1.7175,412.2],[34,1.578333,473.5],[35,-0.888235,-271.8],[36,1.128333,338.5],[37,-1.054098,-321.5],[38,-0.01,-1.8],[39,-1.036667,-279.9],[40,-1.047143,-293.2],[41,-1.043333,-187.8],[42,3.9675,952.2],[43,1.181429,330.8]];

describe("forward demo: live-logging discipline", () => {
  const demo = generateDemoData({ endDate: "2025-06-13", nowIso: NOW });
  const forward = demo.sessions.find((s) => s.id === DEMO_SESSION_IDS[3])!;
  const fTrades = demo.trades.filter((t) => t.sessionId === forward.id);
  const closed = fTrades.filter((t) => t.exits.length > 0);
  const open = fTrades.filter((t) => t.exits.length === 0);

  it("does not change the R or the P&L of any closed forward trade", () => {
    expect(closed).toHaveLength(FORWARD_BASELINE.length);
    for (const [num, r, pnl] of FORWARD_BASELINE) {
      const t = closed.find((x) => x.tradeNumber === num)!;
      const m = computeTradeMetrics(t, forward);
      expect(m.rMultiple!, `trade ${num} R`).toBeCloseTo(r, 5);
      expect(m.netPnl, `trade ${num} P&L`).toBeCloseTo(pnl, 1);
    }
  });

  it("gives every forward trade a plan, live-logged, and no other demo session one", () => {
    expect(fTrades.every((t) => t.loggedLive === true && t.plan !== undefined)).toBe(true);
    expect(demo.trades.filter((t) => t.sessionId !== forward.id).every((t) => t.plan === undefined && t.loggedLive === undefined)).toBe(true);
    for (const t of fTrades) expect(validateTrade(t).errors, t.id).toEqual({});
  });

  it("logs about 85% on time (0-3 minutes) and the rest 10-40 minutes late", () => {
    const offsets = closed.map((t) => planFlags(t).loggedOffsetMinutes!);
    const late = offsets.filter((o) => o >= 10);
    expect(offsets.every((o) => (o >= 0 && o <= 3) || (o >= 10 && o <= 40))).toBe(true);
    expect(late.length / offsets.length).toBeGreaterThan(0.08);
    expect(late.length / offsets.length).toBeLessThan(0.25);
  });

  it("widens about 15% of the stops with a matching plan change, the plan holding the original stop", () => {
    const widened = closed.filter((t) => planFlags(t).stopWidened);
    expect(widened.length / closed.length).toBeGreaterThan(0.08);
    expect(widened.length / closed.length).toBeLessThan(0.25);
    for (const t of widened) {
      // The final stop ends 20-40% wider than the planned stop distance (tick rounding adds a little slack).
      const planned = Math.abs(t.entryPrice - t.plan!.stopLoss);
      const final = Math.abs(t.entryPrice - t.stopLoss);
      const ratio = final / planned;
      expect(ratio).toBeGreaterThan(1.15);
      expect(ratio).toBeLessThan(1.45);
      expect(t.planChanges).toEqual([expect.objectContaining({ field: "stopLoss", from: t.plan!.stopLoss, to: t.stopLoss })]);
      expect((t.entryPrice - t.plan!.stopLoss) * (t.direction === "long" ? 1 : -1)).toBeGreaterThan(0);
    }
  });

  it("makes about 20% early exits that already exited between the stop and the target, with a mix of post-exit answers", () => {
    const early = closed.filter((t) => planFlags(t).earlyExit);
    expect(early.length / closed.length).toBeGreaterThan(0.12);
    expect(early.length / closed.length).toBeLessThan(0.3);
    const dir = (t: Trade) => (t.direction === "long" ? 1 : -1);
    for (const t of early) {
      for (const leg of t.exits) {
        expect(dir(t) * (leg.price - t.stopLoss)).toBeGreaterThan(0);
        expect(dir(t) * (t.takeProfit! - leg.price)).toBeGreaterThan(0);
      }
    }
    const answers = new Set(early.map((t) => t.postExit));
    for (const a of ["reached-target", "reached-stop", "neither"] as const) expect(answers.has(a), a).toBe(true);
  });

  it("adds 2 open trades on the end date that stay out of every statistic", () => {
    expect(open).toHaveLength(2);
    for (const t of open) {
      expect(t.entryTime.slice(0, 10)).toBe("2025-06-13");
      expect(t.exits).toEqual([]);
      expect(t.plan).toBeDefined();
      expect(t.loggedLive).toBe(true);
    }
    expect(analyzeTrades(fTrades, [forward])).toHaveLength(closed.length);
    expect(open.map((t) => t.tradeNumber)).toEqual([closed.length + 1, closed.length + 2]);
  });

  it("keeps opening trades from sitting in the future when the demo runs on the same day", () => {
    const same = generateDemoData({ endDate: "2025-06-13", nowIso: "2025-06-13T13:10:00.000Z" }); // 09:10 New York
    const fwd = same.trades.filter((t) => t.sessionId === forward.id && t.exits.length === 0);
    expect(fwd).toHaveLength(2);
    for (const t of fwd) expect(t.entryTime <= "2025-06-13T09:10").toBe(true);
  });

  it("produces non-zero discipline numbers and is deterministic", () => {
    const d = computeDiscipline(analyzeTrades(fTrades, [forward]));
    expect(d.liveLogged).toBe(closed.length);
    expect(d.stopWidened.hit).toBeGreaterThan(0);
    expect(d.earlyExit.hit).toBeGreaterThan(0);
    expect(d.loggedOnTime.hit).toBeLessThan(d.liveLogged);
    expect(d.earlyExitImpact.counted + d.earlyExitImpact.excluded).toBe(d.earlyExit.hit);
    expect(d.earlyExitImpact.netR).toBeLessThan(0);
    expect(generateDemoData({ endDate: "2025-06-13", nowIso: NOW })).toEqual(demo);
  });

  it("teaches the right lesson: the trades that kept the plan out-earn the rest, early exits cost R, every category is present", () => {
    const d = computeDiscipline(analyzeTrades(fTrades, [forward]));
    expect(d.expectancy.followed.expectancyR!).toBeGreaterThan(d.expectancy.notFollowed.expectancyR! + 0.5);
    expect(d.earlyExitImpact.netR).toBeLessThan(0);
    expect(d.stopTightened.hit).toBeGreaterThan(0);
    expect(d.stopWidened.hit).toBeGreaterThan(0);
    expect(d.beyondPlan.counted).toBe(d.stopWidened.hit);
    expect(d.beyondPlan.netR).toBeLessThan(0);
    const rowsOf = (t: Trade) => computeTradeMetrics(t, forward).rMultiple!;
    // widened stops sit on losing trades
    const widened = closed.filter((t) => planFlags(t).stopWidened);
    expect(widened.filter((t) => rowsOf(t) < -0.5).length / widened.length).toBeGreaterThanOrEqual(0.8);
    // early exits are small and mostly "price then reached the target"
    const early = closed.filter((t) => planFlags(t).earlyExit);
    expect(early.every((t) => Math.abs(rowsOf(t)) <= 1.0001)).toBe(true);
    expect(early.filter((t) => t.postExit === "reached-target").length / early.length).toBeGreaterThan(0.5);
  });

  it("keeps kept-plan expectancy above not-kept for 90 consecutive end dates", () => {
    const start = Date.UTC(2026, 11, 1);
    for (let i = 0; i < 90; i++) {
      const endDate = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
      const g = generateDemoData({ endDate, nowIso: NOW });
      const f = g.sessions.find((s) => s.id === DEMO_SESSION_IDS[3])!;
      const dd = computeDiscipline(analyzeTrades(g.trades.filter((t) => t.sessionId === f.id), [f]));
      expect(dd.expectancy.followed.expectancyR!, endDate).toBeGreaterThan(dd.expectancy.notFollowed.expectancyR!);
      expect(dd.earlyExitImpact.netR, endDate).toBeLessThan(0);
      expect(dd.stopTightened.hit, endDate).toBeGreaterThan(0);
    }
  }, 120_000);

  it("still pairs with the MGC backtest and reads Degraded", () => {
    const rows = analyzeTrades(demo.trades, demo.sessions);
    expect(comparableStrategies(rows, demo.sessions).map((o) => o.label)).toContain("Order Block + Fibo");
    const c = buildComparison(rows, demo.sessions, normalizeStrategyName("Order Block + Fibo"))!;
    expect(c.verdict.kind).toBe("degraded");
  });
});
