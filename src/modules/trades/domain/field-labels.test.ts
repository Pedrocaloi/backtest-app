import { describe, expect, it } from "vitest";
import { sessionSchema } from "@/modules/sessions/domain/schema";
import { describeSessionPath } from "@/modules/sessions/domain/field-labels";
import { describeTradePath } from "./field-labels";
import { tradeBaseSchema } from "./validation";

describe("describeTradePath", () => {
  it("labels every top-level trade field without falling back to a guess", () => {
    for (const key of Object.keys(tradeBaseSchema.shape)) {
      const d = describeTradePath(key);
      expect(d.fallback, `trade field "${key}" has no label`).toBe(false);
      expect(d.label.length).toBeGreaterThan(0);
    }
  });

  it("puts fields in the section the form shows them in", () => {
    expect(describeTradePath("entryTime")).toMatchObject({ label: "Entry time", sectionTitle: "1. Basics" });
    expect(describeTradePath("stopLoss")).toMatchObject({ label: "Stop loss", sectionTitle: "2. Entry & risk" });
    expect(describeTradePath("exitTime")).toMatchObject({ label: "Overall exit time", sectionTitle: "3. Exits" });
    expect(describeTradePath("maePrice").sectionTitle).toBe("4. Excursion (MAE / MFE)");
    expect(describeTradePath("commission").sectionTitle).toBe("5. Costs");
    expect(describeTradePath("notes").sectionTitle).toBe("10. Review, psychology & screenshots");
  });

  it("labels exit legs with a 1-based number", () => {
    expect(describeTradePath("exits.0.time").label).toBe("Exit leg 1 · Time");
    expect(describeTradePath("exits.2.price").label).toBe("Exit leg 3 · Price");
    expect(describeTradePath("exits.1.contracts").label).toBe("Exit leg 2 · Contracts");
    expect(describeTradePath("exits.1.reason").label).toBe("Exit leg 2 · Reason");
    expect(describeTradePath("exits.0.time").sectionTitle).toBe("3. Exits");
    expect(describeTradePath("exits").label).toBe("Exit legs");
  });

  it("labels checklist items, nested snapshots and plan fields", () => {
    expect(describeTradePath("checklistMet.1").label).toBe("Checklist item 2");
    expect(describeTradePath("instrumentSnapshot.tickSize").label).toBe("Tick size");
    expect(describeTradePath("chartInstrumentSnapshot.tickValue").label).toBe("Analyzed contract · Tick value");
    expect(describeTradePath("plan.stopLoss").label).toBe("Frozen plan · Stop loss");
    expect(describeTradePath("planChanges.0.atMarket").label).toBe("Plan change 1 · Time (exchange time)");
  });

  it("derives a readable label for an unknown path", () => {
    const d = describeTradePath("somethingNew.3.deepField");
    expect(d).toMatchObject({ label: "Something new · item 4 · Deep field", sectionTitle: "Other", fallback: true });
  });

  it("orders fields by their position in the form", () => {
    expect(describeTradePath("entryTime").order).toBeLessThan(describeTradePath("stopLoss").order);
    expect(describeTradePath("exits.0.price").order).toBeLessThan(describeTradePath("exitTime").order);
  });
});

describe("describeSessionPath", () => {
  it("labels every top-level session field", () => {
    for (const key of Object.keys(sessionSchema.shape)) {
      const d = describeSessionPath(key);
      expect(d.fallback, `session field "${key}" has no label`).toBe(false);
    }
  });

  it("labels nested forward, cross-trading and prop fields", () => {
    expect(describeSessionPath("forward.endedOn")).toMatchObject({ label: "Ended on", sectionTitle: "Forward test account" });
    expect(describeSessionPath("crossTrading.executionSymbol")).toMatchObject({ label: "Executed contract", sectionTitle: "Cross-trading" });
    expect(describeSessionPath("propRules.maxTrailingDrawdown").label).toBe("Max trailing drawdown");
    expect(describeSessionPath("checklist.2").label).toBe("Checklist item 3");
    expect(describeSessionPath("name")).toMatchObject({ label: "Session name", sectionTitle: "General" });
    expect(describeSessionPath("startingBalance").sectionTitle).toBe("Risk & costs");
  });
});
