import { annotateEquity, type AnalyzedTrade } from "@/modules/analytics/domain/analyzed";
import { createDefaultSession } from "@/modules/sessions/domain/schema";
import { sessionKind, type BacktestSession } from "@/modules/sessions/domain/types";
import { computeTradeMetrics, type PnlBasis } from "@/modules/trades/domain/trade-math";
import type { Trade } from "@/modules/trades/domain/types";

export const NOW = "2025-01-01T00:00:00.000Z";

export function makeSession(over: Partial<BacktestSession> = {}): BacktestSession {
  return {
    ...createDefaultSession("s1", NOW),
    name: "Test session",
    strategyName: "Test strategy",
    commissionPerContractRT: 0,
    slippageTicksPerSide: 0,
    riskValue: 250,
    ...over,
  };
}

/** ES long, entry 5000.00, stop 4995.00 (20 ticks = $250/contract), no exits unless provided. */
export function makeTrade(over: Partial<Trade> = {}): Trade {
  return {
    id: "t1",
    sessionId: "s1",
    tradeNumber: 1,
    symbol: "ES",
    instrumentSnapshot: { tickSize: 0.25, tickValue: 12.5 },
    direction: "long",
    entryTime: "2025-03-10T09:45",
    entryPrice: 5000,
    contracts: 1,
    entryType: "market",
    stopLoss: 4995,
    exits: [],
    setup: "ORB",
    setupGrade: "A",
    checklistMet: [],
    marketSession: "ny-am",
    marketCondition: "range",
    htfBias: "neutral",
    keyLevels: [],
    orderFlowSignals: [],
    newsEvent: "none",
    followedPlan: true,
    mistakes: [],
    confidence: 3,
    exitReason: "target",
    tags: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  };
}

/** Closed ES trade with a single exit leg. pnlPoints is the exit offset vs entry (for the direction). */
export function closedTrade(id: string, entryTime: string, exitPrice: number, over: Partial<Trade> = {}): Trade {
  return makeTrade({
    id,
    entryTime,
    exits: [{ price: exitPrice, contracts: over.contracts ?? 1, time: entryTime.slice(0, 11) + "10:30" }],
    ...over,
  });
}

export function analyze(trades: Trade[], session: BacktestSession = makeSession(), basis?: PnlBasis): AnalyzedTrade[] {
  const base = trades
    .map((trade, i) => ({ trade: { ...trade, tradeNumber: trade.tradeNumber || i + 1 }, m: computeTradeMetrics(trade, session, { basis }), sessionName: session.name, sessionKind: sessionKind(session) }))
    .filter((r) => r.m.isClosed);
  return annotateEquity(base, () => session.startingBalance);
}
