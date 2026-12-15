import { addMinutes, datePart, EXCHANGE_TIMEZONE, isValidMarketTime, marketTimeNow, minutesBetween } from "./market-time";

/**
 * Time-zone helpers for the "did you type your local time?" guard. Everything is pure: the instant (`now`) and the
 * browser zone are arguments, so tests pin both. Market times stay naive strings; these helpers only compare the
 * browser's clock with the exchange clock.
 */

const MINUS = "−";

/** Offset of an IANA zone from UTC, in minutes, at an instant. Null for an unknown zone. */
export function zoneOffsetMinutes(timeZone: string, at: Date): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(at);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
    const hour = get("hour") === 24 ? 0 : get("hour");
    const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), hour, get("minute"), get("second"));
    const instant = at.getTime() - at.getMilliseconds();
    return Math.round((asUtc - instant) / 60000);
  } catch {
    return null;
  }
}

/** "UTC−3", "UTC+5:30", "UTC". */
export function formatUtcOffset(minutes: number): string {
  if (minutes === 0) return "UTC";
  const sign = minutes < 0 ? MINUS : "+";
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, "0")}` : ""}`;
}

/** 120 -> "2 h", 90 -> "1 h 30 min", 30 -> "30 min". */
export function formatHoursDiff(minutes: number): string {
  const abs = Math.abs(Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export interface ZoneComparison {
  browserTimeZone: string;
  browserOffsetMinutes: number;
  exchangeOffsetMinutes: number;
  /** Browser offset minus exchange offset: positive = the browser clock is ahead of New York. */
  diffMinutes: number;
}

/** Compares the browser zone with New York at an instant. Null when they are the same offset (or the zone is unknown). */
export function compareToExchange(browserTimeZone: string, now: Date): ZoneComparison | null {
  const browser = zoneOffsetMinutes(browserTimeZone, now);
  const exchange = zoneOffsetMinutes(EXCHANGE_TIMEZONE, now);
  if (browser === null || exchange === null) return null;
  const diff = browser - exchange;
  if (diff === 0) return null;
  return { browserTimeZone, browserOffsetMinutes: browser, exchangeOffsetMinutes: exchange, diffMinutes: diff };
}

/** "Your computer is in UTC−3, 2 h ahead of New York. You may have typed your local time." (null when no difference). */
export function browserZoneSentence(browserTimeZone: string, now: Date): string | null {
  const c = compareToExchange(browserTimeZone, now);
  if (!c) return null;
  const where = `Your computer is in ${formatUtcOffset(c.browserOffsetMinutes)}, ${formatHoursDiff(c.diffMinutes)}`;
  return c.diffMinutes > 0
    ? `${where} ahead of New York. You may have typed your local time.`
    : `${where} behind New York.`;
}

/** The wall-clock "HH:mm" of an instant in an IANA zone. */
export function clockIn(timeZone: string, at: Date): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).format(at);
  } catch {
    return "";
  }
}

export interface ExchangeClock {
  /** "17:30" in New York. */
  exchange: string;
  /** "19:30" on the user's computer, only when its offset differs from New York. */
  local?: string;
  /** "New York now: 17:30" or "New York now: 17:30 (your time 19:30)". */
  text: string;
}

export function exchangeClock(now: Date, browserTimeZone: string): ExchangeClock {
  const exchange = marketTimeNow(now).slice(11);
  const differs = compareToExchange(browserTimeZone, now) !== null;
  const local = differs ? clockIn(browserTimeZone, now) : "";
  return {
    exchange,
    ...(local ? { local } : {}),
    text: local ? `New York now: ${exchange} (your time ${local})` : `New York now: ${exchange}`,
  };
}

/* ---- future entry guard ---- */

/** Entries more than this many minutes ahead of New York now raise the non-blocking warning. */
export const FUTURE_ENTRY_TOLERANCE_MINUTES = 5;

/** The Open trades panel is stricter: its clock refreshes every 30 s, so one minute of slack avoids a false badge. */
export const OPEN_TRADE_FUTURE_GRACE_MINUTES = 1;

export const FUTURE_ENTRY_WARNING = "This entry time is in the future in New York time. Did you type your local time?";

/** True when `entryTime` is more than `toleranceMinutes` later than `nowMarket` (both naive exchange-local strings). */
export function isEntryInFuture(entryTime: string, nowMarket: string, toleranceMinutes = FUTURE_ENTRY_TOLERANCE_MINUTES): boolean {
  const ahead = minutesBetween(nowMarket, entryTime);
  return ahead !== null && ahead > toleranceMinutes;
}

export function futureEntryWarning(entryTime: string | undefined, nowMarket: string): string | null {
  return entryTime && isEntryInFuture(entryTime, nowMarket) ? FUTURE_ENTRY_WARNING : null;
}

export interface ShiftedEntry {
  /** The corrected entry time, naive exchange-local ("YYYY-MM-DDTHH:mm"). */
  entryTime: string;
  /** Minutes the browser clock is ahead of New York at `now` (always positive). */
  shiftMinutes: number;
  /** Button text: "Use 17:30 (New York)", or "Use 2025-01-14 23:30 (New York)" when the date changes. */
  label: string;
}

/**
 * The entry time you most likely meant when you typed your computer's local time into the New York field: the typed
 * time moved back by the current browser-vs-New-York offset. Null when there is nothing to suggest: the browser is on
 * New York time (or its zone is unknown), the typed time is not a valid market time, or the shifted time would still
 * be in the future in New York. Works on naive strings only (never `new Date(naive)`), so a shift across midnight
 * simply changes the date. Uses the offset at `now`, not at the typed time.
 */
export function suggestShiftedEntry(entryTime: string, now: Date, browserTimeZone: string): ShiftedEntry | null {
  const zone = compareToExchange(browserTimeZone, now);
  if (!zone || zone.diffMinutes <= 0) return null;
  if (!isValidMarketTime(entryTime)) return null;
  const shifted = addMinutes(entryTime, -zone.diffMinutes);
  const ahead = minutesBetween(marketTimeNow(now), shifted);
  if (ahead === null || ahead > 0) return null;
  const sameDay = datePart(shifted) === datePart(entryTime);
  return {
    entryTime: shifted,
    shiftMinutes: zone.diffMinutes,
    label: `Use ${sameDay ? shifted.slice(11) : shifted.replace("T", " ")} (New York)`,
  };
}

/** The browser's IANA time zone, or "" when it cannot be read. Client-side only. */
export function detectBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}
