"use client";

import * as React from "react";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Checkbox, FieldError, Input, Label, Select } from "@/components/ui/controls";
import { NumberInput } from "@/components/ui/number-input";
import { saveSettings, useSettings } from "@/modules/sessions/infrastructure/sessions.repo";
import { ConfirmDialog } from "@/shared/ui/primitives";
import { useFailure } from "@/shared/ui/failure-dialog";
import { ValidationDialog, ValidationStatusButton } from "@/shared/ui/validation-dialog";
import { checkNumberText } from "@/shared/lib/number-text";
import type { FormIssue } from "@/shared/lib/form-issues";
import { formatNumber, formatPrice } from "@/shared/lib/format";
import {
  INSTRUMENT_CATEGORY_LABELS,
  INSTRUMENT_PRESETS,
  MICRO_COMMISSION_RT,
  PRESET_BY_SYMBOL,
  STANDARD_COMMISSION_RT,
  pointValue,
  type InstrumentCategory,
  type InstrumentSpec,
} from "../domain/instruments";
import { deleteCustomInstrument, saveCustomInstrument, useCustomInstruments, useInstruments } from "./use-instruments";

export function InstrumentsPanel() {
  const failure = useFailure();
  /** Problems with a commission edit; the dialog lists them and Fix focuses the input. */
  const [commissionIssues, setCommissionIssues] = React.useState<FormIssue[]>([]);
  const all = useInstruments();
  const custom = useCustomInstruments();
  const settings = useSettings();
  const [query, setQuery] = React.useState("");
  const [removing, setRemoving] = React.useState<InstrumentSpec | null>(null);

  const rows = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return (all ?? []).filter((i) => !q || i.symbol.toLowerCase().includes(q) || i.name.toLowerCase().includes(q));
  }, [all, query]);

  async function setOverride(i: InstrumentSpec, v: number | undefined) {
    if (!settings) return;
    const overrides = { ...settings.commissionOverrides };
    const base = PRESET_BY_SYMBOL.get(i.symbol)?.defaultCommissionRT ?? custom?.find((c) => c.symbol === i.symbol)?.defaultCommissionRT;
    if (v === undefined || v < 0 || v === base) delete overrides[i.symbol];
    else overrides[i.symbol] = v;
    await failure.guard("saving the commission", () => saveSettings({ commissionOverrides: overrides }));
  }

  /** Called when the commission field loses focus: text that is not a valid commission opens the summary dialog. */
  function checkCommission(i: InstrumentSpec, text: string) {
    const message = checkNumberText(text, { allowEmpty: true, min: 0 });
    if (!message) return;
    setCommissionIssues([
      {
        key: `commission.${i.symbol}`,
        sectionId: "instruments",
        sectionTitle: "Instruments",
        label: `${i.symbol} · Commission round turn ($)`,
        message,
        hints: [i.isCustom ? "Leave it at 0 if you do not want commissions counted." : "Clear the field or press the reset button to go back to the default commission."],
        anchors: [`commission-${i.symbol}`],
      },
    ]);
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {INSTRUMENT_PRESETS.length} CME-group presets ship with the app. Commissions are approximate (standard {STANDARD_COMMISSION_RT.toFixed(2)}, micro {MICRO_COMMISSION_RT.toFixed(2)} per contract round turn): edit them to match your broker. Edits apply to new calculations only; saved trades keep the tick size and tick value they were logged with.
      </p>
      <Input aria-label="Search instruments" placeholder="Search symbol or name..." className="max-w-xs" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="max-h-96 overflow-auto rounded-lg border border-border">
        <table className="w-full min-w-[52rem] text-sm">
          <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
            <tr>
              <th className="px-2 py-1.5 text-left font-medium">Symbol</th>
              <th className="px-2 py-1.5 text-left font-medium">Name</th>
              <th className="px-2 py-1.5 text-left font-medium">Exchange</th>
              <th className="px-2 py-1.5 text-left font-medium">Family</th>
              <th className="px-2 py-1.5 text-right font-medium">Tick size</th>
              <th className="px-2 py-1.5 text-right font-medium">Tick value</th>
              <th className="px-2 py-1.5 text-right font-medium">Point value</th>
              <th className="px-2 py-1.5 text-right font-medium">Commission RT ($)</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => {
              const overridden = settings?.commissionOverrides[i.symbol] !== undefined;
              return (
                <tr key={i.symbol} className="border-t border-border">
                  <td className="px-2 py-1 font-medium">
                    {i.symbol} {i.isCustom && <Badge tone="info">Custom</Badge>} {i.isMicro && <Badge>Micro</Badge>}
                  </td>
                  <td className="px-2 py-1 text-muted-foreground">{i.name}</td>
                  <td className="px-2 py-1 text-muted-foreground">{i.exchange}</td>
                  <td className="px-2 py-1 text-muted-foreground">
                    {i.isCustom ? (
                      <Input
                        aria-label={"Family for " + i.symbol}
                        className="h-7 w-28"
                        placeholder="e.g. gold"
                        defaultValue={i.family ?? ""}
                        onBlur={(e) => {
                          const family = e.target.value.trim().toLowerCase() || undefined;
                          if (family !== i.family) void failure.guard("saving the instrument family", () => saveCustomInstrument({ ...i, family }));
                        }}
                      />
                    ) : (
                      (i.family ?? "—")
                    )}
                  </td>
                  <td className="px-2 py-1 text-right tabular">{formatPrice(i.tickSize, i.tickSize)}</td>
                  <td className="px-2 py-1 text-right tabular">{formatNumber(i.tickValue, 2)}</td>
                  <td className="px-2 py-1 text-right tabular">{formatNumber(pointValue(i), 2)}</td>
                  <td className="px-2 py-1">
                    <div className="ml-auto flex w-32 items-center gap-1">
                      <NumberInput
                        id={`commission-${i.symbol}`}
                        aria-label={`Commission round turn for ${i.symbol}`}
                        className="h-7 text-right"
                        value={i.defaultCommissionRT}
                        onValue={(v) =>
                          i.isCustom
                            ? void failure.guard("saving the commission", () => saveCustomInstrument({ ...i, defaultCommissionRT: v ?? 0 }))
                            : void setOverride(i, v)
                        }
                        onBlur={(e) => checkCommission(i, e.target.value)}
                      />
                      {!i.isCustom && (
                        <Button variant="ghost" size="icon-xs" aria-label={`Reset commission for ${i.symbol}`} disabled={!overridden} onClick={() => void setOverride(i, undefined)}>
                          <RotateCcw />
                        </Button>
                      )}
                    </div>
                  </td>
                  <td className="px-1">
                    {i.isCustom && (
                      <Button variant="ghost" size="icon-xs" aria-label={`Delete ${i.symbol}`} onClick={() => setRemoving(i)}>
                        <Trash2 />
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <CustomInstrumentForm existing={new Set((all ?? []).map((i) => i.symbol))} />
      <ValidationDialog
        open={commissionIssues.length > 0}
        title="This commission can't be saved"
        issues={commissionIssues}
        onClose={() => setCommissionIssues([])}
      />
      <ConfirmDialog
        open={!!removing}
        title={`Delete ${removing?.symbol ?? ""}?`}
        description="Trades already logged with this symbol keep their frozen tick size and value. You will not be able to pick the symbol for new trades."
        failureAction="deleting the instrument"
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          if (removing) await deleteCustomInstrument(removing.symbol);
          setRemoving(null);
        }}
      />
    </div>
  );
}

function CustomInstrumentForm({ existing }: { existing: Set<string> }) {
  const failure = useFailure();
  const [summaryOpen, setSummaryOpen] = React.useState(false);
  const [symbol, setSymbol] = React.useState("");
  const [name, setName] = React.useState("");
  const [exchange, setExchange] = React.useState("CME");
  const [category, setCategory] = React.useState<InstrumentCategory>("other");
  const [tickSize, setTickSize] = React.useState<number | undefined>();
  const [tickValue, setTickValue] = React.useState<number | undefined>();
  const [micro, setMicro] = React.useState(false);
  const [family, setFamily] = React.useState("");
  const [commission, setCommission] = React.useState<number | undefined>(STANDARD_COMMISSION_RT);
  const [submitted, setSubmitted] = React.useState(false);

  const sym = symbol.trim().toUpperCase();
  const errors = {
    symbol: !sym ? "Symbol is required" : existing.has(sym) ? "That symbol already exists" : undefined,
    tickSize: !tickSize || tickSize <= 0 ? "Enter a tick size above 0" : undefined,
    tickValue: !tickValue || tickValue <= 0 ? "Enter a tick value above 0" : undefined,
  };
  const invalid = Object.values(errors).some(Boolean);
  const issues: FormIssue[] = submitted
    ? ([
        { key: "symbol", label: "Symbol", message: errors.symbol, anchor: "ci-symbol" },
        { key: "tickSize", label: "Tick size", message: errors.tickSize, anchor: "ci-ts" },
        { key: "tickValue", label: "Tick value ($)", message: errors.tickValue, anchor: "ci-tv" },
      ] as const)
        .filter((r) => !!r.message)
        .map((r) => ({
          key: r.key,
          sectionId: "custom",
          sectionTitle: "Add a custom instrument",
          label: r.label,
          message: r.message as string,
          hints: [],
          anchors: [r.anchor],
        }))
    : [];

  async function add() {
    setSubmitted(true);
    if (invalid || !tickSize || !tickValue) {
      setSummaryOpen(true);
      return;
    }
    const saved = await failure.guard("saving the instrument", () => saveCustomInstrument({
      symbol: sym,
      name: name.trim() || sym,
      exchange: exchange.trim() || "CME",
      category,
      tickSize,
      tickValue,
      isMicro: micro,
      defaultCommissionRT: commission ?? 0,
      isCustom: true,
      ...(family.trim() ? { family: family.trim().toLowerCase() } : {}),
    }));
    if (!saved.ok) return;
    setSymbol("");
    setName("");
    setFamily("");
    setTickSize(undefined);
    setTickValue(undefined);
    setSubmitted(false);
  }

  return (
    <fieldset className="rounded-lg border border-border p-3">
      <legend className="px-1 text-sm font-medium">Add a custom instrument</legend>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-9">
        <div>
          <Label htmlFor="ci-symbol">Symbol</Label>
          <Input id="ci-symbol" value={symbol} onChange={(e) => setSymbol(e.target.value)} aria-invalid={submitted && !!errors.symbol} />
          {submitted && <FieldError message={errors.symbol} />}
        </div>
        <div>
          <Label htmlFor="ci-name">Name</Label>
          <Input id="ci-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="ci-ex">Exchange</Label>
          <Input id="ci-ex" value={exchange} onChange={(e) => setExchange(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="ci-cat">Category</Label>
          <Select id="ci-cat" value={category} onChange={(e) => setCategory(e.target.value as InstrumentCategory)}>
            {Object.entries(INSTRUMENT_CATEGORY_LABELS).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="ci-family">Family (optional)</Label>
          <Input id="ci-family" value={family} onChange={(e) => setFamily(e.target.value)} placeholder="gold" />
        </div>
        <div>
          <Label htmlFor="ci-ts">Tick size</Label>
          <NumberInput id="ci-ts" value={tickSize} onValue={setTickSize} aria-invalid={submitted && !!errors.tickSize} />
          {submitted && <FieldError message={errors.tickSize} />}
        </div>
        <div>
          <Label htmlFor="ci-tv">Tick value ($)</Label>
          <NumberInput id="ci-tv" value={tickValue} onValue={setTickValue} aria-invalid={submitted && !!errors.tickValue} />
          {submitted && <FieldError message={errors.tickValue} />}
        </div>
        <div>
          <Label htmlFor="ci-c">Commission RT ($)</Label>
          <NumberInput id="ci-c" value={commission} onValue={setCommission} />
        </div>
        <label className="flex items-center gap-2 self-end pb-1.5 text-sm">
          <Checkbox checked={micro} onChange={(e) => setMicro(e.target.checked)} /> Micro contract
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button onClick={add}>
          <Plus data-icon="inline-start" />
          Add instrument
        </Button>
        {issues.length > 0 && <ValidationStatusButton count={issues.length} onClick={() => setSummaryOpen(true)} />}
      </div>
      <ValidationDialog open={summaryOpen && issues.length > 0} title="This instrument can't be added yet" issues={issues} onClose={() => setSummaryOpen(false)} />
    </fieldset>
  );
}
