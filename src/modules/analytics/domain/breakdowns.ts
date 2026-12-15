import { mean, ratio, sum } from "@/shared/lib/stats";
import { optionLabel } from "@/modules/trades/domain/constants";
import { DISCIPLINE_CATEGORIES, DISCIPLINE_LABELS, disciplineCategory, type DisciplineCategory } from "@/modules/trades/domain/plan";
import { isCrossTraded } from "@/modules/trades/domain/trade-math";
import { rOf, type AnalyzedTrade } from "./analyzed";

export const NONE_KEY = "(none)";
export const LOW_SAMPLE = 20;

export type Dimension =
  | "setup"
  | "setupGrade"
  | "symbol"
  | "chartSymbol"
  | "crossPair"
  | "direction"
  | "session"
  | "sessionType"
  | "marketSession"
  | "hour"
  | "weekday"
  | "month"
  | "timeframe"
  | "marketCondition"
  | "dayType"
  | "openType"
  | "htfAlignment"
  | "locationVsValue"
  | "locationVsVwap"
  | "keyLevels"
  | "orderFlowSignals"
  | "entryType"
  | "exitReason"
  | "mistakes"
  | "followedPlan"
  | "discipline"
  | "confidence"
  | "newsEvent"
  | "newsType"
  | "emotionalState"
  | "postExit"
  | "isRTH"
  | "tags"
  | "checklistMet"
  | "plannedRR"
  | "riskSize";

export interface DimensionDef {
  id: Dimension;
  label: string;
  multi: boolean;
  /** Keys (raw values) for a trade. Empty array -> "(none)". */
  keys: (r: AnalyzedTrade) => string[];
  /** Human label for a key. */
  labelFor: (key: string) => string;
  /** Natural order of keys (for ordered dimensions). When absent rows sort by count. */
  order?: (a: string, b: string) => number;
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const PLANNED_RR_BUCKETS = ["<1", "1–2", "2–3", "3+", "none"] as const;
export const RISK_SIZE_BUCKETS = ["≤4", "5–8", "9–16", "17–32", ">32"] as const;

export function plannedRRBucket(rr: number | null): string {
  if (rr === null) return "none";
  if (rr < 1) return "<1";
  if (rr < 2) return "1–2";
  if (rr < 3) return "2–3";
  return "3+";
}

export function riskSizeBucket(ticks: number): string {
  if (ticks <= 4) return "≤4";
  if (ticks <= 8) return "5–8";
  if (ticks <= 16) return "9–16";
  if (ticks <= 32) return "17–32";
  return ">32";
}

const orderBy = (list: readonly string[]) => (a: string, b: string) => list.indexOf(a) - list.indexOf(b);
const ident = (k: string) => k;
const lbl = (group: string) => (k: string) => optionLabel(group, k);
const single = (fn: (r: AnalyzedTrade) => string | undefined | null) => (r: AnalyzedTrade) => {
  const v = fn(r);
  return v === undefined || v === null || v === "" ? [] : [v];
};

export const DIMENSIONS: DimensionDef[] = [
  { id: "setup", label: "Setup", multi: false, keys: single((r) => r.trade.setup), labelFor: ident },
  {
    id: "setupGrade",
    label: "Setup grade",
    multi: false,
    keys: single((r) => r.trade.setupGrade),
    labelFor: ident,
    order: orderBy(["A+", "A", "B", "C"]),
  },
  { id: "symbol", label: "Symbol", multi: false, keys: single((r) => r.trade.symbol), labelFor: ident },
  {
    id: "chartSymbol",
    label: "Analyzed on",
    multi: false,
    // Falls back to the executed symbol when the trade was not cross-traded.
    keys: single((r) => r.trade.chartSymbol || r.trade.symbol),
    labelFor: ident,
  },
  {
    id: "crossPair",
    label: "Contract pair",
    multi: false,
    keys: single((r) => (isCrossTraded(r.trade) ? `${r.trade.chartSymbol} → ${r.trade.symbol}` : undefined)),
    labelFor: ident,
  },
  { id: "direction", label: "Direction", multi: false, keys: single((r) => r.trade.direction), labelFor: lbl("direction") },
  { id: "session", label: "Session", multi: false, keys: single((r) => r.sessionName), labelFor: ident },
  {
    id: "sessionType",
    label: "Session type",
    multi: false,
    keys: single((r) => r.sessionKind ?? "backtest"),
    labelFor: (k) => (k === "forward" ? "Forward test" : "Backtest"),
    order: orderBy(["backtest", "forward"]),
  },
  {
    id: "marketSession",
    label: "Market session",
    multi: false,
    keys: single((r) => r.trade.marketSession),
    labelFor: lbl("marketSession"),
    order: orderBy(["asia", "london", "ny-premarket", "ny-am", "ny-lunch", "ny-pm", "after-hours"]),
  },
  {
    id: "hour",
    label: "Hour of day (entry)",
    multi: false,
    keys: single((r) => String(r.m.hour).padStart(2, "0")),
    labelFor: (k) => `${k}:00`,
    order: (a, b) => a.localeCompare(b),
  },
  {
    id: "weekday",
    label: "Weekday",
    multi: false,
    keys: single((r) => String(r.m.weekday)),
    labelFor: (k) => WEEKDAY_NAMES[+k] ?? k,
    order: (a, b) => ((+a + 6) % 7) - ((+b + 6) % 7),
  },
  {
    id: "month",
    label: "Month",
    multi: false,
    keys: single((r) => r.m.month),
    labelFor: ident,
    order: (a, b) => a.localeCompare(b),
  },
  { id: "timeframe", label: "Timeframe", multi: false, keys: single((r) => r.trade.timeframe), labelFor: ident },
  {
    id: "marketCondition",
    label: "Market condition",
    multi: false,
    keys: single((r) => r.trade.marketCondition),
    labelFor: lbl("marketCondition"),
  },
  { id: "dayType", label: "Day type", multi: false, keys: single((r) => r.trade.dayType), labelFor: lbl("dayType") },
  { id: "openType", label: "Open type", multi: false, keys: single((r) => r.trade.openType), labelFor: lbl("openType") },
  {
    id: "htfAlignment",
    label: "HTF alignment",
    multi: false,
    keys: single((r) => r.m.htfAlignment),
    labelFor: (k) => (k === "with" ? "With HTF bias" : k === "against" ? "Against HTF bias" : "Neutral bias"),
    order: orderBy(["with", "neutral", "against"]),
  },
  {
    id: "locationVsValue",
    label: "Location vs value",
    multi: false,
    keys: single((r) => r.trade.locationVsValue),
    labelFor: lbl("locationVsValue"),
    order: orderBy(["above-vah", "at-vah", "inside-value", "at-poc", "at-val", "below-val"]),
  },
  {
    id: "locationVsVwap",
    label: "Location vs VWAP",
    multi: false,
    keys: single((r) => r.trade.locationVsVwap),
    labelFor: lbl("locationVsVwap"),
    order: orderBy(["above-2sd", "above-1sd", "at-vwap", "below-1sd", "below-2sd"]),
  },
  { id: "keyLevels", label: "Key levels", multi: true, keys: (r) => r.trade.keyLevels, labelFor: ident },
  { id: "orderFlowSignals", label: "Order-flow signals", multi: true, keys: (r) => r.trade.orderFlowSignals, labelFor: ident },
  { id: "entryType", label: "Entry type", multi: false, keys: single((r) => r.trade.entryType), labelFor: lbl("entryType") },
  { id: "exitReason", label: "Exit reason", multi: false, keys: single((r) => r.trade.exitReason), labelFor: lbl("exitReason") },
  { id: "mistakes", label: "Mistakes", multi: true, keys: (r) => r.trade.mistakes, labelFor: lbl("mistakes") },
  {
    id: "followedPlan",
    label: "Followed my rules (self-assessed)",
    multi: false,
    keys: single((r) => (r.trade.followedPlan ? "yes" : "no")),
    labelFor: (k) => (k === "yes" ? "Followed my rules" : "Broke my rules"),
    order: orderBy(["yes", "no"]),
  },
  {
    id: "discipline",
    label: "Discipline",
    multi: false,
    // Exactly one category per trade, checked in priority order (see disciplineCategory).
    keys: (r) => [disciplineCategory(r.trade)],
    labelFor: (k) => DISCIPLINE_LABELS[k as DisciplineCategory] ?? k,
    order: orderBy(DISCIPLINE_CATEGORIES),
  },
  {
    id: "confidence",
    label: "Confidence",
    multi: false,
    keys: single((r) => String(r.trade.confidence)),
    labelFor: (k) => `${k} / 5`,
    order: (a, b) => +a - +b,
  },
  { id: "newsEvent", label: "News event", multi: false, keys: single((r) => r.trade.newsEvent), labelFor: lbl("newsEvent") },
  { id: "newsType", label: "News type", multi: false, keys: single((r) => r.trade.newsType), labelFor: lbl("newsType") },
  {
    id: "emotionalState",
    label: "Emotional state",
    multi: false,
    keys: single((r) => r.trade.emotionalState),
    labelFor: lbl("emotionalState"),
    order: orderBy(["confident", "calm", "neutral", "euphoric", "tired", "anxious", "fearful", "sad", "angry"]),
  },
  {
    id: "postExit",
    label: "After exit",
    multi: false,
    keys: single((r) => r.trade.postExit),
    labelFor: lbl("postExit"),
    order: orderBy(["reached-target", "reached-stop", "neither", "not-checked"]),
  },
  {
    id: "isRTH",
    label: "RTH vs ETH",
    multi: false,
    keys: single((r) => (r.m.isRTH ? "rth" : "eth")),
    labelFor: (k) => (k === "rth" ? "Regular hours (RTH)" : "Extended hours (ETH)"),
    order: orderBy(["rth", "eth"]),
  },
  { id: "tags", label: "Tags", multi: true, keys: (r) => r.trade.tags, labelFor: ident },
  { id: "checklistMet", label: "Checklist items met", multi: true, keys: (r) => r.trade.checklistMet, labelFor: ident },
  {
    id: "plannedRR",
    label: "Planned R:R bucket",
    multi: false,
    keys: (r) => [plannedRRBucket(r.m.plannedRR)],
    labelFor: ident,
    order: orderBy(PLANNED_RR_BUCKETS),
  },
  {
    id: "riskSize",
    label: "Risk size bucket (ticks)",
    multi: false,
    keys: (r) => [riskSizeBucket(r.m.riskTicks)],
    labelFor: ident,
    order: orderBy(RISK_SIZE_BUCKETS),
  },
];

export const DIMENSION_BY_ID: ReadonlyMap<Dimension, DimensionDef> = new Map(DIMENSIONS.map((d) => [d.id, d]));

export interface BreakdownRow {
  key: string;
  label: string;
  count: number;
  wins: number;
  losses: number;
  winRate: number | null;
  netPnl: number;
  expectancy: number;
  expectancyR: number | null;
  totalR: number;
  /** Best and worst trade in R (the "RR max / RR min" of a strategy table). */
  maxR: number | null;
  minR: number | null;
  profitFactor: number | null;
  avgMaeR: number | null;
  avgMfeR: number | null;
  lowSample: boolean;
}

function toRow(key: string, label: string, rows: AnalyzedTrade[]): BreakdownRow {
  const wins = rows.filter((r) => r.m.outcome === "win").length;
  const losses = rows.filter((r) => r.m.outcome === "loss").length;
  const pnl = rows.map((r) => r.m.netPnl);
  const gp = sum(pnl.filter((x) => x > 0));
  const gl = sum(pnl.filter((x) => x < 0));
  const rs = rows.map(rOf);
  const maes = rows.map((r) => r.m.maeR).filter((x): x is number => x !== null);
  const mfes = rows.map((r) => r.m.mfeR).filter((x): x is number => x !== null);
  const netPnl = sum(pnl);
  return {
    key,
    label,
    count: rows.length,
    wins,
    losses,
    winRate: ratio(wins, wins + losses),
    netPnl,
    expectancy: rows.length > 0 ? netPnl / rows.length : 0,
    expectancyR: mean(rs),
    totalR: sum(rs),
    maxR: rs.length > 0 ? Math.max(...rs) : null,
    minR: rs.length > 0 ? Math.min(...rs) : null,
    profitFactor: gl < 0 ? gp / Math.abs(gl) : gp > 0 ? Infinity : null,
    avgMaeR: mean(maes),
    avgMfeR: mean(mfes),
    lowSample: rows.length < LOW_SAMPLE,
  };
}

/** Group trades by a dimension. Multi-valued dimensions count a trade in every value it has. */
export function breakdown(rows: readonly AnalyzedTrade[], dimension: Dimension): BreakdownRow[] {
  const def = DIMENSION_BY_ID.get(dimension);
  if (!def) return [];
  const groups = new Map<string, AnalyzedTrade[]>();
  for (const r of rows) {
    const keys = def.keys(r);
    const unique = keys.length === 0 ? [NONE_KEY] : [...new Set(keys)];
    for (const k of unique) {
      let g = groups.get(k);
      if (!g) {
        g = [];
        groups.set(k, g);
      }
      g.push(r);
    }
  }
  const out = [...groups.entries()].map(([key, g]) => toRow(key, key === NONE_KEY ? NONE_KEY : def.labelFor(key), g));
  const order = def.order;
  out.sort((a, b) => {
    if (a.key === NONE_KEY) return 1;
    if (b.key === NONE_KEY) return -1;
    if (order) return order(a.key, b.key);
    return b.count - a.count || a.label.localeCompare(b.label);
  });
  return out;
}

export interface MistakeCostRow {
  key: string;
  label: string;
  count: number;
  netPnl: number;
  totalR: number;
  /** Net P&L of the whole sample if the trades carrying this mistake had been skipped. */
  netPnlIfSkipped: number;
}

export function mistakesCost(rows: readonly AnalyzedTrade[]): MistakeCostRow[] {
  const total = sum(rows.map((r) => r.m.netPnl));
  const groups = new Map<string, AnalyzedTrade[]>();
  for (const r of rows) {
    for (const k of new Set(r.trade.mistakes)) {
      const g = groups.get(k) ?? [];
      g.push(r);
      groups.set(k, g);
    }
  }
  return [...groups.entries()]
    .map(([key, g]) => {
      const netPnl = sum(g.map((r) => r.m.netPnl));
      return {
        key,
        label: optionLabel("mistakes", key),
        count: g.length,
        netPnl,
        totalR: sum(g.map(rOf)),
        netPnlIfSkipped: total - netPnl,
      };
    })
    .sort((a, b) => a.netPnl - b.netPnl);
}
