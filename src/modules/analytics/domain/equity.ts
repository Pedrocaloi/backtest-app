import { rOf, type AnalyzedTrade } from "./analyzed";

export interface EquityPoint {
  /** 0 = starting point, 1..n = after trade n. */
  index: number;
  tradingDate: string;
  entryTime: string;
  tradeNumber: number;
  netPnl: number;
  r: number;
  equity: number;
  cumPnl: number;
  cumR: number;
  /** Drawdown in $ (>= 0) from the running peak (peak includes the starting balance). */
  drawdown: number;
  drawdownPct: number;
  drawdownR: number;
}

export function equityCurve(rows: readonly AnalyzedTrade[], startingBalance: number): EquityPoint[] {
  const pts: EquityPoint[] = [
    {
      index: 0,
      tradingDate: "",
      entryTime: "",
      tradeNumber: 0,
      netPnl: 0,
      r: 0,
      equity: startingBalance,
      cumPnl: 0,
      cumR: 0,
      drawdown: 0,
      drawdownPct: 0,
      drawdownR: 0,
    },
  ];
  let equity = startingBalance;
  let peak = startingBalance;
  let cumR = 0;
  let peakR = 0;
  rows.forEach((row, i) => {
    const r = rOf(row);
    equity += row.m.netPnl;
    cumR += r;
    peak = Math.max(peak, equity);
    peakR = Math.max(peakR, cumR);
    pts.push({
      index: i + 1,
      tradingDate: row.m.tradingDate,
      entryTime: row.trade.entryTime,
      tradeNumber: row.trade.tradeNumber,
      netPnl: row.m.netPnl,
      r,
      equity,
      cumPnl: equity - startingBalance,
      cumR,
      drawdown: peak - equity,
      drawdownPct: peak > 0 ? (peak - equity) / peak : 0,
      drawdownR: peakR - cumR,
    });
  });
  return pts;
}

export interface DailyPoint {
  date: string;
  pnl: number;
  r: number;
  trades: number;
  wins: number;
  losses: number;
}

/** Daily series grouped by trading date, ascending. */
export function dailySeries(rows: readonly AnalyzedTrade[]): DailyPoint[] {
  const map = new Map<string, DailyPoint>();
  for (const row of rows) {
    const d = row.m.tradingDate;
    let p = map.get(d);
    if (!p) {
      p = { date: d, pnl: 0, r: 0, trades: 0, wins: 0, losses: 0 };
      map.set(d, p);
    }
    p.pnl += row.m.netPnl;
    p.r += rOf(row);
    p.trades += 1;
    if (row.m.outcome === "win") p.wins += 1;
    if (row.m.outcome === "loss") p.losses += 1;
  }
  return [...map.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Longest stretch (in trades) spent below a previous equity peak, including an unrecovered one. */
export function maxDrawdownDurationTrades(equity: readonly number[]): number {
  let peak = equity[0] ?? 0;
  let current = 0;
  let longest = 0;
  for (let i = 1; i < equity.length; i++) {
    if (equity[i] >= peak) {
      peak = equity[i];
      current = 0;
    } else {
      current += 1;
      if (current > longest) longest = current;
    }
  }
  return longest;
}

/** Rolling-window series over trades in order. */
export function rolling<T>(rows: readonly AnalyzedTrade[], window: number, fn: (win: AnalyzedTrade[]) => T): { index: number; value: T }[] {
  const out: { index: number; value: T }[] = [];
  for (let i = window - 1; i < rows.length; i++) {
    out.push({ index: i + 1, value: fn(rows.slice(i - window + 1, i + 1)) });
  }
  return out;
}
