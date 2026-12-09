import type { BacktestSession } from "@/modules/sessions/domain/types";
import type { Direction, ExitLeg, HtfBias, Trade } from "./types";
import {
  classifyMarketSession,
  hourOf,
  isRTH,
  minutesBetween,
  monthOf,
  tradingDate,
  weekdayOf,
} from "./market-time";

/** Fields of Trade needed for math (allows partially built trades in the form preview). */
export type TradeCore = Pick<
  Trade,
  | "direction"
  | "entryTime"
  | "entryPrice"
  | "contracts"
  | "stopLoss"
  | "exits"
  | "instrumentSnapshot"
  | "checklistMet"
  | "htfBias"
> &
  Partial<
    Pick<
      Trade,
      | "exitTime"
      | "takeProfit"
      | "maePrice"
      | "mfePrice"
      | "commission"
      | "slippageTicks"
      | "symbol"
      | "chartSymbol"
      | "chartInstrumentSnapshot"
    >
  >;

/** Which contract the dollar figures are computed on for cross-traded trades. */
export type PnlBasis = "executed" | "analyzed";

export type SessionCore = Pick<
  BacktestSession,
  "commissionPerContractRT" | "slippageTicksPerSide" | "breakevenThresholdR" | "checklist" | "riskModel" | "riskValue"
>;

export type Outcome = "win" | "loss" | "breakeven";
export type HtfAlignment = "with" | "against" | "neutral";

export interface TradeMetrics {
  isClosed: boolean;
  hasExits: boolean;
  avgExitPrice: number | null;
  grossPnl: number;
  pointsPnl: number;
  ticksPnl: number;
  commission: number;
  slippageCost: number;
  netPnl: number;
  riskPoints: number;
  riskTicks: number;
  riskDollars: number;
  rMultiple: number | null;
  grossR: number | null;
  plannedRR: number | null;
  maePoints: number | null;
  maeTicks: number | null;
  maeR: number | null;
  mfePoints: number | null;
  mfeTicks: number | null;
  mfeR: number | null;
  exitEfficiency: number | null;
  stopHeat: number | null;
  targetReached: boolean | null;
  durationMinutes: number | null;
  outcome: Outcome | null;
  hour: number;
  weekday: number;
  tradingDate: string;
  month: string;
  isRTH: boolean;
  htfAlignment: HtfAlignment;
  checklistScore: number | null;
  positionSizeSuggestion: number | null;
}

/** True when the trade was analyzed on a different contract than the one executed. */
export function isCrossTraded(t: Pick<Trade, "symbol" | "chartSymbol">): boolean {
  return !!t.chartSymbol && t.chartSymbol !== t.symbol;
}

/**
 * The same trade as if it had been executed on its analyzed contract: that contract's tick value and
 * commission (commissionRT x contracts). Prices, quantity and slippage tick count are unchanged.
 * Trades that are not cross-traded (or lack a frozen chart snapshot) are returned as-is.
 */
export function toAnalyzedBasis<T extends TradeCore>(trade: T): T {
  const snap = trade.chartInstrumentSnapshot;
  if (!snap || !trade.chartSymbol || trade.chartSymbol === trade.symbol) return trade;
  return {
    ...trade,
    instrumentSnapshot: { tickSize: snap.tickSize, tickValue: snap.tickValue },
    commission: snap.commissionRT * trade.contracts,
  };
}

export const dirSign =(d: Direction): 1 | -1 => (d === "long" ? 1 : -1);

export function pointValueOf(snap: { tickSize: number; tickValue: number }): number {
  return snap.tickValue / snap.tickSize;
}

export function sumContracts(exits: readonly ExitLeg[]): number {
  let s = 0;
  for (const e of exits) s += e.contracts;
  return s;
}

export function lastLegTime(exits: readonly ExitLeg[]): string | undefined {
  for (let i = exits.length - 1; i >= 0; i--) {
    if (exits[i].time) return exits[i].time;
  }
  return undefined;
}

export function htfAlignmentOf(direction: Direction, bias: HtfBias): HtfAlignment {
  if (bias === "neutral") return "neutral";
  if ((direction === "long" && bias === "bullish") || (direction === "short" && bias === "bearish")) return "with";
  return "against";
}

export function classifyOutcome(r: number | null, netPnl: number, breakevenThresholdR: number): Outcome {
  if (r !== null) {
    if (Math.abs(r) < breakevenThresholdR) return "breakeven";
    return r > 0 ? "win" : "loss";
  }
  return netPnl > 0 ? "win" : netPnl < 0 ? "loss" : "breakeven";
}

/**
 * Contracts suggested by the session risk model.
 * fixed-dollar: floor(riskValue / (riskTicks * tickValue)); percent-equity uses equity * riskValue / 100.
 */
export function suggestPositionSize(
  input: { entryPrice: number; stopLoss: number; instrumentSnapshot: { tickSize: number; tickValue: number } },
  session: Pick<SessionCore, "riskModel" | "riskValue">,
  equity?: number,
): number | null {
  if (session.riskModel === "fixed-contracts") return session.riskValue > 0 ? Math.floor(session.riskValue) : null;
  const { tickSize, tickValue } = input.instrumentSnapshot;
  const riskTicks = Math.abs(input.entryPrice - input.stopLoss) / tickSize;
  if (!Number.isFinite(riskTicks) || riskTicks <= 0) return null;
  const budget =
    session.riskModel === "fixed-dollar"
      ? session.riskValue
      : equity !== undefined
        ? (equity * session.riskValue) / 100
        : NaN;
  if (!Number.isFinite(budget) || budget <= 0) return null;
  return Math.max(0, Math.floor(budget / (riskTicks * tickValue) + 1e-9));
}

export function computeTradeMetrics(
  input: TradeCore,
  session: SessionCore,
  opts: { equity?: number; basis?: PnlBasis } = {},
): TradeMetrics {
  const trade = opts.basis === "analyzed" ? toAnalyzedBasis(input) : input;
  const dir = dirSign(trade.direction);
  const { tickSize, tickValue } = trade.instrumentSnapshot;
  const pv = pointValueOf(trade.instrumentSnapshot);
  const exits = trade.exits ?? [];
  const exitQty = sumContracts(exits);
  const hasExits = exits.length > 0 && exitQty > 0;
  const isClosed = hasExits && exitQty === trade.contracts;

  let weighted = 0;
  let gross = 0;
  for (const leg of exits) {
    weighted += leg.price * leg.contracts;
    gross += dir * (leg.price - trade.entryPrice) * pv * leg.contracts;
  }
  const avgExitPrice = hasExits ? weighted / exitQty : null;
  const pointsPnl = avgExitPrice === null ? 0 : dir * (avgExitPrice - trade.entryPrice);
  const ticksPnl = pointsPnl / tickSize;

  const commission = trade.commission ?? session.commissionPerContractRT * trade.contracts;
  const slippageTicks = trade.slippageTicks ?? session.slippageTicksPerSide * 2;
  const slippageCost = slippageTicks * tickValue * trade.contracts;
  const netPnl = gross - commission - slippageCost;

  const riskPoints = Math.abs(trade.entryPrice - trade.stopLoss);
  const riskTicks = riskPoints / tickSize;
  const riskDollars = riskPoints * pv * trade.contracts;
  const rMultiple = riskDollars > 0 ? netPnl / riskDollars : null;
  const grossR = riskDollars > 0 ? gross / riskDollars : null;
  const plannedRR =
    trade.takeProfit !== undefined && riskPoints > 0 ? Math.abs(trade.takeProfit - trade.entryPrice) / riskPoints : null;

  const hasMae = trade.maePrice !== undefined && Number.isFinite(trade.maePrice);
  const hasMfe = trade.mfePrice !== undefined && Number.isFinite(trade.mfePrice);
  const maePoints = hasMae ? Math.max(0, dir * (trade.entryPrice - (trade.maePrice as number))) : null;
  const mfePoints = hasMfe ? Math.max(0, dir * ((trade.mfePrice as number) - trade.entryPrice)) : null;
  const maeR = maePoints !== null && riskPoints > 0 ? maePoints / riskPoints : null;
  const mfeR = mfePoints !== null && riskPoints > 0 ? mfePoints / riskPoints : null;

  const exitTime = trade.exitTime ?? lastLegTime(exits);
  const durationMinutes = exitTime ? minutesBetween(trade.entryTime, exitTime) : null;
  const td = tradingDate(trade.entryTime);

  return {
    isClosed,
    hasExits,
    avgExitPrice,
    grossPnl: gross,
    pointsPnl,
    ticksPnl,
    commission,
    slippageCost,
    netPnl,
    riskPoints,
    riskTicks,
    riskDollars,
    rMultiple,
    grossR,
    plannedRR,
    maePoints,
    maeTicks: maePoints === null ? null : maePoints / tickSize,
    maeR,
    mfePoints,
    mfeTicks: mfePoints === null ? null : mfePoints / tickSize,
    mfeR,
    exitEfficiency: mfePoints !== null && mfePoints > 0 ? pointsPnl / mfePoints : null,
    stopHeat: maeR,
    targetReached:
      trade.takeProfit !== undefined && hasMfe ? dir * ((trade.mfePrice as number) - trade.takeProfit) >= -1e-9 : null,
    durationMinutes: durationMinutes !== null && durationMinutes >= 0 ? durationMinutes : null,
    outcome: isClosed ? classifyOutcome(rMultiple, netPnl, session.breakevenThresholdR) : null,
    hour: hourOf(trade.entryTime),
    weekday: weekdayOf(trade.entryTime),
    tradingDate: td,
    month: monthOf(trade.entryTime),
    isRTH: isRTH(trade.entryTime),
    htfAlignment: htfAlignmentOf(trade.direction, trade.htfBias),
    checklistScore: session.checklist.length > 0 ? trade.checklistMet.length / session.checklist.length : null,
    positionSizeSuggestion: suggestPositionSize(trade, session, opts.equity),
  };
}

/** Market session auto-suggestion (re-exported for form code). */
export const suggestMarketSession = classifyMarketSession;
