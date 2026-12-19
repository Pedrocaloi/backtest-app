import { DEFAULT_DATA_SCOPE, type DataScope } from "./scope";

/** Key of the stored scope in `localStorage`. */
export const DATA_SCOPE_KEY = "backtest-journal.data-scope";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Cleans a scope value field by field: anything missing or of the wrong type takes its default. Ids are unique strings. */
export function normalizeDataScope(v: unknown): DataScope {
  if (!isRecord(v)) return DEFAULT_DATA_SCOPE;
  const ids = Array.isArray(v.sessionIds) ? [...new Set(v.sessionIds.filter((x): x is string => typeof x === "string" && x !== ""))] : [];
  return {
    type: v.type === "backtest" || v.type === "forward" ? v.type : "all",
    sessionIds: ids,
    showMock: v.showMock === true,
  };
}

/** Never throws: a missing, broken or wrong-shaped value is the default scope. */
export function parseDataScope(raw: string | null | undefined): DataScope {
  if (!raw) return DEFAULT_DATA_SCOPE;
  try {
    return normalizeDataScope(JSON.parse(raw));
  } catch {
    return DEFAULT_DATA_SCOPE;
  }
}

export function serializeDataScope(scope: DataScope): string {
  return JSON.stringify({ type: scope.type, sessionIds: scope.sessionIds, showMock: scope.showMock });
}

export function sameDataScope(a: DataScope, b: DataScope): boolean {
  return a.type === b.type && a.showMock === b.showMock && a.sessionIds.length === b.sessionIds.length && a.sessionIds.every((id, i) => id === b.sessionIds[i]);
}
