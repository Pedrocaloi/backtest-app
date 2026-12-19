import { describe, expect, it } from "vitest";
import type { InstrumentSpec } from "@/modules/instruments/domain/instruments";
import type { BacktestSession } from "@/modules/sessions/domain/types";
import type { Trade } from "@/modules/trades/domain/types";
import { makeSession, makeTrade } from "@/test/fixtures";
import {
  describeCounts,
  describeTotals,
  exceedsConfirmation,
  listCounts,
  needsConfirmation,
  planHasChanges,
  planMerge,
  reconcileTradeNumbers,
  type ExistingState,
  type IncomingAttachment,
  type MergeOptions,
} from "./merge";

const T1 = "2025-03-01T10:00:00.000Z";
const T2 = "2025-03-02T10:00:00.000Z";
const T3 = "2025-03-03T10:00:00.000Z";

interface Side {
  sessions: BacktestSession[];
  trades: Trade[];
  attachments: IncomingAttachment[];
  instruments?: InstrumentSpec[];
}

const sess = (id: string, updatedAt = T1, over: Partial<BacktestSession> = {}) => makeSession({ id, name: `Session ${id}`, createdAt: T1, updatedAt, ...over });
const trade = (id: string, sessionId: string, tradeNumber: number, updatedAt = T1, over: Partial<Trade> = {}) =>
  makeTrade({ id, sessionId, tradeNumber, createdAt: T1, updatedAt, ...over });
const att = (id: string, tradeId: string, createdAt = T1, updatedAt?: string): IncomingAttachment => ({ id, tradeId, createdAt, ...(updatedAt ? { updatedAt } : {}) });
const custom = (symbol: string): InstrumentSpec => ({ symbol, name: symbol, exchange: "X", category: "other", tickSize: 1, tickValue: 1, isMicro: false, defaultCommissionRT: 0, isCustom: true });

const existingOf = (side: Side): ExistingState => ({
  sessions: side.sessions,
  trades: side.trades,
  attachments: side.attachments.map((a) => ({ id: a.id, tradeId: a.tradeId, createdAt: a.createdAt ?? "", ...(a.updatedAt ? { updatedAt: a.updatedAt } : {}) })),
  instrumentSymbols: new Set((side.instruments ?? []).map((i) => i.symbol)),
});

const NOTHING: Side = { sessions: [], trades: [], attachments: [] };

function plan(local: Side, file: Side, opts?: MergeOptions) {
  return planMerge(existingOf(local), { ...file, customInstruments: file.instruments ?? [] }, opts);
}

/** Applies a plan the way the importer does, so two-way runs can be compared. */
function mergeInto(local: Side, file: Side, opts?: MergeOptions): Side {
  const p = plan(local, file, opts);
  const sessions = new Map(local.sessions.map((s) => [s.id, s]));
  const trades = new Map(local.trades.map((t) => [t.id, t]));
  const attachments = new Map(local.attachments.map((a) => [a.id, a]));
  for (const id of p.deletes.attachmentIds) attachments.delete(id);
  for (const id of p.deletes.tradeIds) trades.delete(id);
  for (const s of p.writes.sessions) sessions.set(s.id, s);
  for (const t of p.writes.trades) trades.set(t.id, t);
  for (const a of p.writes.attachments) attachments.set(a.id, a);
  for (const r of p.renumberLocal) trades.set(r.id, { ...trades.get(r.id)!, tradeNumber: r.tradeNumber });
  return { sessions: [...sessions.values()], trades: [...trades.values()], attachments: [...attachments.values()] };
}

const numbers = (side: Side, sessionId = "s1") =>
  Object.fromEntries(side.trades.filter((t) => t.sessionId === sessionId).map((t) => [t.id, t.tradeNumber]));

describe("planMerge: newest wins, record by record", () => {
  it("sessions: unknown is added, later updatedAt updates, same is unchanged, a later one here is kept", () => {
    const local: Side = { ...NOTHING, sessions: [sess("old", T1), sess("same", T2), sess("newer-here", T3)] };
    const file: Side = { ...NOTHING, sessions: [sess("new", T1), sess("old", T2), sess("same", T2), sess("newer-here", T1)] };
    const p = plan(local, file);
    const record = Object.fromEntries(p.sessions.map((s) => [s.sessionId, s.record]));
    expect(record).toEqual({ new: "add", old: "update", same: "unchanged", "newer-here": "keep-local" });
    expect(p.writes.sessions.map((s) => s.id).sort()).toEqual(["new", "old"]);
    expect(p.totals.added.sessions).toBe(1);
    expect(p.totals.updated.sessions).toBe(1);
    expect(p.sessions.find((s) => s.sessionId === "new")?.isNew).toBe(true);
    expect(p.sessions.find((s) => s.sessionId === "old")?.isNew).toBe(false);
  });

  it("trades: add, update, unchanged and newer here, counted per session", () => {
    const local: Side = {
      sessions: [sess("s1")],
      trades: [trade("t-upd", "s1", 1, T1), trade("t-same", "s1", 2, T2), trade("t-here", "s1", 3, T3)],
      attachments: [],
    };
    const file: Side = {
      sessions: [sess("s1")],
      trades: [trade("t-new", "s1", 4, T1), trade("t-upd", "s1", 1, T2, { notes: "closed on the other computer" }), trade("t-same", "s1", 2, T2), trade("t-here", "s1", 3, T1)],
      attachments: [],
    };
    const p = plan(local, file);
    expect(p.sessions[0].trades).toEqual({ added: 1, updated: 1, unchanged: 1, newerHere: 1, onlyHere: 0 });
    expect(p.writes.trades.map((t) => t.id).sort()).toEqual(["t-new", "t-upd"]);
    expect(p.writes.trades.find((t) => t.id === "t-upd")?.notes).toBe("closed on the other computer");
  });

  it("screenshots compare updatedAt, falling back to createdAt", () => {
    const base = { sessions: [sess("s1")], trades: [trade("t1", "s1", 1)] };
    const local: Side = {
      ...base,
      attachments: [att("a-cap", "t1", T1), att("a-same", "t1", T1, T2), att("a-here", "t1", T1, T3), att("a-created", "t1", T2)],
    };
    const file: Side = {
      ...base,
      attachments: [att("a-new", "t1", T1), att("a-cap", "t1", T1, T2) /* caption edited on the other computer */, att("a-same", "t1", T1, T2), att("a-here", "t1", T1, T2), att("a-created", "t1", T2)],
    };
    const p = plan(local, file);
    expect(p.sessions[0].screenshots).toEqual({ added: 1, updated: 1, unchanged: 2, newerHere: 1, onlyHere: 0 });
    expect(p.writes.attachments.map((a) => a.id).sort()).toEqual(["a-cap", "a-new"]);
  });

  it("an unchanged file produces no changes", () => {
    const side: Side = { sessions: [sess("s1")], trades: [trade("t1", "s1", 1)], attachments: [att("a1", "t1")] };
    const p = plan(side, side);
    expect(planHasChanges(p)).toBe(false);
    expect(p.writes.sessions.length + p.writes.trades.length + p.writes.attachments.length).toBe(0);
  });

  it("never deletes in merge mode: what exists only here is kept and counted", () => {
    const local: Side = {
      sessions: [sess("s1"), sess("other")],
      trades: [trade("t1", "s1", 1), trade("only-here", "s1", 2), trade("elsewhere", "other", 1)],
      attachments: [att("a1", "t1"), att("a-only-here", "t1"), att("a-on-only-trade", "only-here")],
    };
    const file: Side = { sessions: [sess("s1")], trades: [trade("t1", "s1", 1)], attachments: [att("a1", "t1")] };
    const p = plan(local, file);
    expect(p.deletes).toEqual({ tradeIds: [], attachmentIds: [] });
    expect(p.sessions).toHaveLength(1);
    expect(p.sessions[0].trades.onlyHere).toBe(1);
    expect(p.sessions[0].screenshots.onlyHere).toBe(2);
    expect(p.totals.keptHere).toEqual({ trades: 1, screenshots: 2 });
    expect(planHasChanges(p)).toBe(false);
  });

  it("custom instruments: unknown ones are added, stored ones are kept", () => {
    const local: Side = { ...NOTHING, instruments: [custom("AAA")] };
    const file: Side = { ...NOTHING, instruments: [{ ...custom("AAA"), tickValue: 99 }, custom("BBB")] };
    const p = plan(local, file);
    expect(p.writes.customInstruments.map((i) => i.symbol)).toEqual(["BBB"]);
    expect(p.totals.added.instruments).toBe(1);
  });
});

describe("planMerge: orphan records", () => {
  it("skips a trade whose session is in neither place, with a warning, and its screenshots too", () => {
    const local: Side = { sessions: [sess("s1")], trades: [trade("t1", "s1", 1)], attachments: [] };
    const file: Side = {
      sessions: [],
      trades: [trade("ok", "s1", 2), trade("lost", "nowhere", 1)],
      attachments: [att("a-ok", "ok"), att("a-lost", "lost"), att("a-stranger", "unknown-trade"), att("a-stored", "t1")],
    };
    const p = plan(local, file);
    expect(p.writes.trades.map((t) => t.id)).toEqual(["ok"]);
    expect(p.writes.attachments.map((a) => a.id).sort()).toEqual(["a-ok", "a-stored"]);
    expect(p.warnings).toEqual([
      "Skipped 1 trade whose session is not in the file or in this journal.",
      "Skipped 2 screenshots whose trade is not in the file or in this journal.",
    ]);
    // The trade goes to a session that is only stored here: it is shown under that session.
    expect(p.sessions.map((s) => [s.sessionId, s.inFile])).toEqual([["s1", false]]);
  });
});

describe("planMerge: replace mode", () => {
  const local: Side = {
    sessions: [sess("s1", T3), sess("s2")],
    trades: [trade("keep", "s1", 1, T3), trade("gone", "s1", 2), trade("s2-trade", "s2", 1)],
    attachments: [att("a-keep", "keep", T1), att("a-of-gone", "gone"), att("a-extra", "keep"), att("a-s2", "s2-trade")],
  };
  const file: Side = {
    sessions: [sess("s1", T1), sess("s2")],
    trades: [trade("keep", "s1", 1, T1, { notes: "from the file" }), trade("added", "s1", 2)],
    attachments: [att("a-keep", "keep", T1), att("a-added", "added")],
  };

  it("makes the session exactly as in the file and counts what is deleted", () => {
    const p = plan(local, file, { replaceSessionIds: new Set(["s1"]) });
    const s1 = p.sessions.find((s) => s.sessionId === "s1")!;
    expect(s1.mode).toBe("replace");
    expect(s1.record).toBe("update"); // the file's version wins even though this computer's is newer
    expect(s1.deleted).toEqual({ trades: 1, screenshots: 2 }); // "gone" with its screenshot, and "a-extra"
    expect(s1.trades.onlyHere).toBe(0);
    expect(s1.trades.newerHere).toBe(0);
    expect(s1.trades.updated).toBe(1);
    expect(s1.trades.added).toBe(1);
    expect(p.deletes.tradeIds).toEqual(["gone"]);
    expect(p.deletes.attachmentIds.sort()).toEqual(["a-extra", "a-of-gone"]);
    expect(p.totals.deleted).toEqual({ trades: 1, screenshots: 2 });
    expect(p.writes.trades.find((t) => t.id === "keep")?.notes).toBe("from the file");
    // The other session is merged as usual.
    expect(p.sessions.find((s) => s.sessionId === "s2")?.mode).toBe("merge");
  });

  it("applying the plan leaves the session identical to the file", () => {
    const after = mergeInto(local, file, { replaceSessionIds: new Set(["s1"]) });
    expect(after.trades.filter((t) => t.sessionId === "s1").map((t) => t.id).sort()).toEqual(["added", "keep"]);
    expect(after.attachments.map((a) => a.id).sort()).toEqual(["a-added", "a-keep", "a-s2"]);
    expect(after.trades.find((t) => t.id === "s2-trade")).toBeDefined();
  });

  it("does not replace a session that is new here, and never deletes a screenshot whose image could not be read", () => {
    const p = planMerge(
      existingOf(local),
      { ...file, customInstruments: [], unreadableAttachmentIds: new Set(["a-extra"]) },
      { replaceSessionIds: new Set(["s1", "not-stored"]) },
    );
    expect(p.deletes.attachmentIds).toEqual(["a-of-gone"]);
    const fresh = plan(NOTHING, file, { replaceSessionIds: new Set(["s1"]) });
    expect(fresh.sessions.every((s) => s.mode === "merge" && s.isNew)).toBe(true);
    expect(planHasChanges(fresh)).toBe(true);
  });

  it("merge mode keeps the same data that replace would delete", () => {
    const p = plan(local, file);
    expect(p.deletes).toEqual({ tradeIds: [], attachmentIds: [] });
    expect(p.sessions.find((s) => s.sessionId === "s1")).toMatchObject({ record: "keep-local", trades: { onlyHere: 1, newerHere: 1 } });
  });
});

describe("trade numbers", () => {
  it("keeps the earliest created trade of each shared number and moves the others after the highest, deterministically", () => {
    const changes = reconcileTradeNumbers([
      { id: "b", tradeNumber: 1, createdAt: T2 },
      { id: "a", tradeNumber: 1, createdAt: T1 },
      { id: "z", tradeNumber: 2, createdAt: T1 },
      { id: "d", tradeNumber: 2, createdAt: T1 }, // same createdAt: the lowest id keeps the number
      { id: "e", tradeNumber: 3, createdAt: T1 },
    ]);
    expect(Object.fromEntries(changes)).toEqual({ b: 4, z: 5 });
    expect(reconcileTradeNumbers([{ id: "x", tradeNumber: 1, createdAt: T1 }, { id: "y", tradeNumber: 2, createdAt: T1 }]).size).toBe(0);
  });

  it("importing A into B and B into A ends with the same numbers on both computers", () => {
    const a: Side = {
      sessions: [sess("s1")],
      trades: [trade("a1", "s1", 1, T1, { createdAt: "2025-03-01T09:00:00.000Z" }), trade("a2", "s1", 2, T1, { createdAt: "2025-03-01T11:00:00.000Z" })],
      attachments: [],
    };
    const b: Side = {
      sessions: [sess("s1")],
      trades: [trade("b1", "s1", 1, T1, { createdAt: "2025-03-01T10:00:00.000Z" }), trade("b2", "s1", 2, T1, { createdAt: "2025-03-01T12:00:00.000Z" }), trade("b3", "s1", 3, T1, { createdAt: "2025-03-01T13:00:00.000Z" })],
      attachments: [],
    };
    const aAfter = mergeInto(a, b);
    const bAfter = mergeInto(b, a);
    expect(numbers(aAfter)).toEqual(numbers(bAfter));
    const values = Object.values(numbers(aAfter));
    expect(new Set(values).size).toBe(values.length);
    expect(numbers(aAfter)).toMatchObject({ a1: 1, a2: 2, b3: 3 });
    expect(Math.min(numbers(aAfter).b1, numbers(aAfter).b2)).toBeGreaterThan(3);
    // Nothing else moves and updatedAt is untouched, so a later round has nothing to do.
    expect(aAfter.trades.every((t) => t.updatedAt === T1)).toBe(true);
    expect(planHasChanges(plan(aAfter, bAfter))).toBe(false);
    expect(planHasChanges(plan(bAfter, aAfter))).toBe(false);
  });

  it("renumbers a stored trade without touching its updatedAt", () => {
    const local: Side = { sessions: [sess("s1")], trades: [trade("late", "s1", 1, T1, { createdAt: T2 })], attachments: [] };
    const file: Side = { sessions: [sess("s1")], trades: [trade("early", "s1", 1, T1, { createdAt: T1 })], attachments: [] };
    const p = plan(local, file);
    expect(p.renumberLocal).toEqual([{ id: "late", tradeNumber: 2 }]);
    expect(p.writes.trades.map((t) => [t.id, t.tradeNumber])).toEqual([["early", 1]]);
    expect(p.totals.renumbered).toBe(1);
    expect(planHasChanges(p)).toBe(true);
  });
});

describe("describeTotals", () => {
  it("writes only the lines that have something in them", () => {
    const empty = plan(NOTHING, NOTHING);
    expect(describeTotals(empty.totals)).toEqual({ added: undefined, updated: undefined, deleted: undefined, overwritten: undefined, keptHere: undefined, renumbered: undefined });
    const text = describeTotals({
      added: { sessions: 1, trades: 14, screenshots: 0, instruments: 2 },
      updated: { sessions: 0, trades: 1, screenshots: 3 },
      deleted: { trades: 1, screenshots: 0 },
      overwritten: { sessions: 1, trades: 2, screenshots: 0 },
      keptHere: { trades: 2, screenshots: 1 },
      renumbered: 1,
    });
    expect(text.added).toBe("1 session, 14 trades, 2 custom instruments");
    expect(text.updated).toBe("1 trade, 3 screenshots");
    expect(text.deleted).toBe("1 trade");
    expect(text.overwritten).toBe("1 session, 2 trades");
    expect(text.keptHere).toBe("2 trades, 1 screenshot");
    expect(text.renumbered).toBe("1 trade got a new number to avoid duplicates");
    expect(describeTotals({ ...empty.totals, renumbered: 2 }, "future").renumbered).toBe("2 trades will get a new number to avoid duplicates");
  });
});

describe("describeCounts", () => {
  it("lists the counts that are not zero, in a fixed order", () => {
    expect(describeCounts({ added: 3, updated: 1, unchanged: 5, newerHere: 2, onlyHere: 4 })).toBe(
      "3 added · 1 updated · 2 newer on this computer · 4 only on this computer · 5 unchanged",
    );
    expect(describeCounts({ added: 0, updated: 0, unchanged: 2, newerHere: 0, onlyHere: 0 })).toBe("2 unchanged");
    expect(describeCounts({ added: 0, updated: 0, unchanged: 0, newerHere: 0, onlyHere: 0 })).toBe("");
  });
});

describe("replace: newer versions here are overwritten and counted", () => {
  const local: Side = {
    sessions: [sess("s1", T3)],
    trades: [trade("edited-here", "s1", 1, T3), trade("same", "s1", 2, T2), trade("older-here", "s1", 3, T1)],
    attachments: [att("a-edited", "edited-here", T1, T3), att("a-old", "edited-here", T1, T1)],
  };
  const file: Side = {
    sessions: [sess("s1", T2)],
    trades: [trade("edited-here", "s1", 1, T1), trade("same", "s1", 2, T2), trade("older-here", "s1", 3, T2)],
    attachments: [att("a-edited", "edited-here", T1, T2), att("a-old", "edited-here", T1, T2)],
  };

  it("counts sessions, trades and screenshots whose newer local version is replaced, and still counts them as updated", () => {
    const p = plan(local, file, { replaceSessionIds: new Set(["s1"]) });
    expect(p.sessions[0].overwritten).toEqual({ sessions: 1, trades: 1, screenshots: 1 });
    expect(p.totals.overwritten).toEqual({ sessions: 1, trades: 1, screenshots: 1 });
    expect(p.totals.updated).toEqual({ sessions: 1, trades: 2, screenshots: 2 });
    expect(p.totals.deleted).toEqual({ trades: 0, screenshots: 0 });
    expect(needsConfirmation(p.totals)).toBe(true); // nothing is deleted, but newer versions are overwritten
  });

  it("merge mode overwrites nothing, and nothing to confirm without replace", () => {
    const p = plan(local, file);
    expect(p.totals.overwritten).toEqual({ sessions: 0, trades: 0, screenshots: 0 });
    expect(needsConfirmation(p.totals)).toBe(false);
  });

  it("refuses data that grew after the confirmation", () => {
    const first = plan(local, file, { replaceSessionIds: new Set(["s1"]) });
    const confirmed = { deleted: first.totals.deleted, overwritten: first.totals.overwritten };
    expect(exceedsConfirmation(first.totals, confirmed)).toBe(false);
    // Another tab added a trade and edited another one after the preview.
    const grown: Side = { ...local, trades: [...local.trades, trade("late-add", "s1", 4, T2)], attachments: local.attachments };
    grown.trades = grown.trades.map((t) => (t.id === "older-here" ? { ...t, updatedAt: T3 } : t));
    const second = plan(grown, file, { replaceSessionIds: new Set(["s1"]) });
    expect(second.totals.deleted.trades).toBe(1);
    expect(second.totals.overwritten.trades).toBe(2);
    expect(exceedsConfirmation(second.totals, confirmed)).toBe(true);
    expect(exceedsConfirmation(first.totals, { deleted: { trades: 5, screenshots: 5 }, overwritten: { sessions: 5, trades: 5, screenshots: 5 } })).toBe(false);
  });
});

describe("records never move", () => {
  it("skips a trade that exists in another session and a screenshot that exists on another trade, in merge and replace", () => {
    const local: Side = {
      sessions: [sess("s1"), sess("s2")],
      trades: [trade("t1", "s1", 1), trade("t2", "s2", 1)],
      attachments: [att("a1", "t1"), att("a2", "t2")],
    };
    const file: Side = {
      sessions: [sess("s1", T2)],
      trades: [trade("t1", "s1", 1, T2), trade("t2", "s1", 2, T2)], // t2 lives in s2 here
      attachments: [att("a1", "t2", T1, T2) /* a1 lives on t1 here */, att("a2", "t2", T1, T2) /* trade t2 is skipped */],
    };
    for (const opts of [undefined, { replaceSessionIds: new Set(["s1"]) }]) {
      const p = plan(local, file, opts);
      expect(p.writes.trades.map((t) => t.id)).toEqual(["t1"]);
      expect(p.writes.attachments).toEqual([]);
      expect(p.deletes.tradeIds).toEqual([]); // the skipped t2 is not "only here" in s2, and a1 is not deleted either
      expect(p.deletes.attachmentIds).toEqual([]);
      expect(p.warnings).toEqual([
        "Skipped 1 trade that already exists in a different session on this computer. An import never moves records.",
        "Skipped 2 screenshots that already exist on a different trade, or belong to a skipped trade. An import never moves records.",
      ]);
    }
  });

  it("replace keeps every screenshot of a trade it skipped, even in a replaced session", () => {
    const local: Side = { sessions: [sess("s1"), sess("s2")], trades: [trade("t", "s2", 1)], attachments: [att("a1", "t"), att("a2", "t")] };
    const file: Side = { sessions: [sess("s1"), sess("s2")], trades: [trade("t", "s1", 1, T2)], attachments: [att("a1", "t")] };
    const p = plan(local, file, { replaceSessionIds: new Set(["s1", "s2"]) });
    expect(p.deletes).toEqual({ tradeIds: [], attachmentIds: [] });
    expect(p.totals.deleted).toEqual({ trades: 0, screenshots: 0 });
  });
});

describe("trade numbers: the higher number wins, whichever version wins", () => {
  it("takes the higher of the two numbers for a known trade and does not touch updatedAt", () => {
    const local: Side = { sessions: [sess("s1")], trades: [trade("y", "s1", 2, T1)], attachments: [] };
    const file: Side = { sessions: [sess("s1")], trades: [trade("y", "s1", 1, T2)], attachments: [] };
    const p = plan(local, file); // the file wins the record but this computer has the higher number
    expect(p.writes.trades.map((t) => [t.id, t.tradeNumber, t.updatedAt])).toEqual([["y", 2, T2]]);
    const flipped = plan(file, local); // this computer keeps its version, but takes the higher number
    expect(flipped.writes.trades).toEqual([]);
    expect(flipped.renumberLocal).toEqual([{ id: "y", tradeNumber: 2 }]);
    expect(flipped.totals.renumbered).toBe(1);
    expect(planHasChanges(flipped)).toBe(true); // only the number changes, and that still counts
  });

  it("converges in the trace that used to diverge for ever", () => {
    // A has X#1, B has Y#1; A imports B; B adds Z; A imports B; B imports A.
    const x = trade("x", "s1", 1, T1, { createdAt: "2025-03-01T08:00:00.000Z" });
    const y = trade("y", "s1", 1, T1, { createdAt: "2025-03-01T09:00:00.000Z" });
    let a: Side = { sessions: [sess("s1")], trades: [x], attachments: [] };
    let b: Side = { sessions: [sess("s1")], trades: [y], attachments: [] };
    a = mergeInto(a, b);
    b = { ...b, trades: [...b.trades, trade("z", "s1", 2, T1, { createdAt: "2025-03-01T10:00:00.000Z" })] };
    a = mergeInto(a, b);
    b = mergeInto(b, a);
    expect(numbers(a)).toEqual(numbers(b));
    expect(new Set(Object.values(numbers(a))).size).toBe(3);
  });

  it("in a replaced session the numbers come from the file", () => {
    const local: Side = { sessions: [sess("s1")], trades: [trade("k", "s1", 5, T1)], attachments: [] };
    const file: Side = { sessions: [sess("s1")], trades: [trade("k", "s1", 2, T1)], attachments: [] };
    const p = plan(local, file, { replaceSessionIds: new Set(["s1"]) });
    expect(p.renumberLocal).toEqual([{ id: "k", tradeNumber: 2 }]);
  });
});

/** Mulberry32: a small seeded generator, so a failure can be replayed from its seed. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("trade numbers: randomized histories on two computers", () => {
  it("always end with the same unique numbers after A imports B and B imports A", () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const rnd = seeded(seed);
      const int = (n: number) => Math.floor(rnd() * n);
      let clock = 0;
      // Time sometimes stands still, so equal updatedAt and createdAt happen.
      const tick = () => new Date(Date.UTC(2025, 0, 1) + (clock += rnd() < 0.25 ? 0 : 1000)).toISOString();
      let nextId = 0;
      const computers: Side[] = [
        { sessions: [sess("s1")], trades: [], attachments: [] },
        { sessions: [sess("s1")], trades: [], attachments: [] },
      ];
      const log: string[] = [];
      const steps = 4 + int(20);
      for (let i = 0; i < steps; i += 1) {
        const which = int(2);
        const me = computers[which];
        const r = rnd();
        if (r < 0.5) {
          const created = tick();
          const id = `t${nextId++}`;
          const number = Math.max(0, ...me.trades.map((t) => t.tradeNumber)) + 1; // what the app does for a new trade
          me.trades = [...me.trades, trade(id, "s1", number, created, { createdAt: created })];
          log.push(`${which}:add ${id}#${number}`);
        } else if (r < 0.65 && me.trades.length > 0) {
          const target = me.trades[int(me.trades.length)];
          me.trades = me.trades.map((t) => (t.id === target.id ? { ...t, updatedAt: tick() } : t));
          log.push(`${which}:edit ${target.id}`);
        } else {
          computers[which] = mergeInto(me, computers[1 - which]); // a one-way import
          log.push(`${which}:import`);
        }
      }
      computers[0] = mergeInto(computers[0], computers[1]);
      computers[1] = mergeInto(computers[1], computers[0]);
      const [a, b] = computers;
      const context = `seed ${seed}: ${log.join(", ")}`;
      expect(numbers(a), context).toEqual(numbers(b));
      expect(new Set(Object.values(numbers(a))).size, context).toBe(a.trades.length);
      expect(a.trades.length, context).toBe(b.trades.length);
      // Only the number may differ from what each computer had: updatedAt is never touched by a renumbering.
      expect(Object.fromEntries(a.trades.map((t) => [t.id, t.updatedAt])), context).toEqual(Object.fromEntries(b.trades.map((t) => [t.id, t.updatedAt])));
    }
  });
});

describe("listCounts", () => {
  it("leaves out zero counts and uses the right plural", () => {
    expect(listCounts([[1, "trade"], [0, "screenshot"]])).toBe("1 trade");
    expect(listCounts([[0, "trade"], [2, "screenshot"]])).toBe("2 screenshots");
    expect(listCounts([[3, "trade"], [1, "screenshot"]])).toBe("3 trades, 1 screenshot");
    expect(listCounts([[0, "trade"], [0, "screenshot"]])).toBeUndefined();
  });
});
