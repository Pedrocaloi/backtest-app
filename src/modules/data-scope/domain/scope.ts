import { sessionKind, type BacktestSession } from "@/modules/sessions/domain/types";
import { isMockSession } from "./mock-session";

export type ScopeType = "all" | "backtest" | "forward";

/** Which sessions feed the panels. One value for the whole app, stored on this computer. */
export interface DataScope {
  type: ScopeType;
  /** Empty means all sessions. */
  sessionIds: string[];
  showMock: boolean;
}

export const DEFAULT_DATA_SCOPE: DataScope = { type: "all", sessionIds: [], showMock: false };

export interface ResolvedScope {
  /** Sessions allowed by the mock checkbox: the real ones, plus the mock ones when they are shown. */
  eligible: BacktestSession[];
  /** Eligible sessions of the chosen type. What the session picker offers. */
  options: BacktestSession[];
  /** The sessions the panels read from. */
  shown: BacktestSession[];
  /** Chosen ids that are still among the options. Empty means every option is shown. */
  selectedIds: string[];
  /** How many mock sessions exist, shown or not. */
  mockCount: number;
  /** Sessions exist but every one of them is mock and hidden. */
  onlyHiddenMock: boolean;
}

/**
 * 1. Drop the mock sessions unless `showMock` is on. 2. Keep the chosen type (sessions without `kind` are backtests).
 * 3. Keep the chosen ids; when none of them is left, every session from step 2 is shown.
 * The stored ids are never changed by step 3, so widening the type brings the earlier choice back.
 */
export function resolveScope(sessions: readonly BacktestSession[], scope: DataScope): ResolvedScope {
  const eligible = sessions.filter((s) => scope.showMock || !isMockSession(s));
  const options = scope.type === "all" ? eligible : eligible.filter((s) => sessionKind(s) === scope.type);
  const chosen = new Set(scope.sessionIds);
  const picked = chosen.size > 0 ? options.filter((s) => chosen.has(s.id)) : [];
  return {
    eligible,
    options,
    shown: picked.length > 0 ? picked : options,
    selectedIds: picked.map((s) => s.id),
    mockCount: sessions.filter(isMockSession).length,
    onlyHiddenMock: sessions.length > 0 && eligible.length === 0,
  };
}

/** The same scope with the mock checkbox applied and nothing else. Used where only that part of the scope matters. */
export function withoutHiddenMock<T extends Pick<BacktestSession, "id" | "isDemo" | "tags">>(sessions: readonly T[], showMock: boolean): T[] {
  return sessions.filter((s) => showMock || !isMockSession(s));
}

export interface ClosedOutside {
  /** Closed trades in sessions the mock checkbox allows but the scope does not show. */
  elsewhere: number;
  /** Closed trades in mock sessions that are hidden. */
  inHiddenMock: number;
}

/** What the empty states say exists outside the scope. `closedBySession` counts closed trades per session id. */
export function countClosedOutside(closedBySession: ReadonlyMap<string, number>, sessions: readonly BacktestSession[], resolved: ResolvedScope): ClosedOutside {
  const shown = new Set(resolved.shown.map((s) => s.id));
  const eligible = new Set(resolved.eligible.map((s) => s.id));
  let elsewhere = 0;
  let inHiddenMock = 0;
  for (const s of sessions) {
    const n = closedBySession.get(s.id) ?? 0;
    if (eligible.has(s.id)) {
      if (!shown.has(s.id)) elsewhere += n;
    } else if (isMockSession(s)) {
      inHiddenMock += n;
    }
  }
  return { elsewhere, inHiddenMock };
}

/** "Show all sessions": type All and no chosen ids. The mock checkbox is left alone. */
export const SHOW_ALL_SESSIONS: Pick<DataScope, "type" | "sessionIds"> = { type: "all", sessionIds: [] };

/** True when the type or the chosen ids narrow the sessions, so turning on mock sessions alone may still show nothing. */
export function isNarrowedScope(scope: DataScope): boolean {
  return scope.type !== "all" || scope.sessionIds.length > 0;
}

/**
 * The stored ids after ticking or unticking one session in the picker.
 * Ids of deleted sessions and of hidden mock sessions are dropped. Ids of the other type stay, so a backtest and a
 * forward test picked under different types combine under All. When no chosen id is left among the options, the control
 * says "All sessions", so every id is cleared.
 */
export function toggleSessionChoice(sessions: readonly BacktestSession[], scope: DataScope, resolved: ResolvedScope, id: string): string[] {
  const allowed = new Set(sessions.filter((s) => scope.showMock || !isMockSession(s)).map((s) => s.id));
  const base = scope.sessionIds.filter((x) => allowed.has(x));
  const next = resolved.selectedIds.includes(id) ? base.filter((x) => x !== id) : [...base, id];
  const optionIds = new Set(resolved.options.map((s) => s.id));
  return next.some((x) => optionIds.has(x)) ? next : [];
}
