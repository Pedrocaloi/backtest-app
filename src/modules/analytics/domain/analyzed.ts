import { sessionKind, type BacktestSession, type SessionKind } from "@/modules/sessions/domain/types";
import { computeTradeMetrics, type PnlBasis, type TradeMetrics } from "@/modules/trades/domain/trade-math";
import type { Trade } from "@/modules/trades/domain/types";

/** A closed trade together with its computed metrics. The unit of all analytics. */
export interface AnalyzedTrade {
  trade: Trade;
  /** Metrics computed on the active P&L basis (executed contract by default). */
  m: TradeMetrics;
  sessionName: string;
  /** Backtest or forward test, resolved from the session (legacy sessions are backtests). */
  sessionKind: SessionKind;
  /** Session equity right before this trade: starting balance + net P&L of the session's earlier closed trades. */
  equityBefore: number;
  /** Initial risk in dollars / equityBefore (null when equity is not positive). */
  riskPct: number | null;
  /** Net P&L / equityBefore (null when equity is not positive). */
  profitPct: number | null;
}

export type AnalyzedBase = Omit<AnalyzedTrade, "equityBefore" | "riskPct" | "profitPct">;

export function compareTrades(a: Pick<AnalyzedTrade, "trade">, b: Pick<AnalyzedTrade, "trade">): number {
  if (a.trade.entryTime !== b.trade.entryTime) return a.trade.entryTime < b.trade.entryTime ? -1 : 1;
  return a.trade.tradeNumber - b.trade.tradeNumber;
}

/**
 * Adds equityBefore / riskPct / profitPct to rows (any order in, trade order out). Equity is tracked per
 * session, so it follows the P&L basis the rows were computed with.
 */
export function annotateEquity(rows: readonly AnalyzedBase[], startingBalanceOf: (sessionId: string) => number): AnalyzedTrade[] {
  const equity = new Map<string, number>();
  return [...rows].sort(compareTrades).map((row) => {
    const sid = row.trade.sessionId;
    const before = equity.get(sid) ?? startingBalanceOf(sid);
    equity.set(sid, before + row.m.netPnl);
    return {
      ...row,
      equityBefore: before,
      riskPct: before > 0 ? row.m.riskDollars / before : null,
      profitPct: before > 0 ? row.m.netPnl / before : null,
    };
  });
}

/**
 * Closed trades only, ordered by entryTime then tradeNumber.
 * The single place where the P&L basis is applied: every KPI, breakdown, chart and simulation reads these rows.
 */
export function analyzeTrades(
  trades: readonly Trade[],
  sessions: readonly BacktestSession[],
  opts: { basis?: PnlBasis } = {},
): AnalyzedTrade[] {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const base: AnalyzedBase[] = [];
  for (const trade of trades) {
    const session = byId.get(trade.sessionId);
    if (!session) continue;
    const m = computeTradeMetrics(trade, session, { basis: opts.basis });
    if (!m.isClosed) continue;
    base.push({ trade, m, sessionName: session.name, sessionKind: sessionKind(session) });
  }
  return annotateEquity(base, (sid) => byId.get(sid)?.startingBalance ?? 0);
}

export function rOf(a: Pick<AnalyzedTrade, "m">): number {
  return a.m.rMultiple ?? 0;
}
