"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Copy, Pencil, Trash2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { LinkButton } from "@/shared/ui/link-button";
import { useFailure } from "@/shared/ui/failure-dialog";
import { ConfirmDialog, DirectionLabel, NotFound, OutcomeBadge, PageHeader, PageSkeleton, Signed, StatTile } from "@/shared/ui/primitives";
import { formatCurrency, formatDuration, formatNumber, formatPercent, formatPrice, formatR, formatTicks } from "@/shared/lib/format";
import { analyzeTrades } from "@/modules/analytics/domain/analyzed";
import { useSession } from "@/modules/sessions/infrastructure/sessions.repo";
import { optionLabel } from "../domain/constants";
import { computeTradeMetrics, isCrossTraded, pointValueOf, type TradeMetrics } from "../domain/trade-math";
import { measuredSlippageTicks } from "../domain/slippage";
import { sessionKind } from "@/modules/sessions/domain/types";
import { PLAN_R_MIN_DIFFERENCE, describeLogTiming, describePlanChange, isLiveLogged, planFlags, planR } from "../domain/plan";
import { groupScreenshots, stageChoiceOf } from "../domain/screenshots";
import type { Attachment, Trade } from "../domain/types";
import { deleteTrades, duplicateTrade, useAttachments, useTrade, useTrades } from "../infrastructure/trades.repo";
import { useBlobUrl, Thumb } from "./trade-form-parts";
import { TradeLadder } from "./trade-ladder";

export function formatMarketTimeDisplay(t: string | undefined): string {
  return t ? t.replace("T", " ") : "—";
}

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === undefined || value === null || value === "" || value === false) return null;
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 py-1 text-sm last:border-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}

function Chips({ items, group }: { items: string[]; group?: string }) {
  if (items.length === 0) return null;
  return (
    <span className="flex flex-wrap justify-end gap-1">
      {items.map((i) => (
        <Badge key={i}>{group ? optionLabel(group, i) : i}</Badge>
      ))}
    </span>
  );
}

export function TradeDetail({ tradeId }: { tradeId: string }) {
  const router = useRouter();
  const failure = useFailure();
  const trade = useTrade(tradeId);
  const session = useSession(trade?.sessionId);
  const siblings = useTrades({ sessionId: trade?.sessionId });
  const attachments = useAttachments(trade?.id);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [lightbox, setLightbox] = React.useState<number | null>(null);

  const ordered = React.useMemo(() => [...(siblings ?? [])].sort((a, b) => a.tradeNumber - b.tradeNumber), [siblings]);
  const idx = trade ? ordered.findIndex((t) => t.id === trade.id) : -1;
  const prev = idx > 0 ? ordered[idx - 1] : undefined;
  const next = idx >= 0 && idx < ordered.length - 1 ? ordered[idx + 1] : undefined;

  // Equity right before this trade (session starting balance + earlier closed trades) for the risk % / P&L % tiles.
  const pct = React.useMemo(() => {
    if (!trade || !session || !siblings) return undefined;
    return analyzeTrades(siblings, [session]).find((r) => r.trade.id === trade.id);
  }, [trade, session, siblings]);

  if (trade === null) return <NotFound what="Trade" backHref="/sessions" backLabel="Back to sessions" />;
  if (!trade || !session || !siblings) return <PageSkeleton rows={3} />;
  const m = computeTradeMetrics(trade, session);
  const cross = isCrossTraded(trade);
  // Fills are only real in a forward test; backtest exits sit on the plan, so there is nothing to measure.
  const measuredSlip = sessionKind(session) === "forward" ? measuredSlippageTicks(trade) : null;
  const tick = trade.instrumentSnapshot.tickSize;

  return (
    <div>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            Trade #{trade.tradeNumber} · {trade.symbol} <DirectionLabel direction={trade.direction} className="text-base font-medium" /> <OutcomeBadge outcome={m.outcome} />
          </span>
        }
        description={
          <>
            <Link href={`/sessions/${session.id}`} className="hover:underline">
              {session.name}
            </Link>{" "}
            · entered {formatMarketTimeDisplay(trade.entryTime)} (trading date {m.tradingDate})
            {cross && (
              <>
                {" "}
                · Analyzed on {trade.chartSymbol} · Executed on {trade.symbol}
              </>
            )}
          </>
        }
        actions={
          <>
            <LinkButton href={prev ? `/trades/${prev.id}` : "#"} variant="outline" size="sm" aria-disabled={!prev} tabIndex={prev ? 0 : -1} className={prev ? "" : "pointer-events-none opacity-50"}>
              <ChevronLeft data-icon="inline-start" />
              Previous
            </LinkButton>
            <LinkButton href={next ? `/trades/${next.id}` : "#"} variant="outline" size="sm" aria-disabled={!next} tabIndex={next ? 0 : -1} className={next ? "" : "pointer-events-none opacity-50"}>
              Next
              <ChevronRight data-icon="inline-end" />
            </LinkButton>
            {!m.hasExits && (
              <LinkButton href={`/trades/${trade.id}/edit?close=1`} size="sm">
                <XCircle data-icon="inline-start" />
                Close trade
              </LinkButton>
            )}
            <LinkButton href={`/trades/${trade.id}/edit`} variant="outline" size="sm">
              <Pencil data-icon="inline-start" />
              Edit
            </LinkButton>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                const r = await failure.guard("duplicating the trade", () => duplicateTrade(trade.id));
                if (r.ok) router.push(`/trades/${r.value}/edit`);
              }}
            >
              <Copy data-icon="inline-start" />
              Duplicate
            </Button>
            <Button variant="outline" size="sm" onClick={() => setConfirmDelete(true)}>
              <Trash2 data-icon="inline-start" />
              Delete
            </Button>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <StatTile
          label="Net P&L"
          size="lg"
          value={m.hasExits ? <Signed value={m.netPnl} format={(v) => formatCurrency(v)} /> : "Open"}
          note={pct?.profitPct != null ? formatPercent(pct.profitPct, 2, true) + " of equity" : undefined}
        />
        <StatTile label="R multiple" size="lg" value={m.rMultiple !== null && m.hasExits ? <Signed value={m.rMultiple} format={(v) => formatR(v)} /> : "—"} hint="Net P&L / initial risk in dollars. Costs are included." />
        <StatTile label="Gross P&L" value={m.hasExits ? <Signed value={m.grossPnl} format={(v) => formatCurrency(v)} /> : "—"} note={m.hasExits ? formatTicks(m.ticksPnl) : undefined} />
        <StatTile label="Costs" value={formatCurrency(-(m.commission + m.slippageCost), { sign: false })} note={`Commission ${formatCurrency(m.commission, { sign: false })}`} />
        <StatTile label="Risk" value={formatCurrency(m.riskDollars, { sign: false })} note={formatNumber(m.riskTicks, 1) + " ticks" + (pct?.riskPct != null ? " · " + formatPercent(pct.riskPct, 2) + " of equity" : "")} />
        <StatTile label="Planned R:R" value={m.plannedRR === null ? "—" : `${formatNumber(m.plannedRR, 2)} : 1`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">Price ladder</h2>
          <TradeLadder
            height={380}
            input={{
              direction: trade.direction,
              entryPrice: trade.entryPrice,
              stopLoss: trade.stopLoss,
              takeProfit: trade.takeProfit,
              maePrice: trade.maePrice,
              mfePrice: trade.mfePrice,
              exits: trade.exits,
              tickSize: tick,
            }}
          />
        </Card>

        <div className="grid gap-4 md:grid-cols-2">
          <PlanCard trade={trade} tick={tick} m={m} />

          <Card className="p-4">
            <h2 className="mb-1 text-sm font-semibold">Execution</h2>
            <dl>
              <Item label="Entry" value={`${formatPrice(trade.entryPrice, tick)} (${optionLabel("entryType", trade.entryType)})`} />
              <Item label="Planned entry" value={trade.plannedEntryPrice !== undefined ? formatPrice(trade.plannedEntryPrice, tick) : undefined} />
              <Item label="Measured slippage" value={measuredSlip !== null ? `${formatTicks(measuredSlip, { sign: true })} per side` : undefined} />
              <Item label="Stop" value={formatPrice(trade.stopLoss, tick)} />
              <Item label="Target" value={trade.takeProfit !== undefined ? formatPrice(trade.takeProfit, tick) : undefined} />
              <Item label="Contract" value={cross ? trade.chartSymbol + " → " + trade.symbol : trade.symbol} />
              <Item label="Contracts" value={trade.contracts} />
              <Item
                label="Exits"
                value={
                  trade.exits.length === 0
                    ? "Open"
                    : trade.exits.map((e, i) => (
                        <div key={i} className="tabular">
                          {e.contracts} @ {formatPrice(e.price, tick)}
                          {e.reason ? ` · ${optionLabel("exitReason", e.reason)}` : ""}
                          {e.time ? ` · ${formatMarketTimeDisplay(e.time)}` : ""}
                        </div>
                      ))
                }
              />
              <Item label="Average exit" value={m.avgExitPrice !== null ? formatPrice(m.avgExitPrice, tick) : undefined} />
              <Item label="Duration" value={m.durationMinutes !== null ? formatDuration(m.durationMinutes) : undefined} />
              <Item label="Main exit reason" value={optionLabel("exitReason", trade.exitReason)} />
              <Item label="Timeframe" value={trade.timeframe} />
            </dl>
          </Card>

          <Card className="p-4">
            <h2 className="mb-1 text-sm font-semibold">Excursion & efficiency</h2>
            <dl>
              <Item label="MAE" value={m.maePoints !== null ? `${formatNumber(m.maePoints, 2)} pts · ${formatNumber(m.maeTicks, 1)} ticks · ${formatR(m.maeR, { sign: false })}` : undefined} />
              <Item label="MFE" value={m.mfePoints !== null ? `${formatNumber(m.mfePoints, 2)} pts · ${formatNumber(m.mfeTicks, 1)} ticks · ${formatR(m.mfeR, { sign: false })}` : undefined} />
              <Item label="Exit efficiency" value={m.exitEfficiency !== null ? formatPercent(m.exitEfficiency, 0) : undefined} />
              <Item label="Target reached" value={m.targetReached === null ? undefined : m.targetReached ? "Yes (price touched the target)" : "No"} />
              <Item label="Checklist" value={m.checklistScore !== null ? `${trade.checklistMet.length}/${session.checklist.length} (${formatPercent(m.checklistScore, 0)})` : undefined} />
            </dl>
            {m.maePoints === null && m.mfePoints === null && <p className="text-sm text-muted-foreground">No MAE / MFE recorded for this trade.</p>}
          </Card>

          <Card className="p-4">
            <h2 className="mb-1 text-sm font-semibold">Setup & context</h2>
            <dl>
              <Item label="Setup" value={trade.setup ? `${trade.setup} (${trade.setupGrade})` : `Grade ${trade.setupGrade}`} />
              <Item label="Entry trigger" value={trade.entryTrigger} />
              <Item label="Market session" value={optionLabel("marketSession", trade.marketSession)} />
              <Item label="Condition" value={optionLabel("marketCondition", trade.marketCondition)} />
              <Item label="Day type" value={trade.dayType ? optionLabel("dayType", trade.dayType) : undefined} />
              <Item label="Open type" value={trade.openType ? optionLabel("openType", trade.openType) : undefined} />
              <Item label="HTF bias" value={`${optionLabel("htfBias", trade.htfBias)} (${m.htfAlignment === "neutral" ? "neutral" : m.htfAlignment + " the trade"})`} />
              <Item label="vs value area" value={trade.locationVsValue ? optionLabel("locationVsValue", trade.locationVsValue) : undefined} />
              <Item label="vs VWAP" value={trade.locationVsVwap ? optionLabel("locationVsVwap", trade.locationVsVwap) : undefined} />
              <Item label="ATR" value={trade.atrPoints !== undefined ? `${trade.atrPoints} pts` : undefined} />
              <Item label="News" value={trade.newsEvent === "none" ? undefined : `${optionLabel("newsEvent", trade.newsEvent)}${trade.newsName ? `: ${trade.newsName}` : ""}`} />
              <Item label="News type" value={trade.newsType ? optionLabel("newsType", trade.newsType) : undefined} />
              <Item label="Key levels" value={<Chips items={trade.keyLevels} />} />
              <Item label="Order flow" value={<Chips items={trade.orderFlowSignals} />} />
            </dl>
          </Card>

          <Card className="p-4">
            <h2 className="mb-1 text-sm font-semibold">Review</h2>
            <dl>
              <Item label="Followed my rules (self-assessed)" value={trade.followedPlan ? "Yes" : <Badge tone="warn">No</Badge>} />
              <Item label="Mistakes" value={<Chips items={trade.mistakes} group="mistakes" />} />
              <Item label="Confidence" value={`${trade.confidence} / 5`} />
              <Item label="Emotional state" value={trade.emotionalState ? optionLabel("emotionalState", trade.emotionalState) : undefined} />
              <Item label="After I exited, price" value={trade.postExit ? optionLabel("postExit", trade.postExit) : undefined} />
              <Item label="Tags" value={<Chips items={trade.tags} />} />
            </dl>
            {trade.notes && <p className="mt-2 whitespace-pre-wrap text-sm">{trade.notes}</p>}
          </Card>
        </div>
      </div>

      <Card className="mt-4 p-4">
        <h2 className="mb-2 text-sm font-semibold">Screenshots</h2>
        {!attachments || attachments.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No screenshots yet. Open{" "}
            <Link className="underline" href={`/trades/${trade.id}/edit`}>
              Edit
            </Link>{" "}
            and paste or drop images.
          </p>
        ) : (
          <Screenshots attachments={attachments} onOpen={setLightbox} />
        )}
      </Card>

      <Lightbox items={attachments ?? []} index={lightbox} onClose={() => setLightbox(null)} onIndex={setLightbox} />
      <ConfirmDialog
        open={confirmDelete}
        title={`Delete trade #${trade.tradeNumber}?`}
        description="The trade and its screenshots are removed permanently. Trade numbers of other trades do not change."
        confirmLabel="Delete trade"
        failureAction="deleting the trade"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await deleteTrades([trade.id]);
          router.push(`/sessions/${trade.sessionId}`);
        }}
      />
    </div>
  );
}

const STAGE_LABEL = { entry: "Entry", result: "Result", untagged: "" } as const;

function StagedThumb({ a, onOpen, className }: { a: Attachment; onOpen: () => void; className?: string }) {
  const label = STAGE_LABEL[stageChoiceOf(a)];
  return (
    <div className={className}>
      {label && <p className="mb-1 text-xs font-medium text-muted-foreground">{label}</p>}
      <Thumb blob={a.blob} caption={a.caption} onOpen={onOpen} />
    </div>
  );
}

/** Entry and result side by side when both exist (before / after), the rest below. */
function Screenshots({ attachments, onOpen }: { attachments: Attachment[]; onOpen: (index: number) => void }) {
  const g = groupScreenshots(attachments);
  const open = (a: Attachment) => () => onOpen(attachments.findIndex((x) => x.id === a.id));
  return (
    <div className="flex flex-col gap-4">
      {g.beforeAfter && g.entry && g.result && (
        <div className="flex flex-wrap gap-6" aria-label="Before and after">
          <StagedThumb a={g.entry} onOpen={open(g.entry)} />
          <StagedThumb a={g.result} onOpen={open(g.result)} />
        </div>
      )}
      {g.others.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {g.others.map((a) => (
            <StagedThumb key={a.id} a={a} onOpen={open(a)} />
          ))}
        </div>
      )}
    </div>
  );
}

function PlanRow({ label, planned, final, changed }: { label: string; planned: string; final: string; changed: boolean }) {
  return (
    <tr className="border-t border-border">
      <th scope="row" className="py-1 pr-3 text-left font-normal text-muted-foreground">
        {label}
      </th>
      <td className="py-1 pr-3 text-right tabular">{planned}</td>
      <td className="py-1 text-right tabular">
        {final}
        {changed && <span className="ml-1.5 text-xs text-muted-foreground">(changed)</span>}
      </td>
    </tr>
  );
}

/** The plan frozen when the trade was first saved as open, what changed since, and the discipline flags. */
function PlanCard({ trade, tick, m }: { trade: Trade; tick: number; m: TradeMetrics }) {
  const plan = trade.plan;
  if (!plan || !isLiveLogged(trade)) {
    return (
      <Card className="p-4 md:col-span-2">
        <h2 className="mb-1 text-sm font-semibold">Plan</h2>
        <p className="text-sm text-muted-foreground">
          <Badge tone="neutral">Not live-logged</Badge> This trade was not saved as open when it was taken, so there is no frozen plan to compare against.
        </p>
      </Card>
    );
  }
  const f = planFlags(trade);
  const px = (v: number | undefined) => (v === undefined ? "—" : formatPrice(v, tick));
  const onPlanR = m.isClosed && m.rMultiple !== null ? planR(plan, m.netPnl, pointValueOf(trade.instrumentSnapshot)) : null;
  const showPlanR = onPlanR !== null && m.rMultiple !== null && Math.abs(onPlanR - m.rMultiple) >= PLAN_R_MIN_DIFFERENCE;
  const flags: { label: string; tone: "pos" | "warn" | "info" | "neutral" }[] = [
    ...(f.stopWidened ? [{ label: "Stop widened", tone: "warn" as const }] : []),
    ...(f.stopTightened ? [{ label: "Stop tightened", tone: "info" as const }] : []),
    ...(f.targetMoved ? [{ label: "Target moved", tone: "neutral" as const }] : []),
    ...(f.sizeIncreased ? [{ label: "Size increased", tone: "warn" as const }] : []),
    ...(f.earlyExit ? [{ label: "Early exit", tone: "warn" as const }] : []),
    ...(f.followedPlan ? [{ label: "Kept the plan", tone: "pos" as const }] : []),
  ];
  return (
    <Card className="p-4 md:col-span-2">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Plan</h2>
        <Badge tone={f.loggedOnTime ? "pos" : "warn"}>{describeLogTiming(f.loggedOffsetMinutes)}</Badge>
        {flags.map((x) => (
          <Badge key={x.label} tone={x.tone}>
            {x.label}
          </Badge>
        ))}
      </div>
      <table className="w-full max-w-md text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="py-1 pr-3 text-left font-medium">
              <span className="sr-only">Field</span>
            </th>
            <th className="py-1 pr-3 text-right font-medium">Planned</th>
            <th className="py-1 text-right font-medium">Final</th>
          </tr>
        </thead>
        <tbody>
          <PlanRow label="Entry" planned={px(plan.entryPrice)} final={px(trade.entryPrice)} changed={plan.entryPrice !== trade.entryPrice} />
          <PlanRow label="Stop" planned={px(plan.stopLoss)} final={px(trade.stopLoss)} changed={plan.stopLoss !== trade.stopLoss} />
          <PlanRow label="Target" planned={px(plan.takeProfit)} final={px(trade.takeProfit)} changed={plan.takeProfit !== trade.takeProfit} />
          <PlanRow label="Contracts" planned={String(plan.contracts)} final={String(trade.contracts)} changed={plan.contracts !== trade.contracts} />
        </tbody>
      </table>
      {showPlanR && (
        <p className="mt-2 text-sm">
          R on planned risk: <Signed value={onPlanR} format={(v) => formatR(v)} />{" "}
          <span className="text-xs text-muted-foreground">
            (R is {formatR(m.rMultiple)} on the final stop and size; this is net P&L over the risk you planned at entry)
          </span>
        </p>
      )}
      <p className="mt-2 text-xs text-muted-foreground">Logged at {formatMarketTimeDisplay(plan.loggedAtMarket)} (exchange-local).</p>
      {trade.planChanges && trade.planChanges.length > 0 && (
        <div className="mt-2">
          <h3 className="text-xs font-medium text-muted-foreground">Changes since logging</h3>
          <ul className="mt-1 flex flex-col gap-0.5 text-sm">
            {trade.planChanges.map((c, i) => (
              <li key={i} className="tabular">
                {describePlanChange(c, trade.direction, tick, trade.entryTime)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function Lightbox({
  items,
  index,
  onClose,
  onIndex,
}: {
  items: { id: string; blob: Blob; caption?: string }[];
  index: number | null;
  onClose: () => void;
  onIndex: (i: number) => void;
}) {
  const item = index !== null ? items[index] : undefined;
  const url = useBlobUrl(item?.blob);
  return (
    <Dialog open={index !== null && !!item} onClose={onClose} title={item?.caption || `Screenshot ${index !== null ? index + 1 : ""} of ${items.length}`} className="bj-dialog-wide">
      {url && <img src={url} alt={item?.caption || "Trade screenshot"} className="max-h-[70vh] w-full rounded-md object-contain" />}
      {items.length > 1 && index !== null && (
        <div className="mt-3 flex justify-between">
          <Button variant="outline" size="sm" disabled={index === 0} onClick={() => onIndex(index - 1)}>
            <ChevronLeft data-icon="inline-start" />
            Previous
          </Button>
          <Button variant="outline" size="sm" disabled={index === items.length - 1} onClick={() => onIndex(index + 1)}>
            Next
            <ChevronRight data-icon="inline-end" />
          </Button>
        </div>
      )}
    </Dialog>
  );
}

/** Exported for the trades table. */
export type { Trade };
