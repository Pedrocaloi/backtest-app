import { describe, expect, it } from "vitest";
import {
  addDays,
  addMinutes,
  classifyMarketSession,
  isRTH,
  marketTimeNow,
  minutesBetween,
  parseMarketTime,
  tradingDate,
  weekdayOf,
} from "./market-time";

describe("parseMarketTime", () => {
  it("parses components without timezone shifts", () => {
    expect(parseMarketTime("2025-03-09T02:30")).toEqual({ year: 2025, month: 3, day: 9, hour: 2, minute: 30 });
  });
  it("rejects malformed or impossible values", () => {
    expect(parseMarketTime("2025-03-09 02:30")).toBeNull();
    expect(parseMarketTime("2025-02-30T10:00")).toBeNull();
    expect(parseMarketTime("2025-03-09T24:00")).toBeNull();
    expect(parseMarketTime("")).toBeNull();
  });
});

describe("tradingDate", () => {
  it("keeps the calendar date before 18:00", () => {
    expect(tradingDate("2025-03-10T17:59")).toBe("2025-03-10");
    expect(tradingDate("2025-03-10T09:30")).toBe("2025-03-10");
  });
  it("rolls to the next date at 18:00", () => {
    expect(tradingDate("2025-03-10T18:00")).toBe("2025-03-11");
    expect(tradingDate("2025-03-10T23:59")).toBe("2025-03-11");
  });
  it("rolls over month and year ends", () => {
    expect(tradingDate("2025-03-31T20:00")).toBe("2025-04-01");
    expect(tradingDate("2025-12-31T18:30")).toBe("2026-01-01");
  });
  it("rolls Friday evening simply +1 day", () => {
    expect(tradingDate("2025-03-14T18:00")).toBe("2025-03-15");
  });
});

describe("classifyMarketSession", () => {
  const cases: [string, string][] = [
    ["18:00", "asia"],
    ["23:59", "asia"],
    ["00:00", "asia"],
    ["02:59", "asia"],
    ["03:00", "london"],
    ["08:29", "london"],
    ["08:30", "ny-premarket"],
    ["09:29", "ny-premarket"],
    ["09:30", "ny-am"],
    ["11:29", "ny-am"],
    ["11:30", "ny-lunch"],
    ["13:29", "ny-lunch"],
    ["13:30", "ny-pm"],
    ["15:59", "ny-pm"],
    ["16:00", "after-hours"],
    ["17:59", "after-hours"],
  ];
  it.each(cases)("%s -> %s", (time, session) => {
    expect(classifyMarketSession(`2025-03-10T${time}`)).toBe(session);
  });
  it("flags RTH from 09:30 to 15:59", () => {
    expect(isRTH("2025-03-10T09:29")).toBe(false);
    expect(isRTH("2025-03-10T09:30")).toBe(true);
    expect(isRTH("2025-03-10T15:59")).toBe(true);
    expect(isRTH("2025-03-10T16:00")).toBe(false);
  });
});

describe("durations", () => {
  it("computes minutes across midnight", () => {
    expect(minutesBetween("2025-03-10T23:30", "2025-03-11T00:15")).toBe(45);
  });
  it("computes minutes across a DST change without shifts (wall-clock arithmetic)", () => {
    expect(minutesBetween("2025-03-09T01:30", "2025-03-09T03:30")).toBe(120);
  });
  it("adds minutes and days", () => {
    expect(addMinutes("2025-03-10T23:50", 20)).toBe("2025-03-11T00:10");
    expect(addDays("2025-02-28", 1)).toBe("2025-03-01");
  });
  it("derives weekday from the date", () => {
    expect(weekdayOf("2025-03-10T09:30")).toBe(1);
    expect(weekdayOf("2025-03-14T09:30")).toBe(5);
  });
});

describe("marketTimeNow", () => {
  it("formats an instant as naive America/New_York time (EST)", () => {
    expect(marketTimeNow(new Date("2025-01-15T14:35:00Z"))).toBe("2025-01-15T09:35");
  });

  it("follows daylight saving time (EDT)", () => {
    expect(marketTimeNow(new Date("2025-07-15T14:35:00Z"))).toBe("2025-07-15T10:35");
  });

  it("rolls the date back across midnight", () => {
    expect(marketTimeNow(new Date("2025-01-15T03:05:00Z"))).toBe("2025-01-14T22:05");
    expect(marketTimeNow(new Date("2025-01-15T05:00:00Z"))).toBe("2025-01-15T00:00");
  });
});
