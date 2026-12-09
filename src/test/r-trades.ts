import type { AnalyzedTrade } from "@/modules/analytics/domain/analyzed";
import type { Trade } from "@/modules/trades/domain/types";
import { analyze, closedTrade, makeSession } from "./fixtures";

/**
 * Long ES trade risking 5 points ($250). Exit is placed so the (cost-free) R multiple equals `r`.
 */
export function rTrade(id: string, entryTime: string, r: number, over: Partial<Trade> = {}): Trade {
  return closedTrade(id, entryTime, 5000 + r * 5, over);
}

/** Build analyzed trades from a list of R multiples, one per minute starting at `start`. */
export function fromRs(rs: number[], start = "2025-03-10T09:30", over: Partial<Trade> = {}): AnalyzedTrade[] {
  const [date, time] = start.split("T");
  const [h, m] = time.split(":").map(Number);
  const trades = rs.map((r, i) => {
    const minutes = h * 60 + m + i;
    const hh = String(Math.floor(minutes / 60) % 24).padStart(2, "0");
    const mm = String(minutes % 60).padStart(2, "0");
    return rTrade(`t${i + 1}`, `${date}T${hh}:${mm}`, r, { tradeNumber: i + 1, ...over });
  });
  return analyze(trades, makeSession());
}
