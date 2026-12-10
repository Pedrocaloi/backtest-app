"use client";

import { useMemo } from "react";
import { useSessions, useSettings } from "@/modules/sessions/infrastructure/sessions.repo";
import type { AppSettings, BacktestSession } from "@/modules/sessions/domain/types";
import type { PnlBasis } from "@/modules/trades/domain/trade-math";
import { useTrades } from "@/modules/trades/infrastructure/trades.repo";
import { analyzeTrades, type AnalyzedTrade } from "../domain/analyzed";

export interface AnalysisData {
  loading: boolean;
  sessions: BacktestSession[];
  settings: AppSettings | undefined;
  /** Every closed trade (optionally limited to one session), before filters. */
  analyzed: AnalyzedTrade[];
  totalTrades: number;
}

/**
 * Loads sessions + trades and turns closed trades into analyzed rows. `scopeSessionId` limits everything to one session.
 * `basis` is applied here, once: every KPI, breakdown, chart and simulation built from these rows follows it.
 */
export function useAnalysisData(scopeSessionId?: string, basis: PnlBasis = "executed"): AnalysisData {
  const allSessions = useSessions();
  const trades = useTrades(scopeSessionId ? { sessionId: scopeSessionId } : {});
  const settings = useSettings();
  return useMemo(() => {
    if (!allSessions || !trades || !settings) {
      return { loading: true, sessions: [], settings, analyzed: [], totalTrades: 0 };
    }
    const sessions = scopeSessionId ? allSessions.filter((s) => s.id === scopeSessionId) : allSessions;
    return { loading: false, sessions, settings, analyzed: analyzeTrades(trades, sessions, { basis }), totalTrades: trades.length };
  }, [allSessions, trades, settings, scopeSessionId, basis]);
}

export { resolveStartingBalance } from "../domain/starting-balance";
