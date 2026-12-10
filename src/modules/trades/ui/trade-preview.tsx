"use client";

import * as React from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/controls";
import { OutcomeBadge, Signed } from "@/shared/ui/primitives";
import { formatCurrency, formatDuration, formatNumber, formatPercent, formatR, formatTicks } from "@/shared/lib/format";
import type { BacktestSession } from "@/modules/sessions/domain/types";
import { measureSlippage } from "../domain/slippage";
import { computeTradeMetrics, isCrossTraded, type TradeMetrics } from "../domain/trade-math";
import type { Trade } from "../domain/types";
import { TradeLadder } from "./trade-ladder";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2 py-0.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular text-right">{children}</dd>
    </div>
  );
}

/** Live numbers while the trade form is being filled in. Computes only when the minimum inputs are valid. */
export function TradePreview({
  draft,
  session,
  equity,
  onUseSize,
  warnings,
}: {
  draft: Trade;
  session: BacktestSession;
  equity: number;
  onUseSize: (n: number) => void;
  warnings: string[];
}) {
  const ready = Number.isFinite(draft.entryPrice) && Number.isFinite(draft.stopLoss) && draft.entryPrice !== draft.stopLoss;
  const { m, onChart } = React.useMemo<{ m: TradeMetrics | null; onChart: TradeMetrics | null }>(() => {
    if (!ready) return { m: null, onChart: null };
    const exits = draft.exits.filter((e) => Number.isFinite(e.price) && Number.isFinite(e.contracts));
    const contracts = Number.isFinite(draft.contracts) && draft.contracts > 0 ? draft.contracts : 0;
    const input = { ...draft, contracts, exits };
    try {
      return {
        m: computeTradeMetrics(input, session, { equity }),
        // Same trade priced on the analyzed contract (same quantity).
        onChart: isCrossTraded(draft) && draft.chartInstrumentSnapshot ? computeTradeMetrics(input, session, { basis: "analyzed" }) : null,
      };
    } catch {
      return { m: null, onChart: null };
    }
  }, [draft, session, equity, ready]);
  const sessionEquity = equity > 0 ? equity : null;
  const entrySlippage = ready && draft.plannedEntryPrice !== undefined && Number.isFinite(draft.plannedEntryPrice) ? measureSlippage({ ...draft, exits: [] }).entry : null;

  return (
    <Card className="p-4">
      <h2 className="mb-2 text-sm font-semibold">Live preview</h2>
      {!m ? (
        <p className="text-sm text-muted-foreground">Enter an entry price and a stop to see risk, R:R and the ladder.</p>
      ) : (
        <>
          <dl>
            <Row label="Risk">
              {formatNumber(m.riskTicks, 1)} ticks · {formatNumber(m.riskPoints, 2)} pts
            </Row>
            <Row label="Risk in dollars">{Number.isFinite(draft.contracts) ? formatCurrency(m.riskDollars, { sign: false }) : "Set contracts"}</Row>
            {Number.isFinite(draft.contracts) && sessionEquity !== null && <Row label="Risk % of equity">{formatPercent(m.riskDollars / sessionEquity, 2)}</Row>}
            {entrySlippage !== null && <Row label="Entry slippage">{formatTicks(entrySlippage, { sign: true })}</Row>}
            <Row label="Planned R:R">{m.plannedRR === null ? "No target" : `${formatNumber(m.plannedRR, 2)} : 1`}</Row>
            <Row label="Suggested size">
              {m.positionSizeSuggestion === null ? (
                "n/a"
              ) : (
                <span className="inline-flex items-center gap-1">
                  {m.positionSizeSuggestion} contracts
                  <Button type="button" variant="outline" size="xs" onClick={() => onUseSize(Math.max(1, m.positionSizeSuggestion ?? 1))} disabled={!m.positionSizeSuggestion}>
                    Use
                  </Button>
                </span>
              )}
            </Row>
            {m.hasExits && (
              <>
                <hr className="my-1.5 border-border" />
                <Row label="Gross P&L">
                  <Signed value={m.grossPnl} format={(v) => formatCurrency(v)} />
                </Row>
                <Row label="Costs">{formatCurrency(-(m.commission + m.slippageCost), { sign: false })}</Row>
                <Row label="Net P&L">
                  <Signed value={m.netPnl} format={(v) => formatCurrency(v)} />
                </Row>
                {sessionEquity !== null && m.isClosed && (
                  <Row label="P&L % of equity">
                    <Signed value={m.netPnl / sessionEquity} format={(v) => formatPercent(v, 2, true)} />
                  </Row>
                )}
                {/* R is basis-independent, so cross-traded trades show it once, on the Executed line below. */}
                {!onChart && (
                  <Row label="R multiple">
                    <Signed value={m.rMultiple} format={(v) => formatR(v)} />
                  </Row>
                )}
                {onChart && draft.chartSymbol && (
                  <>
                    <Row label={"Executed · " + draft.contracts + " " + draft.symbol}>
                      <Signed value={m.netPnl} format={(v) => formatCurrency(v)} /> · <Signed value={m.rMultiple} format={(v) => formatR(v)} />
                    </Row>
                    <Row label={"On " + draft.chartSymbol + " (same qty)"}>
                      <Signed value={onChart.netPnl} format={(v) => formatCurrency(v)} />
                    </Row>
                  </>
                )}
                <Row label="Outcome">{m.isClosed ? <OutcomeBadge outcome={m.outcome} /> : "Exits do not add up yet"}</Row>
                <Row label="Duration">{formatDuration(m.durationMinutes)}</Row>
              </>
            )}
            {(m.maeR !== null || m.mfeR !== null) && (
              <>
                <hr className="my-1.5 border-border" />
                <Row label="MAE / MFE">
                  {m.maeR === null ? "n/a" : formatR(m.maeR, { sign: false })} / {m.mfeR === null ? "n/a" : formatR(m.mfeR, { sign: false })}
                </Row>
                {m.exitEfficiency !== null && <Row label="Exit efficiency">{formatPercent(m.exitEfficiency, 0)}</Row>}
              </>
            )}
            {m.checklistScore !== null && <Row label="Checklist">{formatPercent(m.checklistScore, 0)}</Row>}
          </dl>
        </>
      )}
      {warnings.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 text-xs text-warn" aria-label="Warnings">
          {warnings.map((w) => (
            <li key={w} className="flex items-start gap-1">
              <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
              {w}
            </li>
          ))}
        </ul>
      )}
      <div className={m ? "mt-3" : "hidden"}>
        <TradeLadder
          compact
          height={260}
          input={{
            direction: draft.direction,
            entryPrice: draft.entryPrice,
            stopLoss: draft.stopLoss,
            takeProfit: draft.takeProfit,
            maePrice: draft.maePrice,
            mfePrice: draft.mfePrice,
            exits: draft.exits.filter((e) => Number.isFinite(e.price)),
            tickSize: draft.instrumentSnapshot.tickSize,
          }}
        />
      </div>
    </Card>
  );
}
