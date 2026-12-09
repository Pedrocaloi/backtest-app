import type { ExitLeg, ExitReason } from "./types";

export type QuickExitKind = "stop" | "target";

export interface QuickExitInput {
  kind: QuickExitKind;
  stopLoss: number | undefined;
  /** The trade's single planned target (the "take profit" field). */
  takeProfit: number | undefined;
  /** Full position size. */
  contracts: number | undefined;
  /** Current exit legs; only the first leg's time is carried over. */
  exits: readonly ExitLeg[];
}

const finite = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n) && n > 0;

/** Why a quick exit cannot be built, or null when it can. */
export function quickExitBlocker(input: Pick<QuickExitInput, "kind" | "stopLoss" | "takeProfit" | "contracts">): string | null {
  const price = input.kind === "stop" ? input.stopLoss : input.takeProfit;
  if (!finite(price)) return input.kind === "stop" ? "Enter a stop loss first." : "Enter a take profit first.";
  if (!finite(input.contracts)) return "Enter the number of contracts first.";
  return null;
}

/**
 * Builds the single exit leg for "Stopped out" / "Target hit": the full position at the stop or target price.
 * Keeps the time of the first existing leg. Returns null when the price or the quantity is missing.
 */
export function buildQuickExit(input: QuickExitInput): ExitLeg[] | null {
  if (quickExitBlocker(input) !== null) return null;
  const price = (input.kind === "stop" ? input.stopLoss : input.takeProfit) as number;
  const reason: ExitReason = input.kind;
  const leg: ExitLeg = { price, contracts: input.contracts as number, reason };
  const time = input.exits[0]?.time;
  if (time) leg.time = time;
  return [leg];
}
