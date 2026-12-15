"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleDot, TriangleAlert } from "lucide-react";
import { Badge, Card } from "@/components/ui/controls";
import { cn } from "@/lib/utils";
import { LinkButton } from "@/shared/ui/link-button";
import { DirectionLabel } from "@/shared/ui/primitives";
import { formatDuration, formatPrice } from "@/shared/lib/format";
import { useMarketNow } from "@/shared/lib/use-market-now";
import type { BacktestSession } from "@/modules/sessions/domain/types";
import { isOpenTrade, minutesOpen } from "../domain/plan";
import { FUTURE_ENTRY_WARNING, OPEN_TRADE_FUTURE_GRACE_MINUTES, isEntryInFuture } from "../domain/time-zone";
import type { Trade } from "../domain/types";
import { contractLabel } from "./trades-table";

/**
 * Trades that are still open, with how long they have been open and a Close trade button.
 * Hidden when there are none. `showSession` adds the session column (Dashboard, where sessions are mixed).
 */
export function OpenTradesPanel({
  trades,
  sessions,
  showSession = false,
  className,
}: {
  trades: readonly Trade[];
  sessions: readonly BacktestSession[];
  showSession?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const now = useMarketNow();
  const sessionName = React.useMemo(() => new Map(sessions.map((s) => [s.id, s.name])), [sessions]);
  const open = React.useMemo(
    () => trades.filter(isOpenTrade).sort((a, b) => b.entryTime.localeCompare(a.entryTime) || b.tradeNumber - a.tradeNumber),
    [trades],
  );
  if (open.length === 0) return null;

  return (
    <Card className={cn("overflow-hidden", className)} aria-labelledby="open-trades-h">
      <div className="flex items-center gap-2 px-4 pt-3">
        <CircleDot className="size-4 text-primary" aria-hidden="true" />
        <h2 id="open-trades-h" className="text-sm font-semibold">
          Open trades
        </h2>
        <Badge tone="info">{open.length}</Badge>
        <span className="text-xs text-muted-foreground">Excluded from every statistic until closed.</span>
      </div>
      <div className="overflow-x-auto">
        <table className="mt-2 w-full text-sm">
          <thead className="bg-muted text-xs text-muted-foreground">
            <tr>
              {showSession && <th className="px-3 py-1.5 text-left font-medium">Session</th>}
              <th className="px-3 py-1.5 text-left font-medium">Trade</th>
              <th className="px-3 py-1.5 text-left font-medium">Entry time</th>
              <th className="px-3 py-1.5 text-right font-medium">Entry</th>
              <th className="px-3 py-1.5 text-right font-medium">Stop</th>
              <th className="px-3 py-1.5 text-right font-medium">Target</th>
              <th className="px-3 py-1.5 text-right font-medium">Qty</th>
              <th className="px-3 py-1.5 text-right font-medium">Time open</th>
              <th className="px-3 py-1.5 text-right font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {open.map((t) => {
              const tick = t.instrumentSnapshot.tickSize;
              const future = isEntryInFuture(t.entryTime, now, OPEN_TRADE_FUTURE_GRACE_MINUTES);
              return (
                <tr key={t.id} className="cursor-pointer border-t border-border hover:bg-muted/40" onClick={() => router.push(`/trades/${t.id}`)}>
                  {showSession && <td className="max-w-56 truncate px-3 py-1.5 text-muted-foreground">{sessionName.get(t.sessionId) ?? "—"}</td>}
                  <td className="whitespace-nowrap px-3 py-1.5">
                    <Link href={`/trades/${t.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                      #{t.tradeNumber} {contractLabel(t)}
                    </Link>{" "}
                    <DirectionLabel direction={t.direction} className="text-xs text-muted-foreground" />
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 tabular text-muted-foreground">{t.entryTime.replace("T", " ")}</td>
                  <td className="px-3 py-1.5 text-right tabular">{formatPrice(t.entryPrice, tick)}</td>
                  <td className="px-3 py-1.5 text-right tabular">{formatPrice(t.stopLoss, tick)}</td>
                  <td className="px-3 py-1.5 text-right tabular">{t.takeProfit === undefined ? "—" : formatPrice(t.takeProfit, tick)}</td>
                  <td className="px-3 py-1.5 text-right tabular">{t.contracts}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right tabular">
                    {future ? (
                      <Badge tone="warn" title={FUTURE_ENTRY_WARNING}>
                        <TriangleAlert className="size-3" aria-hidden="true" />
                        Entry time is in the future
                      </Badge>
                    ) : (
                      formatDuration(minutesOpen(t.entryTime, now))
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <LinkButton href={`/trades/${t.id}/edit?close=1`} size="sm" onClick={(e) => e.stopPropagation()}>
                      Close trade
                    </LinkButton>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
