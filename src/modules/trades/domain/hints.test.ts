import { describe, expect, it } from "vitest";
import { exitContractsHint, excursionHint, priceText, sideHint, tickSizeHint, timeZoneHint } from "./hints";

// 17:30 in New York on a winter day (EST) and a summer day (EDT).
const WINTER = new Date("2025-01-15T22:30:00Z");
const SUMMER = new Date("2025-07-15T21:30:00Z");
const SAO_PAULO = "America/Sao_Paulo"; // UTC-3 all year

describe("timeZoneHint", () => {
  it("explains an entry later than now in New York, with the browser offset and the fix", () => {
    expect(timeZoneHint({ entryTime: "2025-01-15T19:30", now: WINTER, browserTimeZone: SAO_PAULO })).toEqual([
      "The entry time (19:30) is later than the current New York time (17:30). Times in this app are New York (exchange) time.",
      "Your computer is in UTC−3, 2 h ahead of New York. You may have typed your local time.",
      "Correct the entry time in 1. Basics.",
    ]);
  });

  it("uses a 1 h offset in summer", () => {
    const lines = timeZoneHint({ entryTime: "2025-07-15T18:30", now: SUMMER, browserTimeZone: SAO_PAULO });
    expect(lines[0]).toContain("The entry time (18:30) is later than the current New York time (17:30)");
    expect(lines[1]).toBe("Your computer is in UTC−3, 1 h ahead of New York. You may have typed your local time.");
  });

  it("omits the browser line when the browser is on New York time", () => {
    const lines = timeZoneHint({ entryTime: "2025-01-15T19:30", now: WINTER, browserTimeZone: "America/New_York" });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("later than the current New York time");
    expect(lines[1]).toBe("Correct the entry time in 1. Basics.");
  });

  it("gives no hint when the entry is in the past or exactly now", () => {
    expect(timeZoneHint({ entryTime: "2025-01-15T09:30", now: WINTER, browserTimeZone: SAO_PAULO })).toEqual([]);
    expect(timeZoneHint({ entryTime: "2025-01-15T17:30", now: WINTER, browserTimeZone: SAO_PAULO })).toEqual([]);
    expect(timeZoneHint({ entryTime: "garbage", now: WINTER, browserTimeZone: SAO_PAULO })).toEqual([]);
  });

  it("includes the date when the entry is on another day", () => {
    const lines = timeZoneHint({ entryTime: "2025-01-16T09:30", now: WINTER, browserTimeZone: SAO_PAULO });
    expect(lines[0]).toContain("The entry time (2025-01-16 09:30) is later than the current New York time (2025-01-15 17:30)");
  });

  it("points at the field itself in quick log", () => {
    const lines = timeZoneHint({ entryTime: "2025-01-15T19:30", now: WINTER, browserTimeZone: SAO_PAULO, quick: true });
    expect(lines[lines.length - 1]).toBe("Correct the entry time field.");
  });
});

describe("exitContractsHint", () => {
  it("shows the shortfall and the way out", () => {
    expect(exitContractsHint(3, 5)).toBe("Exits add up to 3 of 5 contracts: add 2 more or mark the trade as Still open.");
  });
  it("shows the excess", () => {
    expect(exitContractsHint(7, 5)).toBe("Exits add up to 7 of 5 contracts: remove 2 or raise the position size to 7.");
  });
  it("is silent when they match or the size is unknown", () => {
    expect(exitContractsHint(5, 5)).toBeNull();
    expect(exitContractsHint(3, NaN)).toBeNull();
  });
});

describe("tickSizeHint", () => {
  it("suggests the two nearest valid prices", () => {
    expect(tickSizeHint(4130.33, 0.1)).toBe("Use 4130.3 or 4130.4.");
    expect(tickSizeHint(5000.1, 0.25)).toBe("Use 5000.00 or 5000.25.");
    expect(tickSizeHint(99.996, 0.01)).toBe("Use 99.99 or 100.00.");
  });
  it("is silent for a price on tick or an invalid price", () => {
    expect(tickSizeHint(4130.3, 0.1)).toBeNull();
    expect(tickSizeHint(5000.25, 0.25)).toBeNull();
    expect(tickSizeHint(undefined, 0.25)).toBeNull();
    expect(tickSizeHint(NaN, 0.25)).toBeNull();
  });
});

describe("sideHint", () => {
  it("states the direction and the entry", () => {
    expect(sideHint({ kind: "stop", direction: "long", entryPrice: 4140, tickSize: 0.1 })).toBe("For a long entered at 4140.0, the stop must be below 4140.0.");
    expect(sideHint({ kind: "stop", direction: "short", entryPrice: 4140, tickSize: 0.1 })).toBe("For a short entered at 4140.0, the stop must be above 4140.0.");
    expect(sideHint({ kind: "target", direction: "long", entryPrice: 5000, tickSize: 0.25 })).toBe("For a long entered at 5000.00, the target must be above 5000.00.");
    expect(sideHint({ kind: "target", direction: "short", entryPrice: 5000, tickSize: 0.25 })).toBe("For a short entered at 5000.00, the target must be below 5000.00.");
  });
  it("is silent without an entry price", () => {
    expect(sideHint({ kind: "stop", direction: "long", entryPrice: NaN, tickSize: 0.25 })).toBeNull();
  });
});

describe("excursionHint", () => {
  it("explains MAE above the entry of a long with the numbers", () => {
    expect(excursionHint({ kind: "mae", direction: "long", entryPrice: 5000, exitPrices: [5010], value: 5002, tickSize: 0.25 })).toBe(
      "For a long entered at 5000.00 and exited at 5010.00, the worst price (MAE) must be at or below 5000.00. You entered 5002.00.",
    );
  });
  it("uses the lowest exit when it is the binding limit", () => {
    expect(excursionHint({ kind: "mae", direction: "long", entryPrice: 5000, exitPrices: [4996, 5008], value: 4998, tickSize: 0.25 })).toContain(
      "must be at or below 4996.00. You entered 4998.00.",
    );
  });
  it("explains MFE below the highest exit of a long", () => {
    expect(excursionHint({ kind: "mfe", direction: "long", entryPrice: 5000, exitPrices: [5004, 5010], value: 5006, tickSize: 0.25 })).toBe(
      "For a long entered at 5000.00 and exited at 5004.00 and 5010.00, the best price (MFE) must be at or above 5010.00. You entered 5006.00.",
    );
  });
  it("mirrors the rule for shorts", () => {
    expect(excursionHint({ kind: "mae", direction: "short", entryPrice: 5000, exitPrices: [], value: 4990, tickSize: 0.25 })).toBe(
      "For a short entered at 5000.00, the worst price (MAE) must be at or above 5000.00. You entered 4990.00.",
    );
    expect(excursionHint({ kind: "mfe", direction: "short", entryPrice: 5000, exitPrices: [4990], value: 4995, tickSize: 0.25 })).toContain("at or below 4990.00");
  });
  it("is silent when the value respects the rule", () => {
    expect(excursionHint({ kind: "mae", direction: "long", entryPrice: 5000, exitPrices: [5010], value: 4995, tickSize: 0.25 })).toBeNull();
    expect(excursionHint({ kind: "mfe", direction: "long", entryPrice: 5000, exitPrices: [5010], value: undefined, tickSize: 0.25 })).toBeNull();
  });
});

describe("priceText", () => {
  it("keeps the decimals of the tick size", () => {
    expect(priceText(4140, 0.1)).toBe("4140.0");
    expect(priceText(4140, 1)).toBe("4140");
    expect(priceText(0.000125, 0.000005)).toBe("0.000125");
  });
});
