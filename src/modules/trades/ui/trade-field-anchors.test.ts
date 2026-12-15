import { describe, expect, it } from "vitest";
import { tradeAnchors } from "./trade-field-anchors";

describe("tradeAnchors", () => {
  it("points exit-leg paths at the leg inputs, with the section as the fallback", () => {
    expect(tradeAnchors("exits.1.time", "exits", false)).toEqual(["leg-time-1", "sec-exits"]);
    expect(tradeAnchors("exits.0.price", "exits", false)).toEqual(["leg-price-0", "sec-exits"]);
    expect(tradeAnchors("exits.2.contracts", "exits", false)).toEqual(["leg-qty-2", "sec-exits"]);
  });
  it("points plain fields at their input and falls back to the section", () => {
    expect(tradeAnchors("exitTime", "exits", false)).toEqual(["t-exit-time", "sec-exits"]);
    expect(tradeAnchors("entryTime", "basics", false)).toEqual(["t-entry-time", "sec-basics"]);
    expect(tradeAnchors("direction", "basics", false)).toEqual(["sec-basics"]);
    expect(tradeAnchors("exits", "exits", false)).toEqual(["t-add-leg", "sec-exits"]);
  });
  it("uses the quick-log ids in quick mode and nothing for fields it does not have", () => {
    expect(tradeAnchors("entryTime", "basics", true)).toEqual(["q-entry-time"]);
    expect(tradeAnchors("stopLoss", "entry", true)).toEqual(["q-stop"]);
    expect(tradeAnchors("instrumentSnapshot.tickSize", "entry", true)).toEqual([]);
  });
});
