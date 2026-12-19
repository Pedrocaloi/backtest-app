import type { AppSettings, BacktestSession } from "@/modules/sessions/domain/types";

/** Exactly one session shown -> its own starting balance, otherwise the aggregate base from settings. */
export function resolveStartingBalance(sessions: readonly BacktestSession[], settings: AppSettings | undefined): number {
  if (sessions.length === 1) return sessions[0].startingBalance;
  return settings?.aggregateStartingBalance ?? 50000;
}
