"use client";

import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/controls";
import { TabBar } from "@/components/ui/tabs";
import { applyFilters, type AnalyticsFilters } from "@/modules/analytics/domain/filters";
import type { AnalyzedTrade } from "@/modules/analytics/domain/analyzed";
import { FilterBar } from "@/modules/analytics/ui/filter-bar";
import { AnalysisEmptyState } from "@/modules/analytics/ui/scope-empty-state";
import { useAnalysisData } from "@/modules/analytics/ui/use-analysis-data";
import { formatCurrency, formatR } from "@/shared/lib/format";
import { DirectionLabel, OutcomeBadge, PageSkeleton, Signed } from "@/shared/ui/primitives";
import { optionLabel } from "@/modules/trades/domain/constants";
import { getCoverAttachment } from "@/modules/trades/infrastructure/trades.repo";
import { TradeLadder } from "@/modules/trades/ui/trade-ladder";
import { contractLabel } from "@/modules/trades/ui/trades-table";

type GalleryTab = "all" | "win" | "loss";

/** Cards rendered before "Show more". Keeps the grid light and the screenshot loading lazy. */
export const GALLERY_PAGE_SIZE = 60;

/** True once the element has come near the viewport (and stays true). */
function useNearViewport(ref: React.RefObject<Element | null>): boolean {
  const [seen, setSeen] = React.useState(() => typeof IntersectionObserver === "undefined");
  React.useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, seen]);
  return seen;
}

/** Object URL of the card screenshot (the result one when it exists, else the first), created when the card is near the viewport and revoked on unmount. */
function useCoverScreenshotUrl(tradeId: string, enabled: boolean): { url: string | undefined; checked: boolean } {
  const [state, setState] = React.useState<{ url: string | undefined; checked: boolean }>({ url: undefined, checked: false });
  React.useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let created: string | undefined;
    void getCoverAttachment(tradeId).then((att) => {
      if (!alive) return;
      if (att) created = URL.createObjectURL(att.blob);
      setState({ url: created, checked: true });
    });
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [tradeId, enabled]);
  return state;
}

function GalleryCard({ row }: { row: AnalyzedTrade }) {
  const { trade, m } = row;
  const ref = React.useRef<HTMLAnchorElement>(null);
  const near = useNearViewport(ref);
  const { url, checked } = useCoverScreenshotUrl(trade.id, near);
  const title = "#" + trade.tradeNumber + " · " + contractLabel(trade);

  return (
    <Link
      ref={ref}
      href={`/trades/${trade.id}`}
      aria-label={"Open trade " + title}
      className="flex flex-col overflow-hidden rounded-xl border border-border bg-card transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <div className="flex h-44 items-center justify-center overflow-hidden border-b border-border bg-muted/40">
        {url ? (
          <img src={url} alt={"Screenshot of trade " + title} className="h-full w-full object-cover" />
        ) : checked ? (
          <TradeLadder
            compact
            height={170}
            input={{
              direction: trade.direction,
              entryPrice: trade.entryPrice,
              stopLoss: trade.stopLoss,
              takeProfit: trade.takeProfit,
              maePrice: trade.maePrice,
              mfePrice: trade.mfePrice,
              exits: trade.exits,
              tickSize: trade.instrumentSnapshot.tickSize,
            }}
          />
        ) : null}
      </div>
      <div className="flex flex-col gap-1 p-3 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium">{title}</span>
          <OutcomeBadge outcome={m.outcome} />
        </div>
        <div className="text-xs text-muted-foreground tabular">{trade.entryTime.replace("T", " ")}</div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span>{trade.setup || "No setup"}</span>
          <DirectionLabel direction={trade.direction} />
          {trade.emotionalState && <Badge>{optionLabel("emotionalState", trade.emotionalState)}</Badge>}
        </div>
        <div className="mt-1 flex items-baseline justify-between">
          <Signed value={m.rMultiple} format={(v) => formatR(v)} />
          <Signed value={m.netPnl} format={(v) => formatCurrency(v)} />
        </div>
      </div>
    </Link>
  );
}

/** Visual review of trades: screenshot (or price ladder) cards with the shared filters and the P&L basis switch. */
export function GalleryView({ filters, onChange }: { filters: AnalyticsFilters; onChange: (f: AnalyticsFilters) => void }) {
  const data = useAnalysisData(undefined, filters.basis);
  const [tab, setTab] = React.useState<GalleryTab>("all");
  const [shown, setShown] = React.useState(GALLERY_PAGE_SIZE);

  const filtered = React.useMemo(() => applyFilters(data.analyzed, filters), [data.analyzed, filters]);
  const newestFirst = React.useMemo(() => [...filtered].reverse(), [filtered]);
  const counts = React.useMemo(
    () => ({
      all: newestFirst.length,
      win: newestFirst.filter((r) => r.m.outcome === "win").length,
      loss: newestFirst.filter((r) => r.m.outcome === "loss").length,
    }),
    [newestFirst],
  );
  const visible = React.useMemo(() => (tab === "all" ? newestFirst : newestFirst.filter((r) => r.m.outcome === tab)), [newestFirst, tab]);

  if (data.loading) return <PageSkeleton />;
  if (data.analyzed.length === 0) return <AnalysisEmptyState data={data} />;

  const page = visible.slice(0, shown);

  return (
    <div className="flex flex-col gap-4">
      <FilterBar filters={filters} onChange={onChange} rows={data.analyzed} matched={filtered.length} />
      <TabBar<GalleryTab>
        label="Outcome"
        value={tab}
        onChange={(t) => {
          setTab(t);
          setShown(GALLERY_PAGE_SIZE);
        }}
        tabs={[
          { value: "all", label: "All (" + counts.all + ")" },
          { value: "win", label: "Winners (" + counts.win + ")" },
          { value: "loss", label: "Losers (" + counts.loss + ")" },
        ]}
      />
      {visible.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No trades in the sessions shown match these filters. Widen the date range, reset the filters, or change the sessions shown.</p>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {page.map((row) => (
              <GalleryCard key={row.trade.id} row={row} />
            ))}
          </div>
          {visible.length > page.length && (
            <div className="flex flex-col items-center gap-1">
              <Button variant="outline" onClick={() => setShown((n) => n + GALLERY_PAGE_SIZE)}>
                Show {Math.min(GALLERY_PAGE_SIZE, visible.length - page.length)} more
              </Button>
              <span className="text-xs text-muted-foreground">
                Showing {page.length} of {visible.length}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
