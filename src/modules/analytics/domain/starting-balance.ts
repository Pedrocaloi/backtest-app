import type { AppSettings, BacktestSession } from "@/modules/sessions/domain/types";
import { sessionKind } from "@/modules/sessions/domain/types";
import type { AnalyticsFilters } from "./filters";

/**
 * One session selected -> its starting balance, otherwise the aggregate base from settings.
 * The session-type filter narrows the candidate sessions first, so `?type=` and the balance always agree.
 */
export function resolveStartingBalance(
  filters: Pick<AnalyticsFilters, "sessionIds"> & Partial<Pick<AnalyticsFilters, "sessionType">>,
  sessions: readonly BacktestSession[],
  settings: AppSettings | undefined,
): number {
  const type = filters.sessionType ?? "all";
  const ofType = type === "all" ? sessions : sessions.filter((s) => sessionKind(s) === type);
  const selected = filters.sessionIds.length > 0 ? ofType.filter((s) => filters.sessionIds.includes(s.id)) : ofType;
  if (selected.length === 1) return selected[0].startingBalance;
  return settings?.aggregateStartingBalance ?? 50000;
}
