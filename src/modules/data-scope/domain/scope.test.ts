import { describe, expect, it } from "vitest";
import { makeSession } from "@/test/fixtures";
import { DEFAULT_DATA_SCOPE, SHOW_ALL_SESSIONS, countClosedOutside, isNarrowedScope, resolveScope, toggleSessionChoice, withoutHiddenMock, type DataScope } from "./scope";

const legacy = makeSession({ id: "legacy", name: "Legacy" }); // no kind: a backtest
const bt = makeSession({ id: "bt", name: "BT", kind: "backtest" });
const fw = makeSession({ id: "fw", name: "FW", kind: "forward", forward: { accountType: "sim" } });
const mockBt = makeSession({ id: "mock-bt", name: "Mock BT", tags: ["mocked-data"] });
const demoFw = makeSession({ id: "demo-fw", name: "Demo FW", kind: "forward", forward: { accountType: "sim" }, isDemo: true });
const all = [legacy, bt, fw, mockBt, demoFw];

const scope = (over: Partial<DataScope> = {}): DataScope => ({ ...DEFAULT_DATA_SCOPE, ...over });
const ids = (xs: readonly { id: string }[]) => xs.map((s) => s.id);

describe("resolveScope", () => {
  it("shows every real session by default and hides the mock ones", () => {
    const r = resolveScope(all, DEFAULT_DATA_SCOPE);
    expect(ids(r.shown)).toEqual(["legacy", "bt", "fw"]);
    expect(ids(r.eligible)).toEqual(["legacy", "bt", "fw"]);
    expect(r.selectedIds).toEqual([]);
    expect(r.mockCount).toBe(2);
    expect(r.onlyHiddenMock).toBe(false);
  });

  it("includes the mock sessions when showMock is on", () => {
    const r = resolveScope(all, scope({ showMock: true }));
    expect(ids(r.shown)).toEqual(["legacy", "bt", "fw", "mock-bt", "demo-fw"]);
    expect(r.eligible).toHaveLength(5);
  });

  it("keeps the chosen type, counting sessions without kind as backtests", () => {
    expect(ids(resolveScope(all, scope({ type: "backtest" })).shown)).toEqual(["legacy", "bt"]);
    expect(ids(resolveScope(all, scope({ type: "forward" })).shown)).toEqual(["fw"]);
    expect(ids(resolveScope(all, scope({ type: "forward", showMock: true })).shown)).toEqual(["fw", "demo-fw"]);
  });

  it("combines chosen ids of both types", () => {
    const r = resolveScope(all, scope({ sessionIds: ["bt", "fw"] }));
    expect(ids(r.shown)).toEqual(["bt", "fw"]);
    expect(r.selectedIds).toEqual(["bt", "fw"]);
  });

  it("shows the chosen ids that are left and ignores the rest", () => {
    const r = resolveScope(all, scope({ sessionIds: ["bt", "gone", "mock-bt"] }));
    expect(ids(r.shown)).toEqual(["bt"]);
  });

  it("shows every session of the type when none of the chosen ids is left", () => {
    // deleted
    expect(ids(resolveScope(all, scope({ sessionIds: ["gone"] })).shown)).toEqual(["legacy", "bt", "fw"]);
    // hidden mock session
    expect(ids(resolveScope(all, scope({ sessionIds: ["mock-bt"] })).shown)).toEqual(["legacy", "bt", "fw"]);
    // other type
    const r = resolveScope(all, scope({ type: "backtest", sessionIds: ["fw"] }));
    expect(ids(r.shown)).toEqual(["legacy", "bt"]);
    expect(r.selectedIds).toEqual([]);
  });

  it("brings the earlier choice back when the type widens again, because the stored ids are untouched", () => {
    const stored = scope({ type: "backtest", sessionIds: ["fw"] });
    expect(ids(resolveScope(all, stored).shown)).toEqual(["legacy", "bt"]);
    expect(ids(resolveScope(all, { ...stored, type: "all" }).shown)).toEqual(["fw"]);
    expect(stored.sessionIds).toEqual(["fw"]);
  });

  it("brings a hidden mock choice back when showMock turns on", () => {
    const stored = scope({ sessionIds: ["mock-bt"] });
    expect(ids(resolveScope(all, stored).shown)).toEqual(["legacy", "bt", "fw"]);
    expect(ids(resolveScope(all, { ...stored, showMock: true }).shown)).toEqual(["mock-bt"]);
  });

  it("reports when only hidden mock sessions exist", () => {
    const r = resolveScope([mockBt, demoFw], DEFAULT_DATA_SCOPE);
    expect(r.onlyHiddenMock).toBe(true);
    expect(r.shown).toEqual([]);
    expect(resolveScope([mockBt, demoFw], scope({ showMock: true })).onlyHiddenMock).toBe(false);
    expect(resolveScope([], DEFAULT_DATA_SCOPE).onlyHiddenMock).toBe(false);
  });

  it("show all sessions clears the type and ids and leaves the mock checkbox alone", () => {
    const next = { ...scope({ type: "forward", sessionIds: ["fw"], showMock: true }), ...SHOW_ALL_SESSIONS };
    expect(next).toEqual({ type: "all", sessionIds: [], showMock: true });
  });
});

describe("withoutHiddenMock", () => {
  it("applies only the mock checkbox", () => {
    expect(ids(withoutHiddenMock(all, false))).toEqual(["legacy", "bt", "fw"]);
    expect(ids(withoutHiddenMock(all, true))).toHaveLength(5);
  });
});

describe("countClosedOutside", () => {
  const closed = new Map([["legacy", 4], ["bt", 3], ["fw", 2], ["mock-bt", 10], ["demo-fw", 20]]);

  it("counts closed trades in allowed sessions that are not shown, and in hidden mock sessions", () => {
    const r = resolveScope(all, scope({ sessionIds: ["bt"] }));
    expect(countClosedOutside(closed, all, r)).toEqual({ elsewhere: 6, inHiddenMock: 30 });
  });

  it("counts nothing elsewhere when everything allowed is shown, and nothing hidden when mock is on", () => {
    expect(countClosedOutside(closed, all, resolveScope(all, DEFAULT_DATA_SCOPE))).toEqual({ elsewhere: 0, inHiddenMock: 30 });
    expect(countClosedOutside(closed, all, resolveScope(all, scope({ showMock: true })))).toEqual({ elsewhere: 0, inHiddenMock: 0 });
  });
});

describe("isNarrowedScope", () => {
  it("is true for a type or chosen ids, false otherwise", () => {
    expect(isNarrowedScope(DEFAULT_DATA_SCOPE)).toBe(false);
    expect(isNarrowedScope(scope({ showMock: true }))).toBe(false);
    expect(isNarrowedScope(scope({ type: "forward" }))).toBe(true);
    expect(isNarrowedScope(scope({ sessionIds: ["bt"] }))).toBe(true);
  });
});

describe("toggleSessionChoice", () => {
  const toggle = (s: DataScope, id: string) => toggleSessionChoice(all, s, resolveScope(all, s), id);

  it("adds a session to the choice and removes it again", () => {
    expect(toggle(scope(), "bt")).toEqual(["bt"]);
    expect(toggle(scope({ sessionIds: ["bt"] }), "fw")).toEqual(["bt", "fw"]);
    expect(toggle(scope({ sessionIds: ["bt", "fw"] }), "bt")).toEqual(["fw"]);
  });

  it("drops ids of deleted sessions and of hidden mock sessions", () => {
    expect(toggle(scope({ sessionIds: ["gone", "mock-bt", "bt"] }), "fw")).toEqual(["bt", "fw"]);
  });

  it("keeps ids of mock sessions while they are shown", () => {
    expect(toggle(scope({ showMock: true, sessionIds: ["mock-bt"] }), "bt")).toEqual(["mock-bt", "bt"]);
  });

  it("keeps ids of the other type, so both kinds combine under All", () => {
    const stored = scope({ type: "backtest", sessionIds: ["fw"] });
    expect(toggle(stored, "bt")).toEqual(["fw", "bt"]);
    expect(resolveScope(all, { ...stored, type: "all", sessionIds: toggle(stored, "bt") }).shown.map((s) => s.id)).toEqual(["bt", "fw"]);
  });

  it("clears every id when unticking leaves no chosen session among the options", () => {
    expect(toggle(scope({ sessionIds: ["bt"] }), "bt")).toEqual([]);
    expect(toggle(scope({ type: "backtest", sessionIds: ["bt", "fw"] }), "bt")).toEqual([]);
  });
});
