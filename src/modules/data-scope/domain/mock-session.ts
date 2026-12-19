import { isDemoSession } from "@/modules/data-transfer/domain/demo";
import type { BacktestSession } from "@/modules/sessions/domain/types";

/** Tags that mark a session as mock data. Compared after `normalizeTag`. */
export const MOCK_TAGS: readonly string[] = ["mock", "mocked", "mock-data", "mocked-data"];

/** Lower case, trimmed, and runs of spaces or underscores become one hyphen. */
function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase().replace(/[\s_]+/g, "-");
}

/**
 * True for sessions that hold made-up results: demo data (flag or known id) or a session the user tagged
 * `mock`, `mocked`, `mock-data` or `mocked-data`. The tag `demo` alone does not count, because a trader can
 * use it for a real forward test on a demo account.
 */
export function isMockSession(session: Pick<BacktestSession, "id" | "isDemo" | "tags">): boolean {
  if (isDemoSession(session)) return true;
  return (session.tags ?? []).some((tag) => MOCK_TAGS.includes(normalizeTag(tag)));
}
