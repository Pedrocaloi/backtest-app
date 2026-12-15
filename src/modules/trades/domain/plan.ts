/**
 * Live logging: the frozen original plan, its change log and the derived discipline flags.
 * Everything here is pure. "Now" is always an argument (an ISO UTC string), never read from the clock.
 */

import { decimalsFromTick } from "@/shared/lib/format";
import { isoToMarketTime, minutesBetween } from "./market-time";
import { dirSign, sumContracts } from "./trade-math";
import type { Direction, ExitLeg, ExitReason, PlanChange, PlanField, Trade, TradePlan } from "./types";

/** Edits to plan fields within this many minutes of the first save rewrite the plan instead of being logged. */
export const PLAN_GRACE_MINUTES = 2;
/** A trade counts as "logged at the click" when the log time is within this many minutes of the entry time. */
export const LOG_ON_TIME_MINUTES = 5;

export const PLAN_FIELDS: readonly PlanField[] = ["entryPrice", "stopLoss", "takeProfit", "contracts"];

type PlanValues = Pick<Trade, PlanField>;

/** True when the trade has no complete set of exits (it is still open). */
export function isOpenTrade(t: Pick<Trade, "exits" | "contracts">): boolean {
  return !(t.exits.length > 0 && sumContracts(t.exits) === t.contracts);
}

/** Live-logged = first saved as open, so it carries a frozen plan. Legacy trades are not. */
export function isLiveLogged(t: Pick<Trade, "plan" | "loggedLive">): boolean {
  return t.loggedLive === true && t.plan !== undefined;
}

function planValues(t: PlanValues): PlanValues {
  return {
    entryPrice: t.entryPrice,
    stopLoss: t.stopLoss,
    ...(t.takeProfit !== undefined ? { takeProfit: t.takeProfit } : {}),
    contracts: t.contracts,
  };
}

/** The plan frozen from a trade's current values at `nowIso`. */
export function planFromTrade(t: PlanValues, nowIso: string): TradePlan {
  return { ...planValues(t), loggedAt: nowIso, loggedAtMarket: isoToMarketTime(nowIso) };
}

/** True while edits to the plan fields still rewrite the plan itself (typo fixing). */
export function isWithinGrace(plan: Pick<TradePlan, "loggedAt">, nowIso: string): boolean {
  const elapsedMs = Date.parse(nowIso) - Date.parse(plan.loggedAt);
  return Number.isFinite(elapsedMs) && elapsedMs <= PLAN_GRACE_MINUTES * 60_000;
}

function withoutPlan<T extends Trade>(t: T): T {
  const copy = { ...t };
  delete copy.plan;
  delete copy.planChanges;
  delete copy.loggedLive;
  return copy;
}

/** One PlanChange per plan field whose value differs between the previously stored trade and the one being saved. */
export function diffPlanFields(previous: PlanValues, next: PlanValues, nowIso: string): PlanChange[] {
  const out: PlanChange[] = [];
  for (const field of PLAN_FIELDS) {
    const from = previous[field];
    const to = next[field];
    if (from === to) continue;
    out.push({
      field,
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      at: nowIso,
      atMarket: isoToMarketTime(nowIso),
    });
  }
  return out;
}

/**
 * The save-path hook. Returns the trade as it must be stored:
 * - new trade saved open: gets a frozen plan and `loggedLive`; new trade saved closed: gets neither;
 * - existing trade without a plan: never gets one (legacy trades stay "not live-logged");
 * - existing trade with a plan: inside the grace window the plan follows the edit, afterwards one PlanChange per
 *   changed field is appended (compared with the previously stored values) and the plan is never touched again.
 * `plan`, `planChanges` and `loggedLive` always come from the previously stored trade, never from the form draft.
 * With `freezePlan: false` (duplicates) a new trade never gets a plan: it is stored as a plain trade, and an
 * "unset" exit reason inherited from an open planned source falls back to the normal default ("manual").
 */
export function applyPlanOnSave<T extends Trade>(next: T, previous: T | undefined, nowIso: string, opts: { freezePlan?: boolean } = {}): T {
  const base = withoutPlan(next);
  if (!previous && opts.freezePlan === false) {
    return base.exitReason === "unset" ? { ...base, exitReason: "manual" } : base;
  }
  if (!previous) {
    // An open trade has no exit yet: its main reason is "not set" so a forgotten reason never reads as an early exit.
    return isOpenTrade(next) ? { ...base, exitReason: "unset", plan: planFromTrade(next, nowIso), loggedLive: true } : base;
  }
  const kept: T = {
    ...base,
    ...(previous.plan ? { plan: previous.plan } : {}),
    ...(previous.planChanges ? { planChanges: previous.planChanges } : {}),
    ...(previous.loggedLive !== undefined ? { loggedLive: previous.loggedLive } : {}),
  };
  if (!previous.plan) return kept;
  if (isWithinGrace(previous.plan, nowIso)) {
    const { loggedAt, loggedAtMarket } = previous.plan;
    return { ...kept, plan: { ...planValues(next), loggedAt, loggedAtMarket } };
  }
  const changes = diffPlanFields(previous, next, nowIso);
  if (changes.length === 0) return kept;
  return { ...kept, planChanges: [...(previous.planChanges ?? []), ...changes] };
}

/* -------------------------------------------------------------------------- */
/* Derived flags                                                               */
/* -------------------------------------------------------------------------- */

export type FlagInput = Pick<Trade, "direction" | "entryTime" | "stopLoss" | "takeProfit" | "contracts" | "exits" | "exitReason" | "plan" | "loggedLive">;

export interface PlanFlags {
  hasPlan: boolean;
  liveLogged: boolean;
  /** The stop moved away from the entry, adding risk. */
  stopWidened: boolean;
  /** The stop was trailed or moved to breakeven. */
  stopTightened: boolean;
  targetMoved: boolean;
  sizeIncreased: boolean;
  /** A discretionary ("manual") close of a trade that has a plan. */
  earlyExit: boolean;
  /** Minutes from the entry time to the log time (positive: logged after the entry). Null without a plan. */
  loggedOffsetMinutes: number | null;
  loggedOnTime: boolean;
  followedPlan: boolean;
}

export function planFlags(t: FlagInput): PlanFlags {
  const plan = t.plan;
  const liveLogged = isLiveLogged(t);
  if (!plan) {
    return {
      hasPlan: false,
      liveLogged,
      stopWidened: false,
      stopTightened: false,
      targetMoved: false,
      sizeIncreased: false,
      earlyExit: false,
      loggedOffsetMinutes: null,
      loggedOnTime: false,
      followedPlan: false,
    };
  }
  const dir = dirSign(t.direction);
  const stopWidened = (plan.stopLoss - t.stopLoss) * dir > 0;
  const stopTightened = (t.stopLoss - plan.stopLoss) * dir > 0;
  const targetMoved = t.takeProfit !== plan.takeProfit;
  const sizeIncreased = t.contracts > plan.contracts;
  const closed = !isOpenTrade(t);
  const earlyExit = closed && t.exitReason === "manual";
  const loggedOffsetMinutes = minutesBetween(t.entryTime, plan.loggedAtMarket);
  const loggedOnTime = loggedOffsetMinutes !== null && Math.abs(loggedOffsetMinutes) <= LOG_ON_TIME_MINUTES;
  return {
    hasPlan: true,
    liveLogged,
    stopWidened,
    stopTightened,
    targetMoved,
    sizeIncreased,
    earlyExit,
    loggedOffsetMinutes,
    loggedOnTime,
    followedPlan: liveLogged && !stopWidened && !sizeIncreased && !earlyExit && loggedOnTime,
  };
}

/* -------------------------------------------------------------------------- */
/* Exit reasons                                                                */
/* -------------------------------------------------------------------------- */

const SAME_PRICE = 1e-9;

/** "stop" / "target" when an exit leg's price equals the trade's current stop / target, otherwise undefined. */
export function suggestLegReason(price: number, stopLoss: number | undefined, takeProfit: number | undefined): ExitReason | undefined {
  if (!Number.isFinite(price)) return undefined;
  if (stopLoss !== undefined && Number.isFinite(stopLoss) && Math.abs(price - stopLoss) < SAME_PRICE) return "stop";
  if (takeProfit !== undefined && Number.isFinite(takeProfit) && Math.abs(price - takeProfit) < SAME_PRICE) return "target";
  return undefined;
}

/**
 * The main exit reason to store. Only an unset main reason is replaced, and only when every leg carries the same
 * reason; anything else (an explicit choice, mixed or missing leg reasons) is kept as it is.
 */
export function deriveMainExitReason(main: ExitReason, legs: readonly Pick<ExitLeg, "reason">[]): ExitReason {
  if (main !== "unset" || legs.length === 0) return main;
  const first = legs[0].reason;
  if (first === undefined || first === "unset") return main;
  return legs.every((l) => l.reason === first) ? first : main;
}

/* -------------------------------------------------------------------------- */
/* R on planned risk                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Planned risk in dollars: |plan entry - plan stop| x plan contracts x point value (frozen tick value / tick size).
 * Same basis as the app's own initial risk (`riskDollars`): price distance only, no commission or slippage.
 * Null when the distance is zero or not finite.
 */
export function plannedRiskDollars(plan: Pick<TradePlan, "entryPrice" | "stopLoss" | "contracts">, pointValue: number): number | null {
  const risk = Math.abs(plan.entryPrice - plan.stopLoss) * plan.contracts * pointValue;
  return Number.isFinite(risk) && risk > 0 ? risk : null;
}

/**
 * Net P&L over the planned risk. Unlike R (measured on the final stop and size), widening the stop or adding size
 * cannot hide a bigger loss. Null without a plan or without planned risk.
 */
export function planR(plan: TradePlan | undefined, netPnl: number, pointValue: number): number | null {
  if (!plan) return null;
  const risk = plannedRiskDollars(plan, pointValue);
  return risk === null ? null : netPnl / risk;
}

/** Shown next to R only when they differ by at least this much. */
export const PLAN_R_MIN_DIFFERENCE = 0.05;

/** The plan's gross R: reward to the planned target over the planned risk. Null without a planned target or risk. */
export function plannedGrossR(plan: Pick<TradePlan, "entryPrice" | "stopLoss" | "takeProfit">, direction: Direction): number | null {
  if (plan.takeProfit === undefined) return null;
  const dir = dirSign(direction);
  const risk = (plan.entryPrice - plan.stopLoss) * dir;
  if (!(risk > 0)) return null;
  return ((plan.takeProfit - plan.entryPrice) * dir) / risk;
}

/**
 * What an early exit cost (negative) or earned (positive) in R, against what the post-exit outcome says would
 * have happened. `reached-target`: the plan's gross R; `reached-stop`: -1R. Null when the trade is not an early
 * exit or the outcome is unknown (`neither`, `not-checked`, missing, or a plan without a target) so it is excluded.
 */
export function earlyExitContribution(
  t: FlagInput & Pick<Trade, "postExit">,
  actualR: number | null,
): number | null {
  if (!planFlags(t).earlyExit || actualR === null || !t.plan) return null;
  if (t.postExit === "reached-stop") return actualR + 1; // hypothetical result is -1R
  if (t.postExit === "reached-target") {
    const hypothetical = plannedGrossR(t.plan, t.direction);
    return hypothetical === null ? null : actualR - hypothetical;
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Discipline category (breakdown dimension)                                   */
/* -------------------------------------------------------------------------- */

export type DisciplineCategory = "not-live-logged" | "stop-widened" | "early-exit" | "size-increased" | "logged-late" | "followed-plan";

/** Checked in this order; a trade falls in the first category that applies. */
export const DISCIPLINE_CATEGORIES: readonly DisciplineCategory[] = [
  "not-live-logged",
  "stop-widened",
  "early-exit",
  "size-increased",
  "logged-late",
  "followed-plan",
];

export const DISCIPLINE_LABELS: Record<DisciplineCategory, string> = {
  "not-live-logged": "Not live-logged",
  "stop-widened": "Stop widened",
  "early-exit": "Early exit",
  "size-increased": "Size increased",
  "logged-late": "Logged late",
  "followed-plan": "Kept plan",
};

export function disciplineCategory(t: FlagInput): DisciplineCategory {
  const f = planFlags(t);
  if (!f.liveLogged) return "not-live-logged";
  if (f.stopWidened) return "stop-widened";
  if (f.earlyExit) return "early-exit";
  if (f.sizeIncreased) return "size-increased";
  if (!f.loggedOnTime) return "logged-late";
  return "followed-plan";
}

/* -------------------------------------------------------------------------- */
/* Wording                                                                     */
/* -------------------------------------------------------------------------- */

const plainPrice = (v: number | undefined, tickSize: number): string => (v === undefined ? "none" : v.toFixed(decimalsFromTick(tickSize)));

/** "Stop widened 4095.0 → 4092.0 · 10:42". The time carries the date when it differs from the entry date. */
export function describePlanChange(change: PlanChange, direction: Direction, tickSize: number, entryTime: string): string {
  const dir = dirSign(direction);
  const { field, from, to } = change;
  let label: string;
  let fmt = (v: number | undefined) => plainPrice(v, tickSize);
  const sameDay = change.atMarket.slice(0, 10) === entryTime.slice(0, 10);
  const when = sameDay ? change.atMarket.slice(11) : change.atMarket.replace("T", " ");
  if (field === "stopLoss") {
    label = from !== undefined && to !== undefined && (from - to) * dir > 0 ? "Stop widened" : "Stop tightened";
  } else if (field === "takeProfit") {
    if (from === undefined) return `Target set to ${fmt(to)} · ${when}`;
    label = to === undefined ? "Target removed" : "Target moved";
  } else if (field === "contracts") {
    label = from !== undefined && to !== undefined && to < from ? "Size reduced" : "Size increased";
    fmt = (v) => (v === undefined ? "none" : String(v));
  } else {
    label = "Entry price changed";
  }
  return `${label} ${fmt(from)} → ${fmt(to)} · ${when}`;
}

/** "Logged at entry", "Logged 12 min after entry" or "Logged 3 min before entry". */
export function describeLogTiming(offsetMinutes: number | null): string {
  if (offsetMinutes === null) return "Log time unknown";
  if (Math.abs(offsetMinutes) <= LOG_ON_TIME_MINUTES) return "Logged at entry";
  const n = Math.abs(offsetMinutes);
  return `Logged ${n} min ${offsetMinutes > 0 ? "after" : "before"} entry`;
}

export interface NudgeInput {
  plan: TradePlan | undefined;
  direction: Direction;
  stopLoss: number;
  /** The main exit reason of the draft, after `deriveMainExitReason` (so "unset" means it will stay unset on save). */
  exitReason: Trade["exitReason"];
  /** True when the draft has exits (outcome "Closed" with legs). */
  closed: boolean;
  tickSize: number;
  nowIso: string;
}

/** Non-blocking notes shown while editing a trade that has a plan. Nothing here prevents saving. */
export function planNudges(i: NudgeInput): string[] {
  const { plan } = i;
  if (!plan) return [];
  const out: string[] = [];
  const inGrace = isWithinGrace(plan, i.nowIso);
  if (!inGrace && Number.isFinite(i.stopLoss) && (plan.stopLoss - i.stopLoss) * dirSign(i.direction) > 0) {
    out.push(`This widens your stop from the plan (${plainPrice(plan.stopLoss, i.tickSize)} → ${plainPrice(i.stopLoss, i.tickSize)}). It will be recorded.`);
  }
  if (i.closed && i.exitReason === "manual") {
    out.push("Closing before your stop or target. It will be recorded as an early exit. Come back later and set what price did after you exited.");
  }
  if (i.closed && i.exitReason === "unset") {
    out.push("Set the main exit reason so the discipline stats stay accurate.");
  }
  return out;
}

/** Minutes a trade has been open: its naive entry time against `nowMarket` (naive exchange-local). Never negative. */
export function minutesOpen(entryTime: string, nowMarket: string): number {
  return Math.max(0, minutesBetween(entryTime, nowMarket) ?? 0);
}
