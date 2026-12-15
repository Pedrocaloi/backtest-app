import { describe, expect, it } from "vitest";
import { makeTrade } from "@/test/fixtures";
import { planTradeSave } from "./save-plan";

describe("planTradeSave", () => {
  it("saves a new trade as new on the first attempt", () => {
    const draft = makeTrade({ tradeNumber: 0 });
    expect(planTradeSave(draft, { isEdit: false, saved: null })).toEqual({ trade: draft, isNew: true });
  });

  it("saves an edited trade as existing", () => {
    const draft = makeTrade({ tradeNumber: 7 });
    expect(planTradeSave(draft, { isEdit: true, saved: null })).toEqual({ trade: draft, isNew: false });
  });

  it("treats a trade stored by an earlier attempt as existing and keeps its number", () => {
    const saved = makeTrade({ id: "t9", tradeNumber: 12, createdAt: "2025-03-10T15:00:00.000Z" });
    const draft = makeTrade({ id: "t9", tradeNumber: 0, entryPrice: 5002, createdAt: "2025-03-10T15:00:05.000Z" });
    const plan = planTradeSave(draft, { isEdit: false, saved });
    expect(plan.isNew).toBe(false);
    expect(plan.trade).toMatchObject({ id: "t9", tradeNumber: 12, createdAt: "2025-03-10T15:00:00.000Z", entryPrice: 5002 });
  });

  it("keeps the stored \"unset\" exit reason of an open planned trade on a retry", () => {
    const saved = makeTrade({ id: "t9", tradeNumber: 12, exits: [], exitReason: "unset", plan: { loggedAt: "2025-03-10T15:00:00.000Z" } as never });
    const draft = makeTrade({ id: "t9", tradeNumber: 0, exits: [], exitReason: "manual" });
    expect(planTradeSave(draft, { isEdit: false, saved }).trade.exitReason).toBe("unset");
  });

  it("uses the draft exit reason when the stored trade has no plan", () => {
    const saved = makeTrade({ id: "t9", tradeNumber: 12, exits: [], exitReason: "unset" });
    const draft = makeTrade({ id: "t9", tradeNumber: 0, exits: [], exitReason: "manual" });
    expect(planTradeSave(draft, { isEdit: false, saved }).trade.exitReason).toBe("manual");
  });
});
