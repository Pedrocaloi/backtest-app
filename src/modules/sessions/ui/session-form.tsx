"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, Checkbox, FieldError, Input, Label, Select, Textarea, ToggleChip } from "@/components/ui/controls";
import { ListInput } from "@/components/ui/list-input";
import { NumberInput } from "@/components/ui/number-input";
import { Segmented } from "@/components/ui/tabs";
import { NotFound, PageHeader, PageSkeleton } from "@/shared/ui/primitives";
import { newId, nowIso } from "@/shared/lib/id";
import { humanizeZodMessage } from "@/shared/lib/zod-messages";
import { useFailure } from "@/shared/ui/failure-dialog";
import { ValidationDialog, ValidationStatusButton } from "@/shared/ui/validation-dialog";
import { relatedContracts } from "@/modules/instruments/domain/instruments";
import { useInstruments } from "@/modules/instruments/ui/use-instruments";
import { PLATFORM_SUGGESTIONS, TIMEFRAME_SUGGESTIONS } from "@/modules/trades/domain/constants";
import { createDefaultSession, sessionForSave, validateSession } from "../domain/schema";
import { buildSessionIssues } from "../domain/session-issues";
import { sessionAnchors } from "./session-field-anchors";
import {
  ACCOUNT_TYPE_LABELS,
  CHART_TYPE_OPTIONS,
  SESSION_KIND_LABELS,
  PROP_TEMPLATES,
  RISK_MODEL_LABELS,
  SESSION_STATUS_LABELS,
  effectiveLogMode,
  riskValueUnit,
  sessionKind,
  type BacktestSession,
  type ChartType,
  type CrossTrading,
  type ForwardAccountType,
  type ForwardInfo,
  type LogMode,
  type SessionKind,
  type PropRules,
  type RiskModel,
  type SessionStatus,
} from "../domain/types";
import { saveSession, useSession, useSessions } from "../infrastructure/sessions.repo";

const DEFAULT_SLIPPAGE = createDefaultSession("", "").slippageTicksPerSide;

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card id={`sec-${id}`} tabIndex={-1} className="scroll-mt-16 p-4 outline-none">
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
  const [summaryOpen, setSummaryOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const savingRef = React.useRef(false);
  const failure = useFailure();
  const isEdit = !!initial;
  const allSessions = useSessions();
  const kind = sessionKind(s);
  const forward = s.forward ?? { accountType: "sim" as ForwardAccountType };
  const strategyNames = React.useMemo(
    () => [...new Set((allSessions ?? []).filter((x) => x.id !== s.id).map((x) => x.strategyName.trim()).filter(Boolean))].sort(),
    [allSessions, s.id],
  );

  const patch = (p: Partial<BacktestSession>) => setS((cur) => ({ ...cur, ...p }));
  const patchForward = (p: Partial<ForwardInfo>) => setS((cur) => ({ ...cur, forward: { ...(cur.forward ?? { accountType: "sim" }), ...p } }));
  /** Changes labels and filters only: stored trades are never touched. */
  function setKind(next: SessionKind) {
    setS((cur) => ({
      ...cur,
      kind: next,
      ...(next === "forward" ? { forward: cur.forward ?? { accountType: "sim" } } : {}),
      // Fills of a forward test already include slippage, so a new forward session starts at 0.
      ...(!isEdit ? { slippageTicksPerSide: next === "forward" ? 0 : cur.slippageTicksPerSide === 0 ? DEFAULT_SLIPPAGE : cur.slippageTicksPerSide } : {}),
    }));
  }
  /** What is saved: fields hidden by the current type are kept, so switching the type never deletes input. */
  const toSave = React.useMemo<BacktestSession>(() => sessionForSave(s), [s]);
  const validation = React.useMemo(() => validateSession(toSave), [toSave]);
  const err = (k: string) => {
    const m = submitted ? validation.errors[k] : undefined;
    return m ? humanizeZodMessage(m) : undefined;
  };
  const issues = React.useMemo(
    () => (submitted && !validation.ok ? buildSessionIssues(validation.errors, { anchorsFor: sessionAnchors }) : []),
    [submitted, validation],
  );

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
    // Synchronous in-flight guard: Enter can submit again before `saving` re-renders the button disabled.
    if (savingRef.current) return;
    setSubmitted(true);
    if (!validation.ok) {
      setSummaryOpen(true);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      await saveSession(toSave, { isNew: !isEdit });
      router.push(`/sessions/${s.id}`);
    } catch (error) {
      failure.report(error, "saving the session");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const rules = s.propRules;
  const setRules = (p: Partial<PropRules>) => rules && patch({ propRules: { ...rules, ...p } });
  const unit = riskValueUnit(s.riskModel);

  return (
    <>
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="flex flex-col gap-4"
      noValidate
    >
      <PageHeader title={isEdit ? `Edit ${initial.name}` : "New session"} description="Define the strategy under test, how it is risked and what it costs." />

      <Section id="general" title="General">
        <div className="sm:col-span-2 lg:col-span-3">
          <Label htmlFor="s-kind">Session type</Label>
          <Segmented<SessionKind>
            label="Session type"
            value={kind}
            onChange={setKind}
            options={[
              { value: "backtest", label: SESSION_KIND_LABELS.backtest },
              { value: "forward", label: SESSION_KIND_LABELS.forward },
            ]}
          />
          <p id="s-kind" className="mt-1 text-xs text-muted-foreground">
            {kind === "forward"
              ? "A forward test trades the strategy in real time on a sim, evaluation, funded or live account."
              : "A backtest replays the strategy on historical data."}{" "}
            Changing the type only changes labels and filters, never your trades.
          </p>
        </div>
        <Field label="Session name" htmlFor="s-name" error={err("name")}>
          <Input id="s-name" value={s.name} onChange={(e) => patch({ name: e.target.value })} aria-invalid={!!err("name")} placeholder="ES opening range, Q1 2024" />
        </Field>
        <Field label="Strategy name" htmlFor="s-strategy" error={err("strategyName")}>
          <Input id="s-strategy" list="s-strategy-list" value={s.strategyName} onChange={(e) => patch({ strategyName: e.target.value })} aria-invalid={!!err("strategyName")} aria-describedby="s-strategy-hint" />
          <datalist id="s-strategy-list">
            {strategyNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <p id="s-strategy-hint" className="mt-1 text-[11px] text-muted-foreground">Use the same strategy name as its backtest to compare them.</p>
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
        <Field label="Default trade logging" htmlFor="s-logmode">
          <Select id="s-logmode" value={effectiveLogMode(s)} onChange={(e) => patch({ defaultLogMode: e.target.value as LogMode })}>
            <option value="quick">Quick log</option>
            <option value="full">Full form</option>
          </Select>
          <p className="mt-1 text-[11px] text-muted-foreground">
            What the Log trade buttons open. Quick log saves the trade as open the moment you click, then you close it later. Forward tests default to Quick log, backtests to Full form.
          </p>
        </Field>
        <Field label="Tags" htmlFor="s-tags">
          <ListInput id="s-tags" label="Tags" value={s.tags} onChange={(tags) => patch({ tags })} />
        </Field>
        <Field label="Hypothesis" htmlFor="s-hyp" wide>
          <Textarea id="s-hyp" value={s.hypothesis ?? ""} onChange={(e) => patch({ hypothesis: e.target.value || undefined })} placeholder="What edge do you expect, and why should it exist?" />
        </Field>
      </Section>

      <Section id="market" title="Market & data">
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
        {kind === "backtest" && (
          <>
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
          </>
        )}
      </Section>

      {kind === "forward" && (
        <Section id="forward" title="Forward test account" description="Where the strategy is traded in real time.">
          <Field label="Account type" htmlFor="f-type" error={err("forward.accountType")}>
            <Select id="f-type" value={forward.accountType} onChange={(e) => patchForward({ accountType: e.target.value as ForwardAccountType })}>
              {Object.entries(ACCOUNT_TYPE_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </Select>
          </Field>
          <Field label="Broker / platform" htmlFor="f-broker">
            <Input id="f-broker" list="platforms" value={forward.broker ?? ""} onChange={(e) => patchForward({ broker: e.target.value || undefined })} placeholder="ATAS + Rithmic" />
            <datalist id="platforms">
              {PLATFORM_SUGGESTIONS.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </Field>
          <Field label="Account label" htmlFor="f-label">
            <Input id="f-label" value={forward.accountLabel ?? ""} onChange={(e) => patchForward({ accountLabel: e.target.value || undefined })} autoComplete="off" />
            <p className="mt-1 text-[11px] text-muted-foreground">A nickname. Never enter account numbers.</p>
          </Field>
          <Field label="Started on" htmlFor="f-from" error={err("forward.startedOn")}>
            <Input id="f-from" type="date" value={forward.startedOn ?? ""} onChange={(e) => patchForward({ startedOn: e.target.value || undefined })} />
          </Field>
          <Field label="Ended on" htmlFor="f-to" error={err("forward.endedOn")}>
            <Input id="f-to" type="date" value={forward.endedOn ?? ""} onChange={(e) => patchForward({ endedOn: e.target.value || undefined })} aria-invalid={!!err("forward.endedOn")} />
          </Field>
        </Section>
      )}

      <Section id="cross" title="Cross-trading" description="Analyze one contract and execute another of the same family, for example read the GC chart and trade MGC.">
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

      <Section id="risk" title="Risk & costs" description="Costs are applied per trade unless the trade overrides them. R multiples include costs.">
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
          {kind === "forward" && <p className="mt-1 text-[11px] text-muted-foreground">Keep this at 0 for a forward test: the fills already include slippage, and the app measures it from planned entries and stop exits.</p>}
        </Field>
        <Field label="Breakeven threshold (R)" htmlFor="s-be" error={err("breakevenThresholdR")}>
          <NumberInput id="s-be" value={s.breakevenThresholdR} onValue={(v) => patch({ breakevenThresholdR: v ?? 0 })} />
        </Field>
      </Section>

      <Section id="rules" title="Rules & checklist">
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

      <Card id="sec-prop" tabIndex={-1} className="scroll-mt-16 p-4 outline-none">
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
            <Field label="Account size ($)" htmlFor="p-size" error={err("propRules.accountSize")}>
              <NumberInput id="p-size" value={rules.accountSize} onValue={(v) => setRules({ accountSize: v ?? 0 })} aria-invalid={!!err("propRules.accountSize")} />
            </Field>
            <Field label="Profit target ($)" htmlFor="p-target" error={err("propRules.profitTarget")}>
              <NumberInput id="p-target" value={rules.profitTarget} onValue={(v) => setRules({ profitTarget: v ?? 0 })} aria-invalid={!!err("propRules.profitTarget")} />
            </Field>
            <Field label="Max trailing drawdown ($)" htmlFor="p-dd" error={err("propRules.maxTrailingDrawdown")}>
              <NumberInput id="p-dd" value={rules.maxTrailingDrawdown} onValue={(v) => setRules({ maxTrailingDrawdown: v ?? 0 })} aria-invalid={!!err("propRules.maxTrailingDrawdown")} />
            </Field>
            <Field label="Trailing mode" htmlFor="p-mode">
              <Select id="p-mode" value={rules.trailingMode} onChange={(e) => setRules({ trailingMode: e.target.value as PropRules["trailingMode"] })}>
                <option value="end-of-day">End of day</option>
                <option value="per-trade">After every trade</option>
              </Select>
            </Field>
            <Field label="Daily loss limit ($, optional)" htmlFor="p-dll" error={err("propRules.dailyLossLimit")}>
              <NumberInput id="p-dll" value={rules.dailyLossLimit} onValue={(v) => setRules({ dailyLossLimit: v })} aria-invalid={!!err("propRules.dailyLossLimit")} />
            </Field>
            <Field label="Consistency: best day max % of profit" htmlFor="p-cons" error={err("propRules.consistencyMaxDayPct")}>
              <NumberInput id="p-cons" value={rules.consistencyMaxDayPct} onValue={(v) => setRules({ consistencyMaxDayPct: v })} aria-invalid={!!err("propRules.consistencyMaxDayPct")} />
            </Field>
            <Field label="Minimum trading days" htmlFor="p-days" error={err("propRules.minTradingDays")}>
              <NumberInput id="p-days" value={rules.minTradingDays} onValue={(v) => setRules({ minTradingDays: v })} aria-invalid={!!err("propRules.minTradingDays")} />
            </Field>
            <label className="flex items-center gap-2 self-end pb-1.5 text-sm">
              <Checkbox checked={rules.lockAtStartingBalance} onChange={(e) => setRules({ lockAtStartingBalance: e.target.checked })} />
              Threshold locks at the starting balance
            </label>
          </div>
        )}
      </Card>

      <Section id="notes" title="Notes">
        <Field label="Session notes" htmlFor="s-notes" wide>
          <Textarea id="s-notes" className="min-h-24" value={s.notes ?? ""} onChange={(e) => patch({ notes: e.target.value || undefined })} />
        </Field>
      </Section>

      <div className="sticky bottom-0 -mx-1 flex items-center justify-end gap-2 border-t border-border bg-background/95 px-1 py-3 backdrop-blur">
        {submitted && !validation.ok && <ValidationStatusButton count={Object.keys(validation.errors).length} onClick={() => setSummaryOpen(true)} />}
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {isEdit ? "Save changes" : "Create session"}
        </Button>
      </div>
    </form>
    <ValidationDialog open={summaryOpen && issues.length > 0} title="This session can't be saved yet" issues={issues} onClose={() => setSummaryOpen(false)} />
    </>
  );
}
