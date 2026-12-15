"use client";

import * as React from "react";
import { Card, Checkbox, Input, Select, Textarea } from "@/components/ui/controls";
import { NumberInput } from "@/components/ui/number-input";
import { Segmented } from "@/components/ui/tabs";
import { sessionKind, type BacktestSession } from "@/modules/sessions/domain/types";
import type { Direction, Trade } from "../domain/types";
import { DateTimeInput, F, ImageDropZone, Thumb, type PendingImage } from "./trade-form-parts";

const fin = (n: number | undefined): number | undefined => (n !== undefined && Number.isFinite(n) ? n : undefined);

export interface QuickLogCardProps {
  draft: Trade;
  patch: (p: Partial<Trade>) => void;
  session: BacktestSession;
  symbolChoices: string[];
  /** Contracts the draft can be analyzed on; only used when `crossOn`. */
  chartChoices: string[];
  crossOn: boolean;
  chartHint?: string;
  setupNames: string[];
  pending: PendingImage[];
  onSymbol: (symbol: string) => void;
  onChartSymbol: (symbol: string) => void;
  onEntryTime: (v: string | undefined) => void;
  onFiles: (files: File[]) => void;
  onRemovePending: (id: string) => void;
  msg: (field: string) => string | undefined;
  /** Hints shown under an inline error. */
  hints: (field: string) => string[] | undefined;
  warn: (field: string) => string | undefined;
}

/**
 * The compact live-logging card: only what is needed to record a trade at the click. Saving always stores the
 * trade as open (that freezes the plan); exits, context and review come later from the close flow.
 */
export function QuickLogCard(p: QuickLogCardProps) {
  const { draft: d } = p;
  const forward = sessionKind(p.session) === "forward";
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <Card className="p-4" aria-label="Quick log">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <F label="Symbol" htmlFor="q-symbol" error={p.msg("symbol")}>
          <Select id="q-symbol" value={d.symbol} onChange={(e) => p.onSymbol(e.target.value)}>
            {p.symbolChoices.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </F>
        {p.crossOn && (
          <F label="Analyzed on" htmlFor="q-chart-symbol" hint={p.chartHint ?? "Prices are the ones read on the analyzed chart."}>
            <Select id="q-chart-symbol" value={d.chartSymbol ?? ""} onChange={(e) => p.onChartSymbol(e.target.value)}>
              {p.chartChoices.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </F>
        )}
        <F label="Direction" htmlFor="q-dir">
          <Segmented<Direction>
            label="Direction"
            value={d.direction}
            onChange={(direction) => p.patch({ direction })}
            options={[
              { value: "long", label: "Long" },
              { value: "short", label: "Short" },
            ]}
          />
        </F>
        <F label="Entry time (exchange-local)" htmlFor="q-entry-time" error={p.msg("entryTime")} errorHints={p.hints("entryTime")}>
          <DateTimeInput id="q-entry-time" kind="entry" value={d.entryTime} onChange={p.onEntryTime} invalid={!!p.msg("entryTime")} />
        </F>
        <F label="Entry price" htmlFor="q-entry" error={p.msg("entryPrice")} errorHints={p.hints("entryPrice")} hint={p.warn("entryPrice")}>
          <NumberInput id="q-entry" value={fin(d.entryPrice)} onValue={(v) => p.patch({ entryPrice: v ?? NaN })} aria-invalid={!!p.msg("entryPrice")} />
        </F>
        {(forward || d.plannedEntryPrice !== undefined) && (
          <F label="Planned entry (optional)" htmlFor="q-planned" error={p.msg("plannedEntryPrice")} hint="The price your plan called for.">
            <NumberInput id="q-planned" value={d.plannedEntryPrice} onValue={(v) => p.patch({ plannedEntryPrice: v })} aria-invalid={!!p.msg("plannedEntryPrice")} />
          </F>
        )}
        <F label="Stop loss" htmlFor="q-stop" error={p.msg("stopLoss")} errorHints={p.hints("stopLoss")} hint={p.warn("stopLoss")}>
          <NumberInput id="q-stop" value={fin(d.stopLoss)} onValue={(v) => p.patch({ stopLoss: v ?? NaN })} aria-invalid={!!p.msg("stopLoss")} />
        </F>
        <F label="Take profit (optional)" htmlFor="q-target" error={p.msg("takeProfit")} errorHints={p.hints("takeProfit")} hint={p.warn("takeProfit")}>
          <NumberInput id="q-target" value={d.takeProfit} onValue={(v) => p.patch({ takeProfit: v })} aria-invalid={!!p.msg("takeProfit")} />
        </F>
        <F label="Contracts" htmlFor="q-contracts" error={p.msg("contracts")} hint="The live preview suggests a size from your risk model.">
          <NumberInput id="q-contracts" value={fin(d.contracts)} onValue={(v) => p.patch({ contracts: v ?? NaN })} aria-invalid={!!p.msg("contracts")} />
        </F>
        <F label="Setup" htmlFor="q-setup" hint="Free text. Past setups are suggested.">
          <Input id="q-setup" list="q-setup-list" value={d.setup} onChange={(e) => p.patch({ setup: e.target.value })} />
          <datalist id="q-setup-list">
            {p.setupNames.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </F>
        {p.session.checklist.length > 0 && (
          <fieldset className="col-span-2 md:col-span-3">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">Checklist (tick what was met)</legend>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {p.session.checklist.map((item) => (
                <label key={item} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={d.checklistMet.includes(item)} onChange={() => p.patch({ checklistMet: toggle(d.checklistMet, item) })} />
                  {item}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div className="col-span-2 flex flex-col gap-2 md:col-span-3">
          <p className="text-xs font-medium text-muted-foreground">Entry screenshot</p>
          {p.pending.length > 0 && (
            <div className="flex flex-wrap gap-3">
              {p.pending.map((img) => (
                <Thumb key={img.id} blob={img.blob} onRemove={() => p.onRemovePending(img.id)} />
              ))}
            </div>
          )}
          <ImageDropZone label="Entry screenshot" onFiles={p.onFiles} />
        </div>
        <F label="Note" htmlFor="q-notes" wide>
          <Textarea id="q-notes" className="min-h-14" rows={2} value={d.notes ?? ""} onChange={(e) => p.patch({ notes: e.target.value })} placeholder="Why this trade, in a line." />
        </F>
      </div>
    </Card>
  );
}
