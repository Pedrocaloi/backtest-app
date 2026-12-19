import { describe, expect, it } from "vitest";
import { analyzeTrades } from "@/modules/analytics/domain/analyzed";
import { computeMetrics } from "@/modules/analytics/domain/metrics";
import { buildComparison, comparableStrategies, normalizeStrategyName } from "@/modules/analytics/domain/compare";
import { measureSlippage } from "@/modules/trades/domain/slippage";
import { PRESET_BY_SYMBOL, isOnTick } from "@/modules/instruments/domain/instruments";
import { DEFAULT_SETTINGS, sessionKind } from "@/modules/sessions/domain/types";
import { breakdown } from "@/modules/analytics/domain/breakdowns";
import { isCrossTraded } from "@/modules/trades/domain/trade-math";
import { validateTrade } from "@/modules/trades/domain/validation";
import { makeSession, makeTrade, NOW } from "@/test/fixtures";
import { base64ToBytes, buildBackup, bytesToBase64, parseBackup, serializeBackup } from "./backup";
import { planMerge, type ExistingState } from "./merge";
import { csvTemplate, CSV_COLUMNS, parseTradesCsv, tradesToCsv, type CsvImportContext } from "./csv";
import { DEMO_SESSION_IDS, generateDemoData, isDemoSession, replaceDemoData } from "./demo";

function ctx(over: Partial<CsvImportContext> = {}): CsvImportContext {
  let n = 0;
  return {
    session: makeSession({ timeframes: ["5m"] }),
    getInstrument: (s) => PRESET_BY_SYMBOL.get(s),
    startTradeNumber: 1,
    newId: () => `new-${++n}`,
    nowIso: NOW,
    ...over,
  };
}

const HEADER = "symbol,direction,entryTime,exitTime,entryPrice,exitPrice,contracts,stopLoss,takeProfit,maePrice,mfePrice,setup,keyLevels,mistakes,followedPlan,confidence";

describe("CSV", () => {
  it("has the specified columns", () => {
    expect(CSV_COLUMNS.join(",")).toBe(
      "symbol,chartSymbol,direction,entryTime,exitTime,entryPrice,exitPrice,contracts,stopLoss,takeProfit,maePrice,mfePrice,commission,slippageTicks,entryType,setup,setupGrade,marketSession,marketCondition,dayType,openType,htfBias,locationVsValue,locationVsVwap,keyLevels,orderFlowSignals,exitReason,followedPlan,mistakes,confidence,tags,notes,plannedEntryPrice",
    );
  });

  it("parses a valid row with defaults and pipe-separated lists", () => {
    const text = `${HEADER}\nES,long,2025-03-10 09:45,2025-03-10T10:10,5000,5010,2,4995,5010,4998,5012,ORB,PDH|VWAP,fomo|chased,false,4`;
    const r = parseTradesCsv(text, ctx());
    expect(r.errors).toEqual([]);
    expect(r.trades).toHaveLength(1);
    const t = r.trades[0];
    expect(t.entryTime).toBe("2025-03-10T09:45");
    expect(t.marketSession).toBe("ny-am"); // derived from time
    expect(t.keyLevels).toEqual(["PDH", "VWAP"]);
    expect(t.mistakes).toEqual(["fomo", "chased"]);
    expect(t.followedPlan).toBe(false);
    expect(t.confidence).toBe(4);
    expect(t.exits).toEqual([{ price: 5010, contracts: 2, time: "2025-03-10T10:10", reason: "target" }]);
    expect(t.exitReason).toBe("target");
    expect(t.instrumentSnapshot).toEqual({ tickSize: 0.25, tickValue: 12.5 });
    expect(t.tradeNumber).toBe(1);
    expect(t.sessionId).toBe("s1");
    expect(validateTrade(t).ok).toBe(true);
  });

  it("reports invalid rows with reasons and keeps valid ones", () => {
    const text = [
      HEADER,
      "ES,long,2025-03-10T09:45,,5000,5010,1,4995,,,,ORB,,,,",
      "ES,long,2025-03-10T09:45,,5000,5010,1,5001,,,,ORB,,,,", // stop above entry
      "XX,long,2025-03-10T09:45,,5000,5010,1,4995,,,,ORB,,,,", // unknown symbol
      "ES,sideways,not-a-date,,abc,5010,1,4995,,,,ORB,,,,",
      "ES,short,2025-03-10T09:45,2025-03-10T09:00,5000,4990,1,5005,,,,ORB,,,,", // exit before entry
      "ES,long,2025-03-10T10:45,,5000,,1,4995,,,,ORB,,,,", // open trade is valid
    ].join("\n");
    const r = parseTradesCsv(text, ctx());
    expect(r.totalRows).toBe(6);
    expect(r.trades).toHaveLength(2);
    expect(r.trades.map((t) => t.tradeNumber)).toEqual([1, 2]);
    // File lines (the header is line 1): the first data row, on line 2, is valid.
    expect(r.errors.map((e) => e.row)).toEqual([3, 4, 5, 6]);
    expect(r.errors[0].messages.join(" ")).toMatch(/below entry/);
    expect(r.errors[1].messages.join(" ")).toMatch(/unknown instrument/);
    expect(r.errors[2].messages.join(" ")).toMatch(/direction/);
    expect(r.errors[2].messages.join(" ")).toMatch(/entryTime/);
    expect(r.errors[2].messages.join(" ")).toMatch(/entryPrice/);
    expect(r.errors[3].messages.join(" ")).toMatch(/before entry/);
    expect(r.trades[1].exits).toEqual([]);
  });

  it("reports missing required columns", () => {
    const r = parseTradesCsv("symbol,direction\nES,long", ctx());
    expect(r.missingColumns).toContain("entryPrice");
    expect(r.trades).toHaveLength(0);
  });

  it("round-trips through tradesToCsv", () => {
    const original = makeTrade({
      exits: [{ price: 5010, contracts: 1, time: "2025-03-10T10:10", reason: "target" }],
      exitTime: "2025-03-10T10:10",
      takeProfit: 5010,
      keyLevels: ["PDH", "POC"],
      mistakes: ["fomo"],
      tags: ["x", "y"],
      notes: 'Said "hello", then left',
      maePrice: 4998,
      mfePrice: 5011,
      commission: 4.5,
    });
    const csv = tradesToCsv([original]);
    const r = parseTradesCsv(csv, ctx());
    expect(r.errors).toEqual([]);
    const t = r.trades[0];
    expect(t.entryPrice).toBe(original.entryPrice);
    expect(t.exits[0].price).toBe(5010);
    expect(t.keyLevels).toEqual(["PDH", "POC"]);
    expect(t.tags).toEqual(["x", "y"]);
    expect(t.notes).toBe('Said "hello", then left');
    expect(t.commission).toBe(4.5);
    expect(t.maePrice).toBe(4998);
  });

  it("imports chartSymbol and freezes the analyzed contract snapshot from presets", () => {
    const text = `${HEADER},chartSymbol\nMGC,long,2025-03-10 09:45,2025-03-10T10:10,4200,4204,2,4196,4204,,,London OB,,,true,3,GC`;
    const r = parseTradesCsv(text, ctx({ session: makeSession({ instruments: ["MGC"], defaultSymbol: "MGC" }) }));
    expect(r.errors).toEqual([]);
    const t = r.trades[0];
    expect(t.symbol).toBe("MGC");
    expect(t.chartSymbol).toBe("GC");
    expect(t.instrumentSnapshot).toEqual({ tickSize: 0.1, tickValue: 1 });
    expect(t.chartInstrumentSnapshot).toEqual({ tickSize: 0.1, tickValue: 10, commissionRT: 4.5 });
    expect(isCrossTraded(t)).toBe(true);
  });

  it("rejects an unknown analyzed contract and ignores a chartSymbol equal to the symbol", () => {
    const bad = parseTradesCsv(`${HEADER},chartSymbol\nES,long,2025-03-10T09:45,,5000,5010,1,4995,,,,ORB,,,,,XX`, ctx());
    expect(bad.trades).toHaveLength(0);
    expect(bad.errors[0].messages.join(" ")).toMatch(/analyzed instrument/);
    const same = parseTradesCsv(`${HEADER},chartSymbol\nES,long,2025-03-10T09:45,,5000,5010,1,4995,,,,ORB,,,,,ES`, ctx());
    expect(same.trades[0].chartSymbol).toBeUndefined();
    expect(same.trades[0].chartInstrumentSnapshot).toBeUndefined();
  });

  it("round-trips chartSymbol through tradesToCsv; files without the column still import", () => {
    const original = makeTrade({
      symbol: "MES",
      instrumentSnapshot: { tickSize: 0.25, tickValue: 1.25 },
      chartSymbol: "ES",
      chartInstrumentSnapshot: { tickSize: 0.25, tickValue: 12.5, commissionRT: 4.5 },
      exits: [{ price: 5010, contracts: 1 }],
    });
    const csv = tradesToCsv([original]);
    const back = parseTradesCsv(csv, ctx({ session: makeSession({ instruments: ["MES"], defaultSymbol: "MES" }) }));
    expect(back.errors).toEqual([]);
    expect(back.trades[0].chartSymbol).toBe("ES");
    expect(back.trades[0].chartInstrumentSnapshot?.tickValue).toBe(12.5);
    const legacy = parseTradesCsv(`${HEADER}\nES,long,2025-03-10T09:45,,5000,5010,1,4995,,,,ORB,,,,`, ctx());
    expect(legacy.errors).toEqual([]);
    expect(legacy.trades[0].chartSymbol).toBeUndefined();
  });

  it("the template parses cleanly", () => {
    const r = parseTradesCsv(csvTemplate(), ctx());
    expect(r.errors).toEqual([]);
    expect(r.trades).toHaveLength(1);
  });
});

describe("backup", () => {
  const session = makeSession();
  const trade = makeTrade({ exits: [{ price: 5005, contracts: 1 }] });
  const backup = buildBackup({
    exportedAt: NOW,
    sessions: [session],
    trades: [trade],
    customInstruments: [],
    settings: DEFAULT_SETTINGS,
    attachments: [{ id: "a1", tradeId: "t1", mimeType: "image/png", dataBase64: "AAEC" }],
  });

  it("round-trips through JSON with validation", () => {
    const parsed = parseBackup(serializeBackup(backup));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.backup.app).toBe("backtest-journal");
      expect(parsed.backup.version).toBe(1);
      expect(parsed.backup.trades[0].id).toBe("t1");
      expect(parsed.backup.attachments[0].dataBase64).toBe("AAEC");
    }
  });

  it("imports an old-format backup that has none of the iteration 2 fields", () => {
    const old = JSON.parse(serializeBackup(backup));
    for (const t of old.trades) {
      delete t.chartSymbol;
      delete t.chartInstrumentSnapshot;
      delete t.newsType;
      delete t.emotionalState;
      delete t.postExit;
    }
    for (const sess of old.sessions) delete sess.crossTrading;
    const parsed = parseBackup(JSON.stringify(old));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.backup.trades[0].chartSymbol).toBeUndefined();
      expect(parsed.backup.sessions[0].crossTrading).toBeUndefined();
      const [row] = analyzeTrades(parsed.backup.trades, parsed.backup.sessions);
      expect(row.m.netPnl).toBe(250);
      expect(breakdown([row], "emotionalState")[0].key).toBe("(none)");
    }
  });

  it("keeps the iteration 2 fields through a backup round trip", () => {
    const rich = buildBackup({
      exportedAt: NOW,
      sessions: [makeSession({ instruments: ["MGC"], defaultSymbol: "MGC", crossTrading: { enabled: true, chartSymbol: "GC", executionSymbol: "MGC" } })],
      trades: [
        makeTrade({
          symbol: "MGC",
          instrumentSnapshot: { tickSize: 0.1, tickValue: 1 },
          chartSymbol: "GC",
          chartInstrumentSnapshot: { tickSize: 0.1, tickValue: 10, commissionRT: 4.5 },
          newsType: "cpi",
          emotionalState: "anxious",
          postExit: "reached-target",
          mistakes: ["my-own-mistake"],
        }),
      ],
      customInstruments: [{ symbol: "XYZ", name: "x", exchange: "CME", category: "other", tickSize: 1, tickValue: 1, isMicro: false, defaultCommissionRT: 0, isCustom: true, family: "gold" }],
      settings: null,
      attachments: [],
    });
    const parsed = parseBackup(serializeBackup(rich));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const t = parsed.backup.trades[0];
      expect(t.chartSymbol).toBe("GC");
      expect(t.chartInstrumentSnapshot).toEqual({ tickSize: 0.1, tickValue: 10, commissionRT: 4.5 });
      expect(t.newsType).toBe("cpi");
      expect(t.emotionalState).toBe("anxious");
      expect(t.postExit).toBe("reached-target");
      expect(t.mistakes).toEqual(["my-own-mistake"]);
      expect(parsed.backup.sessions[0].crossTrading).toEqual({ enabled: true, chartSymbol: "GC", executionSymbol: "MGC" });
      expect(parsed.backup.customInstruments[0].family).toBe("gold");
    }
  });

  it("rejects foreign or broken files", () => {
    expect(parseBackup("{nope").ok).toBe(false);
    expect(parseBackup('{"app":"other"}').ok).toBe(false);
    const broken = JSON.parse(serializeBackup(backup));
    broken.trades[0].direction = "sideways";
    const r = parseBackup(JSON.stringify(broken));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/trades/);
  });

  const empty: ExistingState = { sessions: [], trades: [], attachments: [], instrumentSymbols: new Set() };
  // The backup's attachments carry no times (an old export), so their bytes are irrelevant here.
  const incoming = {
    sessions: backup.sessions,
    trades: backup.trades,
    attachments: backup.attachments,
    customInstruments: backup.customInstruments,
  };

  it("merge leaves records with the same updatedAt alone, adds what is new and drops nothing", () => {
    const plan = planMerge(
      { ...empty, sessions: [session], trades: [{ id: "t1", sessionId: "s1", tradeNumber: 1, createdAt: NOW, updatedAt: NOW }] },
      incoming,
    );
    expect(plan.writes.sessions).toHaveLength(0);
    expect(plan.writes.trades).toHaveLength(0);
    expect(plan.totals.added.sessions + plan.totals.updated.sessions).toBe(0);
    expect(plan.sessions[0].trades.unchanged).toBe(1);
    expect(plan.writes.attachments).toHaveLength(1); // trade t1 already exists locally, so its new attachment is kept
    expect(plan.deletes).toEqual({ tradeIds: [], attachmentIds: [] });

    const fresh = planMerge(empty, incoming);
    expect(fresh.writes.sessions).toHaveLength(1);
    expect(fresh.writes.trades).toHaveLength(1);
    expect(fresh.writes.attachments).toHaveLength(1);
  });

  it("merge keeps new trades whose session already exists", () => {
    const plan = planMerge({ ...empty, sessions: [session] }, incoming);
    expect(plan.writes.trades).toHaveLength(1);
    expect(plan.writes.attachments).toHaveLength(1);
  });

  it("keeps the optional screenshot updatedAt through a backup, and old backups without it still import", () => {
    const withTime = buildBackup({
      exportedAt: NOW,
      sessions: [],
      trades: [],
      customInstruments: [],
      settings: null,
      attachments: [{ id: "a1", tradeId: "t1", mimeType: "image/png", dataBase64: "AAEC", createdAt: NOW, updatedAt: "2025-02-01T00:00:00.000Z" }],
    });
    const back = parseBackup(serializeBackup(withTime));
    expect(back.ok && back.backup.attachments[0].updatedAt).toBe("2025-02-01T00:00:00.000Z");
    const old = parseBackup(serializeBackup(backup));
    expect(old.ok && old.backup.attachments[0].updatedAt).toBeUndefined();
  });

  it("reports a backup from a newer version of the app", () => {
    const future = JSON.parse(serializeBackup(backup));
    future.version = 99;
    const r = parseBackup(JSON.stringify(future));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("newer-version");
  });

  it("encodes and decodes base64", () => {
    const bytes = new Uint8Array(70000).map((_, i) => i % 256);
    const back = base64ToBytes(bytesToBase64(bytes));
    expect(back.length).toBe(bytes.length);
    expect(back[69999]).toBe(bytes[69999]);
    expect(Array.from(base64ToBytes("AAEC"))).toEqual([0, 1, 2]);
  });
});

describe("demo data", () => {
  const demo = generateDemoData({ endDate: "2025-06-13", nowIso: NOW });

  it("is deterministic", () => {
    const again = generateDemoData({ endDate: "2025-06-13", nowIso: NOW });
    expect(again).toEqual(demo);
  });

  it("creates the four flagged sessions with realistic sizes", () => {
    expect(demo.sessions.map((s) => s.id)).toEqual([...DEMO_SESSION_IDS]);
    expect(demo.sessions.every((s) => s.isDemo)).toBe(true);
    const mgc = demo.trades.filter((t) => t.sessionId === DEMO_SESSION_IDS[0]);
    const es = demo.trades.filter((t) => t.sessionId === DEMO_SESSION_IDS[1]);
    const nq = demo.trades.filter((t) => t.sessionId === DEMO_SESSION_IDS[2]);
    expect(mgc.length).toBeGreaterThan(150);
    expect(mgc.length).toBeLessThan(210);
    expect(es.length).toBeGreaterThan(120);
    expect(es.length).toBeLessThan(200);
    expect(nq.length).toBeGreaterThan(90);
    expect(nq.length).toBeLessThan(175);
    expect(new Set(demo.trades.map((t) => t.id)).size).toBe(demo.trades.length);
  });

  it("every demo trade passes validation and sits on the tick grid near current levels", () => {
    for (const t of demo.trades) {
      const v = validateTrade(t);
      expect(v.errors, `${t.id}: ${JSON.stringify(v.errors)}`).toEqual({});
    }
    const es = demo.trades.filter((t) => t.symbol === "ES" || t.symbol === "MES");
    expect(Math.min(...es.map((t) => t.entryPrice))).toBeGreaterThan(5400);
    expect(Math.max(...es.map((t) => t.entryPrice))).toBeLessThan(6600);
    const nq = demo.trades.filter((t) => t.symbol === "NQ" || t.symbol === "MNQ");
    expect(Math.min(...nq.map((t) => t.entryPrice))).toBeGreaterThan(18000);
    expect(Math.max(...nq.map((t) => t.entryPrice))).toBeLessThan(24000);
  });

  it("looks like real trading: win rate 40-55%, winners have maeR < 1, losers mostly stopped at -1R", () => {
    for (const session of demo.sessions) {
      const rows = analyzeTrades(demo.trades.filter((t) => t.sessionId === session.id), [session]);
      const m = computeMetrics(rows, { startingBalance: session.startingBalance });
      expect(m.winRate!).toBeGreaterThan(0.38);
      expect(m.winRate!).toBeLessThan(0.58);
      const winners = rows.filter((r) => r.m.outcome === "win");
      expect(winners.every((r) => (r.m.maeR ?? 0) < 1)).toBe(true);
      expect(winners.every((r) => (r.m.mfePoints ?? 0) >= (r.m.pointsPnl ?? 0) - 1e-9)).toBe(true);
      const losers = rows.filter((r) => r.m.outcome === "loss");
      const stopped = losers.filter((r) => r.trade.exitReason === "stop").length;
      expect(stopped / losers.length).toBeGreaterThan(0.6);
      const plan = m.planAdherencePct!;
      expect(plan).toBeGreaterThan(0.75);
      expect(plan).toBeLessThan(0.95);
      expect(rows.some((r) => r.trade.exits.length > 1)).toBe(true); // some partial exits
    }
  });

  it("covers a broad context so every breakdown has data", () => {
    const sessions = new Set(demo.trades.map((t) => t.marketSession));
    expect(sessions.size).toBeGreaterThanOrEqual(5);
    expect(new Set(demo.trades.map((t) => t.dayType)).size).toBeGreaterThanOrEqual(6);
    expect(new Set(demo.trades.map((t) => t.setup)).size).toBeGreaterThanOrEqual(6);
    expect(demo.trades.some((t) => t.mistakes.length > 0)).toBe(true);
    expect(demo.trades.some((t) => t.direction === "short")).toBe(true);
  });
});

describe("MGC cross-trading demo session", () => {
  const demo = generateDemoData({ endDate: "2025-06-13", nowIso: NOW });
  const session = demo.sessions[0];
  const trades = demo.trades.filter((t) => t.sessionId === session.id);

  it("is configured as the GC analysis / MGC execution showcase", () => {
    expect(session.id).toBe(DEMO_SESSION_IDS[0]);
    expect(session.crossTrading).toEqual({ enabled: true, chartSymbol: "GC", executionSymbol: "MGC" });
    expect(session.startingBalance).toBe(50000);
    expect(session.riskModel).toBe("fixed-dollar");
    expect(session.riskValue).toBe(300);
    expect(session.commissionPerContractRT).toBe(1.3);
    expect(session.slippageTicksPerSide).toBe(1);
    expect(session.checklist).toHaveLength(4);
    expect(session.timeframes).toEqual(["5m", "1m"]);
    expect(session.propRules?.accountSize).toBe(50000);
    expect(new Set(trades.map((t) => t.setup))).toEqual(new Set(["London OB", "Sup OB", "H1 Fibo", "NY open sweep"]));
  });

  it("uses MGC with the GC chart, both snapshots frozen, on the 0.10 tick grid at gold prices", () => {
    for (const t of trades) {
      expect(t.symbol).toBe("MGC");
      expect(t.chartSymbol).toBe("GC");
      expect(t.instrumentSnapshot).toEqual({ tickSize: 0.1, tickValue: 1 });
      expect(t.chartInstrumentSnapshot).toEqual({ tickSize: 0.1, tickValue: 10, commissionRT: 4.5 });
      const prices = [t.entryPrice, t.stopLoss, t.takeProfit!, t.maePrice!, t.mfePrice!, ...t.exits.map((e) => e.price)];
      for (const px of prices) expect(isOnTick(px, 0.1), `${t.id} ${px}`).toBe(true);
      expect(t.entryPrice).toBeGreaterThanOrEqual(4000);
      expect(t.entryPrice).toBeLessThanOrEqual(4400);
      const stopPoints = Math.abs(t.entryPrice - t.stopLoss);
      expect(stopPoints).toBeGreaterThanOrEqual(3 - 1e-9);
      expect(stopPoints).toBeLessThanOrEqual(9 + 1e-9);
      expect(t.contracts).toBeGreaterThanOrEqual(2);
      // sized from the $300 risk and capped at 6 contracts; an "oversized" mistake can double it
      expect(t.contracts).toBeLessThanOrEqual(t.mistakes.includes("oversized") ? 12 : 6);
    }
  });

  it("has the stop on the correct side and physically consistent MAE / MFE", () => {
    for (const t of trades) {
      const long = t.direction === "long";
      expect(long ? t.stopLoss < t.entryPrice : t.stopLoss > t.entryPrice, t.id).toBe(true);
      expect(long ? t.takeProfit! > t.entryPrice : t.takeProfit! < t.entryPrice, t.id).toBe(true);
      const exits = t.exits.map((e) => e.price);
      if (long) {
        expect(t.maePrice!).toBeLessThanOrEqual(t.entryPrice);
        expect(t.maePrice!).toBeLessThanOrEqual(Math.min(...exits) + 1e-9);
        expect(t.mfePrice!).toBeGreaterThanOrEqual(t.entryPrice);
        expect(t.mfePrice!).toBeGreaterThanOrEqual(Math.max(...exits) - 1e-9);
      } else {
        expect(t.maePrice!).toBeGreaterThanOrEqual(t.entryPrice);
        expect(t.maePrice!).toBeGreaterThanOrEqual(Math.max(...exits) - 1e-9);
        expect(t.mfePrice!).toBeLessThanOrEqual(t.entryPrice);
        expect(t.mfePrice!).toBeLessThanOrEqual(Math.min(...exits) + 1e-9);
      }
      expect(validateTrade(t).errors, t.id).toEqual({});
    }
  });

  it("covers about four months, mostly London and NY AM, with a few NY futures open trades", () => {
    const dates = trades.map((t) => t.entryTime.slice(0, 10)).sort();
    const days = (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 86_400_000;
    expect(days).toBeGreaterThan(100);
    expect(dates[dates.length - 1] <= "2025-06-13").toBe(true);
    const share = (id: string) => trades.filter((t) => t.marketSession === id).length / trades.length;
    expect(share("london") + share("ny-am")).toBeGreaterThan(0.7);
    expect(share("ny-premarket")).toBeGreaterThan(0.02);
    expect(share("ny-premarket")).toBeLessThan(0.2);
  });

  it("tells a story: setups have different edges and one is clearly negative", () => {
    const rows = analyzeTrades(trades, [session]);
    const bySetup = new Map(breakdown(rows, "setup").map((r) => [r.key, r]));
    expect(bySetup.get("NY open sweep")!.expectancyR!).toBeLessThan(-0.1);
    expect(bySetup.get("London OB")!.expectancyR!).toBeGreaterThan(0.15);
    const emotions = new Map(breakdown(rows, "emotionalState").map((r) => [r.key, r]));
    expect(emotions.size).toBeGreaterThanOrEqual(5);
    const meanR = (states: string[]) => {
      const rs = rows.filter((r) => states.includes(r.trade.emotionalState ?? "")).map((r) => r.m.rMultiple ?? 0);
      return rs.reduce((a, b) => a + b, 0) / rs.length;
    };
    expect(meanR(["calm", "confident"])).toBeGreaterThan(meanR(["anxious", "angry", "fearful"]));
  });

  it("fills the iteration 2 fields realistically", () => {
    expect(trades.every((t) => t.emotionalState !== undefined)).toBe(true);
    const news = trades.filter((t) => t.newsType !== undefined).length / trades.length;
    expect(news).toBeGreaterThan(0.1);
    expect(news).toBeLessThan(0.35);
    expect(new Set(trades.map((t) => t.newsType).filter(Boolean)).size).toBeGreaterThanOrEqual(4);
    const answered = trades.filter((t) => t.postExit !== undefined && t.postExit !== "not-checked").length / trades.length;
    expect(answered).toBeGreaterThan(0.7);
    const rows = analyzeTrades(trades, [session]);
    const stopped = rows.filter((r) => r.m.outcome === "loss" && r.trade.exitReason === "stop" && r.trade.postExit && r.trade.postExit !== "not-checked");
    const later = stopped.filter((r) => r.trade.postExit === "reached-target").length / stopped.length;
    expect(later).toBeGreaterThan(0.15);
    expect(later).toBeLessThan(0.45);
    const presets = new Set(["went-in-favor-then-stopped", "stopped-then-target", "outside-session", "not-focused", "target-too-close", "stop-too-tight", "early-breakeven", "bias-fixation", "rushed-entry"]);
    expect(trades.some((t) => t.mistakes.some((m) => presets.has(m)))).toBe(true);
    expect(trades.filter((t) => t.mistakes.length > 0).every((t) => !t.followedPlan)).toBe(true);
    expect(trades.some((t) => t.exits.length > 1)).toBe(true);
  });

  it("cross-trades the micro trades of the ES and NQ sessions", () => {
    const es = demo.trades.filter((t) => t.sessionId === DEMO_SESSION_IDS[1]);
    const nq = demo.trades.filter((t) => t.sessionId === DEMO_SESSION_IDS[2]);
    for (const t of es.filter((x) => x.symbol === "MES")) {
      expect(t.chartSymbol).toBe("ES");
      expect(t.chartInstrumentSnapshot?.tickValue).toBe(12.5);
    }
    for (const t of nq.filter((x) => x.symbol === "MNQ")) {
      expect(t.chartSymbol).toBe("NQ");
      expect(t.chartInstrumentSnapshot?.tickValue).toBe(5);
    }
    expect(es.filter((x) => x.symbol === "ES").every((x) => x.chartSymbol === undefined)).toBe(true);
    expect(es.some((x) => x.symbol === "MES")).toBe(true);
    expect(nq.some((x) => x.symbol === "MNQ")).toBe(true);
    expect([...es, ...nq].every((t) => t.emotionalState !== undefined && t.postExit !== undefined)).toBe(true);
  });

  it("analyzed basis scales the dollars of cross-traded demo trades only", () => {
    const exec = analyzeTrades(demo.trades, demo.sessions);
    const analyzed = analyzeTrades(demo.trades, demo.sessions, { basis: "analyzed" });
    const key = (rows: typeof exec) => new Map(rows.map((r) => [r.trade.id, r.m.netPnl]));
    const a = key(analyzed);
    for (const r of exec) {
      if (isCrossTraded(r.trade)) expect(Math.abs(a.get(r.trade.id)!)).toBeGreaterThan(Math.abs(r.m.netPnl) * 2);
      else expect(a.get(r.trade.id)).toBe(r.m.netPnl);
    }
  });

  it("loading the demo twice leaves exactly one demo set (idempotent), keeping user data", () => {
    const user = { sessions: [{ ...session, id: "mine", isDemo: false, name: "Mine" }], trades: [{ ...trades[0], id: "my-trade", sessionId: "mine" }] };
    const once = replaceDemoData(user, demo);
    const twice = replaceDemoData(once, generateDemoData({ endDate: "2025-06-13", nowIso: NOW }));
    expect(twice).toEqual(once);
    expect(once.sessions.filter(isDemoSession)).toHaveLength(4);
    expect(once.sessions.find((s) => s.id === "mine")).toBeDefined();
    expect(once.trades.find((t) => t.id === "my-trade")).toBeDefined();
    expect(once.trades).toHaveLength(demo.trades.length + 1);
    const stale = replaceDemoData({ sessions: demo.sessions.slice(0, 1), trades: demo.trades.slice(0, 5) }, demo);
    expect(stale.trades).toHaveLength(demo.trades.length);
  });
});

describe("removing demo data", () => {
  it("keeps a user session that is only tagged as mock data", () => {
    const mine = { ...makeSession(), id: "mine-mocked", isDemo: false, tags: ["mocked-data"] };
    expect(isDemoSession(mine)).toBe(false);
    const real = { ...makeSession(), id: "mine-real", isDemo: false, tags: ["demo"] };
    const withDemo = replaceDemoData({ sessions: [mine, real], trades: [] }, generateDemoData({ endDate: "2025-06-13", nowIso: NOW }));
    const removed = new Set(withDemo.sessions.filter(isDemoSession).map((s) => s.id));
    const left = withDemo.sessions.filter((s) => !removed.has(s.id));
    expect(left.map((s) => s.id)).toEqual(["mine-mocked", "mine-real"]);
  });
});

describe("planned entry price in CSV", () => {
  it("round-trips plannedEntryPrice", () => {
    const t = makeTrade({
      id: "p1",
      plannedEntryPrice: 4999.75,
      entryPrice: 5000,
      exits: [{ price: 5010, contracts: 1, time: "2025-03-10T10:10", reason: "target" }],
      takeProfit: 5010,
    });
    const text = tradesToCsv([t]);
    expect(text.split("\n")[0].split(",")).toContain("plannedEntryPrice");
    const r = parseTradesCsv(text, ctx());
    expect(r.errors).toEqual([]);
    expect(r.trades[0].plannedEntryPrice).toBe(4999.75);
  });

  it("imports old files without the column and leaves the field unset", () => {
    const text = `${HEADER}\nES,long,2025-03-10T09:45,2025-03-10T10:10,5000,5010,1,4995,,,,ORB,,,,`;
    const r = parseTradesCsv(text, ctx());
    expect(r.errors).toEqual([]);
    expect(r.trades[0].plannedEntryPrice).toBeUndefined();
    expect("plannedEntryPrice" in r.trades[0]).toBe(false);
  });

  it("reports a non-numeric plannedEntryPrice", () => {
    const r = parseTradesCsv(`${HEADER},plannedEntryPrice\nES,long,2025-03-10T09:45,2025-03-10T10:10,5000,5010,1,4995,,,,ORB,,,,,abc`, ctx());
    expect(r.trades).toHaveLength(0);
    expect(r.errors[0].messages.join(" ")).toContain("plannedEntryPrice");
  });

  it("keeps kind, forward info and plannedEntryPrice through a backup, and old backups import as backtests", () => {
    const forward = makeSession({ id: "f1", kind: "forward", forward: { accountType: "evaluation", broker: "ATAS + Rithmic", accountLabel: "Eval 1", startedOn: "2025-03-01" } });
    const trade = makeTrade({ id: "ft", sessionId: "f1", plannedEntryPrice: 4999.5 });
    const legacy = makeSession({ id: "old" });
    const text = serializeBackup(buildBackup({ exportedAt: NOW, sessions: [forward, legacy], trades: [trade], customInstruments: [], settings: null, attachments: [] }));
    const parsed = parseBackup(text);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.backup.sessions[0].kind).toBe("forward");
    expect(parsed.backup.sessions[0].forward).toEqual(forward.forward);
    expect(parsed.backup.trades[0].plannedEntryPrice).toBe(4999.5);
    expect(parsed.backup.sessions[1].kind).toBeUndefined();
    expect(sessionKind(parsed.backup.sessions[1])).toBe("backtest");
  });
});

describe("forward demo session", () => {
  const demo = generateDemoData({ endDate: "2025-06-13", nowIso: NOW });
  const forward = demo.sessions.find((s) => s.id === DEMO_SESSION_IDS[3])!;
  const gold = demo.sessions[0];
  const fTrades = demo.trades.filter((t) => t.sessionId === forward.id);

  it("exists with the specified name, kind, account type and the gold strategy name", () => {
    expect(forward.name).toBe("Gold London/NY — forward test (sim)");
    expect(forward.kind).toBe("forward");
    expect(forward.forward?.accountType).toBe("sim");
    expect(forward.strategyName).toBe(gold.strategyName);
    expect(forward.crossTrading).toEqual({ enabled: true, chartSymbol: "GC", executionSymbol: "MGC" });
    expect(forward.slippageTicksPerSide).toBe(0);
    expect(sessionKind(gold)).toBe("backtest");
  });

  it("has about 45 valid trades over about 8 weeks, dated after the backtest", () => {
    expect(fTrades.length).toBeGreaterThanOrEqual(38);
    expect(fTrades.length).toBeLessThanOrEqual(52);
    for (const t of fTrades) expect(validateTrade(t).errors, t.id).toEqual({});
    const dates = fTrades.map((t) => t.entryTime.slice(0, 10)).sort();
    const span = (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 86_400_000;
    expect(span).toBeGreaterThan(45);
    expect(span).toBeLessThan(60);
    expect(dates[0] > gold.dataTo!).toBe(true);
    expect(dates[dates.length - 1] <= "2025-06-13").toBe(true);
  });

  it("measures realistic slippage: about half the trades have a planned entry, 0-3 adverse ticks; stops slip 0-2", () => {
    const planned = fTrades.filter((t) => t.plannedEntryPrice !== undefined);
    expect(planned.length / fTrades.length).toBeGreaterThan(0.3);
    expect(planned.length / fTrades.length).toBeLessThan(0.7);
    for (const t of planned) {
      const s = measureSlippage(t).entry!;
      expect(s).toBeGreaterThanOrEqual(-1e-9);
      expect(s).toBeLessThanOrEqual(3 + 1e-9);
    }
    const stopSlips = fTrades.map((t) => measureSlippage(t).stop).filter((x): x is number => x !== null);
    expect(stopSlips.length).toBeGreaterThan(5);
    for (const s of stopSlips) {
      expect(s).toBeGreaterThanOrEqual(-1e-9);
      expect(s).toBeLessThanOrEqual(2 + 1e-9);
    }
  });

  it("pairs with the MGC backtest on the Compare page and reads Degraded for any end date", () => {
    const start = Date.UTC(2026, 11, 1);
    const endDates = Array.from({ length: 90 }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10));
    for (const endDate of endDates) {
      const d = generateDemoData({ endDate, nowIso: NOW });
      const rows = analyzeTrades(d.trades, d.sessions);
      const options = comparableStrategies(rows, d.sessions);
      expect(options.map((o) => o.label)).toContain("Order Block + Fibo");
      const c = buildComparison(rows, d.sessions, normalizeStrategyName("Order Block + Fibo"))!;
      expect(c.verdict.kind, endDate).toBe("degraded");
      expect(c.verdict.ratio!).toBeGreaterThan(0.5);
      expect(c.verdict.ratio!).toBeLessThan(0.8);
    }
  }, 60_000);
});
