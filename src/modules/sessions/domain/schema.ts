import { z } from "zod";
import { sessionKind, type BacktestSession, type PropRules } from "./types";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const propRulesSchema = z.object({
  accountSize: z.number().positive(),
  profitTarget: z.number().positive(),
  maxTrailingDrawdown: z.number().positive(),
  trailingMode: z.enum(["end-of-day", "per-trade"]),
  lockAtStartingBalance: z.boolean(),
  dailyLossLimit: z.number().positive().optional(),
  consistencyMaxDayPct: z.number().positive().max(100).optional(),
  minTradingDays: z.number().int().nonnegative().optional(),
});

export const crossTradingSchema = z.object({
  enabled: z.boolean(),
  chartSymbol: z.string(),
  executionSymbol: z.string(),
});

export const forwardInfoSchema = z.object({
  accountType: z.enum(["sim", "evaluation", "funded", "live"]),
  broker: z.string().optional(),
  accountLabel: z.string().optional(),
  startedOn: dateStr.optional(),
  endedOn: dateStr.optional(),
});

export const sessionSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().trim().min(1, "Name is required"),
    strategyName: z.string().trim().min(1, "Strategy name is required"),
    strategyVersion: z.string().optional(),
    hypothesis: z.string().optional(),
    entryRules: z.string().optional(),
    exitRules: z.string().optional(),
    checklist: z.array(z.string()),
    instruments: z.array(z.string()).min(1, "Pick at least one instrument"),
    defaultSymbol: z.string().min(1, "Default symbol is required"),
    timeframes: z.array(z.string()),
    chartType: z.enum(["time", "tick", "volume", "range", "renko", "footprint", "other"]).optional(),
    platform: z.string().optional(),
    dataFrom: dateStr.optional(),
    dataTo: dateStr.optional(),
    startingBalance: z.number().positive("Must be greater than 0"),
    riskModel: z.enum(["fixed-dollar", "percent-equity", "fixed-contracts"]),
    riskValue: z.number().positive("Must be greater than 0"),
    commissionPerContractRT: z.number().nonnegative(),
    slippageTicksPerSide: z.number().nonnegative(),
    breakevenThresholdR: z.number().nonnegative(),
    propRules: propRulesSchema.optional(),
    crossTrading: crossTradingSchema.optional(),
    status: z.enum(["active", "completed", "archived"]),
    tags: z.array(z.string()),
    notes: z.string().optional(),
    isDemo: z.boolean().optional(),
    kind: z.enum(["backtest", "forward"]).optional(),
    forward: forwardInfoSchema.optional(),
    defaultLogMode: z.enum(["quick", "full"]).optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .superRefine((s, ctx) => {
    if (!s.instruments.includes(s.defaultSymbol)) {
      ctx.addIssue({ code: "custom", path: ["defaultSymbol"], message: "Default symbol must be one of the allowed instruments" });
    }
    // The data range is hidden for forward sessions (kept, never edited there), so it must not block saving.
    if (s.kind !== "forward" && s.dataFrom && s.dataTo && s.dataTo < s.dataFrom) {
      ctx.addIssue({ code: "custom", path: ["dataTo"], message: "End date is before start date" });
    }
    if (s.kind === "forward" && s.forward?.startedOn && s.forward.endedOn && s.forward.endedOn < s.forward.startedOn) {
      ctx.addIssue({ code: "custom", path: ["forward", "endedOn"], message: "End date is before start date" });
    }
    if (s.crossTrading?.enabled) {
      if (!s.crossTrading.chartSymbol) {
        ctx.addIssue({ code: "custom", path: ["crossTrading", "chartSymbol"], message: "Pick the analyzed contract" });
      }
      if (!s.crossTrading.executionSymbol) {
        ctx.addIssue({ code: "custom", path: ["crossTrading", "executionSymbol"], message: "Pick the executed contract" });
      } else if (!s.instruments.includes(s.crossTrading.executionSymbol)) {
        ctx.addIssue({ code: "custom", path: ["crossTrading", "executionSymbol"], message: "The executed contract must be one of the allowed instruments" });
      }
    }
    if (s.riskModel === "percent-equity" && s.riskValue > 100) {
      ctx.addIssue({ code: "custom", path: ["riskValue"], message: "Percent risk cannot exceed 100" });
    }
    if (s.riskModel === "fixed-contracts" && !Number.isInteger(s.riskValue)) {
      ctx.addIssue({ code: "custom", path: ["riskValue"], message: "Use a whole number of contracts" });
    }
  });

export function createDefaultSession(id: string, nowIso: string): BacktestSession {
  return {
    id,
    name: "",
    strategyName: "",
    checklist: [],
    instruments: ["ES"],
    defaultSymbol: "ES",
    timeframes: ["5m"],
    chartType: "time",
    startingBalance: 50000,
    riskModel: "fixed-dollar",
    riskValue: 250,
    commissionPerContractRT: 4.5,
    slippageTicksPerSide: 0.5,
    breakevenThresholdR: 0.1,
    status: "active",
    tags: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * The session as persisted: the type is made explicit and a forward session always carries its account info.
 * Fields of the other type (data range, forward info) are kept so toggling the type never destroys user input.
 */
export function sessionForSave(s: BacktestSession): BacktestSession {
  if (sessionKind(s) === "forward") return { ...s, kind: "forward", forward: s.forward ?? { accountType: "sim" } };
  return { ...s, kind: "backtest" };
}

export function validateSession(session: unknown): { ok: boolean; errors: Record<string, string> } {
  const r = sessionSchema.safeParse(session);
  if (r.success) return { ok: true, errors: {} };
  const errors: Record<string, string> = {};
  for (const issue of r.error.issues) {
    const k = issue.path.join(".");
    if (!(k in errors)) errors[k] = issue.message;
  }
  return { ok: false, errors };
}

export type { PropRules };
