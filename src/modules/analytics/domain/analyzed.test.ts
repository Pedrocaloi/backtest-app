import { describe, expect, it } from "vitest";
import { makeSession, makeTrade } from "@/test/fixtures";
import { analyzeTrades } from "./analyzed";
import { computeMetrics } from "./metrics";

const session = makeSession({ id: "s1", startingBalance: 10000, commissionPerContractRT: 0, slippageTicksPerSide: 0 });

const crossTrade = (id: string, entryTime: string, exitPrice: number, tradeNumber: number) =>
  makeTrade({
    id,
    tradeNumber,
    entryTime,
    symbol: "MES",
    instrumentSnapshot: { tickSize: 0.25, tickValue: 1.25 },
    chartSymbol: "ES",
    chartInstrumentSnapshot: { tickSize: 0.25, tickValue: 12.5, commissionRT: 0 },
    exits: [{ price: exitPrice, contracts: 1, time: entryTime.slice(0, 11) + "10:30" }],
  });

const plainTrade = (id: string, entryTime: string, exitPrice: number, tradeNumber: number) =>
  makeTrade({ id, tradeNumber, entryTime, exits: [{ price: exitPrice, contracts: 1, time: entryTime.slice(0, 11) + "10:30" }] });

describe("analyzeTrades P&L basis", () => {
  const trades = [crossTrade("c1", "2025-03-10T09:45", 5010, 1), plainTrade("p1", "2025-03-10T11:00", 5010, 2)];

  it("executed basis uses the executed contract", () => {
    const rows = analyzeTrades(trades, [session]);
    expect(rows.map((r) => r.m.netPnl)).toEqual([50, 500]); // MES: 10 pts x $5; ES: 10 pts x $50
  });

  it("analyzed basis changes cross-traded trades only", () => {
    const rows = analyzeTrades(trades, [session], { basis: "analyzed" });
    expect(rows.map((r) => r.m.netPnl)).toEqual([500, 500]);
    expect(rows[0].m.riskDollars).toBe(250);
    // R is basis-independent without costs
    expect(rows[0].m.rMultiple).toBe(2);
  });

  it("every metric follows the basis (single place of truth)", () => {
    const exec = computeMetrics(analyzeTrades(trades, [session]), { startingBalance: 10000 });
    const analyzed = computeMetrics(analyzeTrades(trades, [session], { basis: "analyzed" }), { startingBalance: 10000 });
    expect(exec.netPnl).toBe(550);
    expect(analyzed.netPnl).toBe(1000);
    expect(analyzed.expectancyR).toBe(exec.expectancyR);
    expect(analyzed.maxDrawdown).toBe(exec.maxDrawdown);
  });
});

describe("equityBefore, riskPct and profitPct", () => {
  it("accumulate per session in trade order", () => {
    const rows = analyzeTrades(
      [
        plainTrade("b", "2025-03-11T10:00", 4995, 2), // -$250
        plainTrade("a", "2025-03-10T10:00", 5010, 1), // +$500
        plainTrade("c", "2025-03-12T10:00", 5005, 3), // +$250
      ],
      [session],
    );
    expect(rows.map((r) => r.trade.id)).toEqual(["a", "b", "c"]);
    expect(rows.map((r) => r.equityBefore)).toEqual([10000, 10500, 10250]);
    expect(rows[0].riskPct).toBeCloseTo(250 / 10000, 12);
    expect(rows[1].riskPct).toBeCloseTo(250 / 10500, 12);
    expect(rows[0].profitPct).toBeCloseTo(0.05, 12);
    expect(rows[1].profitPct).toBeCloseTo(-250 / 10500, 12);
    expect(rows[2].profitPct).toBeCloseTo(250 / 10250, 12);
  });

  it("keeps separate equity per session", () => {
    const s2 = makeSession({ id: "s2", startingBalance: 5000, commissionPerContractRT: 0, slippageTicksPerSide: 0 });
    const rows = analyzeTrades(
      [plainTrade("a", "2025-03-10T10:00", 5010, 1), makeTrade({ id: "z", sessionId: "s2", tradeNumber: 1, entryTime: "2025-03-10T12:00", exits: [{ price: 5010, contracts: 1 }] })],
      [session, s2],
    );
    expect(rows.find((r) => r.trade.id === "z")!.equityBefore).toBe(5000);
  });

  it("follows the basis and feeds the KPIs", () => {
    const trades = [crossTrade("c1", "2025-03-10T09:45", 5010, 1), crossTrade("c2", "2025-03-10T11:00", 5010, 2)];
    const exec = analyzeTrades(trades, [session]);
    expect(exec[1].equityBefore).toBe(10050);
    const analyzed = analyzeTrades(trades, [session], { basis: "analyzed" });
    expect(analyzed[1].equityBefore).toBe(10500);
    expect(analyzed[0].riskPct).toBeCloseTo(0.025, 12);

    const m = computeMetrics(analyzed, { startingBalance: 10000 });
    expect(m.avgRiskPct).toBeCloseTo((250 / 10000 + 250 / 10500) / 2, 12);
    expect(m.maxRiskPct).toBeCloseTo(0.025, 12);
    expect(m.avgProfitPct).toBeCloseTo((500 / 10000 + 500 / 10500) / 2, 12);
  });

  it("returns null percentages when equity is not positive", () => {
    const broke = makeSession({ id: "s1", startingBalance: 100, commissionPerContractRT: 0, slippageTicksPerSide: 0 });
    const rows = analyzeTrades([plainTrade("a", "2025-03-10T10:00", 4995, 1), plainTrade("b", "2025-03-11T10:00", 5010, 2)], [broke]);
    expect(rows[1].equityBefore).toBe(-150);
    expect(rows[1].riskPct).toBeNull();
    expect(rows[1].profitPct).toBeNull();
  });
});
