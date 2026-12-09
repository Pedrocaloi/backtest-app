"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, Checkbox, FieldError, Input, Label, Select, Textarea, ToggleChip } from "@/components/ui/controls";
import { ListInput } from "@/components/ui/list-input";
import { NumberInput } from "@/components/ui/number-input";
import { NotFound, PageHeader, PageSkeleton } from "@/shared/ui/primitives";
import { newId, nowIso } from "@/shared/lib/id";
import { relatedContracts } from "@/modules/instruments/domain/instruments";
import { useInstruments } from "@/modules/instruments/ui/use-instruments";
import { PLATFORM_SUGGESTIONS, TIMEFRAME_SUGGESTIONS } from "@/modules/trades/domain/constants";
import { createDefaultSession, validateSession } from "../domain/schema";
import {
  CHART_TYPE_OPTIONS,
  PROP_TEMPLATES,
  RISK_MODEL_LABELS,
  SESSION_STATUS_LABELS,
  riskValueUnit,
  type BacktestSession,
  type ChartType,
  type CrossTrading,
  type PropRules,
  type RiskModel,
  type SessionStatus,
} from "../domain/types";
import { saveSession, useSession } from "../infrastructure/sessions.repo";

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card className="p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {description && <p className="mb-3 text-xs text-muted-foreground">{description}</p>}
      <div className={`grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 ${description ? "" : "mt-3"}`}>{children}</div>
    </Card>
  );
}

function Field({ label, htmlFor, error, children, wide }: { label: string; htmlFor: string; error?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2 lg:col-span-3" : undefined}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      <FieldError message={error} />
    </div>
  );
}

/** `/sessions/new` and `/sessions/[id]/edit`. */
export function SessionFormPage({ sessionId }: { sessionId?: string }) {
  const existing = useSession(sessionId);
  if (sessionId) {
    if (existing === undefined) return <PageSkeleton rows={4} />;
    if (existing === null) return <NotFound what="Session" backHref="/sessions" backLabel="Back to sessions" />;
  }
  return <SessionForm key={sessionId ?? "new"} initial={existing ?? null} />;
}

function SessionForm({ initial }: { initial: BacktestSession | null }) {
  const router = useRouter();
  const instruments = useInstruments();
  const [s, setS] = React.useState<BacktestSession>(() => initial ?? createDefaultSession(newId(), nowIso()));
  const [submitted, setSubmitted] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const isEdit = !!initial;

  const patch = (p: Partial<BacktestSession>) => setS((cur) => ({ ...cur, ...p }));
  const validation = React.useMemo(() => validateSession(s), [s]);
  const err = (k: string) => (submitted ? validation.errors[k] : undefined);

  const symbolOptions = React.useMemo(() => (instruments ?? []).map((i) => i.symbol), [instruments]);

  function toggleInstrument(sym: string) {
    const has = s.instruments.includes(sym);
    const next = has ? s.instruments.filter((x) => x !== sym) : [...s.instruments, sym];
    const defaultSymbol = next.includes(s.defaultSymbol) ? s.defaultSymbol : (next[0] ?? "");
    patch({ instruments: next, defaultSymbol });
  }

  /* ---- cross-trading: analyze one contract, execute another of the same family ---- */
  const cross = s.crossTrading;
  const analyzedChoices = React.useMemo(
    () => (instruments ?? []).filter((i) => relatedContracts(i.symbol, instruments ?? []).length > 0).map((i) => i.symbol),
    [instruments],
  );
  const executedChoices = cross?.chartSymbol ? relatedContracts(cross.chartSymbol, instruments ?? []) : [];

  /** Applies a cross-trading change and keeps the executed contract allowed and as the default symbol. */
  function setCross(next: CrossTrading) {
    const withExecuted = next.enabled && next.executionSymbol && !s.instruments.includes(next.executionSymbol);
    patch({
      crossTrading: next,
      ...(withExecuted ? { instruments: [...s.instruments, next.executionSymbol] } : {}),
      ...(next.enabled && next.executionSymbol ? { defaultSymbol: next.executionSymbol } : {}),
    });
  }
  function toggleCross(on: boolean) {
    if (!on) {
      if (cross) patch({ crossTrading: { ...cross, enabled: false } });
      return;
    }
    if (cross?.chartSymbol && cross.executionSymbol) {
      setCross({ ...cross, enabled: true });
      return;
    }
    const executed = s.defaultSymbol;
    const chart = relatedContracts(executed, instruments ?? [])[0] ?? "";
    setCross({ enabled: true, chartSymbol: chart, executionSymbol: executed });
  }
  function pickAnalyzed(chartSymbol: string) {
    const related = relatedContracts(chartSymbol, instruments ?? []);
    const executionSymbol = cross && related.includes(cross.executionSymbol) ? cross.executionSymbol : (related[0] ?? "");
    setCross({ enabled: true, chartSymbol, executionSymbol });
  }

  const [filter, setFilter] = React.useState("");
  const shownSymbols = symbolOptions.filter((x) => !filter || x.toLowerCase().includes(filter.toLowerCase()) || s.instruments.includes(x));

  async function submit() {
    setSubmitted(true);
    if (!validation.ok) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setSaving(true);
    try {
      await saveSession(s);
      router.push(`/sessions/${s.id}`);
    } finally {
      setSaving(false);
    }
  }

  const rules = s.propRules;
  const setRules = (p: Partial<PropRules>) => rules && patch({ propRules: { ...rules, ...p } });
  const unit = riskValueUnit(s.riskModel);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="flex flex-col gap-4"
      noValidate
    >
      <PageHeader title={isEdit ? `Edit ${initial.name}` : "New session"} description="Define the strategy under test, how it is risked and what it costs." />

      <Section title="General">
        <Field label="Session name" htmlFor="s-name" error={err("name")}>
          <Input id="s-name" value={s.name} onChange={(e) => patch({ name: e.target.value })} aria-invalid={!!err("name")} placeholder="ES opening range, Q1 2024" />
        </Field>
        <Field label="Strategy name" htmlFor="s-strategy" error={err("strategyName")}>
          <Input id="s-strategy" value={s.strategyName} onChange={(e) => patch({ strategyName: e.target.value })} aria-invalid={!!err("strategyName")} />
        </Field>
        <Field label="Strategy version" htmlFor="s-version">
          <Input id="s-version" value={s.strategyVersion ?? ""} onChange={(e) => patch({ strategyVersion: e.target.value || undefined })} placeholder="v1.0" />
        </Field>
        <Field label="Status" htmlFor="s-status">
          <Select id="s-status" value={s.status} onChange={(e) => patch({ status: e.target.value as SessionStatus })}>
            {Object.entries(SESSION_STATUS_LABELS).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </Select>
        </Field>
        <Field label="Tags" htmlFor="s-tags">
          <ListInput id="s-tags" label="Tags" value={s.tags} onChange={(tags) => patch({ tags })} />
        </Field>
        <Field label="Hypothesis" htmlFor="s-hyp" wide>
          <Textarea id="s-hyp" value={s.hypothesis ?? ""} onChange={(e) => patch({ hypothesis: e.target.value || undefined })} placeholder="What edge do you expect, and why should it exist?" />
        </Field>
      </Section>

      <Section title="Market & data">
        <div className="sm:col-span-2 lg:col-span-3">
          <Label htmlFor="s-inst-filter">Instruments</Label>
          <Input id="s-inst-filter" placeholder="Search instruments..." className="mb-2 max-w-xs" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="flex max-h-28 flex-wrap gap-1.5 overflow-auto" role="group" aria-label="Allowed instruments">
            {shownSymbols.map((sym) => (
              <ToggleChip key={sym} active={s.instruments.includes(sym)} onClick={() => toggleInstrument(sym)}>
                {sym}
              </ToggleChip>
            ))}
          </div>
          <FieldError message={err("instruments")} />
        </div>
        <Field label="Default symbol" htmlFor="s-default" error={err("defaultSymbol")}>
          <Select id="s-default" value={s.defaultSymbol} onChange={(e) => patch({ defaultSymbol: e.target.value })} aria-invalid={!!err("defaultSymbol")}>
            {s.instruments.map((x) => (
              <option key={x} value={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="Timeframes" htmlFor="s-tfs">
          <ListInput id="s-tfs" label="Timeframes" value={s.timeframes} onChange={(timeframes) => patch({ timeframes })} suggestions={TIMEFRAME_SUGGESTIONS} />
        </Field>
        <Field label="Chart type" htmlFor="s-chart">
          <Select id="s-chart" value={s.chartType ?? "time"} onChange={(e) => patch({ chartType: e.target.value as ChartType })}>
            {CHART_TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
        </Field>
        <Field label="Platform" htmlFor="s-platform">
          <Input id="s-platform" list="platforms" value={s.platform ?? ""} onChange={(e) => patch({ platform: e.target.value || undefined })} />
          <datalist id="platforms">
            {PLATFORM_SUGGESTIONS.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </Field>
        <Field label="Data from" htmlFor="s-from" error={err("dataFrom")}>
          <Input id="s-from" type="date" value={s.dataFrom ?? ""} onChange={(e) => patch({ dataFrom: e.target.value || undefined })} />
        </Field>
        <Field label="Data to" htmlFor="s-to" error={err("dataTo")}>
          <Input id="s-to" type="date" value={s.dataTo ?? ""} onChange={(e) => patch({ dataTo: e.target.value || undefined })} aria-invalid={!!err("dataTo")} />
        </Field>
      </Section>

      <Section title="Cross-trading" description="Analyze one contract and execute another of the same family, for example read the GC chart and trade MGC.">
        <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-3">
          <Checkbox checked={!!cross?.enabled} onChange={(e) => toggleCross(e.target.checked)} />
          I analyze one contract and execute another
        </label>
        {cross?.enabled && (
          <>
            <Field label="Analyzed contract" htmlFor="s-cross-chart" error={err("crossTrading.chartSymbol")}>
              <Select id="s-cross-chart" value={cross.chartSymbol} onChange={(e) => pickAnalyzed(e.target.value)} aria-invalid={!!err("crossTrading.chartSymbol")}>
                <option value="">Pick a contract...</option>
                {analyzedChoices.map((x) => (
                  <option key={x} value={x}>{x}</option>
                ))}
              </Select>
            </Field>
            <Field label="Executed contract" htmlFor="s-cross-exec" error={err("crossTrading.executionSymbol")}>
              <Select
                id="s-cross-exec"
                value={cross.executionSymbol}
                onChange={(e) => setCross({ ...cross, executionSymbol: e.target.value })}
                aria-invalid={!!err("crossTrading.executionSymbol")}
                disabled={executedChoices.length === 0}
              >
                <option value="">Pick a contract...</option>
                {executedChoices.map((x) => (
                  <option key={x} value={x}>{x}</option>
                ))}
              </Select>
            </Field>
            <p className="self-end pb-1.5 text-xs text-muted-foreground sm:col-span-2 lg:col-span-1">
              Prices are logged as read on the analyzed chart. P&amp;L uses the executed contract. Analytics can switch to the analyzed contract.
            </p>
          </>
        )}
      </Section>

      <Section title="Risk & costs" description="Costs are applied per trade unless the trade overrides them. R multiples include costs.">
        <Field label="Starting balance ($)" htmlFor="s-balance" error={err("startingBalance")}>
          <NumberInput id="s-balance" value={s.startingBalance} onValue={(v) => patch({ startingBalance: v ?? 0 })} aria-invalid={!!err("startingBalance")} />
        </Field>
        <Field label="Risk model" htmlFor="s-risk-model">
          <Select id="s-risk-model" value={s.riskModel} onChange={(e) => patch({ riskModel: e.target.value as RiskModel })}>
            {Object.entries(RISK_MODEL_LABELS).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </Select>
        </Field>
        <Field label={`Risk value (${unit})`} htmlFor="s-risk-value" error={err("riskValue")}>
          <NumberInput id="s-risk-value" value={s.riskValue} onValue={(v) => patch({ riskValue: v ?? 0 })} aria-invalid={!!err("riskValue")} />
        </Field>
        <Field label="Commission per contract, round turn ($)" htmlFor="s-comm" error={err("commissionPerContractRT")}>
          <NumberInput id="s-comm" value={s.commissionPerContractRT} onValue={(v) => patch({ commissionPerContractRT: v ?? 0 })} />
        </Field>
        <Field label="Slippage per side (ticks)" htmlFor="s-slip" error={err("slippageTicksPerSide")}>
          <NumberInput id="s-slip" value={s.slippageTicksPerSide} onValue={(v) => patch({ slippageTicksPerSide: v ?? 0 })} />
        </Field>
        <Field label="Breakeven threshold (R)" htmlFor="s-be" error={err("breakevenThresholdR")}>
          <NumberInput id="s-be" value={s.breakevenThresholdR} onValue={(v) => patch({ breakevenThresholdR: v ?? 0 })} />
        </Field>
      </Section>

      <Section title="Rules & checklist">
        <Field label="Entry rules" htmlFor="s-entry" wide>
          <Textarea id="s-entry" value={s.entryRules ?? ""} onChange={(e) => patch({ entryRules: e.target.value || undefined })} />
        </Field>
        <Field label="Exit rules" htmlFor="s-exit" wide>
          <Textarea id="s-exit" value={s.exitRules ?? ""} onChange={(e) => patch({ exitRules: e.target.value || undefined })} />
        </Field>
        <Field label="Pre-trade checklist (each item can be ticked per trade)" htmlFor="s-checklist" wide>
          <ListInput id="s-checklist" label="Checklist" value={s.checklist} onChange={(checklist) => patch({ checklist })} placeholder="Add a checklist item and press Enter" />
        </Field>
      </Section>

      <Card className="p-4">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <Checkbox
            checked={!!rules}
            onChange={(e) => patch({ propRules: e.target.checked ? PROP_TEMPLATES[0].rules : undefined })}
          />
          Prop firm evaluation rules
        </label>
        <p className="mb-3 mt-0.5 text-xs text-muted-foreground">Used by the prop evaluation simulator in Analytics.</p>
        {rules && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Template" htmlFor="p-template">
              <Select
                id="p-template"
                value=""
                onChange={(e) => {
                  const t = PROP_TEMPLATES[Number(e.target.value)];
                  if (t) patch({ propRules: { ...t.rules } });
                }}
              >
                <option value="">Apply a template...</option>
                {PROP_TEMPLATES.map((t, i) => (
                  <option key={t.label} value={i}>{t.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Account size ($)" htmlFor="p-size">
              <NumberInput id="p-size" value={rules.accountSize} onValue={(v) => setRules({ accountSize: v ?? 0 })} />
            </Field>
            <Field label="Profit target ($)" htmlFor="p-target">
              <NumberInput id="p-target" value={rules.profitTarget} onValue={(v) => setRules({ profitTarget: v ?? 0 })} />
            </Field>
            <Field label="Max trailing drawdown ($)" htmlFor="p-dd">
              <NumberInput id="p-dd" value={rules.maxTrailingDrawdown} onValue={(v) => setRules({ maxTrailingDrawdown: v ?? 0 })} />
            </Field>
            <Field label="Trailing mode" htmlFor="p-mode">
              <Select id="p-mode" value={rules.trailingMode} onChange={(e) => setRules({ trailingMode: e.target.value as PropRules["trailingMode"] })}>
                <option value="end-of-day">End of day</option>
                <option value="per-trade">After every trade</option>
              </Select>
            </Field>
            <Field label="Daily loss limit ($, optional)" htmlFor="p-dll">
              <NumberInput id="p-dll" value={rules.dailyLossLimit} onValue={(v) => setRules({ dailyLossLimit: v })} />
            </Field>
            <Field label="Consistency: best day max % of profit" htmlFor="p-cons">
              <NumberInput id="p-cons" value={rules.consistencyMaxDayPct} onValue={(v) => setRules({ consistencyMaxDayPct: v })} />
            </Field>
            <Field label="Minimum trading days" htmlFor="p-days">
              <NumberInput id="p-days" value={rules.minTradingDays} onValue={(v) => setRules({ minTradingDays: v })} />
            </Field>
            <label className="flex items-center gap-2 self-end pb-1.5 text-sm">
              <Checkbox checked={rules.lockAtStartingBalance} onChange={(e) => setRules({ lockAtStartingBalance: e.target.checked })} />
              Threshold locks at the starting balance
            </label>
          </div>
        )}
      </Card>

      <Section title="Notes">
        <Field label="Session notes" htmlFor="s-notes" wide>
          <Textarea id="s-notes" className="min-h-24" value={s.notes ?? ""} onChange={(e) => patch({ notes: e.target.value || undefined })} />
        </Field>
      </Section>

      <div className="sticky bottom-0 -mx-1 flex items-center justify-end gap-2 border-t border-border bg-background/95 px-1 py-3 backdrop-blur">
        {submitted && !validation.ok && <span role="alert" className="mr-auto text-sm text-destructive">Fix the highlighted fields to save.</span>}
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {isEdit ? "Save changes" : "Create session"}
        </Button>
      </div>
    </form>
  );
}
