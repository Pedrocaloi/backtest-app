"use client";

import * as React from "react";
import { applyFilters, type AnalyticsFilters } from "@/modules/analytics/domain/filters";
import { runMonteCarlo } from "@/modules/analytics/domain/monte-carlo";
import { FilterBar } from "@/modules/analytics/ui/filter-bar";
import { resolveStartingBalance, useAnalysisData } from "@/modules/analytics/ui/use-analysis-data";
import { NoTradesState } from "@/modules/data-transfer/ui/demo-actions";
import { PageSkeleton } from "@/shared/ui/primitives";
import { FanChartCard } from "./fan-chart";
import {
  CumulativeRBySetupChart,
  EdgeMapChart,
  ExpectancyByHourChart,
  ExpectancyByWeekdayChart,
  HourWeekdayHeatmap,
  LongVsShortCharts,
  NetPnlBySetupChart,
  RollingCharts,
  SmallMultiples,
} from "./pattern-charts";
import {
  DailyPnlChart,
  DurationVsRChart,
  EquityPair,
  ExitEfficiencyChart,
  MaeVsMfeChart,
  MaeVsRChart,
  MfeVsRChart,
  PlannedVsRealizedChart,
  PnlCalendar,
  RDistributionChart,
  RiskSizeVsRChart,
} from "./performance-charts";

export function ChartsView({
  filters,
  onChange,
  scopeSessionId,
}: {
  filters: AnalyticsFilters;
  onChange: (f: AnalyticsFilters) => void;
  scopeSessionId?: string;
}) {
  const data = useAnalysisData(scopeSessionId, filters.basis);
  const effective = React.useMemo<AnalyticsFilters>(() => (scopeSessionId ? { ...filters, sessionIds: [scopeSessionId] } : filters), [filters, scopeSessionId]);
  const rows = React.useMemo(() => applyFilters(data.analyzed, effective), [data.analyzed, effective]);
  const startingBalance = resolveStartingBalance(effective, data.sessions, data.settings);
  const mc = React.useMemo(
    () => (rows.length === 0 ? null : runMonteCarlo({ values: rows.map((r) => r.m.netPnl), mode: "dollar", runs: 1000, startingBalance, seed: 42 })),
    [rows, startingBalance],
  );

  if (data.loading) return <PageSkeleton />;
  if (data.analyzed.length === 0) return <NoTradesState hasSessions={data.sessions.length > 0} />;

  return (
    <div className="flex flex-col gap-4">
      <FilterBar filters={filters} onChange={onChange} sessions={data.sessions} rows={data.analyzed} matched={rows.length} lockSession={!!scopeSessionId} />
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No closed trades match these filters. Widen the date range or reset the filters.</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <EquityPair rows={rows} startingBalance={startingBalance} />
          <DailyPnlChart rows={rows} />
          <RDistributionChart rows={rows} />
          <PnlCalendar rows={rows} />
          <MaeVsRChart rows={rows} />
          <MfeVsRChart rows={rows} />
          <MaeVsMfeChart rows={rows} />
          <ExitEfficiencyChart rows={rows} />
          <ExpectancyByHourChart rows={rows} />
          <ExpectancyByWeekdayChart rows={rows} />
          <HourWeekdayHeatmap rows={rows} />
          <NetPnlBySetupChart rows={rows} />
          <EdgeMapChart rows={rows} />
          <CumulativeRBySetupChart rows={rows} />
          <RollingCharts rows={rows} />
          <SmallMultiples rows={rows} />
          <DurationVsRChart rows={rows} />
          <LongVsShortCharts rows={rows} startingBalance={startingBalance} />
          <RiskSizeVsRChart rows={rows} />
          <PlannedVsRealizedChart rows={rows} />
          <FanChartCard result={mc} startingBalance={startingBalance} className="lg:col-span-2" />
        </div>
      )}
    </div>
  );
}
