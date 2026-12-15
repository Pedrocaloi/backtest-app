import { describe, expect, it } from "vitest";
import {
  browserZoneSentence,
  compareToExchange,
  exchangeClock,
  formatHoursDiff,
  formatUtcOffset,
  futureEntryWarning,
  OPEN_TRADE_FUTURE_GRACE_MINUTES,
  isEntryInFuture,
  suggestShiftedEntry,
  zoneOffsetMinutes,
} from "./time-zone";

// 17:30 in New York on a winter day (EST, UTC-5) and a summer day (EDT, UTC-4).
const WINTER = new Date("2025-01-15T22:30:00Z");
const SUMMER = new Date("2025-07-15T21:30:00Z");
const SAO_PAULO = "America/Sao_Paulo"; // UTC-3 all year

describe("zoneOffsetMinutes", () => {
  it("returns the UTC offset and follows daylight saving", () => {
    expect(zoneOffsetMinutes("America/New_York", WINTER)).toBe(-300);
    expect(zoneOffsetMinutes("America/New_York", SUMMER)).toBe(-240);
    expect(zoneOffsetMinutes(SAO_PAULO, WINTER)).toBe(-180);
    expect(zoneOffsetMinutes("Asia/Kolkata", WINTER)).toBe(330);
    expect(zoneOffsetMinutes("UTC", WINTER)).toBe(0);
  });
  it("is null for an unknown zone", () => {
    expect(zoneOffsetMinutes("Not/AZone", WINTER)).toBeNull();
  });
});

describe("formatting", () => {
  it("formats offsets and differences", () => {
    expect(formatUtcOffset(-180)).toBe("UTC−3");
    expect(formatUtcOffset(330)).toBe("UTC+5:30");
    expect(formatUtcOffset(0)).toBe("UTC");
    expect(formatHoursDiff(120)).toBe("2 h");
    expect(formatHoursDiff(90)).toBe("1 h 30 min");
    expect(formatHoursDiff(-60)).toBe("1 h");
  });
});

describe("browser zone vs New York", () => {
  it("is 2 h ahead for UTC-3 in winter and 1 h in summer", () => {
    expect(compareToExchange(SAO_PAULO, WINTER)?.diffMinutes).toBe(120);
    expect(compareToExchange(SAO_PAULO, SUMMER)?.diffMinutes).toBe(60);
    expect(browserZoneSentence(SAO_PAULO, WINTER)).toBe("Your computer is in UTC−3, 2 h ahead of New York. You may have typed your local time.");
    expect(browserZoneSentence(SAO_PAULO, SUMMER)).toBe("Your computer is in UTC−3, 1 h ahead of New York. You may have typed your local time.");
  });
  it("says nothing when the browser is on New York time", () => {
    expect(compareToExchange("America/New_York", WINTER)).toBeNull();
    expect(compareToExchange("America/Toronto", WINTER)).toBeNull();
    expect(browserZoneSentence("America/New_York", SUMMER)).toBeNull();
  });
  it("describes a browser behind New York without suggesting a local-time mistake", () => {
    expect(browserZoneSentence("America/Los_Angeles", WINTER)).toBe("Your computer is in UTC−8, 3 h behind New York.");
  });
  it("ignores an unreadable zone", () => {
    expect(compareToExchange("", WINTER)).toBeNull();
  });
});

describe("exchangeClock", () => {
  it("shows New York time and, when different, the local time", () => {
    expect(exchangeClock(WINTER, SAO_PAULO)).toEqual({ exchange: "17:30", local: "19:30", text: "New York now: 17:30 (your time 19:30)" });
    expect(exchangeClock(SUMMER, SAO_PAULO).text).toBe("New York now: 17:30 (your time 18:30)");
    expect(exchangeClock(WINTER, "America/New_York")).toEqual({ exchange: "17:30", text: "New York now: 17:30" });
  });
});

describe("suggestShiftedEntry", () => {
  it("moves a local time back 2 h in winter (UTC-3 vs EST)", () => {
    expect(suggestShiftedEntry("2025-01-15T19:30", WINTER, SAO_PAULO)).toEqual({
      entryTime: "2025-01-15T17:30",
      shiftMinutes: 120,
      label: "Use 17:30 (New York)",
    });
    expect(suggestShiftedEntry("2025-01-15T19:00", WINTER, SAO_PAULO)?.entryTime).toBe("2025-01-15T17:00");
  });

  it("moves it back 1 h in summer (UTC-3 vs EDT)", () => {
    expect(suggestShiftedEntry("2025-07-15T18:30", SUMMER, SAO_PAULO)).toEqual({
      entryTime: "2025-07-15T17:30",
      shiftMinutes: 60,
      label: "Use 17:30 (New York)",
    });
  });

  it("rolls the date back across midnight and says so in the label", () => {
    // 23:30 in New York on Jan 15 is 01:30 on Jan 16 in Sao Paulo.
    const now = new Date("2025-01-16T04:30:00Z");
    expect(suggestShiftedEntry("2025-01-16T01:15", now, SAO_PAULO)).toEqual({
      entryTime: "2025-01-15T23:15",
      shiftMinutes: 120,
      label: "Use 2025-01-15 23:15 (New York)",
    });
  });

  it("offers nothing when the shifted time is still in the future", () => {
    expect(suggestShiftedEntry("2025-01-15T19:45", WINTER, SAO_PAULO)).toBeNull();
    expect(suggestShiftedEntry("2025-01-16T09:30", WINTER, SAO_PAULO)).toBeNull();
  });

  it("offers nothing without a non-zero offset ahead of New York, or with bad input", () => {
    expect(suggestShiftedEntry("2025-01-15T19:30", WINTER, "America/New_York")).toBeNull();
    expect(suggestShiftedEntry("2025-01-15T19:30", WINTER, "America/Los_Angeles")).toBeNull();
    expect(suggestShiftedEntry("2025-01-15T19:30", WINTER, "")).toBeNull();
    expect(suggestShiftedEntry("nonsense", WINTER, SAO_PAULO)).toBeNull();
  });
});

describe("future entry guard", () => {
  const now = "2025-01-15T17:30";
  it("flags an entry more than 5 minutes ahead", () => {
    expect(isEntryInFuture("2025-01-15T19:30", now)).toBe(true);
    expect(isEntryInFuture("2025-01-15T17:36", now)).toBe(true);
    expect(isEntryInFuture("2025-01-16T09:30", now)).toBe(true);
  });
  it("tolerates up to 5 minutes and the past", () => {
    expect(isEntryInFuture("2025-01-15T17:35", now)).toBe(false);
    expect(isEntryInFuture("2025-01-15T17:30", now)).toBe(false);
    expect(isEntryInFuture("2025-01-15T09:30", now)).toBe(false);
  });
  it("honors a custom tolerance and bad input", () => {
    expect(isEntryInFuture("2025-01-15T17:32", now, 1)).toBe(true);
    expect(isEntryInFuture("nonsense", now)).toBe(false);
  });
  it("gives the Open trades panel one minute of slack", () => {
    expect(isEntryInFuture("2025-01-15T17:31", now, OPEN_TRADE_FUTURE_GRACE_MINUTES)).toBe(false);
    expect(isEntryInFuture("2025-01-15T17:32", now, OPEN_TRADE_FUTURE_GRACE_MINUTES)).toBe(true);
  });
  it("builds the warning text", () => {
    expect(futureEntryWarning("2025-01-15T19:30", now)).toBe("This entry time is in the future in New York time. Did you type your local time?");
    expect(futureEntryWarning("2025-01-15T09:30", now)).toBeNull();
    expect(futureEntryWarning(undefined, now)).toBeNull();
  });
});
