"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/controls";
import { MultiSelect } from "@/components/ui/multi-select";
import { Segmented } from "@/components/ui/tabs";
import type { BacktestSession } from "@/modules/sessions/domain/types";
import type { PnlBasis } from "@/modules/trades/domain/trade-math";
import { MARKET_SESSION_OPTIONS, SETUP_GRADE_OPTIONS } from "@/modules/trades/domain/constants";
import { addDays } from "@/modules/trades/domain/market-time";
import { todayLocalDate } from "@/shared/lib/id";
import type { AnalyzedTrade } from "../domain/analyzed";
import {
  EMPTY_FILTERS,
  filtersFromParams,
  filtersToParams,
  isFiltered,
  type AnalyticsFilters,
  type SessionTypeFilter,
} from "../domain/filters";

/** Filters stored in the URL search params. Must be rendered under a <Suspense> boundary. */
export function useUrlFilters(): [AnalyticsFilters, (f: AnalyticsFilters) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const paramString = params.toString();
  const filters = React.useMemo(() => filtersFromParams(new URLSearchParams(paramString)), [paramString]);
  const set = React.useCallback(
    (f: AnalyticsFilters) => {
      const qs = filtersToParams(f).toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname],
  );
  return [filters, set];
}

const BASIS_OPTIONS: { value: PnlBasis; label: string }[] = [
  { value: "executed", label: "Executed" },
  { value: "analyzed", label: "Analyzed contract" },
];

export const SESSION_TYPE_OPTIONS: { value: SessionTypeFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "backtest", label: "Backtest" },
  { value: "forward", label: "Forward" },
];

const PRESETS = [
  { value: "all", label: "All time" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "custom", label: "Custom range" },
];

function presetOf(f: AnalyticsFilters): string {
  if (!f.dateFrom && !f.dateTo) return "all";
  if (f.dateFrom && !f.dateTo) {
    const today = todayLocalDate();
    for (const d of [7, 30, 90]) if (f.dateFrom === addDays(today, -d)) return String(d);
  }
  return "custom";
}

export function FilterBar({
  filters,
  onChange,
  sessions,
  rows,
  matched,
  lockSession,
}: {
  filters: AnalyticsFilters;
  onChange: (f: AnalyticsFilters) => void;
  sessions: BacktestSession[];
  /** All analyzed rows (before filtering) used to offer option values. */
  rows: AnalyzedTrade[];
  matched: number;
  lockSession?: boolean;
}) {
  const [forceCustom, setForceCustom] = React.useState(false);
  const symbols = React.useMemo(() => [...new Set(rows.map((r) => r.trade.symbol))].sort(), [rows]);
  const chartSymbols = React.useMemo(() => [...new Set(rows.map((r) => r.trade.chartSymbol || r.trade.symbol))].sort(), [rows]);
  const setups = React.useMemo(() => [...new Set(rows.map((r) => r.trade.setup))].sort(), [rows]);
  const tags = React.useMemo(() => [...new Set(rows.flatMap((r) => r.trade.tags))].sort(), [rows]);
  const preset = forceCustom ? "custom" : presetOf(filters);
  const patch = (p: Partial<AnalyticsFilters>) => onChange({ ...filters, ...p });
  const asOptions = (xs: string[]) => xs.map((x) => ({ value: x, label: x }));

  return (
    <div className="mb-4 flex flex-col gap-2 rounded-xl border border-border bg-card p-3" role="search" aria-label="Filters">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Date range"
          className="w-36"
          value={preset}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "custom") {
              setForceCustom(true);
              return;
            }
            setForceCustom(false);
            if (v === "all") patch({ dateFrom: "", dateTo: "" });
            else patch({ dateFrom: addDays(todayLocalDate(), -Number(v)), dateTo: "" });
          }}
        >
          {PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </Select>
        {preset === "custom" && (
          <>
            <Input type="date" aria-label="From trading date" className="w-36" value={filters.dateFrom} onChange={(e) => patch({ dateFrom: e.target.value })} />
            <span className="text-xs text-muted-foreground">to</span>
            <Input type="date" aria-label="To trading date" className="w-36" value={filters.dateTo} onChange={(e) => patch({ dateTo: e.target.value })} />
          </>
        )}
        {!lockSession && (
          <MultiSelect className="w-52" label="Sessions" options={sessions.map((s) => ({ value: s.id, label: s.name }))} value={filters.sessionIds} onChange={(v) => patch({ sessionIds: v })} />
        )}
        <MultiSelect className="w-40" label="Symbols" options={asOptions(symbols)} value={filters.symbols} onChange={(v) => patch({ symbols: v })} />
        <MultiSelect className="w-40" label="Analyzed on" options={asOptions(chartSymbols)} value={filters.chartSymbols} onChange={(v) => patch({ chartSymbols: v })} />
        <Select aria-label="Direction" className="w-32" value={filters.direction} onChange={(e) => patch({ direction: e.target.value as AnalyticsFilters["direction"] })}>
          <option value="all">All directions</option>
          <option value="long">Long</option>
          <option value="short">Short</option>
        </Select>
        <MultiSelect className="w-44" label="Setups" options={asOptions(setups)} value={filters.setups} onChange={(v) => patch({ setups: v })} />
        <MultiSelect className="w-36" label="Grades" options={SETUP_GRADE_OPTIONS} value={filters.grades} onChange={(v) => patch({ grades: v })} />
        <MultiSelect className="w-48" label="Market sessions" options={MARKET_SESSION_OPTIONS} value={filters.marketSessions} onChange={(v) => patch({ marketSessions: v })} />
        <Select aria-label="Outcome" className="w-32" value={filters.outcome} onChange={(e) => patch({ outcome: e.target.value as AnalyticsFilters["outcome"] })}>
          <option value="all">All outcomes</option>
          <option value="win">Wins</option>
          <option value="loss">Losses</option>
          <option value="breakeven">Breakevens</option>
        </Select>
        <Select aria-label="Rules (self-assessed)" className="w-56" value={filters.followedPlan} onChange={(e) => patch({ followedPlan: e.target.value as AnalyticsFilters["followedPlan"] })}>
          <option value="all">Rules (self-assessed): any</option>
          <option value="yes">Rules: followed</option>
          <option value="no">Rules: broken</option>
        </Select>
        <MultiSelect className="w-36" label="Tags" options={asOptions(tags)} value={filters.tags} onChange={(v) => patch({ tags: v })} />
        {isFiltered(filters) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setForceCustom(false);
              // The P&L basis is a display choice, not a filter: Reset keeps it.
              onChange({ ...EMPTY_FILTERS, basis: filters.basis, ...(lockSession ? { sessionIds: filters.sessionIds } : {}) });
            }}
          >
            <RotateCcw data-icon="inline-start" />
            Reset
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Session type</span>
          <Segmented<SessionTypeFilter> label="Session type" value={filters.sessionType} onChange={(sessionType) => patch({ sessionType })} options={SESSION_TYPE_OPTIONS} />
        </span>
        <span className="flex items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">P&amp;L basis</span>
        <Segmented<PnlBasis> label="P&L basis" value={filters.basis} onChange={(basis) => patch({ basis })} options={BASIS_OPTIONS} />
        </span>
      </div>
      {filters.basis === "analyzed" && (
        <p role="note" className="rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-xs">
          Showing P&amp;L as if every cross-traded trade had been executed on its analyzed contract (same quantity). R multiples barely change; dollar values scale with the contract.
        </p>
      )}
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {matched} closed trade{matched === 1 ? "" : "s"} match the current filters. Open trades are excluded from all statistics.
      </p>
    </div>
  );
}
