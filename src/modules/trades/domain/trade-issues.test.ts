import { describe, expect, it } from "vitest";
import { makeTrade } from "@/test/fixtures";
import { buildTimeZoneBanner, buildTradeIssues, tradeFieldHints } from "./trade-issues";
import { validateTrade } from "./validation";

const WINTER = new Date("2025-01-15T22:30:00Z"); // 17:30 in New York
const SAO_PAULO = "America/Sao_Paulo";
const ctx = { now: WINTER, browserTimeZone: SAO_PAULO };

describe("the forward-test case: entry typed in local time, 2 h ahead of New York", () => {
  // Entry 19:30, exit and leg defaulted to now in New York (17:30).
  const trade = makeTrade({
    direction: "long",
    entryTime: "2025-01-15T19:30",
    exitTime: "2025-01-15T17:30",
    exits: [{ price: 5010, contracts: 1, time: "2025-01-15T17:30" }],
  });
  const v = validateTrade(trade);

  it("is blocked by the two time-order rules", () => {
    expect(v.ok).toBe(false);
    expect(v.errors).toEqual({
      exitTime: "Exit time must not be before entry time",
      "exits.0.time": "Leg time is before entry time",
    });
  });

  it("lists both errors under 3. Exits without repeating the time-zone explanation", () => {
    const issues = buildTradeIssues(v.errors, trade, ctx);
    expect(issues.map((i) => [i.sectionTitle, i.label, i.message])).toEqual([
      ["3. Exits", "Exit leg 1 · Time", "Leg time is before entry time"],
      ["3. Exits", "Overall exit time", "Exit time must not be before entry time"],
    ]);
    for (const i of issues) expect(i.hints).toEqual([]);
  });

  it("still gives the inline field hint (explanation plus fix) under the field itself", () => {
    expect(tradeFieldHints("exitTime", "Exit time must not be before entry time", trade, ctx)).toEqual([
      "The entry time (19:30) is later than the current New York time (17:30). Times in this app are New York (exchange) time.",
      "Your computer is in UTC−3, 2 h ahead of New York. You may have typed your local time.",
      "Correct the entry time in 1. Basics.",
    ]);
  });

  it("explains it once in a banner that offers the entry shifted back 2 h", () => {
    expect(buildTimeZoneBanner(v.errors, trade, ctx)).toEqual({
      title: "Check the time zone",
      lines: [
        "The entry time (19:30) is later than the current New York time (17:30). Times in this app are New York (exchange) time.",
        "Your computer is in UTC−3, 2 h ahead of New York. You may have typed your local time.",
      ],
      shift: { entryTime: "2025-01-15T17:30", shiftMinutes: 120, label: "Use 17:30 (New York)" },
    });
  });

  it("keeps the banner without a shift when the browser is on New York time", () => {
    const banner = buildTimeZoneBanner(v.errors, trade, { now: WINTER, browserTimeZone: "America/New_York" });
    expect(banner?.lines).toHaveLength(1);
    expect(banner?.shift).toBeNull();
  });

  it("gives no time-zone hint or banner when the entry is in the past", () => {
    const past = makeTrade({ entryTime: "2025-01-15T09:30", exitTime: "2025-01-15T09:00", exits: [{ price: 5010, contracts: 1, time: "2025-01-15T09:00" }] });
    const errors = validateTrade(past).errors;
    const issues = buildTradeIssues(errors, past, ctx);
    expect(issues).toHaveLength(2);
    for (const i of issues) expect(i.hints).toEqual([]);
    expect(buildTimeZoneBanner(errors, past, ctx)).toBeNull();
  });

  it("gives no banner when no error is a time-order error", () => {
    const other = makeTrade({ entryTime: "2025-01-15T19:30", stopLoss: 5001 });
    expect(buildTimeZoneBanner(validateTrade(other).errors, other, ctx)).toBeNull();
  });
});

describe("buildTradeIssues", () => {
  it("humanizes messages and groups by section in form order", () => {
    const trade = makeTrade({ entryPrice: NaN, contracts: NaN, stopLoss: 5001, maePrice: 5003, exits: [{ price: 5010, contracts: 1 }] });
    const issues = buildTradeIssues(validateTrade(trade).errors, trade, ctx);
    const rows = issues.map((i) => `${i.sectionTitle} | ${i.label} | ${i.message}`);
    expect(rows).toContain("2. Entry & risk | Entry price | Enter a number");
    expect(rows).toContain("2. Entry & risk | Contracts | Enter a number");
    const sections = issues.map((i) => i.sectionTitle);
    expect(sections).toEqual([...sections].sort((a, b) => parseInt(a) - parseInt(b)));
  });

  it("explains a stop on the wrong side with the entry", () => {
    const trade = makeTrade({ direction: "long", entryPrice: 4140, stopLoss: 4145, instrumentSnapshot: { tickSize: 0.1, tickValue: 1 } });
    const issues = buildTradeIssues(validateTrade(trade).errors, trade, ctx);
    const stop = issues.find((i) => i.key === "stopLoss");
    expect(stop?.hints).toEqual(["For a long entered at 4140.0, the stop must be below 4140.0."]);
  });

  it("shows the exit contracts mismatch", () => {
    const trade = makeTrade({ contracts: 5, exits: [{ price: 5010, contracts: 3 }] });
    const issues = buildTradeIssues(validateTrade(trade).errors, trade, ctx);
    expect(issues.find((i) => i.key === "exits")?.hints).toEqual(["Exits add up to 3 of 5 contracts: add 2 more or mark the trade as Still open."]);
  });

  it("explains MAE and MFE with the actual numbers", () => {
    const trade = makeTrade({ direction: "long", entryPrice: 5000, stopLoss: 4995, exits: [{ price: 5010, contracts: 1 }], maePrice: 5003, mfePrice: 5004 });
    const issues = buildTradeIssues(validateTrade(trade).errors, trade, ctx);
    expect(issues.find((i) => i.key === "maePrice")?.hints[0]).toContain("must be at or below 5000.00. You entered 5003.00.");
    expect(issues.find((i) => i.key === "mfePrice")?.hints[0]).toContain("must be at or above 5010.00. You entered 5004.00.");
  });

  it("puts everything under Quick log in quick mode and uses the field-level fix text", () => {
    const trade = makeTrade({ entryTime: "2025-01-15T19:30", stopLoss: 5001 });
    const errors = validateTrade(trade).errors;
    const issues = buildTradeIssues(errors, trade, { ...ctx, quick: true, anchorsFor: (path) => [`q-${path}`] });
    expect(new Set(issues.map((i) => i.sectionTitle))).toEqual(new Set(["Quick log"]));
    expect(issues[0].anchors).toEqual([`q-${issues[0].key}`]);
  });

  it("labels a path the form does not know instead of failing", () => {
    const issues = buildTradeIssues({ "weird.0.field": "Invalid input" }, makeTrade(), ctx);
    expect(issues[0]).toMatchObject({ label: "Weird · item 1 · Field", message: "Pick a valid option", sectionTitle: "Other" });
  });
});

describe("tradeFieldHints", () => {
  it("adds nearest valid prices to an off-tick price error", () => {
    const trade = makeTrade({ entryPrice: 4130.33, instrumentSnapshot: { tickSize: 0.1, tickValue: 1 } });
    expect(tradeFieldHints("entryPrice", "anything", trade, ctx)).toEqual(["Use 4130.3 or 4130.4."]);
  });
  it("ignores unrelated errors", () => {
    expect(tradeFieldHints("setup", "Required", makeTrade(), ctx)).toEqual([]);
  });
});
