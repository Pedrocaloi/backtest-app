"use client";

import * as React from "react";
import { Badge } from "@/components/ui/controls";
import { StatTile, Signed } from "@/shared/ui/primitives";
import {
  formatCurrency,
  formatDuration,
  formatNumber,
  formatPercent,
  formatR,
  formatRatio,
} from "@/shared/lib/format";
import type { Metrics, RatioStat } from "../domain/metrics";

interface Kpi {
  label: string;
  hint: string;
  value: (m: Metrics) => React.ReactNode;
  note?: (m: Metrics) => React.ReactNode;
  tone?: (m: Metrics) => "pos" | "neg" | undefined;
}

const cur = (v: number | null | undefined) => <Signed value={v} format={(x) => formatCurrency(x)} />;
const curPlain = (v: number | null | undefined) => formatCurrency(v, { sign: false });
const rr = (v: number | null | undefined) => <Signed value={v} format={(x) => formatR(x)} />;

const share = (s: RatioStat) => formatPercent(s.pct);
const shareNote = (s: RatioStat) => (s.of > 0 ? `${s.hit} of ${s.of} trades` : "No data yet");

const PERFORMANCE: Kpi[] = [
  { label: "Closed trades", hint: "Number of closed trades in the current filter. Open trades are excluded.", value: (m) => formatNumber(m.n, 0) },
  { label: "Net P&L", hint: "Sum of gross P&L minus commissions and slippage.", value: (m) => cur(m.netPnl), note: (m) => `Return ${formatPercent(m.returnPct, 1, true)}` },
  { label: "Win rate", hint: "wins / (wins + losses). Breakevens (|R| below the session threshold) are excluded.", value: (m) => formatPercent(m.winRate), note: (m) => `${m.wins}W / ${m.losses}L / ${m.breakevens}BE` },
  { label: "Profit factor", hint: "Gross profit / |gross loss|. Infinity when there are profits and no losses.", value: (m) => formatRatio(m.profitFactor) },
  { label: "Expectancy", hint: "Net P&L / number of trades: the average dollars per trade.", value: (m) => cur(m.expectancy) },
  { label: "Expectancy R", hint: "Mean R multiple per trade. R includes costs: net P&L / initial risk in dollars.", value: (m) => rr(m.expectancyR) },
  { label: "Total R", hint: "Sum of all R multiples.", value: (m) => rr(m.totalR) },
  { label: "Average win", hint: "Mean net P&L of winning trades.", value: (m) => cur(m.avgWin), note: (m) => `Avg ${formatR(m.avgWinR)}` },
  { label: "Average loss", hint: "Mean net P&L of losing trades.", value: (m) => cur(m.avgLoss), note: (m) => `Avg ${formatR(m.avgLossR)}` },
  { label: "Payoff ratio", hint: "Average win / |average loss|.", value: (m) => formatRatio(m.payoffRatio) },
  { label: "Largest win", hint: "Best single trade by net P&L.", value: (m) => cur(m.largestWin) },
  { label: "Largest loss", hint: "Worst single trade by net P&L.", value: (m) => cur(m.largestLoss) },
  { label: "Gross profit", hint: "Sum of all positive net trade results.", value: (m) => curPlain(m.grossProfit) },
  { label: "Gross loss", hint: "Sum of all negative net trade results.", value: (m) => cur(m.grossLoss) },
];

const RISK: Kpi[] = [
  { label: "Max drawdown", hint: "Largest peak-to-trough fall of the equity curve in dollars. The peak includes the starting balance.", value: (m) => curPlain(m.maxDrawdown), note: (m) => formatPercent(m.maxDrawdownPct) + " of peak" },
  { label: "Max drawdown (R)", hint: "Largest peak-to-trough fall of the cumulative R curve (starting from 0).", value: (m) => formatR(m.maxDrawdownR, { sign: false }) },
  { label: "Longest drawdown", hint: "Most consecutive trades spent below a previous equity peak.", value: (m) => `${m.maxDrawdownDurationTrades} trades` },
  { label: "Current drawdown", hint: "How far equity is below its all-time peak right now.", value: (m) => curPlain(m.currentDrawdown) },
  { label: "Recovery factor", hint: "Net P&L / max drawdown ($).", value: (m) => formatRatio(m.recoveryFactor) },
  { label: "Stop violations", hint: "Share of trades that lost more than 1.1R (stop moved, slipped or ignored).", value: (m) => formatPercent(m.stopViolationPct) },
  { label: "Avg risk per trade", hint: "Initial risk in dollars / equity right before the trade (session starting balance + earlier closed trades), averaged. Follows the P&L basis.", value: (m) => formatPercent(m.avgRiskPct, 2) },
  { label: "Max risk per trade", hint: "Largest initial risk as a share of the equity right before that trade.", value: (m) => formatPercent(m.maxRiskPct, 2) },
  { label: "Avg P&L per trade (%)", hint: "Net P&L / equity right before the trade, averaged over trades.", value: (m) => <Signed value={m.avgProfitPct} format={(x) => formatPercent(x, 2, true)} /> },
  { label: "Kelly", hint: "Informational: W - (1 - W) / payoff ratio. A theoretical risk fraction, not advice.", value: (m) => formatPercent(m.kellyPct), note: (m) => `Half-Kelly ${formatPercent(m.halfKellyPct)}` },
];

const CONSISTENCY: Kpi[] = [
  {
    label: "SQN",
    hint: "System Quality Number = sqrt(min(n, 100)) x mean R / std R (needs 2+ trades). Bands: <1.6 poor, 1.6-2 below average, 2-2.5 average, 2.5-3 good, 3-5 excellent, 5-7 superb, >7 holy grail (check for errors).",
    value: (m) => formatNumber(m.sqn, 2),
    note: (m) =>
      m.sqnBand ? (
        <span className="inline-flex items-center gap-1">
          <Badge tone={m.sqn !== null && m.sqn >= 2.5 ? "pos" : m.sqn !== null && m.sqn < 1.6 ? "neg" : "neutral"}>{m.sqnBand.label}</Badge>
          {m.sqnBand.note}
        </span>
      ) : (
        "Needs 2+ trades"
      ),
  },
  { label: "Std dev of R", hint: "Sample standard deviation of the R multiples.", value: (m) => formatNumber(m.stdR, 2) },
  { label: "Sharpe (per trade)", hint: "Mean net P&L / std of net P&L, per trade (not annualized).", value: (m) => formatNumber(m.sharpePerTrade, 2) },
  { label: "Sortino (per trade)", hint: "Mean net P&L / downside deviation, where downside deviation = sqrt(sum(min(0, x)^2) / n).", value: (m) => formatNumber(m.sortinoPerTrade, 2) },
  { label: "Trading days", hint: "Distinct trading dates (the futures day starts at 18:00 ET).", value: (m) => formatNumber(m.tradingDays, 0) },
  { label: "Green days", hint: "Share of trading days with positive net P&L.", value: (m) => formatPercent(m.greenDaysPct) },
  { label: "Avg daily P&L", hint: "Mean net P&L per trading day.", value: (m) => cur(m.avgDailyPnl) },
  { label: "Best day", hint: "Highest daily net P&L.", value: (m) => cur(m.bestDay) },
  { label: "Worst day", hint: "Lowest daily net P&L.", value: (m) => cur(m.worstDay) },
  { label: "Daily Sharpe (ann.)", hint: "Mean daily P&L / std daily P&L x sqrt(252).", value: (m) => formatNumber(m.dailySharpeAnnualized, 2) },
  { label: "Max win streak", hint: "Longest run of consecutive wins. A breakeven breaks the streak.", value: (m) => formatNumber(m.maxConsecWins, 0) },
  { label: "Max loss streak", hint: "Longest run of consecutive losses. A breakeven breaks the streak.", value: (m) => formatNumber(m.maxConsecLosses, 0) },
  {
    label: "Current streak",
    hint: "Positive: consecutive wins ending at the latest trade. Negative: consecutive losses.",
    value: (m) => (m.currentStreak === 0 ? "None" : m.currentStreak > 0 ? `${m.currentStreak} wins` : `${-m.currentStreak} losses`),
  },
];

const EXECUTION: Kpi[] = [
  { label: "Rules followed (self-assessed)", hint: "Share of trades where you ticked \"I followed my rules\" in the Review.", value: (m) => formatPercent(m.planAdherencePct) },
  { label: "Expectancy R, rules followed", hint: "Mean R of trades where you ticked \"I followed my rules\" (self-assessed).", value: (m) => rr(m.followedPlan.expectancyR), note: (m) => `${m.followedPlan.n} trades · ${formatCurrency(m.followedPlan.netPnl)}` },
  { label: "Expectancy R, broke plan", hint: "Mean R of trades where the plan was broken.", value: (m) => rr(m.brokePlan.expectancyR), note: (m) => `${m.brokePlan.n} trades · ${formatCurrency(m.brokePlan.netPnl)}` },
  { label: "Exit efficiency", hint: "Average of (points captured / MFE points) over winning trades with MFE. 100% means every winner exited at its best price.", value: (m) => formatPercent(m.avgExitEfficiency, 0) },
  { label: "Heat taken by winners", hint: "Average MAE in R of winning trades: how far winners went against you first.", value: (m) => formatR(m.avgMaeRWinners, { sign: false }) },
  { label: "Favorable move of losers", hint: "Average MFE in R of losing trades: how far losers went in your favor before failing.", value: (m) => formatR(m.avgMfeRLosers, { sign: false }) },
  {
    label: "Stopped, then target hit",
    hint: "Losses where price afterwards reached the original target / losses where you recorded what price did after the exit (answers of did-not-check are excluded). Needs the post-exit field.",
    value: (m) => share(m.stoppedThenTarget),
    note: (m) => shareNote(m.stoppedThenTarget),
  },
  {
    label: "Early exits that hit target",
    hint: "Wins that exited short of their take-profit and where price then reached it / such wins with a recorded post-exit answer. Needs the post-exit field.",
    value: (m) => share(m.earlyExitThenTarget),
    note: (m) => shareNote(m.earlyExitThenTarget),
  },
  {
    label: "Losers that were +1R first",
    hint: "Losses whose MFE reached at least +1R / losses with an MFE recorded. Computed from MAE/MFE, no extra input.",
    value: (m) => share(m.losersPlusOneR),
    note: (m) => shareNote(m.losersPlusOneR),
  },
  { label: "Target hit rate", hint: "Trades whose MFE reached the take-profit / trades with a take-profit.", value: (m) => formatPercent(m.targetHitRate) },
  { label: "Avg planned R:R", hint: "Mean of |target - entry| / |entry - stop| over trades with a target.", value: (m) => formatNumber(m.avgPlannedRR, 2) },
  { label: "Avg duration (wins)", hint: "Mean minutes from entry to exit for winners.", value: (m) => formatDuration(m.avgDurationWin) },
  { label: "Avg duration (losses)", hint: "Mean minutes from entry to exit for losers.", value: (m) => formatDuration(m.avgDurationLoss) },
  { label: "Commissions", hint: "Total commissions paid.", value: (m) => curPlain(m.totalCommissions) },
  { label: "Slippage", hint: "Total modeled slippage cost.", value: (m) => curPlain(m.totalSlippage) },
  { label: "Cost per trade", hint: "(Commissions + slippage) / trades.", value: (m) => curPlain(m.costPerTrade) },
  { label: "Costs / gross profit", hint: "Total costs as a share of the profit from winning trades before costs.", value: (m) => formatPercent(m.costsToGrossProfitPct) },
  { label: "Checklist score", hint: "Average of checklist items met / items in the session checklist.", value: (m) => formatPercent(m.avgChecklistScore, 0) },
];

const GROUPS: { title: string; kpis: Kpi[] }[] = [
  { title: "Performance", kpis: PERFORMANCE },
  { title: "Risk", kpis: RISK },
  { title: "Consistency", kpis: CONSISTENCY },
  { title: "Execution", kpis: EXECUTION },
];

export function KpiGrid({ metrics }: { metrics: Metrics }) {
  return (
    <div className="flex flex-col gap-5">
      {GROUPS.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h3 className="mb-2 text-sm font-semibold text-muted-foreground">{g.title}</h3>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5 2xl:grid-cols-6">
            {g.kpis.map((k) => (
              <StatTile key={k.label} label={k.label} hint={k.hint} value={k.value(metrics)} note={k.note?.(metrics)} tone={k.tone?.(metrics)} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
