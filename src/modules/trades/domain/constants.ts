/**
 * Option lists and labels for the trades module. All UI copy for these options
 * lives here so it can be translated in one place.
 */
import type {
  Confidence,
  DayType,
  Direction,
  EmotionalState,
  EntryType,
  ExitReason,
  HtfBias,
  LocationVsValue,
  LocationVsVwap,
  MarketCondition,
  NewsEvent,
  NewsType,
  OpenType,
  PostExit,
  SetupGrade,
} from "./types";
import type { MarketSessionId } from "./market-time";

export interface Option<T extends string = string> {
  value: T;
  label: string;
}

const opts = <T extends string>(entries: [T, string][]): Option<T>[] =>
  entries.map(([value, label]) => ({ value, label }));

export const DIRECTION_OPTIONS = opts<Direction>([
  ["long", "Long"],
  ["short", "Short"],
]);

export const ENTRY_TYPE_OPTIONS = opts<EntryType>([
  ["limit", "Limit"],
  ["market", "Market"],
  ["stop", "Stop"],
]);

export const EXIT_REASON_OPTIONS = opts<ExitReason>([
  ["unset", "Not set"],
  ["target", "Target"],
  ["stop", "Stop"],
  ["breakeven-stop", "Breakeven stop"],
  ["trailing-stop", "Trailing stop"],
  ["partial-target", "Partial target"],
  ["manual", "Manual"],
  ["time-exit", "Time exit"],
  ["end-of-session", "End of session"],
  ["invalidation", "Invalidation"],
]);

/** What a trade without a plan can pick: "Not set" only exists for live-logged trades. */
export const EXIT_REASON_CHOICES = EXIT_REASON_OPTIONS.filter((o) => o.value !== "unset");

export const SETUP_GRADE_OPTIONS = opts<SetupGrade>([
  ["A+", "A+"],
  ["A", "A"],
  ["B", "B"],
  ["C", "C"],
]);

export const MARKET_SESSION_OPTIONS = opts<MarketSessionId>([
  ["asia", "Asia (18:00-02:59)"],
  ["london", "London (03:00-08:29)"],
  ["ny-premarket", "NY futures open (08:30-09:29)"],
  ["ny-am", "NY AM (09:30-11:29)"],
  ["ny-lunch", "NY lunch (11:30-13:29)"],
  ["ny-pm", "NY PM (13:30-15:59)"],
  ["after-hours", "After hours (16:00-17:59)"],
]);

export const MARKET_CONDITION_OPTIONS = opts<MarketCondition>([
  ["trending-up", "Trending up"],
  ["trending-down", "Trending down"],
  ["range", "Range"],
  ["volatile", "Volatile"],
  ["quiet", "Quiet"],
]);

export const DAY_TYPE_OPTIONS = opts<DayType>([
  ["trend", "Trend"],
  ["normal", "Normal"],
  ["normal-variation", "Normal variation"],
  ["neutral", "Neutral"],
  ["neutral-extreme", "Neutral extreme"],
  ["double-distribution", "Double distribution"],
  ["non-trend", "Non-trend"],
  ["p-shape", "P-shape"],
  ["b-shape", "b-shape"],
]);

export const OPEN_TYPE_OPTIONS = opts<OpenType>([
  ["open-drive", "Open-drive"],
  ["open-test-drive", "Open-test-drive"],
  ["open-rejection-reverse", "Open-rejection-reverse"],
  ["open-auction-in-range", "Open-auction (in range)"],
  ["open-auction-out-of-range", "Open-auction (out of range)"],
]);

export const HTF_BIAS_OPTIONS = opts<HtfBias>([
  ["bullish", "Bullish"],
  ["bearish", "Bearish"],
  ["neutral", "Neutral"],
]);

export const LOCATION_VS_VALUE_OPTIONS = opts<LocationVsValue>([
  ["above-vah", "Above VAH"],
  ["at-vah", "At VAH"],
  ["inside-value", "Inside value"],
  ["at-poc", "At POC"],
  ["at-val", "At VAL"],
  ["below-val", "Below VAL"],
]);

export const LOCATION_VS_VWAP_OPTIONS = opts<LocationVsVwap>([
  ["above-2sd", "Above +2 SD"],
  ["above-1sd", "Above +1 SD"],
  ["at-vwap", "At VWAP"],
  ["below-1sd", "Below -1 SD"],
  ["below-2sd", "Below -2 SD"],
]);

export const NEWS_EVENT_OPTIONS = opts<NewsEvent>([
  ["none", "No news"],
  ["pre-news", "Pre-news"],
  ["during-news", "During news"],
  ["post-news", "Post-news"],
]);

export const NEWS_TYPE_OPTIONS = opts<NewsType>([
  ["fomc", "FOMC"],
  ["cpi", "CPI"],
  ["ppi", "PPI"],
  ["pmi", "PMI"],
  ["ism", "ISM"],
  ["jobless-claims", "Unemployment claims"],
  ["nfp", "NFP"],
  ["consumer-sentiment", "Consumer sentiment"],
  ["fed-chair", "Fed chair"],
  ["jolts", "JOLTS"],
  ["pce", "PCE"],
  ["gdp", "GDP"],
  ["retail-sales", "Retail sales"],
  ["eia-crude", "EIA crude inventories"],
  ["other", "Other"],
]);

export const EMOTIONAL_STATE_OPTIONS = opts<EmotionalState>([
  ["confident", "Confident"],
  ["calm", "Calm"],
  ["neutral", "Neutral"],
  ["anxious", "Anxious"],
  ["fearful", "Fearful"],
  ["angry", "Angry"],
  ["sad", "Sad"],
  ["euphoric", "Euphoric"],
  ["tired", "Tired"],
]);

export const POST_EXIT_OPTIONS = opts<PostExit>([
  ["reached-target", "Reached my original target"],
  ["reached-stop", "Reached my original stop"],
  ["neither", "Neither"],
  ["not-checked", "Did not check"],
]);

export const CONFIDENCE_OPTIONS: Confidence[] = [1, 2, 3, 4, 5];

export const KEY_LEVEL_OPTIONS: string[] = [
  "PDH",
  "PDL",
  "PDC",
  "ONH",
  "ONL",
  "IBH",
  "IBL",
  "VWAP",
  "POC",
  "VAH",
  "VAL",
  "nPOC",
  "HVN",
  "LVN",
  "Settlement",
  "Weekly open",
  "Round number",
  "Gap fill",
];

export const ORDER_FLOW_SIGNAL_OPTIONS: string[] = [
  "Absorption",
  "Exhaustion",
  "Delta divergence",
  "CVD divergence",
  "Stacked imbalances",
  "Big trades",
  "Iceberg",
  "Initiative buying",
  "Initiative selling",
  "Unfinished auction",
  "Trapped traders",
  "Single prints",
  "Liquidity sweep",
];

export const MISTAKE_OPTIONS = opts([
  ["early-entry", "Early entry"],
  ["late-entry", "Late entry"],
  ["chased", "Chased price"],
  ["moved-stop", "Moved stop"],
  ["no-stop", "No stop"],
  ["oversized", "Oversized / increased risk"],
  ["fomo", "FOMO"],
  ["revenge", "Revenge trade"],
  ["early-exit", "Early exit"],
  ["late-exit", "Late exit"],
  ["ignored-htf", "Ignored HTF"],
  ["counter-trend", "Counter-trend"],
  ["overtrading", "Overtrading"],
  ["hesitation", "Hesitation"],
  ["went-in-favor-then-stopped", "Went my way, then hit stop"],
  ["stopped-then-target", "Stopped out, then target hit"],
  ["outside-session", "Traded outside my session"],
  ["not-focused", "Not in my zone"],
  ["target-too-close", "Target too close"],
  ["stop-too-tight", "Stop too tight"],
  ["early-breakeven", "Moved to breakeven too early"],
  ["bias-fixation", "Fixated on a bias"],
  ["rushed-entry", "Rushed entry"],
]);

export const NEWS_NAME_SUGGESTIONS = ["CPI", "FOMC", "NFP", "PPI", "Retail sales", "Jobless claims", "GDP", "ISM"];
export const PLATFORM_SUGGESTIONS = ["ATAS", "NinjaTrader", "Sierra Chart", "TradingView", "Quantower", "MotiveWave", "Bookmap"];
export const TIMEFRAME_SUGGESTIONS = ["1m", "2m", "3m", "5m", "15m", "30m", "60m", "1000 tick", "2000 tick", "500 vol", "10 range"];

export const ALL_OPTION_LABELS: Record<string, Map<string, string>> = {};

function register(name: string, options: Option[]): void {
  ALL_OPTION_LABELS[name] = new Map(options.map((o) => [o.value, o.label]));
}
register("direction", DIRECTION_OPTIONS);
register("entryType", ENTRY_TYPE_OPTIONS);
register("exitReason", EXIT_REASON_OPTIONS);
register("setupGrade", SETUP_GRADE_OPTIONS);
register("marketSession", MARKET_SESSION_OPTIONS);
register("marketCondition", MARKET_CONDITION_OPTIONS);
register("dayType", DAY_TYPE_OPTIONS);
register("openType", OPEN_TYPE_OPTIONS);
register("htfBias", HTF_BIAS_OPTIONS);
register("locationVsValue", LOCATION_VS_VALUE_OPTIONS);
register("locationVsVwap", LOCATION_VS_VWAP_OPTIONS);
register("newsEvent", NEWS_EVENT_OPTIONS);
register("mistakes", MISTAKE_OPTIONS);
register("newsType", NEWS_TYPE_OPTIONS);
register("emotionalState", EMOTIONAL_STATE_OPTIONS);
register("postExit", POST_EXIT_OPTIONS);

export function optionLabel(group: string, value: string): string {
  return ALL_OPTION_LABELS[group]?.get(value) ?? value;
}

export const OUTCOME_LABELS = { win: "Win", loss: "Loss", breakeven: "Breakeven" } as const;
