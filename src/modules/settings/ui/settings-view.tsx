"use client";

import * as React from "react";
import { Input, Label } from "@/components/ui/controls";
import { NumberInput } from "@/components/ui/number-input";
import { TabBar } from "@/components/ui/tabs";
import { PageHeader, PageSkeleton } from "@/shared/ui/primitives";
import { useFailure } from "@/shared/ui/failure-dialog";
import { ValidationDialog } from "@/shared/ui/validation-dialog";
import { checkNumberText } from "@/shared/lib/number-text";
import type { FormIssue } from "@/shared/lib/form-issues";
import { saveSettings, useSettings } from "@/modules/sessions/infrastructure/sessions.repo";
import { InstrumentsPanel } from "@/modules/instruments/ui/instruments-panel";
import { DataPanel } from "@/modules/data-transfer/ui/data-panel";

type Tab = "instruments" | "defaults" | "data";

export function SettingsView() {
  const [tab, setTab] = React.useState<Tab>("instruments");
  return (
    <div>
      <PageHeader title="Settings" description="Instruments, defaults and your data. Nothing here leaves your browser." />
      <TabBar
        label="Settings sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "instruments", label: "Instruments" },
          { value: "defaults", label: "Defaults" },
          { value: "data", label: "Data" },
        ]}
        className="mb-4"
      />
      {tab === "instruments" && <InstrumentsPanel />}
      {tab === "defaults" && <DefaultsPanel />}
      {tab === "data" && <DataPanel />}
    </div>
  );
}

function DefaultsPanel() {
  const settings = useSettings();
  const failure = useFailure();
  const [issues, setIssues] = React.useState<FormIssue[]>([]);
  if (!settings) return <PageSkeleton rows={2} />;
  const save = (patch: Parameters<typeof saveSettings>[0], action: string) => void failure.guard(action, () => saveSettings(patch));
  /** The balance saves as you type; text that is not a positive number is never saved, so say so when the field is left. */
  function checkBalance(text: string) {
    const message = checkNumberText(text, { positive: true });
    if (!message) return;
    setIssues([
      {
        key: "aggregateStartingBalance",
        sectionId: "defaults",
        sectionTitle: "Defaults",
        label: "Starting balance for aggregate views",
        message,
        hints: [`The saved value (${settings!.aggregateStartingBalance}) stays in use until you enter a valid one.`],
        anchors: ["set-bal"],
      },
    ]);
  }
  return (
    <div className="grid max-w-xl grid-cols-1 gap-4 sm:grid-cols-2">
      <div>
        <Label htmlFor="set-currency">Currency label</Label>
        <Input id="set-currency" defaultValue={settings.currencyLabel} onBlur={(e) => save({ currencyLabel: e.target.value.trim() || "USD" }, "saving the currency label")} />
      </div>
      <div>
        <Label htmlFor="set-tz">Timezone label</Label>
        <Input id="set-tz" defaultValue={settings.timezoneLabel} onBlur={(e) => save({ timezoneLabel: e.target.value.trim() }, "saving the timezone label")} />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor="set-bal">Starting balance for aggregate views</Label>
        <NumberInput
          id="set-bal"
          value={settings.aggregateStartingBalance}
          onValue={(v) => {
            if (v !== undefined && v > 0) save({ aggregateStartingBalance: v }, "saving the starting balance");
          }}
          onBlur={(e) => checkBalance(e.target.value)}
        />
        <p className="mt-1 text-xs text-muted-foreground">
          Used on the dashboard, Analytics and Charts when trades from several sessions are combined. A single session uses its own starting balance.
        </p>
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-2">
        Labels are display only. Market times are stored exactly as entered, in the exchange-local time of the instrument.
      </p>
      <ValidationDialog open={issues.length > 0} title="This setting can't be saved" issues={issues} onClose={() => setIssues([])} />
    </div>
  );
}
