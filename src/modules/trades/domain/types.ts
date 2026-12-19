import type { MarketSessionId } from "./market-time";

export type Direction = "long" | "short";

export type ExitReason =
  /** Live-logged trades only: the main reason is not chosen yet. Never counts as an early exit. */
  | "unset"
  | "target"
  | "stop"
  | "breakeven-stop"
  | "trailing-stop"
  | "partial-target"
  | "manual"
  | "time-exit"
  | "end-of-session"
  | "invalidation";

export interface ExitLeg {
  price: number;
  contracts: number;
  time?: string;
  reason?: ExitReason;
}

export type EntryType = "limit" | "market" | "stop";
export type SetupGrade = "A+" | "A" | "B" | "C";
export type MarketCondition = "trending-up" | "trending-down" | "range" | "volatile" | "quiet";
export type DayType =
  | "trend"
  | "normal"
  | "normal-variation"
  | "neutral"
  | "neutral-extreme"
  | "double-distribution"
  | "non-trend"
  | "p-shape"
  | "b-shape";
export type OpenType =
  | "open-drive"
  | "open-test-drive"
  | "open-rejection-reverse"
  | "open-auction-in-range"
  | "open-auction-out-of-range";
export type HtfBias = "bullish" | "bearish" | "neutral";
export type LocationVsValue = "above-vah" | "at-vah" | "inside-value" | "at-poc" | "at-val" | "below-val";
export type LocationVsVwap = "above-2sd" | "above-1sd" | "at-vwap" | "below-1sd" | "below-2sd";
export type NewsEvent = "none" | "pre-news" | "post-news" | "during-news";
export type Confidence = 1 | 2 | 3 | 4 | 5;
export type NewsType =
  | "fomc"
  | "cpi"
  | "ppi"
  | "pmi"
  | "ism"
  | "jobless-claims"
  | "nfp"
  | "consumer-sentiment"
  | "fed-chair"
  | "jolts"
  | "pce"
  | "gdp"
  | "retail-sales"
  | "eia-crude"
  | "other";
export type EmotionalState = "confident" | "calm" | "neutral" | "anxious" | "fearful" | "angry" | "sad" | "euphoric" | "tired";
/** "After I exited, price..." */
export type PostExit = "reached-target" | "reached-stop" | "neither" | "not-checked";

/** Frozen tick data of the analyzed (chart) contract on a cross-traded trade. */
export interface ChartInstrumentSnapshot {
  tickSize: number;
  tickValue: number;
  commissionRT: number;
}

export interface Trade {
  id: string;
  sessionId: string;
  tradeNumber: number;
  symbol: string;
  instrumentSnapshot: { tickSize: number; tickValue: number };
  /** Analyzed contract when it differs from `symbol` (cross-trading, e.g. analyze GC, execute MGC). */
  chartSymbol?: string;
  chartInstrumentSnapshot?: ChartInstrumentSnapshot;
  direction: Direction;

  entryTime: string;
  exitTime?: string;
  timeframe?: string;

  entryPrice: number;
  /** Price the plan called for; lets forward tests measure real entry slippage. */
  plannedEntryPrice?: number;
  contracts: number;
  entryType: EntryType;
  stopLoss: number;
  takeProfit?: number;
  exits: ExitLeg[];

  maePrice?: number;
  mfePrice?: number;

  commission?: number;
  slippageTicks?: number;

  setup: string;
  setupGrade: SetupGrade;
  checklistMet: string[];
  entryTrigger?: string;

  marketSession: MarketSessionId;
  marketCondition: MarketCondition;
  dayType?: DayType;
  openType?: OpenType;
  htfBias: HtfBias;
  locationVsValue?: LocationVsValue;
  locationVsVwap?: LocationVsVwap;
  keyLevels: string[];
  orderFlowSignals: string[];
  atrPoints?: number;
  newsEvent: NewsEvent;
  newsName?: string;
  newsType?: NewsType;

  followedPlan: boolean;
  mistakes: string[];
  confidence: Confidence;
  emotionalState?: EmotionalState;
  exitReason: ExitReason;
  postExit?: PostExit;

  tags: string[];
  notes?: string;

  /** Frozen the first time the trade is saved as open (live logging). Absent on legacy trades. */
  plan?: TradePlan;
  /** Append-only record of plan-field edits made after the grace window. */
  planChanges?: PlanChange[];
  /** True when the trade was first saved as open. Absent = not live-logged. */
  loggedLive?: boolean;

  createdAt: string;
  updatedAt: string;
}

/** The four fields the frozen plan covers. */
export type PlanField = "entryPrice" | "stopLoss" | "takeProfit" | "contracts";

export interface TradePlan {
  entryPrice: number;
  stopLoss: number;
  takeProfit?: number;
  contracts: number;
  /** ISO UTC timestamp of the first save. */
  loggedAt: string;
  /** The same instant as a naive exchange-local time. */
  loggedAtMarket: string;
}

export interface PlanChange {
  field: PlanField;
  from?: number;
  to?: number;
  /** ISO UTC. */
  at: string;
  /** Naive exchange-local. */
  atMarket: string;
}

/** Which moment of the trade a screenshot shows. Absent = untagged (legacy). */
export type AttachmentStage = "entry" | "result";

export interface Attachment {
  id: string;
  tradeId: string;
  blob: Blob;
  mimeType: string;
  caption?: string;
  stage?: AttachmentStage;
  createdAt: string;
  /** Set when the caption or the stage changes; used to pick the newest copy when files are merged. Compare `updatedAt ?? createdAt`. */
  updatedAt?: string;
}
