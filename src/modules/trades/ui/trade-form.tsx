"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Textarea, ToggleChip } from "@/components/ui/controls";
import { ListInput } from "@/components/ui/list-input";
import { NumberInput } from "@/components/ui/number-input";
import { Segmented } from "@/components/ui/tabs";
import { NotFound, PageHeader, PageSkeleton } from "@/shared/ui/primitives";
import { newId, nowIso, todayLocalDate } from "@/shared/lib/id";
import { useInstruments } from "@/modules/instruments/ui/use-instruments";
import { analyzeTrades } from "@/modules/analytics/domain/analyzed";
import { useNowDate, useNowIso } from "@/shared/lib/use-market-now";
import { humanizeZodMessage } from "@/shared/lib/zod-messages";
import { useFailure } from "@/shared/ui/failure-dialog";
import { focusFieldAfterDialog } from "@/shared/lib/focus-field";
import { ValidationDialog, ValidationStatusButton, type ValidationBanner } from "@/shared/ui/validation-dialog";
import { sessionKind, type BacktestSession, type LogMode } from "@/modules/sessions/domain/types";
import { useSession } from "@/modules/sessions/infrastructure/sessions.repo";
import {
  CONFIDENCE_OPTIONS,
  DAY_TYPE_OPTIONS,
  EMOTIONAL_STATE_OPTIONS,
  ENTRY_TYPE_OPTIONS,
  EXIT_REASON_CHOICES,
  EXIT_REASON_OPTIONS,
  HTF_BIAS_OPTIONS,
  KEY_LEVEL_OPTIONS,
  LOCATION_VS_VALUE_OPTIONS,
  LOCATION_VS_VWAP_OPTIONS,
  MARKET_CONDITION_OPTIONS,
  MARKET_SESSION_OPTIONS,
  NEWS_EVENT_OPTIONS,
  NEWS_NAME_SUGGESTIONS,
  NEWS_TYPE_OPTIONS,
  OPEN_TYPE_OPTIONS,
  ORDER_FLOW_SIGNAL_OPTIONS,
  POST_EXIT_OPTIONS,
  SETUP_GRADE_OPTIONS,
  TIMEFRAME_SUGGESTIONS,
} from "../domain/constants";
import { partitionImages } from "../domain/image-rules";
import { planTradeSave } from "../domain/save-plan";
import { classifyMarketSession, datePart, marketTimeNow } from "../domain/market-time";
import { detectBrowserTimeZone } from "../domain/time-zone";
import { buildTimeZoneBanner, buildTradeIssues, tickHintFor, tradeFieldHints } from "../domain/trade-issues";
import { deriveMainExitReason, planNudges, suggestLegReason } from "../domain/plan";
import { buildQuickExit, quickExitBlocker, type QuickExitKind } from "../domain/quick-exit";
import type { AttachmentStage, Confidence, Direction, ExitLeg, Trade } from "../domain/types";
import { tradeWarnings, validateTrade } from "../domain/validation";
import {
  addAttachment,
  removeAttachment,
  saveTrade,
  updateAttachmentStage,
  useAttachments,
  useMistakeValues,
  useSetupNames,
  useTrade,
  useTrades,
} from "../infrastructure/trades.repo";
import { Collapsible, DateTimeInput, F, ImageDropZone, MistakesPicker, OptionSelect, StageSelect, Thumb, type PendingImage } from "./trade-form-parts";
import { QuickLogCard } from "./trade-form-quick";
import { TradePreview } from "./trade-preview";
import { tradeAnchors } from "./trade-field-anchors";
import { chartSnapshotOf, relatedContracts, type InstrumentSpec } from "@/modules/instruments/domain/instruments";

/* -------------------------------------------------------------------------- */
/* Draft helpers                                                               */
/* -------------------------------------------------------------------------- */

/** Draft = a Trade whose required numbers may be NaN while the user has not typed them yet. */
type Draft = Trade;

const fin = (n: number | undefined): number | undefined => (n !== undefined && Number.isFinite(n) ? n : undefined);

function snapshotOf(inst: InstrumentSpec | undefined, fallback?: Trade["instrumentSnapshot"]) {
  return inst ? { tickSize: inst.tickSize, tickValue: inst.tickValue } : (fallback ?? { tickSize: 0.25, tickValue: 12.5 });
}

/** Cross-trading fields for a draft: the analyzed contract and its frozen snapshot, or both cleared. */
function chartFields(chartSymbol: string | undefined, symbol: string, instruments: InstrumentSpec[], fallback?: Trade["chartInstrumentSnapshot"]) {
  if (!chartSymbol || chartSymbol === symbol) return { chartSymbol: undefined, chartInstrumentSnapshot: undefined };
  const inst = instruments.find((i) => i.symbol === chartSymbol);
  return { chartSymbol, chartInstrumentSnapshot: inst ? chartSnapshotOf(inst) : fallback };
}

function blankDraft(session: BacktestSession, instruments: InstrumentSpec[], previous: Trade | undefined, nowStamp: string, live: boolean): Draft {
  const cross = session.crossTrading?.enabled ? session.crossTrading : undefined;
  const symbol = cross && session.instruments.includes(cross.executionSymbol)
    ? cross.executionSymbol
    : previous?.symbol && session.instruments.includes(previous.symbol)
      ? previous.symbol
      : session.defaultSymbol;
  const inst = instruments.find((i) => i.symbol === symbol);
  const baseDate = previous ? datePart(previous.entryTime) : (session.dataFrom ?? todayLocalDate());
  // Live logging (forward tests and quick log) defaults to now in exchange-local time.
  const entryTime = live ? marketTimeNow() : `${baseDate}T09:30`;
  return {
    id: newId(),
    sessionId: session.id,
    tradeNumber: 0,
    symbol,
    instrumentSnapshot: snapshotOf(inst, previous?.instrumentSnapshot),
    ...chartFields(cross?.chartSymbol, symbol, instruments),
    direction: "long",
    entryTime,
    timeframe: previous?.timeframe ?? session.timeframes[0],
    entryPrice: NaN,
    contracts: NaN,
    entryType: "market",
    stopLoss: NaN,
    exits: [],
    setup: previous?.setup ?? "",
    setupGrade: previous?.setupGrade ?? "B",
    checklistMet: [],
    marketSession: classifyMarketSession(entryTime),
    marketCondition: previous?.marketCondition ?? "range",
    dayType: previous?.dayType,
    openType: previous?.openType,
    htfBias: previous?.htfBias ?? "neutral",
    keyLevels: [],
    orderFlowSignals: [],
    newsEvent: "none",
    followedPlan: true,
    mistakes: [],
    confidence: 3,
    exitReason: "manual",
    tags: [],
    createdAt: nowStamp,
    updatedAt: nowStamp,
  };
}

/** Strip empty optionals before validation/saving. */
function normalize(d: Draft): Draft {
  const clean = (s: string | undefined) => (s && s.trim() ? s.trim() : undefined);
  const crossOn = !!d.chartSymbol && d.chartSymbol !== d.symbol && !!d.chartInstrumentSnapshot;
  return {
    ...d,
    chartSymbol: crossOn ? d.chartSymbol : undefined,
    chartInstrumentSnapshot: crossOn ? d.chartInstrumentSnapshot : undefined,
    timeframe: clean(d.timeframe),
    entryTrigger: clean(d.entryTrigger),
    newsName: d.newsEvent === "none" ? undefined : clean(d.newsName),
    notes: clean(d.notes),
    setup: d.setup.trim(),
    exitTime: clean(d.exitTime),
    exits: d.exits.map((e) => ({ ...e, time: clean(e.time) })),
  };
}

/* -------------------------------------------------------------------------- */
/* Page wrapper: loads everything the form needs                               */
/* -------------------------------------------------------------------------- */

export function TradeFormPage({ sessionId, tradeId, initialMode, close = false }: { sessionId?: string; tradeId?: string; initialMode?: LogMode; close?: boolean }) {
  const existing = useTrade(tradeId);
  const effectiveSessionId = sessionId ?? (existing ? existing.sessionId : undefined);
  const session = useSession(effectiveSessionId);
  const trades = useTrades({ sessionId: effectiveSessionId });
  const instruments = useInstruments();

  if (tradeId && existing === null) return <NotFound what="Trade" backHref="/sessions" backLabel="Back to sessions" />;
  if (session === null) return <NotFound what="Session" backHref="/sessions" backLabel="Back to sessions" />;
  if (!session || !trades || !instruments || (tradeId && !existing)) return <PageSkeleton rows={4} />;
  return <TradeForm key={tradeId ?? "new"} session={session} trades={trades} instruments={instruments} existing={existing ?? null} initialMode={initialMode} close={close} />;
}

/* -------------------------------------------------------------------------- */
/* Form                                                                        */
/* -------------------------------------------------------------------------- */

function TradeForm({
  session,
  trades,
  instruments,
  existing,
  initialMode,
  close,
}: {
  session: BacktestSession;
  trades: Trade[];
  instruments: InstrumentSpec[];
  existing: Trade | null;
  initialMode?: LogMode;
  close: boolean;
}) {
  const router = useRouter();
  const isEdit = !!existing;
  const forward = sessionKind(session) === "forward";
  /** Close flow: an open trade opened from "Close trade" lands on the exits with everything else collapsed. */
  const closeFlow = close && !!existing && existing.exits.length === 0;
  const [mode, setModeState] = React.useState<LogMode>(isEdit ? "full" : (initialMode ?? "full"));
  const quick = !isEdit && mode === "quick";
  const lastTrade = React.useMemo(
    () => [...trades].sort((a, b) => b.tradeNumber - a.tradeNumber)[0],
    [trades],
  );
  const [d, setD] = React.useState<Draft>(() => {
    if (existing) {
      // A planned trade that is still open has no exit reason yet: never let a stored "manual" read as an early exit.
      const base: Draft = existing.plan && existing.exits.length === 0 && existing.exitReason === "manual" ? { ...existing, exitReason: "unset" } : existing;
      return closeFlow && forward && !existing.exitTime ? { ...base, exitTime: marketTimeNow() } : base;
    }
    return blankDraft(session, instruments, lastTrade, nowIso(), forward || initialMode === "quick");
  });
  const [sessionTouched, setSessionTouched] = React.useState(isEdit);
  const [submitted, setSubmitted] = React.useState(false);
  const [summaryOpen, setSummaryOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  /** In-flight guard that is true synchronously (state is not): blocks a second submit before the buttons re-render disabled. */
  const savingRef = React.useRef(false);
  /** The trade as stored by this form's first successful save; null until then (and again after "Save & next"). */
  const storedRef = React.useRef<Trade | null>(null);
  const failure = useFailure();
  const now = useNowDate();
  const [flash, setFlash] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<PendingImage[]>([]);
  const [outcomeMode, setOutcomeMode] = React.useState<"closed" | "open">(closeFlow ? "closed" : existing && existing.exits.length === 0 ? "open" : "closed");
  /** Quick log always saves an open trade, whatever the full form's outcome toggle says. */
  const effectiveOutcome = quick ? "open" : outcomeMode;
  const nowStampIso = useNowIso();
  const [crossOn, setCrossOn] = React.useState<boolean>(() => !!d.chartSymbol && d.chartSymbol !== d.symbol);
  const setupNames = useSetupNames();
  const knownMistakes = useMistakeValues();
  const existingAttachments = useAttachments(existing?.id);
  const firstFieldRef = React.useRef<HTMLSelectElement>(null);

  const patch = React.useCallback((p: Partial<Draft>) => setD((cur) => ({ ...cur, ...p })), []);

  const storedPlan = existing?.plan;
  const normalized = React.useMemo(() => {
    if (effectiveOutcome === "open") return normalize({ ...d, exits: [], exitTime: undefined, postExit: undefined });
    // Trades with a plan: an unset main reason takes the reason every leg shares.
    return normalize(storedPlan ? { ...d, exitReason: deriveMainExitReason(d.exitReason, d.exits) } : d);
  }, [d, effectiveOutcome, storedPlan]);
  const nudges = planNudges({
    plan: storedPlan,
    direction: d.direction,
    stopLoss: d.stopLoss,
    exitReason: normalized.exitReason,
    closed: outcomeMode === "closed" && d.exits.length > 0,
    tickSize: d.instrumentSnapshot.tickSize,
    nowIso: nowStampIso,
  });
  /** Stage a new screenshot gets: entry while the trade is open, result in the close flow, otherwise untagged. */
  const defaultStage: AttachmentStage | undefined = effectiveOutcome === "open" ? "entry" : closeFlow ? "result" : undefined;
  const validation = React.useMemo(() => validateTrade(normalized), [normalized]);
  const warnings = React.useMemo(
    () => (Number.isFinite(d.entryPrice) && Number.isFinite(d.stopLoss) ? tradeWarnings(normalized) : []),
    [normalized, d.entryPrice, d.stopLoss],
  );
  const msg = (k: string): string | undefined => {
    if (!submitted) return undefined;
    const m = validation.errors[k];
    return m ? humanizeZodMessage(m) : undefined;
  };
  const browserTimeZone = React.useMemo(() => detectBrowserTimeZone(), []);
  /** Hints under an inline error: the same ones the validation dialog lists. */
  const hintsFor = (k: string): string[] | undefined => {
    const m = submitted ? validation.errors[k] : undefined;
    return m ? tradeFieldHints(k, m, normalized, { now, browserTimeZone, quick }) : undefined;
  };
  /** Soft warning for a field (off the tick grid), with the nearest valid prices. */
  const warn = (field: string) => {
    const w = warnings.find((x) => x.field === field)?.message;
    if (!w) return undefined;
    const near = tickHintFor(field, normalized);
    return near ? `${w}. ${near}` : w;
  };
  const issues = React.useMemo(
    () =>
      submitted && !validation.ok
        ? buildTradeIssues(validation.errors, normalized, { now, browserTimeZone, quick, anchorsFor: (path, section) => tradeAnchors(path, section, quick) })
        : [],
    [submitted, validation, normalized, now, browserTimeZone, quick],
  );
  const errorSections = new Set(issues.map((i) => i.sectionId));
  /** The time-zone case (entry later than now in New York) is explained once, above the rows, with a fix for the entry time. */
  const timeZoneBanner = submitted && !validation.ok ? buildTimeZoneBanner(validation.errors, normalized, { now, browserTimeZone }) : null;
  const dialogBanner: ValidationBanner | null = timeZoneBanner
    ? {
        title: timeZoneBanner.title,
        lines: timeZoneBanner.lines,
        actions: [
          {
            key: "go-to-entry",
            label: "Go to entry time",
            onClick: () => {
              setSummaryOpen(false);
              focusFieldAfterDialog(tradeAnchors("entryTime", "basics", quick));
            },
          },
          ...(timeZoneBanner.shift ? [{ key: "use-shifted", label: timeZoneBanner.shift.label, onClick: () => applyShiftedEntry(timeZoneBanner.shift!.entryTime) }] : []),
        ],
      }
    : null;

  const equity = React.useMemo(() => {
    const others = trades.filter((t) => t.id !== d.id);
    const rows = analyzeTrades(others, [session]);
    return session.startingBalance + rows.reduce((s, r) => s + r.m.netPnl, 0);
  }, [trades, session, d.id]);

  /* ---- paste + files ---- */
  const addFiles = React.useCallback(
    (files: File[], stage?: AttachmentStage) => {
      const { accepted, rejected } = partitionImages(files);
      // The failure dialog explains the first rejected file (not an image, or over 15 MB); the others are skipped the same way.
      if (rejected.length > 0) failure.report(rejected[0], "adding the screenshot");
      if (accepted.length === 0) return;
      setPending((p) => [...p, ...accepted.map((blob) => ({ id: newId(), blob, caption: "", ...(stage ? { stage } : {}) }))]);
    },
    [failure],
  );
  const addPasted = React.useCallback((files: File[]) => addFiles(files, defaultStage), [addFiles, defaultStage]);
  React.useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.items ?? [])].filter((i) => i.kind === "file" && i.type.startsWith("image/")).map((i) => i.getAsFile()).filter((f): f is File => !!f);
      if (files.length > 0) {
        e.preventDefault();
        addPasted(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addPasted]);

  /* ---- close flow: land on the exits ---- */
  React.useEffect(() => {
    if (closeFlow) document.getElementById("sec-exits")?.scrollIntoView({ block: "start" });
  }, [closeFlow]);

  /* ---- quick / full switch keeps the same draft ---- */
  function setMode(next: LogMode) {
    setModeState(next);
    const url = new URL(window.location.href);
    if (next === "quick") url.searchParams.set("mode", "quick");
    else url.searchParams.delete("mode");
    window.history.replaceState(null, "", url);
  }

  /* ---- field handlers ---- */
  function setEntryTime(v: string | undefined) {
    const t = v ?? "";
    patch({ entryTime: t, ...(sessionTouched || !v ? {} : { marketSession: classifyMarketSession(t) }) });
  }
  /** "Use HH:MM (New York)" in the validation dialog: sets the entry, re-validates, and closes the dialog when nothing else is wrong. */
  function applyShiftedEntry(entryTime: string) {
    setEntryTime(entryTime);
    if (validateTrade({ ...normalized, entryTime }).ok) setSummaryOpen(false);
    // The opener button unmounts once validation passes: move focus to the entry time field.
    focusFieldAfterDialog(tradeAnchors("entryTime", "basics", quick));
  }
  function setSymbol(symbol: string) {
    const inst = instruments.find((i) => i.symbol === symbol);
    // Keep the analyzed contract only while it is still in the same family as the executed one.
    const keepChart = crossOn && d.chartSymbol !== undefined && relatedContracts(symbol, instruments).includes(d.chartSymbol);
    patch({
      symbol,
      instrumentSnapshot: snapshotOf(inst, d.instrumentSnapshot),
      ...(keepChart ? {} : { chartSymbol: undefined, chartInstrumentSnapshot: undefined }),
    });
    if (crossOn && !keepChart) setCrossOn(false);
  }
  function toggleCross(on: boolean) {
    setCrossOn(on);
    if (!on) {
      patch({ chartSymbol: undefined, chartInstrumentSnapshot: undefined });
      return;
    }
    const preferred = session.crossTrading?.enabled ? session.crossTrading.chartSymbol : undefined;
    const related = relatedContracts(d.symbol, instruments);
    const chart = preferred && related.includes(preferred) ? preferred : related[0];
    patch(chartFields(chart, d.symbol, instruments, d.chartInstrumentSnapshot));
  }
  function setChartSymbol(chartSymbol: string) {
    patch(chartFields(chartSymbol, d.symbol, instruments, d.chartInstrumentSnapshot));
  }
  function setLeg(i: number, p: Partial<ExitLeg>) {
    patch({
      exits: d.exits.map((e, idx) => {
        if (idx !== i) return e;
        const next = { ...e, ...p };
        // Planned trades: a leg priced exactly at the current stop / target gets that reason unless one is already set.
        if (storedPlan && p.price !== undefined && next.reason === undefined) {
          const suggested = suggestLegReason(p.price, fin(d.stopLoss), fin(d.takeProfit));
          if (suggested) next.reason = suggested;
        }
        return next;
      }),
    });
  }
  function addLeg() {
    const used = d.exits.reduce((s, e) => s + (Number.isFinite(e.contracts) ? e.contracts : 0), 0);
    const remaining = Number.isFinite(d.contracts) ? Math.max(1, d.contracts - used) : NaN;
    patch({ exits: [...d.exits, { price: NaN, contracts: remaining, ...(closeFlow && d.exitTime ? { time: d.exitTime } : {}) }] });
  }
  function quickExit(kind: QuickExitKind) {
    const exits = buildQuickExit({ kind, stopLoss: fin(d.stopLoss), takeProfit: fin(d.takeProfit), contracts: fin(d.contracts), exits: d.exits });
    if (exits) {
      // The close flow stamps the exit with the time it was clicked (forward tests default it to now).
      if (!exits[0].time && d.exitTime) exits[0] = { ...exits[0], time: d.exitTime };
      patch({ exits, exitReason: kind });
    }
  }
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  /* ---- save ---- */
  async function submit(next: boolean) {
    // Synchronous in-flight guard: Ctrl+Enter and a fast double click reach here before `saving` re-renders the buttons disabled.
    if (savingRef.current) return;
    setSubmitted(true);
    const finalTrade = normalized;
    const v = validateTrade(finalTrade);
    if (!v.ok) {
      setSummaryOpen(true);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      // After the first successful save the trade exists: a retry (say, after a screenshot failed) updates it
      // instead of inserting a second one with a new number.
      const plan = planTradeSave(finalTrade, { isEdit, saved: storedRef.current });
      const stored = await saveTrade(plan.trade, { isNew: plan.isNew });
      storedRef.current = stored;
      // Each screenshot leaves `pending` as soon as it is stored, so a retry never attaches it twice.
      for (const p of pending) {
        await addAttachment(stored.id, p.blob, p.caption.trim() || undefined, p.stage);
        setPending((list) => list.filter((x) => x.id !== p.id));
      }
      if (next) {
        storedRef.current = null;
        const fresh = blankDraft(session, instruments, stored, nowIso(), forward || quick);
        setD(fresh);
        setCrossOn(!!fresh.chartSymbol);
        setSubmitted(false);
        setOutcomeMode("closed");
        setSessionTouched(false);
        setFlash(`Saved trade #${stored.tradeNumber}. Ready for the next one.`);
        window.scrollTo({ top: 0, behavior: "smooth" });
        firstFieldRef.current?.focus();
      } else {
        router.push(quick ? `/sessions/${session.id}` : `/trades/${stored.id}`);
      }
    } catch (error) {
      failure.report(error, closeFlow ? "closing the trade" : "saving the trade");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const symbolChoices = session.instruments.includes(d.symbol) ? session.instruments : [d.symbol, ...session.instruments];
  const relatedChoices = relatedContracts(d.symbol, instruments);
  const chartChoices = d.chartSymbol && !relatedChoices.includes(d.chartSymbol) ? [d.chartSymbol, ...relatedChoices] : relatedChoices;
  const chartTickWarning =
    crossOn && d.chartInstrumentSnapshot && d.chartInstrumentSnapshot.tickSize !== d.instrumentSnapshot.tickSize
      ? "Tick sizes differ (" + d.chartInstrumentSnapshot.tickSize + " analyzed vs " + d.instrumentSnapshot.tickSize + " executed): check that prices fit the executed tick grid."
      : undefined;
  const legTotal = d.exits.reduce((s, e) => s + (Number.isFinite(e.contracts) ? e.contracts : 0), 0);

  return (
    <>
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          void submit(e.shiftKey);
        }
      }}
    >
      <PageHeader
        title={closeFlow ? `Close trade #${existing.tradeNumber}` : isEdit ? `Edit trade #${existing.tradeNumber}` : quick ? "Quick log" : "Log a trade"}
        description={`${session.name}. ${quick ? "Saves as an open trade and freezes your plan. Close it later from Open trades." : "Ctrl+Enter saves, Ctrl+Shift+Enter saves and starts the next trade."}`}
        actions={
          !isEdit ? (
            <Segmented<LogMode>
              label="Logging mode"
              value={mode}
              onChange={setMode}
              options={[
                { value: "quick", label: "Quick log" },
                { value: "full", label: "Full form" },
              ]}
            />
          ) : undefined
        }
      />
      {nudges.length > 0 && (
        <div role="status" className="mb-3 flex flex-col gap-1 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
          {nudges.map((n) => (
            <p key={n}>{n}</p>
          ))}
        </div>
      )}
      {flash && (
        <p role="status" className="mb-3 rounded-md border border-pos/40 bg-pos/10 px-3 py-2 text-sm">
          {flash}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {quick ? (
          <div className="min-w-0">
            <QuickLogCard
              draft={d}
              patch={patch}
              session={session}
              symbolChoices={symbolChoices}
              chartChoices={chartChoices}
              crossOn={crossOn}
              chartHint={chartTickWarning}
              setupNames={setupNames ?? []}
              pending={pending}
              onSymbol={setSymbol}
              onChartSymbol={setChartSymbol}
              onEntryTime={setEntryTime}
              onFiles={(files) => addFiles(files, "entry")}
              onRemovePending={(id) => setPending((list) => list.filter((x) => x.id !== id))}
              msg={msg}
              hints={hintsFor}
              warn={warn}
            />
          </div>
        ) : (
        <div className="flex min-w-0 flex-col gap-3">
          <Collapsible id="sec-basics" title="1. Basics" defaultOpen={!closeFlow} forceOpen={errorSections.has("basics")}>
            <F label="Symbol" htmlFor="t-symbol" error={msg("symbol")}>
              <select
                id="t-symbol"
                ref={firstFieldRef}
                value={d.symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="h-8 w-full cursor-pointer rounded-md border border-input bg-transparent px-2.5 pr-7 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                {symbolChoices.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </F>
            <div className="col-span-2 flex flex-col gap-1 md:col-span-3">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={crossOn} disabled={!crossOn && relatedChoices.length === 0} onChange={(e) => toggleCross(e.target.checked)} />
                Analyzed on a different contract
              </label>
              {relatedChoices.length === 0 && !crossOn && (
                <p className="text-[11px] text-muted-foreground">No other contract of the same family as {d.symbol}. Give a custom instrument a family in Settings to cross-trade it.</p>
              )}
            </div>
            {crossOn && (
              <F label="Analyzed on" htmlFor="t-chart-symbol" hint={chartTickWarning ?? "Prices are the ones read on the analyzed chart. P&L uses the executed contract."}>
                <select
                  id="t-chart-symbol"
                  value={d.chartSymbol ?? ""}
                  onChange={(e) => setChartSymbol(e.target.value)}
                  className="h-8 w-full cursor-pointer rounded-md border border-input bg-transparent px-2.5 pr-7 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  {chartChoices.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </F>
            )}
            <F label="Direction" htmlFor="t-dir">
              <Segmented<Direction>
                label="Direction"
                value={d.direction}
                onChange={(direction) => patch({ direction })}
                options={[{ value: "long", label: "Long" }, { value: "short", label: "Short" }]}
              />
            </F>
            <F label="Entry time (exchange-local)" htmlFor="t-entry-time" error={msg("entryTime")} errorHints={hintsFor("entryTime")}>
              <DateTimeInput id="t-entry-time" kind="entry" value={d.entryTime} onChange={setEntryTime} invalid={!!msg("entryTime")} />
            </F>
            <F label="Timeframe" htmlFor="t-tf">
              <Input id="t-tf" list="t-tf-list" value={d.timeframe ?? ""} onChange={(e) => patch({ timeframe: e.target.value })} />
              <datalist id="t-tf-list">
                {[...new Set([...session.timeframes, ...TIMEFRAME_SUGGESTIONS])].map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </F>
            <F label="Market session" htmlFor="t-msession" hint="Detected from the entry time; change it to override.">
              <OptionSelect
                id="t-msession"
                value={d.marketSession}
                options={MARKET_SESSION_OPTIONS}
                onChange={(v) => {
                  if (v) {
                    setSessionTouched(true);
                    patch({ marketSession: v });
                  }
                }}
              />
            </F>
          </Collapsible>

          <Collapsible id="sec-entry" title="2. Entry & risk" defaultOpen={!closeFlow} forceOpen={errorSections.has("entry")}>
            <F label="Entry price" htmlFor="t-entry" error={msg("entryPrice")} errorHints={hintsFor("entryPrice")} hint={warn("entryPrice")}>
              <NumberInput id="t-entry" value={fin(d.entryPrice)} onValue={(v) => patch({ entryPrice: v ?? NaN })} aria-invalid={!!msg("entryPrice")} />
            </F>
            {(sessionKind(session) === "forward" || d.plannedEntryPrice !== undefined) && (
              <F label="Planned entry (optional)" htmlFor="t-planned" error={msg("plannedEntryPrice")} hint="The price your plan called for. Lets the app measure entry slippage.">
                <NumberInput id="t-planned" value={d.plannedEntryPrice} onValue={(v) => patch({ plannedEntryPrice: v })} aria-invalid={!!msg("plannedEntryPrice")} />
              </F>
            )}
            <F label="Stop loss" htmlFor="t-stop" error={msg("stopLoss")} errorHints={hintsFor("stopLoss")} hint={warn("stopLoss")}>
              <NumberInput id="t-stop" value={fin(d.stopLoss)} onValue={(v) => patch({ stopLoss: v ?? NaN })} aria-invalid={!!msg("stopLoss")} />
            </F>
            <F label="Take profit (optional)" htmlFor="t-target" error={msg("takeProfit")} errorHints={hintsFor("takeProfit")} hint={warn("takeProfit")}>
              <NumberInput id="t-target" value={d.takeProfit} onValue={(v) => patch({ takeProfit: v })} aria-invalid={!!msg("takeProfit")} />
            </F>
            <F label="Contracts" htmlFor="t-contracts" error={msg("contracts")}>
              <NumberInput id="t-contracts" value={fin(d.contracts)} onValue={(v) => patch({ contracts: v ?? NaN })} aria-invalid={!!msg("contracts")} />
            </F>
            <F label="Entry type" htmlFor="t-etype">
              <OptionSelect id="t-etype" value={d.entryType} options={ENTRY_TYPE_OPTIONS} onChange={(v) => v && patch({ entryType: v })} />
            </F>
            <div className="text-xs text-muted-foreground">
              Tick size {d.instrumentSnapshot.tickSize}, tick value ${d.instrumentSnapshot.tickValue} (frozen on the trade).
            </div>
          </Collapsible>

          <Collapsible id="sec-exits" title="3. Exits" hint={outcomeMode === "open" ? "open trade" : `${legTotal}/${Number.isFinite(d.contracts) ? d.contracts : "?"} contracts`} defaultOpen forceOpen={errorSections.has("exits")}>
            <div className="col-span-2 flex flex-wrap items-center gap-3 md:col-span-3">
              <Segmented
                label="Trade state"
                value={outcomeMode}
                onChange={setOutcomeMode}
                options={[{ value: "closed", label: "Closed" }, { value: "open", label: "Still open" }]}
              />
              <p className="text-xs text-muted-foreground">Open trades are stored but excluded from every statistic until they have exits that add up to the position size.</p>
            </div>
            {outcomeMode === "closed" && (
              <>
                <div className="col-span-2 flex flex-col gap-2 md:col-span-3">
                  {d.exits.map((leg, i) => (
                    <div key={i} className="grid grid-cols-2 items-start gap-2 rounded-lg border border-border p-2 md:grid-cols-[1fr_5rem_1.4fr_1fr_auto]">
                      <F label={`Leg ${i + 1} price`} htmlFor={`leg-price-${i}`} error={msg(`exits.${i}.price`)} errorHints={hintsFor(`exits.${i}.price`)} hint={warn(`exits.${i}.price`)}>
                        <NumberInput id={`leg-price-${i}`} value={fin(leg.price)} onValue={(v) => setLeg(i, { price: v ?? NaN })} aria-invalid={!!msg(`exits.${i}.price`)} />
                      </F>
                      <F label="Contracts" htmlFor={`leg-qty-${i}`} error={msg(`exits.${i}.contracts`)}>
                        <NumberInput id={`leg-qty-${i}`} value={fin(leg.contracts)} onValue={(v) => setLeg(i, { contracts: v ?? NaN })} aria-invalid={!!msg(`exits.${i}.contracts`)} />
                      </F>
                      <F label="Time" htmlFor={`leg-time-${i}`} error={msg(`exits.${i}.time`)} errorHints={hintsFor(`exits.${i}.time`)}>
                        <DateTimeInput id={`leg-time-${i}`} value={leg.time} onChange={(time) => setLeg(i, { time })} invalid={!!msg(`exits.${i}.time`)} />
                      </F>
                      <F label="Reason" htmlFor={`leg-reason-${i}`}>
                        <OptionSelect id={`leg-reason-${i}`} value={leg.reason} options={EXIT_REASON_CHOICES} allowEmpty onChange={(reason) => setLeg(i, { reason })} />
                      </F>
                      <Button type="button" variant="ghost" size="icon-sm" className="mt-5" aria-label={`Remove exit leg ${i + 1}`} onClick={() => patch({ exits: d.exits.filter((_, idx) => idx !== i) })}>
                        <Trash2 />
                      </Button>
                    </div>
                  ))}
                  {msg("exits") && (
                    <div role="alert" className="text-xs">
                      <p className="text-destructive">{msg("exits")}</p>
                      {hintsFor("exits")?.map((h) => (
                        <p key={h} className="mt-1 text-[11px] text-muted-foreground">
                          {h}
                        </p>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button id="t-add-leg" type="button" variant="outline" size="sm" onClick={addLeg}>
                      <Plus data-icon="inline-start" />
                      Add exit leg
                    </Button>
                    {(["stop", "target"] as const).map((kind) => {
                      const blocker = quickExitBlocker({ kind, stopLoss: fin(d.stopLoss), takeProfit: fin(d.takeProfit), contracts: fin(d.contracts) });
                      return (
                        <Button
                          key={kind}
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={blocker !== null}
                          title={blocker ?? (kind === "stop" ? "Replace the exits with one leg: full size at the stop" : "Replace the exits with one leg: full size at the take profit")}
                          onClick={() => quickExit(kind)}
                        >
                          {kind === "stop" ? "Stopped out" : "Target hit"}
                        </Button>
                      );
                    })}
                  </div>
                </div>
                <F label="Overall exit time (optional)" htmlFor="t-exit-time" error={msg("exitTime")} errorHints={hintsFor("exitTime")} hint="Defaults to the last leg time.">
                  <DateTimeInput id="t-exit-time" value={d.exitTime} onChange={(exitTime) => patch({ exitTime })} invalid={!!msg("exitTime")} />
                </F>
                <F label="Main exit reason" htmlFor="t-exit-reason">
                  <OptionSelect id="t-exit-reason" value={d.exitReason} options={storedPlan || d.exitReason === "unset" ? EXIT_REASON_OPTIONS : EXIT_REASON_CHOICES} onChange={(v) => v && patch({ exitReason: v })} />
                </F>
                <F label="After I exited, price..." htmlFor="t-post-exit" hint="Feeds the stopped-then-target and early-exit KPIs." highlight={closeFlow}>
                  <OptionSelect id="t-post-exit" value={d.postExit} options={POST_EXIT_OPTIONS} allowEmpty onChange={(postExit) => patch({ postExit })} />
                </F>
                <div className="col-span-2 md:col-span-3">
                  <ImageDropZone label="Result screenshot" onFiles={(files) => addFiles(files, "result")} />
                </div>
              </>
            )}
          </Collapsible>

          <Collapsible id="sec-excursion" title="4. Excursion (MAE / MFE)" hint="worst and best price while in the trade" forceOpen={errorSections.has("excursion")}>
            <F label="MAE price (worst)" htmlFor="t-mae" error={msg("maePrice")} errorHints={hintsFor("maePrice")} hint={warn("maePrice")}>
              <NumberInput id="t-mae" value={d.maePrice} onValue={(v) => patch({ maePrice: v })} aria-invalid={!!msg("maePrice")} />
            </F>
            <F label="MFE price (best)" htmlFor="t-mfe" error={msg("mfePrice")} errorHints={hintsFor("mfePrice")} hint={warn("mfePrice")}>
              <NumberInput id="t-mfe" value={d.mfePrice} onValue={(v) => patch({ mfePrice: v })} aria-invalid={!!msg("mfePrice")} />
            </F>
            <p className="self-end text-xs text-muted-foreground">Powers exit efficiency, stop heat and the stop/target optimizer.</p>
          </Collapsible>

          <Collapsible id="sec-costs" title="5. Costs" hint={`session default: $${session.commissionPerContractRT} per contract RT, ${session.slippageTicksPerSide} ticks per side`} forceOpen={errorSections.has("costs")}>
            <F label="Commission override ($ total)" htmlFor="t-comm" error={msg("commission")}>
              <NumberInput id="t-comm" value={d.commission} onValue={(v) => patch({ commission: v })} placeholder="Auto" />
            </F>
            <F label="Slippage override (ticks total)" htmlFor="t-slip" error={msg("slippageTicks")}>
              <NumberInput id="t-slip" value={d.slippageTicks} onValue={(v) => patch({ slippageTicks: v })} placeholder="Auto" />
            </F>
          </Collapsible>

          <Collapsible id="sec-setup" title="6. Setup & checklist" defaultOpen={!closeFlow} forceOpen={errorSections.has("setup")}>
            <F label="Setup" htmlFor="t-setup" hint="Free text. Past setups are suggested.">
              <Input id="t-setup" list="t-setup-list" value={d.setup} onChange={(e) => patch({ setup: e.target.value })} />
              <datalist id="t-setup-list">
                {(setupNames ?? []).map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </F>
            <F label="Setup grade" htmlFor="t-grade">
              <OptionSelect id="t-grade" value={d.setupGrade} options={SETUP_GRADE_OPTIONS} onChange={(v) => v && patch({ setupGrade: v })} />
            </F>
            <F label="Entry trigger" htmlFor="t-trigger">
              <Input id="t-trigger" value={d.entryTrigger ?? ""} onChange={(e) => patch({ entryTrigger: e.target.value })} />
            </F>
            {session.checklist.length > 0 && (
              <fieldset className="col-span-2 md:col-span-3">
                <legend className="mb-1 text-xs font-medium text-muted-foreground">Checklist (tick what was met)</legend>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {session.checklist.map((item) => (
                    <label key={item} className="flex items-center gap-2 text-sm">
                      <Checkbox checked={d.checklistMet.includes(item)} onChange={() => patch({ checklistMet: toggle(d.checklistMet, item) })} />
                      {item}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </Collapsible>

          <Collapsible id="sec-context" title="7. Market context" forceOpen={errorSections.has("context")}>
            <F label="Market condition" htmlFor="t-cond">
              <OptionSelect id="t-cond" value={d.marketCondition} options={MARKET_CONDITION_OPTIONS} onChange={(v) => v && patch({ marketCondition: v })} />
            </F>
            <F label="Day type" htmlFor="t-daytype">
              <OptionSelect id="t-daytype" value={d.dayType} options={DAY_TYPE_OPTIONS} allowEmpty onChange={(dayType) => patch({ dayType })} />
            </F>
            <F label="Open type" htmlFor="t-opentype">
              <OptionSelect id="t-opentype" value={d.openType} options={OPEN_TYPE_OPTIONS} allowEmpty onChange={(openType) => patch({ openType })} />
            </F>
            <F label="Higher-timeframe bias" htmlFor="t-htf">
              <OptionSelect id="t-htf" value={d.htfBias} options={HTF_BIAS_OPTIONS} onChange={(v) => v && patch({ htfBias: v })} />
            </F>
            <F label="Location vs value area" htmlFor="t-locv">
              <OptionSelect id="t-locv" value={d.locationVsValue} options={LOCATION_VS_VALUE_OPTIONS} allowEmpty onChange={(locationVsValue) => patch({ locationVsValue })} />
            </F>
            <F label="Location vs VWAP" htmlFor="t-locw">
              <OptionSelect id="t-locw" value={d.locationVsVwap} options={LOCATION_VS_VWAP_OPTIONS} allowEmpty onChange={(locationVsVwap) => patch({ locationVsVwap })} />
            </F>
            <F label="ATR (points)" htmlFor="t-atr">
              <NumberInput id="t-atr" value={d.atrPoints} onValue={(v) => patch({ atrPoints: v })} />
            </F>
          </Collapsible>

          <Collapsible id="sec-levels" title="8. Levels & order flow" forceOpen={errorSections.has("levels")}>
            <div className="col-span-2 md:col-span-3">
              <p className="mb-1 text-xs font-medium text-muted-foreground">Key levels in play</p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Key levels">
                {KEY_LEVEL_OPTIONS.map((l) => (
                  <ToggleChip key={l} active={d.keyLevels.includes(l)} onClick={() => patch({ keyLevels: toggle(d.keyLevels, l) })}>
                    {l}
                  </ToggleChip>
                ))}
              </div>
            </div>
            <div className="col-span-2 md:col-span-3">
              <p className="mb-1 text-xs font-medium text-muted-foreground">Order-flow signals</p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Order flow signals">
                {ORDER_FLOW_SIGNAL_OPTIONS.map((l) => (
                  <ToggleChip key={l} active={d.orderFlowSignals.includes(l)} onClick={() => patch({ orderFlowSignals: toggle(d.orderFlowSignals, l) })}>
                    {l}
                  </ToggleChip>
                ))}
              </div>
            </div>
          </Collapsible>

          <Collapsible id="sec-news" title="9. News" forceOpen={errorSections.has("news")}>
            <F label="News context" htmlFor="t-news">
              <OptionSelect id="t-news" value={d.newsEvent} options={NEWS_EVENT_OPTIONS} onChange={(v) => v && patch({ newsEvent: v })} />
            </F>
            <F label="News type" htmlFor="t-news-type">
              <OptionSelect id="t-news-type" value={d.newsType} options={NEWS_TYPE_OPTIONS} allowEmpty onChange={(newsType) => patch({ newsType })} />
            </F>
            {d.newsEvent !== "none" && (
              <F label="Event" htmlFor="t-news-name">
                <Input id="t-news-name" list="t-news-list" value={d.newsName ?? ""} onChange={(e) => patch({ newsName: e.target.value })} />
                <datalist id="t-news-list">
                  {NEWS_NAME_SUGGESTIONS.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
              </F>
            )}
          </Collapsible>

          <Collapsible id="sec-review" title="10. Review, psychology & screenshots" defaultOpen={!closeFlow} forceOpen={errorSections.has("review")}>
            <label className="col-span-2 flex items-center gap-2 text-sm md:col-span-3">
              <Checkbox checked={d.followedPlan} onChange={(e) => patch({ followedPlan: e.target.checked })} />
              I followed my rules (self-assessed)
            </label>
            <div className="col-span-2 md:col-span-3">
              <p className="mb-1 text-xs font-medium text-muted-foreground">Mistakes</p>
              <MistakesPicker value={d.mistakes} onChange={(mistakes) => patch({ mistakes })} known={knownMistakes ?? []} />
            </div>
            <F label="Confidence" htmlFor="t-conf">
              <Segmented
                label="Confidence"
                value={String(d.confidence)}
                onChange={(v) => patch({ confidence: Number(v) as Confidence })}
                options={CONFIDENCE_OPTIONS.map((c) => ({ value: String(c), label: String(c) }))}
              />
            </F>
            <F label="Emotional state" htmlFor="t-emotion">
              <OptionSelect id="t-emotion" value={d.emotionalState} options={EMOTIONAL_STATE_OPTIONS} allowEmpty onChange={(emotionalState) => patch({ emotionalState })} />
            </F>
            <F label="Tags" htmlFor="t-tags" wide>
              <ListInput id="t-tags" label="Tags" value={d.tags} onChange={(tags) => patch({ tags })} />
            </F>
            <F label="Notes" htmlFor="t-notes" wide>
              <Textarea id="t-notes" className="min-h-24" value={d.notes ?? ""} onChange={(e) => patch({ notes: e.target.value })} placeholder="What did you see, what would you change?" />
            </F>
            <div className="col-span-2 flex flex-col gap-2 md:col-span-3">
              <p className="text-xs font-medium text-muted-foreground">Screenshots</p>
              {((existingAttachments?.length ?? 0) > 0 || pending.length > 0) && (
                <div className="flex flex-wrap gap-3">
                  {(existingAttachments ?? []).map((a) => (
                    <div key={a.id} className="flex flex-col gap-1">
                      <Thumb blob={a.blob} caption={a.caption} onRemove={() => void failure.guard("removing the screenshot", () => removeAttachment(a.id))} />
                      <StageSelect value={a.stage} onChange={(stage) => void failure.guard("updating the screenshot", () => updateAttachmentStage(a.id, stage))} />
                    </div>
                  ))}
                  {pending.map((p) => (
                    <div key={p.id} className="flex flex-col gap-1">
                      <Thumb blob={p.blob} onRemove={() => setPending((list) => list.filter((x) => x.id !== p.id))} />
                      <Input
                        aria-label="Screenshot caption"
                        className="h-7 w-32 text-xs"
                        placeholder="Caption"
                        value={p.caption}
                        onChange={(e) => setPending((list) => list.map((x) => (x.id === p.id ? { ...x, caption: e.target.value } : x)))}
                      />
                      <StageSelect value={p.stage} onChange={(stage) => setPending((list) => list.map((x) => (x.id === p.id ? { ...x, stage } : x)))} />
                    </div>
                  ))}
                </div>
              )}
              <ImageDropZone onFiles={addPasted} />
            </div>
          </Collapsible>
        </div>
        )}

        <aside className="lg:sticky lg:top-16 lg:self-start" aria-label="Live preview">
          <TradePreview draft={normalized} session={session} equity={equity} onUseSize={(n) => patch({ contracts: n })} warnings={warnings.map((w) => w.message)} />
        </aside>
      </div>

      <div className="sticky bottom-0 z-10 -mx-1 mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-background/95 px-1 py-3 backdrop-blur">
        {submitted && !validation.ok && <ValidationStatusButton count={Object.keys(validation.errors).length} onClick={() => setSummaryOpen(true)} />}
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
        {!isEdit && (
          <Button type="button" variant="outline" disabled={saving} onClick={() => void submit(true)}>
            Save &amp; next
          </Button>
        )}
        <Button type="submit" disabled={saving}>
          {closeFlow ? "Save and close trade" : isEdit ? "Save changes" : quick ? "Save as open trade" : "Save trade"}
        </Button>
      </div>
    </form>
    <ValidationDialog
      open={summaryOpen && issues.length > 0}
      title={closeFlow ? "This trade can't be closed yet" : "This trade can't be saved yet"}
      issues={issues}
      banner={dialogBanner}
      onClose={() => setSummaryOpen(false)}
    />
    </>
  );
}
