import { describe, expect, it } from "vitest";
import type { PropRules } from "@/modules/sessions/domain/types";
import { analyze } from "@/test/fixtures";
import { rTrade } from "@/test/r-trades";
import { simulatePropEvaluation, simulatePropMonteCarlo } from "./prop-sim";

/** Each inner array is one trading day of $ P&L (250 per R). */
function rowsFromDays(days: number[][]) {
  const trades = days.flatMap((pnls, d) =>
    pnls.map((pnl, i) => {
      const day = String(d + 1).padStart(2, "0");
      const time = `2025-04-${day}T${String(10 + i).padStart(2, "0")}:00`;
      return rTrade(`d${d}t${i}`, time, pnl / 250, { tradeNumber: d * 10 + i + 1 });
    }),
  );
  return analyze(trades);
}

const rules: PropRules = {
  accountSize: 50000,
  profitTarget: 3000,
  maxTrailingDrawdown: 2000,
  trailingMode: "end-of-day",
  lockAtStartingBalance: false,
};

describe("simulatePropEvaluation", () => {
  it("passes when the profit target is reached", () => {
    const r = simulatePropEvaluation(rowsFromDays([[1000], [1000], [1000]]), rules);
    expect(r.status).toBe("passed");
    expect(r.eventDay).toBe(3);
    expect(r.eventTradeIndex).toBe(3);
    expect(r.finalBalance).toBe(53000);
    expect(r.path.map((p) => p.balance)).toEqual([50000, 51000, 52000, 53000]);
  });

  it("stays in progress below the target", () => {
    const r = simulatePropEvaluation(rowsFromDays([[500], [-250]]), rules);
    expect(r.status).toBe("in-progress");
    expect(r.eventTradeIndex).toBe(0);
  });

  it("fails on a trailing drawdown breach (threshold trails the end-of-day high-water mark)", () => {
    // EOD: hwm 51000 -> threshold 49000; day 2 loses 2250 -> 48750
    const r = simulatePropEvaluation(rowsFromDays([[1000], [-2250]]), rules);
    expect(r.status).toBe("failed");
    expect(r.reason).toMatch(/Trailing/);
    expect(r.eventDay).toBe(2);
    expect(r.path[r.path.length - 1].threshold).toBe(49000);
  });

  it("end-of-day vs per-trade high-water mark", () => {
    const day = [[2000, -2000]];
    const eod = simulatePropEvaluation(rowsFromDays(day), { ...rules, profitTarget: 9000 });
    expect(eod.status).toBe("in-progress");
    const perTrade = simulatePropEvaluation(rowsFromDays(day), { ...rules, profitTarget: 9000, trailingMode: "per-trade" });
    // hwm 52000 after the first trade -> threshold 50000, balance back at 50000
    expect(perTrade.status).toBe("failed");
    expect(perTrade.eventTradeIndex).toBe(2);
  });

  it("fails when the daily loss limit is hit", () => {
    const r = simulatePropEvaluation(rowsFromDays([[-500, -500]]), { ...rules, dailyLossLimit: 1000 });
    expect(r.status).toBe("failed");
    expect(r.reason).toMatch(/Daily loss/);
    expect(r.eventTradeIndex).toBe(2);
    const ok = simulatePropEvaluation(rowsFromDays([[-500, -250]]), { ...rules, dailyLossLimit: 1000 });
    expect(ok.status).toBe("in-progress");
  });

  it("locks the threshold at the starting balance", () => {
    const days = [[5000], [-2750]]; // balance 55000 -> 52250
    const base = { ...rules, profitTarget: 10000 };
    const unlocked = simulatePropEvaluation(rowsFromDays(days), base);
    expect(unlocked.status).toBe("failed"); // threshold 55000 - 2000 = 53000
    const locked = simulatePropEvaluation(rowsFromDays(days), { ...base, lockAtStartingBalance: true });
    expect(locked.status).toBe("in-progress"); // threshold capped at 50000
    expect(locked.path[2].threshold).toBe(50000);
    expect(unlocked.path[2].threshold).toBe(53000);
  });

  it("requires consistency: best day must be <= X% of total profit", () => {
    const withRule = { ...rules, consistencyMaxDayPct: 50 };
    const notYet = simulatePropEvaluation(rowsFromDays([[2400], [600]]), withRule);
    expect(notYet.status).toBe("in-progress"); // 80% in one day
    const later = simulatePropEvaluation(rowsFromDays([[2400], [600], [2400]]), withRule);
    expect(later.status).toBe("passed");
    expect(later.eventDay).toBe(3);
  });

  it("requires the minimum number of trading days", () => {
    const r = simulatePropEvaluation(rowsFromDays([[3500], [100], [100]]), { ...rules, minTradingDays: 3 });
    expect(r.status).toBe("passed");
    expect(r.eventDay).toBe(3);
    expect(simulatePropEvaluation(rowsFromDays([[3500], [100]]), { ...rules, minTradingDays: 3 }).status).toBe("in-progress");
  });
});

describe("simulatePropMonteCarlo", () => {
  const rows = rowsFromDays([[500], [-250], [750], [-500], [1000], [250]]);

  it("returns null with no trades", () => {
    expect(simulatePropMonteCarlo([], rules, { seed: 1 })).toBeNull();
  });

  it("is deterministic and its outcome shares sum to 1", () => {
    const a = simulatePropMonteCarlo(rows, rules, { seed: 5, runs: 300, maxDays: 40 })!;
    const b = simulatePropMonteCarlo(rows, rules, { seed: 5, runs: 300, maxDays: 40 })!;
    expect(a).toEqual(b);
    expect(a.passPct + a.failPct + a.unresolvedPct).toBeCloseTo(1, 10);
    expect(a.passPct).toBeGreaterThan(0);
    if (a.medianDaysToPass !== null) expect(a.medianDaysToPass).toBeGreaterThanOrEqual(1);
  });

  it("an always-winning sample always passes", () => {
    const winners = rowsFromDays([[1000], [1000]]);
    const r = simulatePropMonteCarlo(winners, rules, { seed: 2, runs: 50, maxDays: 10 })!;
    expect(r.passPct).toBe(1);
    expect(r.medianDaysToPass).toBe(3);
  });
});
