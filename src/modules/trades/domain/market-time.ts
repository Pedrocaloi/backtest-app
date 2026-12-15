/**
 * Market-time helpers. Market times are naive strings "YYYY-MM-DDTHH:mm" meaning
 * exchange-local time. They are NEVER passed through `new Date(str)`; components
 * are parsed by hand and arithmetic goes through Date.UTC.
 */

export interface MarketTimeParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
}

export type MarketSessionId =
  | "asia"
  | "london"
  | "ny-premarket"
  | "ny-am"
  | "ny-lunch"
  | "ny-pm"
  | "after-hours";

const MARKET_TIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseMarketTime(value: string): MarketTimeParts | null {
  const m = MARKET_TIME_RE.exec(value);
  if (!m) return null;
  const parts = { year: +m[1], month: +m[2], day: +m[3], hour: +m[4], minute: +m[5] };
  if (parts.hour > 23 || parts.minute > 59) return null;
  const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  if (d.getUTCFullYear() !== parts.year || d.getUTCMonth() !== parts.month - 1 || d.getUTCDate() !== parts.day) {
    return null;
  }
  return parts;
}

export function isValidMarketTime(value: string): boolean {
  return parseMarketTime(value) !== null;
}

const p2 = (n: number) => String(n).padStart(2, "0");

export function formatMarketTime(p: MarketTimeParts): string {
  return `${String(p.year).padStart(4, "0")}-${p2(p.month)}-${p2(p.day)}T${p2(p.hour)}:${p2(p.minute)}`;
}

/** Milliseconds since epoch of the wall-clock components treated as UTC. Only for differences. */
export function marketTimeToMs(value: string): number | null {
  const p = parseMarketTime(value);
  if (!p) return null;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}

/** Minutes from `a` to `b` (positive when b is later). Null on bad input. */
export function minutesBetween(a: string, b: string): number | null {
  const x = marketTimeToMs(a);
  const y = marketTimeToMs(b);
  if (x === null || y === null) return null;
  return Math.round((y - x) / 60000);
}

export function addMinutes(value: string, minutes: number): string {
  const ms = marketTimeToMs(value);
  if (ms === null) return value;
  const d = new Date(ms + minutes * 60000);
  return formatMarketTime({
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  });
}

/** Date part "YYYY-MM-DD" of a market time. */
export function datePart(value: string): string {
  return value.slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const m = DATE_RE.exec(date);
  if (!m) return date;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + days));
  return `${String(d.getUTCFullYear()).padStart(4, "0")}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
}

/** 0 = Sunday ... 6 = Saturday, for a "YYYY-MM-DD" date. */
export function weekdayOfDate(date: string): number {
  const m = DATE_RE.exec(date);
  if (!m) return 0;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay();
}

/**
 * The futures trading day starts at 18:00 ET: entries at or after 18:00 belong
 * to the NEXT calendar date.
 */
export function tradingDate(entryTime: string): string {
  const p = parseMarketTime(entryTime);
  if (!p) return entryTime.slice(0, 10);
  const date = datePart(entryTime);
  return p.hour >= 18 ? addDays(date, 1) : date;
}

/** Session classification from the entry time (ET windows). */
export function classifyMarketSession(entryTime: string): MarketSessionId {
  const p = parseMarketTime(entryTime);
  if (!p) return "ny-am";
  const t = p.hour * 60 + p.minute;
  if (t >= 18 * 60 || t < 3 * 60) return "asia";
  if (t < 8 * 60 + 30) return "london";
  if (t < 9 * 60 + 30) return "ny-premarket";
  if (t < 11 * 60 + 30) return "ny-am";
  if (t < 13 * 60 + 30) return "ny-lunch";
  if (t < 16 * 60) return "ny-pm";
  return "after-hours";
}

/** Regular trading hours: 09:30 <= time < 16:00. */
export function isRTH(entryTime: string): boolean {
  const p = parseMarketTime(entryTime);
  if (!p) return false;
  const t = p.hour * 60 + p.minute;
  return t >= 9 * 60 + 30 && t < 16 * 60;
}

export function hourOf(entryTime: string): number {
  return parseMarketTime(entryTime)?.hour ?? 0;
}

/** Weekday (0 = Sunday) of the entry's calendar date. */
export function weekdayOf(entryTime: string): number {
  return weekdayOfDate(datePart(entryTime));
}

/** "YYYY-MM" of the entry's calendar date. */
export function monthOf(entryTime: string): string {
  return entryTime.slice(0, 7);
}

/** Split into date ("YYYY-MM-DD") and time ("HH:mm") for form inputs. */
export function splitMarketTime(value: string): { date: string; time: string } {
  const [date = "", time = ""] = value.split("T");
  return { date, time };
}

export function joinMarketTime(date: string, time: string): string {
  return date && time ? `${date}T${time}` : "";
}

/** The exchange timezone every market time is expressed in. */
export const EXCHANGE_TIMEZONE = "America/New_York";

/**
 * The naive exchange-local time of an ISO UTC instant. Pure: the instant is an argument.
 * Returns the input unchanged when it is not a parseable instant.
 */
export function isoToMarketTime(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? marketTimeNow(new Date(ms)) : iso;
}

/**
 * The ISO UTC instant of a naive exchange-local time. The naive string is never parsed with `new Date(str)`:
 * its components go through Date.UTC and each candidate offset is verified by formatting the instant back.
 * DST rules (deterministic):
 * - ambiguous time (repeated hour of the autumn change): the FIRST occurrence wins, i.e. EDT (UTC-4);
 * - nonexistent time (skipped hour of the spring change): shifted forward by the gap, e.g. 02:30 becomes 03:30 EDT.
 * Null on bad input.
 */
export function marketTimeToIso(value: string): string | null {
  const wanted = marketTimeToMs(value);
  if (wanted === null) return null;
  const edt = wanted + 4 * 3_600_000;
  if (marketTimeToMs(marketTimeNow(new Date(edt))) === wanted) return new Date(edt).toISOString();
  // Otherwise EST (winter), or the spring gap, where reading the time as EST lands one hour later on the wall clock
  // (02:30 EST = 03:30 EDT).
  return new Date(wanted + 5 * 3_600_000).toISOString();
}

/** `now` as a naive exchange-local market time ("YYYY-MM-DDTHH:mm", America/New_York). */
export function marketTimeNow(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: EXCHANGE_TIMEZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}
