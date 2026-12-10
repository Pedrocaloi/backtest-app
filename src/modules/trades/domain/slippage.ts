import { dirSign } from "./trade-math";
import type { Trade } from "./types";

export type SlippageInput = Pick<Trade, "direction" | "entryPrice" | "plannedEntryPrice" | "stopLoss" | "exits" | "instrumentSnapshot">;

export interface MeasuredSlippage {
  /** Ticks of adverse entry slippage, null without a planned entry. */
  entry: number | null;
  /** Quantity-weighted ticks of adverse slippage on legs with reason "stop", null without such legs. */
  stop: number | null;
  /** Mean of the available sides (ticks per side), null when neither side can be measured. */
  perSide: number | null;
}

/**
 * Slippage measured from real fills, in ticks, positive = adverse.
 * Entry: (fill - planned) x dir / tickSize. Stop exits: (stopLoss - legPrice) x dir / tickSize.
 */
export function measureSlippage(t: SlippageInput): MeasuredSlippage {
  const dir = dirSign(t.direction);
  const tick = t.instrumentSnapshot.tickSize;
  const entry =
    t.plannedEntryPrice !== undefined && Number.isFinite(t.plannedEntryPrice) && tick > 0
      ? ((t.entryPrice - t.plannedEntryPrice) * dir) / tick
      : null;

  let qty = 0;
  let weighted = 0;
  for (const leg of t.exits) {
    if (leg.reason !== "stop" || !(leg.contracts > 0)) continue;
    qty += leg.contracts;
    weighted += ((t.stopLoss - leg.price) * dir) / tick * leg.contracts;
  }
  const stop = qty > 0 && tick > 0 ? weighted / qty : null;

  const sides = [entry, stop].filter((x): x is number => x !== null && Number.isFinite(x));
  return { entry, stop, perSide: sides.length > 0 ? sides.reduce((a, b) => a + b, 0) / sides.length : null };
}

/** Per-trade measured slippage in ticks per side, or null when neither side can be measured. */
export function measuredSlippageTicks(t: SlippageInput): number | null {
  return measureSlippage(t).perSide;
}
