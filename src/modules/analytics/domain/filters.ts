import type { PnlBasis } from "@/modules/trades/domain/trade-math";
import type { AnalyzedTrade } from "./analyzed";

export type OutcomeFilter = "all" | "win" | "loss" | "breakeven";
export type PlanFilter = "all" | "yes" | "no";
export type DirectionFilter = "all" | "long" | "short";

/** Which kind of session the rows come from. Legacy sessions without `kind` count as backtests. */
export type SessionTypeFilter = "all" | "backtest" | "forward";

export function sessionTypeFromParam(v: string | null): SessionTypeFilter {
  return v === "backtest" || v === "forward" ? v : "all";
}

export interface AnalyticsFilters {
  /** Session type: all, backtests or forward tests. */
  sessionType: SessionTypeFilter;
  sessionIds: string[];
  dateFrom: string; // trading date, "" = open
  dateTo: string;
  symbols: string[];
  /** Analyzed contract (falls back to the executed symbol for trades that were not cross-traded). */
  chartSymbols: string[];
  direction: DirectionFilter;
  setups: string[];
  grades: string[];
  marketSessions: string[];
  outcome: OutcomeFilter;
  followedPlan: PlanFilter;
  tags: string[];
  /** Which contract the dollar figures are computed on. Not a row filter: it changes the numbers, not the sample. */
  basis: PnlBasis;
}

export const EMPTY_FILTERS: AnalyticsFilters = {
  sessionType: "all",
  sessionIds: [],
  dateFrom: "",
  dateTo: "",
  symbols: [],
  chartSymbols: [],
  direction: "all",
  setups: [],
  grades: [],
  marketSessions: [],
  outcome: "all",
  followedPlan: "all",
  tags: [],
  basis: "executed",
};

export function applyFilters(rows: readonly AnalyzedTrade[], f: AnalyticsFilters): AnalyzedTrade[] {
  return rows.filter((r) => {
    const t = r.trade;
    if (f.sessionType !== "all" && (r.sessionKind ?? "backtest") !== f.sessionType) return false;
    if (f.sessionIds.length && !f.sessionIds.includes(t.sessionId)) return false;
    if (f.dateFrom && r.m.tradingDate < f.dateFrom) return false;
    if (f.dateTo && r.m.tradingDate > f.dateTo) return false;
    if (f.symbols.length && !f.symbols.includes(t.symbol)) return false;
    if (f.chartSymbols.length && !f.chartSymbols.includes(t.chartSymbol || t.symbol)) return false;
    if (f.direction !== "all" && t.direction !== f.direction) return false;
    if (f.setups.length && !f.setups.includes(t.setup)) return false;
    if (f.grades.length && !f.grades.includes(t.setupGrade)) return false;
    if (f.marketSessions.length && !f.marketSessions.includes(t.marketSession)) return false;
    if (f.outcome !== "all" && r.m.outcome !== f.outcome) return false;
    if (f.followedPlan === "yes" && !t.followedPlan) return false;
    if (f.followedPlan === "no" && t.followedPlan) return false;
    if (f.tags.length && !f.tags.some((tag) => t.tags.includes(tag))) return false;
    return true;
  });
}

/** True when any row filter is active. The P&L basis does not count: it changes values, not the sample. */
export function isFiltered(f: AnalyticsFilters): boolean {
  return JSON.stringify({ ...f, basis: EMPTY_FILTERS.basis }) !== JSON.stringify(EMPTY_FILTERS);
}

interface ParamReader {
  get(name: string): string | null;
}

const list = (v: string | null): string[] => (v ? v.split(",").map((x) => x.trim()).filter(Boolean) : []);

export function filtersFromParams(p: ParamReader): AnalyticsFilters {
  const direction = p.get("dir");
  const outcome = p.get("outcome");
  const plan = p.get("plan");
  return {
    sessionType: sessionTypeFromParam(p.get("type")),
    sessionIds: list(p.get("sessions")),
    dateFrom: p.get("from") ?? "",
    dateTo: p.get("to") ?? "",
    symbols: list(p.get("symbols")),
    chartSymbols: list(p.get("chart")),
    direction: direction === "long" || direction === "short" ? direction : "all",
    setups: list(p.get("setups")),
    grades: list(p.get("grades")),
    marketSessions: list(p.get("msessions")),
    outcome: outcome === "win" || outcome === "loss" || outcome === "breakeven" ? outcome : "all",
    followedPlan: plan === "yes" || plan === "no" ? plan : "all",
    tags: list(p.get("tags")),
    basis: p.get("basis") === "analyzed" ? "analyzed" : "executed",
  };
}

export function filtersToParams(f: AnalyticsFilters): URLSearchParams {
  const p = new URLSearchParams();
  const setList = (k: string, v: string[]) => v.length && p.set(k, v.join(","));
  if (f.sessionType !== "all") p.set("type", f.sessionType);
  setList("sessions", f.sessionIds);
  if (f.dateFrom) p.set("from", f.dateFrom);
  if (f.dateTo) p.set("to", f.dateTo);
  setList("symbols", f.symbols);
  setList("chart", f.chartSymbols);
  if (f.direction !== "all") p.set("dir", f.direction);
  setList("setups", f.setups);
  setList("grades", f.grades);
  setList("msessions", f.marketSessions);
  if (f.outcome !== "all") p.set("outcome", f.outcome);
  if (f.followedPlan !== "all") p.set("plan", f.followedPlan);
  setList("tags", f.tags);
  if (f.basis === "analyzed") p.set("basis", "analyzed");
  return p;
}
