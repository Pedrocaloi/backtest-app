import type { Trade } from "./types";

/**
 * How the form should call `saveTrade`. A form that already stored its trade once (the save worked but a later step,
 * such as attaching a screenshot, failed) must treat that trade as existing from then on: saving it again as new would
 * give it another trade number and leave a gap. The stored number and creation time are kept; the id never changes.
 */
export function planTradeSave(draft: Trade, opts: { isEdit: boolean; saved: Trade | null }): { trade: Trade; isNew: boolean } {
  const { saved } = opts;
  if (!saved) return { trade: draft, isNew: !opts.isEdit };
  const trade = { ...draft, id: saved.id, tradeNumber: saved.tradeNumber, createdAt: saved.createdAt };
  // A still-open planned trade keeps its stored exit reason (normally "unset"): the form draft of a quick log defaults
  // to "manual", and a retry must not overwrite it.
  if (saved.plan && draft.exits.length === 0) trade.exitReason = saved.exitReason;
  return { trade, isNew: false };
}
