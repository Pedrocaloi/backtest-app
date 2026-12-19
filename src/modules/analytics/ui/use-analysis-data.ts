"use client";

import { useMemo } from "react";
import { countClosedOutside, resolveScope, type ClosedOutside, type DataScope, type ResolvedScope } from "@/modules/data-scope/domain/scope";
import { useDataScope } from "@/modules/data-scope/ui/use-data-scope";
import { useSessions, useSettings } from "@/modules/sessions/infrastructure/sessions.repo";
import type { AppSettings, BacktestSession } from "@/modules/sessions/domain/types";
import type { PnlBasis } from "@/modules/trades/domain/trade-math";
import { useTrades } from "@/modules/trades/infrastructure/trades.repo";
import { analyzeTrades, type AnalyzedTrade } from "../domain/analyzed";

/** What the data scope left out. Absent when the data is limited to one session. */
export interface AnalysisScope {
  value: DataScope;
  resolved: ResolvedScope;
  /** Every stored session. */
  allSessions: BacktestSession[];
  /** Closed trades of every stored session, before the scope. */
  allAnalyzed: AnalyzedTrade[];
  /** Closed trades that exist outside the scope, for the empty states. */
  outside: ClosedOutside;
}

export interface AnalysisData {
  loading: boolean;
  /** The sessions the rows come from: the ones in the data scope, or the single session. */
  sessions: BacktestSession[];
  settings: AppSettings | undefined;
  /** Every closed trade of those sessions, before filters. */
  analyzed: AnalyzedTrade[];
  /** Trades of those sessions, open and closed. */
  totalTrades: number;
  scope: AnalysisScope | null;
}

/**
 * Loads sessions + trades and turns closed trades into analyzed rows. Without `scopeSessionId` the rows come from the
 * sessions in the shared data scope (modules/data-scope); with it, from that one session and the global scope does not apply.
 * `basis` is applied here, once: every KPI, breakdown, chart and simulation built from these rows follows it.
 */
export function useAnalysisData(scopeSessionId?: string, basis: PnlBasis = "executed"): AnalysisData {
  const scope = useDataScope();
  const allSessions = useSessions();
  const trades = useTrades(scopeSessionId ? { sessionId: scopeSessionId } : {});
  const settings = useSettings();

  const base = useMemo(() => {
    if (!allSessions || !trades) return null;
    const sessions = scopeSessionId ? allSessions.filter((s) => s.id === scopeSessionId) : allSessions;
    return { sessions, analyzed: analyzeTrades(trades, sessions, { basis }) };
  }, [allSessions, trades, scopeSessionId, basis]);

  return useMemo<AnalysisData>(() => {
    if (!allSessions || !trades || !settings || !base) {
      return { loading: true, sessions: [], settings, analyzed: [], totalTrades: 0, scope: null };
    }
    if (scopeSessionId) {
      return { loading: false, sessions: base.sessions, settings, analyzed: base.analyzed, totalTrades: trades.length, scope: null };
    }
    const resolved = resolveScope(allSessions, scope);
    const shownIds = new Set(resolved.shown.map((s) => s.id));
    const closedBySession = new Map<string, number>();
    for (const r of base.analyzed) closedBySession.set(r.trade.sessionId, (closedBySession.get(r.trade.sessionId) ?? 0) + 1);
    return {
      loading: false,
      sessions: resolved.shown,
      settings,
      analyzed: base.analyzed.filter((r) => shownIds.has(r.trade.sessionId)),
      totalTrades: trades.filter((t) => shownIds.has(t.sessionId)).length,
      scope: { value: scope, resolved, allSessions, allAnalyzed: base.analyzed, outside: countClosedOutside(closedBySession, allSessions, resolved) },
    };
  }, [allSessions, trades, settings, base, scopeSessionId, scope]);
}

export { resolveStartingBalance } from "../domain/starting-balance";
