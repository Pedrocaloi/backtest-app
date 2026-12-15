import { isOnTick } from "@/modules/instruments/domain/instruments";
import { marketTimeNow, minutesBetween } from "./market-time";
import { browserZoneSentence } from "./time-zone";
import type { Direction } from "./types";

/**
 * Contextual hints for validation errors. Every function is pure: "now" and the browser time zone are arguments.
 * Each returns plain-English sentences (one array item per paragraph) or null / [] when no hint applies.
 */

const finite = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n);

function decimalsOf(tickSize: number): number {
  const s = String(tickSize);
  if (s.includes("e-")) return Number(s.split("e-")[1]);
  const dot = s.indexOf(".");
  return dot < 0 ? 0 : s.length - dot - 1;
}

/** A price with the decimals of the tick size and no thousands separators: 4140 with tick 0.1 -> "4140.0". */
export function priceText(price: number, tickSize: number): string {
  return price.toFixed(Math.min(8, decimalsOf(tickSize)));
}

function listText(values: string[]): string {
  if (values.length <= 1) return values.join("");
  return `${values.slice(0, -1).join(", ")} and ${values[values.length - 1]}`;
}

/** "19:30" when it is on the same New York day as `reference`, otherwise "2025-01-16 09:30". */
function clockText(value: string, reference: string): string {
  return value.slice(0, 10) === reference.slice(0, 10) ? value.slice(11) : value.replace("T", " ");
}

/* -------------------------------------------------------------------------- */
/* Time zone                                                                   */
/* -------------------------------------------------------------------------- */

/** Messages (from `crossFieldIssues`) the time-zone hint explains. */
export const TIME_ORDER_MESSAGES: readonly string[] = ["Exit time must not be before entry time", "Leg time is before entry time"];

export function isTimeOrderMessage(message: string): boolean {
  return TIME_ORDER_MESSAGES.includes(message);
}

/**
 * Why an exit can look "before the entry": the entry is later than now in New York. One sentence for that, plus the
 * browser's offset when it differs from New York (the usual cause: local time typed into an exchange-time field).
 * Empty when the entry is not later than now. The validation dialog shows this once, as a banner.
 */
export function timeZoneExplanation(input: { entryTime: string; now: Date; browserTimeZone: string }): string[] {
  const nowMarket = marketTimeNow(input.now);
  const ahead = minutesBetween(nowMarket, input.entryTime);
  if (ahead === null || ahead <= 0) return [];
  const lines = [
    `The entry time (${clockText(input.entryTime, nowMarket)}) is later than the current New York time (${clockText(nowMarket, input.entryTime)}). Times in this app are New York (exchange) time.`,
  ];
  const zone = browserZoneSentence(input.browserTimeZone, input.now);
  if (zone) lines.push(zone);
  return lines;
}

/** The explanation plus the fix, for the hint under an inline error. */
export function timeZoneHint(input: { entryTime: string; now: Date; browserTimeZone: string; quick?: boolean }): string[] {
  const lines = timeZoneExplanation(input);
  if (lines.length === 0) return [];
  return [...lines, input.quick ? "Correct the entry time field." : "Correct the entry time in 1. Basics."];
}

/* -------------------------------------------------------------------------- */
/* Contracts, tick size, sides, excursion                                      */
/* -------------------------------------------------------------------------- */

/** "Exits add up to 3 of 5 contracts: add 2 more or mark the trade as Still open." */
export function exitContractsHint(total: number, contracts: number): string | null {
  if (!Number.isFinite(total) || !Number.isFinite(contracts) || total === contracts) return null;
  const diff = Math.abs(contracts - total);
  return total < contracts
    ? `Exits add up to ${total} of ${contracts} contracts: add ${diff} more or mark the trade as Still open.`
    : `Exits add up to ${total} of ${contracts} contracts: remove ${diff} or raise the position size to ${total}.`;
}

/** Nearest valid prices around an off-tick price: "Use 4130.3 or 4130.4." Null when the price is on tick or invalid. */
export function tickSizeHint(price: number | undefined, tickSize: number): string | null {
  if (!finite(price) || !(tickSize > 0) || isOnTick(price, tickSize)) return null;
  const n = price / tickSize;
  const lower = Math.floor(n + 1e-9) * tickSize;
  const upper = Math.ceil(n - 1e-9) * tickSize;
  return `Use ${priceText(lower, tickSize)} or ${priceText(upper, tickSize)}.`;
}

/** "For a long entered at 4140.0, the stop must be below 4140.0." */
export function sideHint(input: { kind: "stop" | "target"; direction: Direction; entryPrice: number; tickSize: number }): string | null {
  if (!finite(input.entryPrice)) return null;
  const long = input.direction === "long";
  const below = input.kind === "stop" ? long : !long;
  const entry = priceText(input.entryPrice, input.tickSize);
  return `For a ${input.direction} entered at ${entry}, the ${input.kind} must be ${below ? "below" : "above"} ${entry}.`;
}

/**
 * MAE / MFE rule with the actual numbers. MAE is the worst price reached, MFE the best; both must lie on the
 * right side of the entry and of every exit.
 */
export function excursionHint(input: {
  kind: "mae" | "mfe";
  direction: Direction;
  entryPrice: number;
  exitPrices: number[];
  value: number | undefined;
  tickSize: number;
}): string | null {
  const { kind, direction, entryPrice, value, tickSize } = input;
  if (!finite(value) || !finite(entryPrice)) return null;
  const exits = input.exitPrices.filter(Number.isFinite);
  const long = direction === "long";
  const below = (kind === "mae") === long;
  const prices = [entryPrice, ...exits];
  const bound = below ? Math.min(...prices) : Math.max(...prices);
  const violates = below ? value > bound : value < bound;
  if (!violates) return null;
  const entry = priceText(entryPrice, tickSize);
  const exitPart = exits.length > 0 ? ` and exited at ${listText(exits.map((p) => priceText(p, tickSize)))}` : "";
  const what = kind === "mae" ? "worst price (MAE)" : "best price (MFE)";
  return `For a ${direction} entered at ${entry}${exitPart}, the ${what} must be at or ${below ? "below" : "above"} ${priceText(bound, tickSize)}. You entered ${priceText(value, tickSize)}.`;
}
