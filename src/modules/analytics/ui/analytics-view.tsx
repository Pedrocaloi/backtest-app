"use client";

import * as React from "react";
import { NoTradesState } from "@/modules/data-transfer/ui/demo-actions";
import { PageSkeleton } from "@/shared/ui/primitives";
import { computeDiscipline } from "../domain/discipline";
import { applyFilters, type AnalyticsFilters } from "../domain/filters";
import { computeMetrics } from "../domain/metrics";
import { BreakdownExplorer, LongShortTable, MistakesTable } from "./breakdown-explorer";
import { DisciplineKpis } from "./discipline-section";
import { FilterBar } from "./filter-bar";
import { KpiGrid } from "./kpi-grid";
import { MonteCarloPanel, OptimizerPanel, PropSimPanel } from "./simulation-panels";
import { resolveStartingBalance, useAnalysisData } from "./use-analysis-data";

export function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-16 rounded-xl border border-border bg-card p-4">
      <h2 id={`${id}-h`} className="text-base font-semibold">
        {title}
      </h2>
      {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

const NAV: readonly (readonly [string, string])[] = [
  ["kpis", "KPIs"],
  ["discipline", "Discipline"],
  ["breakdown", "Breakdowns"],
  ["mistakes", "Mistakes"],
  ["sides", "Long vs short"],
  ["monte-carlo", "Monte Carlo"],
  ["optimizer", "Stop / target"],
  ["prop", "Prop evaluation"],
];

/** Whole analytics experience. `scopeSessionId` limits it to one session (session detail tab). */
export function AnalyticsView({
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
  const filtered = React.useMemo(() => applyFilters(data.analyzed, effective), [data.analyzed, effective]);
  const startingBalance = resolveStartingBalance(effective, data.sessions, data.settings);
  const metrics = React.useMemo(() => computeMetrics(filtered, { startingBalance }), [filtered, startingBalance]);
  const discipline = React.useMemo(() => computeDiscipline(filtered), [filtered]);
  const propRules = React.useMemo(() => {
    const ids = effective.sessionIds.length ? effective.sessionIds : data.sessions.map((s) => s.id);
    return data.sessions.find((s) => ids.includes(s.id) && s.propRules)?.propRules;
  }, [data.sessions, effective.sessionIds]);

  if (data.loading) return <PageSkeleton />;
  if (data.analyzed.length === 0) return <NoTradesState hasSessions={data.sessions.length > 0} />;

  return (
    <div className="flex flex-col gap-4">
      <FilterBar filters={filters} onChange={onChange} sessions={data.sessions} rows={data.analyzed} matched={filtered.length} lockSession={!!scopeSessionId} />
      <nav aria-label="Sections" className="flex flex-wrap gap-1.5">
        {NAV.filter(([id]) => id !== "discipline" || discipline.liveLogged > 0).map(([id, label]) => (
          <a key={id} href={`#${id}`} className="rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground">
            {label}
          </a>
        ))}
      </nav>
      {filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No closed trades match these filters. Widen the date range or reset the filters.</p>
      ) : (
        <>
          <Section id="kpis" title="Key metrics" description="Hover the info icon on any tile for its formula. Statistics use closed trades only; R includes costs.">
            <KpiGrid metrics={metrics} />
          </Section>
          {discipline.liveLogged > 0 && (
            <Section id="discipline" title="Discipline" description="Does the live-logging habit hold? Measured over the live-logged closed trades in the current filter, against the plan frozen when each trade was first saved as open.">
              <DisciplineKpis stats={discipline} />
            </Section>
          )}
          <Section id="breakdown" title="Breakdown explorer" description="Slice results by any context field to find where the edge lives, and where it does not.">
            <BreakdownExplorer rows={filtered} />
          </Section>
          <Section id="mistakes" title="What mistakes cost" description="Net result of trades tagged with each mistake.">
            <MistakesTable rows={filtered} />
          </Section>
          <Section id="sides" title="Long vs short">
            <LongShortTable rows={filtered} startingBalance={startingBalance} />
          </Section>
          <Section id="monte-carlo" title="Monte Carlo simulation">
            <MonteCarloPanel rows={filtered} startingBalance={startingBalance} />
          </Section>
          <Section id="optimizer" title="Stop / target optimizer" description="What would the expectancy have been with a different stop and target, using each trade's recorded MAE and MFE?">
            <OptimizerPanel rows={filtered} />
          </Section>
          <Section id="prop" title="Prop evaluation simulator">
            <PropSimPanel key={JSON.stringify(propRules ?? null)} rows={filtered} initialRules={propRules} />
          </Section>
        </>
      )}
    </div>
  );
}
