import { z } from "zod";
import { isOnTick } from "@/modules/instruments/domain/instruments";
import { isValidMarketTime, marketTimeToMs } from "./market-time";
import type { Trade } from "./types";

const marketTime = z.string().refine(isValidMarketTime, "Use the format YYYY-MM-DDTHH:mm");
const num = z.number();
const posNum = z.number().positive();

export const exitReasonSchema = z.enum([
  "unset",
  "target",
  "stop",
  "breakeven-stop",
  "trailing-stop",
  "partial-target",
  "manual",
  "time-exit",
  "end-of-session",
  "invalidation",
]);

export const exitLegSchema = z.object({
  price: num,
  contracts: z.number().int("Whole contracts only").positive("Must be at least 1"),
  time: marketTime.optional(),
  reason: exitReasonSchema.optional(),
});

export const planFieldSchema = z.enum(["entryPrice", "stopLoss", "takeProfit", "contracts"]);

export const tradePlanSchema = z.object({
  entryPrice: num,
  stopLoss: num,
  takeProfit: num.optional(),
  contracts: num,
  loggedAt: z.string(),
  loggedAtMarket: marketTime,
});

export const planChangeSchema = z.object({
  field: planFieldSchema,
  from: num.optional(),
  to: num.optional(),
  at: z.string(),
  atMarket: marketTime,
});

/** Structural trade schema (no cross-field rules) - used for backup import. */
export const tradeBaseSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  tradeNumber: z.number().int().nonnegative(),
  symbol: z.string().min(1, "Symbol is required"),
  instrumentSnapshot: z.object({ tickSize: posNum, tickValue: posNum }),
  chartSymbol: z.string().optional(),
  chartInstrumentSnapshot: z.object({ tickSize: posNum, tickValue: posNum, commissionRT: z.number().nonnegative() }).optional(),
  direction: z.enum(["long", "short"]),
  entryTime: marketTime,
  exitTime: marketTime.optional(),
  timeframe: z.string().optional(),
  entryPrice: num,
  plannedEntryPrice: num.optional(),
  contracts: z.number().int("Whole contracts only").positive("Must be at least 1"),
  entryType: z.enum(["limit", "market", "stop"]),
  stopLoss: num,
  takeProfit: num.optional(),
  exits: z.array(exitLegSchema),
  maePrice: num.optional(),
  mfePrice: num.optional(),
  commission: z.number().nonnegative().optional(),
  slippageTicks: z.number().nonnegative().optional(),
  setup: z.string(),
  setupGrade: z.enum(["A+", "A", "B", "C"]),
  checklistMet: z.array(z.string()),
  entryTrigger: z.string().optional(),
  marketSession: z.enum(["asia", "london", "ny-premarket", "ny-am", "ny-lunch", "ny-pm", "after-hours"]),
  marketCondition: z.enum(["trending-up", "trending-down", "range", "volatile", "quiet"]),
  dayType: z
    .enum([
      "trend",
      "normal",
      "normal-variation",
      "neutral",
      "neutral-extreme",
      "double-distribution",
      "non-trend",
      "p-shape",
      "b-shape",
    ])
    .optional(),
  openType: z
    .enum(["open-drive", "open-test-drive", "open-rejection-reverse", "open-auction-in-range", "open-auction-out-of-range"])
    .optional(),
  htfBias: z.enum(["bullish", "bearish", "neutral"]),
  locationVsValue: z.enum(["above-vah", "at-vah", "inside-value", "at-poc", "at-val", "below-val"]).optional(),
  locationVsVwap: z.enum(["above-2sd", "above-1sd", "at-vwap", "below-1sd", "below-2sd"]).optional(),
  keyLevels: z.array(z.string()),
  orderFlowSignals: z.array(z.string()),
  atrPoints: z.number().nonnegative().optional(),
  newsEvent: z.enum(["none", "pre-news", "post-news", "during-news"]),
  newsName: z.string().optional(),
  newsType: z
    .enum([
      "fomc",
      "cpi",
      "ppi",
      "pmi",
      "ism",
      "jobless-claims",
      "nfp",
      "consumer-sentiment",
      "fed-chair",
      "jolts",
      "pce",
      "gdp",
      "retail-sales",
      "eia-crude",
      "other",
    ])
    .optional(),
  followedPlan: z.boolean(),
  mistakes: z.array(z.string()),
  confidence: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  emotionalState: z.enum(["confident", "calm", "neutral", "anxious", "fearful", "angry", "sad", "euphoric", "tired"]).optional(),
  exitReason: exitReasonSchema,
  postExit: z.enum(["reached-target", "reached-stop", "neither", "not-checked"]).optional(),
  tags: z.array(z.string()),
  notes: z.string().optional(),
  plan: tradePlanSchema.optional(),
  planChanges: z.array(planChangeSchema).optional(),
  loggedLive: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

type TradeShape = z.infer<typeof tradeBaseSchema>;

/** Cross-field rules (sections 5 "Validation"). Pure function over a trade-shaped object. */
export function crossFieldIssues(t: TradeShape): { path: (string | number)[]; message: string }[] {
  const issues: { path: (string | number)[]; message: string }[] = [];
  const long = t.direction === "long";

  if (long ? t.stopLoss >= t.entryPrice : t.stopLoss <= t.entryPrice) {
    issues.push({
      path: ["stopLoss"],
      message: long ? "Stop must be below entry for a long" : "Stop must be above entry for a short",
    });
  }
  if (t.takeProfit !== undefined && (long ? t.takeProfit <= t.entryPrice : t.takeProfit >= t.entryPrice)) {
    issues.push({
      path: ["takeProfit"],
      message: long ? "Target must be above entry for a long" : "Target must be below entry for a short",
    });
  }

  if (t.exits.length > 0) {
    const total = t.exits.reduce((s, e) => s + e.contracts, 0);
    if (total !== t.contracts) {
      issues.push({
        path: ["exits"],
        message: `Exit contracts (${total}) must equal position size (${t.contracts}). Remove all exits for an open trade.`,
      });
    }
  }

  const exitPrices = t.exits.map((e) => e.price);
  if (t.maePrice !== undefined) {
    const bad = long
      ? t.maePrice > t.entryPrice || (exitPrices.length > 0 && t.maePrice > Math.min(...exitPrices))
      : t.maePrice < t.entryPrice || (exitPrices.length > 0 && t.maePrice < Math.max(...exitPrices));
    if (bad) {
      issues.push({
        path: ["maePrice"],
        message: long
          ? "MAE must be at or below entry and at or below every exit price"
          : "MAE must be at or above entry and at or above every exit price",
      });
    }
  }
  if (t.mfePrice !== undefined) {
    const bad = long
      ? t.mfePrice < t.entryPrice || (exitPrices.length > 0 && t.mfePrice < Math.max(...exitPrices))
      : t.mfePrice > t.entryPrice || (exitPrices.length > 0 && t.mfePrice > Math.min(...exitPrices));
    if (bad) {
      issues.push({
        path: ["mfePrice"],
        message: long
          ? "MFE must be at or above entry and at or above every exit price"
          : "MFE must be at or below entry and at or below every exit price",
      });
    }
  }

  const entryMs = marketTimeToMs(t.entryTime);
  if (entryMs !== null) {
    if (t.exitTime) {
      const ms = marketTimeToMs(t.exitTime);
      if (ms !== null && ms < entryMs) issues.push({ path: ["exitTime"], message: "Exit time must not be before entry time" });
    }
    t.exits.forEach((leg, i) => {
      if (!leg.time) return;
      const ms = marketTimeToMs(leg.time);
      if (ms !== null && ms < entryMs) issues.push({ path: ["exits", i, "time"], message: "Leg time is before entry time" });
    });
  }
  return issues;
}

export const tradeSchema = tradeBaseSchema.superRefine((t, ctx) => {
  for (const i of crossFieldIssues(t)) ctx.addIssue({ code: "custom", message: i.message, path: i.path });
});

export interface ValidationResult {
  ok: boolean;
  errors: Record<string, string>;
}

/** Validate a trade-shaped object; errors are keyed by dotted path ("exits.0.price"). First message wins. */
export function validateTrade(trade: unknown): ValidationResult {
  const parsed = tradeSchema.safeParse(trade);
  if (parsed.success) return { ok: true, errors: {} };
  const errors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path.join(".");
    if (!(key in errors)) errors[key] = issue.message;
  }
  return { ok: false, errors };
}

export interface TradeWarning {
  field: string;
  message: string;
}

/** Soft warnings: prices not on a tick multiple, stop beyond the planned risk, etc. */
export function tradeWarnings(
  t: Pick<Trade, "entryPrice" | "stopLoss" | "takeProfit" | "maePrice" | "mfePrice" | "exits" | "instrumentSnapshot">,
): TradeWarning[] {
  const tick = t.instrumentSnapshot.tickSize;
  const out: TradeWarning[] = [];
  const check = (field: string, label: string, price: number | undefined) => {
    if (price !== undefined && Number.isFinite(price) && !isOnTick(price, tick)) {
      out.push({ field, message: `${label} is not a multiple of the tick size (${tick})` });
    }
  };
  check("entryPrice", "Entry price", t.entryPrice);
  check("stopLoss", "Stop", t.stopLoss);
  check("takeProfit", "Target", t.takeProfit);
  check("maePrice", "MAE price", t.maePrice);
  check("mfePrice", "MFE price", t.mfePrice);
  t.exits.forEach((e, i) => check(`exits.${i}.price`, `Exit ${i + 1} price`, e.price));
  return out;
}
