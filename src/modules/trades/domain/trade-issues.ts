import type { FormIssue } from "@/shared/lib/form-issues";
import { humanizeZodMessage } from "@/shared/lib/zod-messages";
import { describeTradePath, TRADE_SECTIONS } from "./field-labels";
import { exitContractsHint, excursionHint, isTimeOrderMessage, sideHint, tickSizeHint, timeZoneExplanation, timeZoneHint } from "./hints";
import { suggestShiftedEntry, type ShiftedEntry } from "./time-zone";
import type { Trade } from "./types";

export type HintTrade = Pick<
  Trade,
  "direction" | "entryPrice" | "stopLoss" | "takeProfit" | "plannedEntryPrice" | "contracts" | "exits" | "maePrice" | "mfePrice" | "entryTime" | "instrumentSnapshot"
>;

export interface TradeIssueContext {
  /** The current instant. Hints compare it with the naive entry time in New York time. */
  now: Date;
  browserTimeZone: string;
  /** Quick log has no numbered sections: every issue goes under "Quick log". */
  quick?: boolean;
  /** DOM ids the Fix button tries for a path, field first. Supplied by the form (ids are a UI detail). */
  anchorsFor?: (path: string, sectionId: string) => string[];
  /** Leaves the time-zone explanation out of the hints (the validation dialog shows it once, as a banner). */
  omitTimeZone?: boolean;
}

function priceAt(trade: HintTrade, path: string): number | undefined {
  const leg = /^exits\.(\d+)\.price$/.exec(path);
  if (leg) return trade.exits[Number(leg[1])]?.price;
  switch (path) {
    case "entryPrice":
    case "plannedEntryPrice":
    case "stopLoss":
    case "takeProfit":
    case "maePrice":
    case "mfePrice":
      return trade[path];
    default:
      return undefined;
  }
}

/** "Use 4130.3 or 4130.4." for a price field that is off the tick grid, or null. Also shown under soft tick warnings. */
export function tickHintFor(path: string, trade: HintTrade): string | null {
  return tickSizeHint(priceAt(trade, path), trade.instrumentSnapshot.tickSize);
}

/** Hints that apply to one error. Used under the inline error and in the validation dialog. */
export function tradeFieldHints(path: string, message: string, trade: HintTrade, ctx: Pick<TradeIssueContext, "now" | "browserTimeZone" | "quick" | "omitTimeZone">): string[] {
  const hints: string[] = [];
  const tick = trade.instrumentSnapshot.tickSize;

  if (isTimeOrderMessage(message) && !ctx.omitTimeZone) {
    hints.push(...timeZoneHint({ entryTime: trade.entryTime, now: ctx.now, browserTimeZone: ctx.browserTimeZone, quick: ctx.quick }));
  }
  if (path === "exits" && message.startsWith("Exit contracts")) {
    const total = trade.exits.reduce((s, e) => s + (Number.isFinite(e.contracts) ? e.contracts : 0), 0);
    const h = exitContractsHint(total, trade.contracts);
    if (h) hints.push(h);
  }
  if (path === "stopLoss" && message.startsWith("Stop must be")) {
    const h = sideHint({ kind: "stop", direction: trade.direction, entryPrice: trade.entryPrice, tickSize: tick });
    if (h) hints.push(h);
  }
  if (path === "takeProfit" && message.startsWith("Target must be")) {
    const h = sideHint({ kind: "target", direction: trade.direction, entryPrice: trade.entryPrice, tickSize: tick });
    if (h) hints.push(h);
  }
  if ((path === "maePrice" && message.startsWith("MAE")) || (path === "mfePrice" && message.startsWith("MFE"))) {
    const h = excursionHint({
      kind: path === "maePrice" ? "mae" : "mfe",
      direction: trade.direction,
      entryPrice: trade.entryPrice,
      exitPrices: trade.exits.map((e) => e.price),
      value: path === "maePrice" ? trade.maePrice : trade.mfePrice,
      tickSize: tick,
    });
    if (h) hints.push(h);
  }
  const tickHint = tickSizeHint(priceAt(trade, path), tick);
  if (tickHint) hints.push(tickHint);
  return hints;
}

const QUICK_SECTION = { id: "quick", title: "Quick log" } as const;

/** The time-zone explanation shown once at the top of the validation dialog, with the entry correction on offer. */
export interface TimeZoneBanner {
  title: string;
  /** Plain-English paragraphs: why the entry looks like it is in the future. */
  lines: string[];
  /** The entry shifted back by the browser-vs-New-York offset, when that makes sense (see `suggestShiftedEntry`). */
  shift: ShiftedEntry | null;
}

/**
 * The banner for a time-order error caused by an entry later than now in New York, or null when no error is a
 * time-order error or the entry is not in the future. Replaces the explanation each row used to repeat.
 */
export function buildTimeZoneBanner(errors: Record<string, string>, trade: HintTrade, ctx: Pick<TradeIssueContext, "now" | "browserTimeZone">): TimeZoneBanner | null {
  if (!Object.values(errors).some(isTimeOrderMessage)) return null;
  const lines = timeZoneExplanation({ entryTime: trade.entryTime, now: ctx.now, browserTimeZone: ctx.browserTimeZone });
  if (lines.length === 0) return null;
  return { title: "Check the time zone", lines, shift: suggestShiftedEntry(trade.entryTime, ctx.now, ctx.browserTimeZone) };
}

/**
 * One row per error, grouped by section in form order, with a human label, a plain-English message and the hints
 * that apply. `errors` is the dotted-path map returned by `validateTrade`.
 */
export function buildTradeIssues(errors: Record<string, string>, trade: HintTrade, ctx: TradeIssueContext): FormIssue[] {
  const sectionRank = new Map(TRADE_SECTIONS.map((s, i) => [s.id, i]));
  const rows = Object.entries(errors).map(([key, raw], position) => {
    const d = describeTradePath(key);
    const section = ctx.quick ? { id: QUICK_SECTION.id, title: QUICK_SECTION.title } : { id: d.sectionId, title: d.sectionTitle };
    const message = humanizeZodMessage(raw);
    const issue: FormIssue = {
      key: key || "trade",
      sectionId: section.id,
      sectionTitle: section.title,
      label: d.label,
      message,
      hints: tradeFieldHints(key, raw, trade, { ...ctx, omitTimeZone: true }),
      anchors: ctx.anchorsFor ? ctx.anchorsFor(key, d.sectionId) : [],
    };
    return { issue, rank: ctx.quick ? 0 : (sectionRank.get(d.sectionId) ?? 99), order: d.order, position };
  });
  rows.sort((a, b) => a.rank - b.rank || a.order - b.order || a.position - b.position);
  return rows.map((r) => r.issue);
}
