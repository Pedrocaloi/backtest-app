"use client";

import * as React from "react";
import { Input, Label } from "@/components/ui/controls";
import { NumberInput } from "@/components/ui/number-input";
import { TabBar } from "@/components/ui/tabs";
import { PageHeader, PageSkeleton } from "@/shared/ui/primitives";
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
  if (!settings) return <PageSkeleton rows={2} />;
  return (
    <div className="grid max-w-xl grid-cols-1 gap-4 sm:grid-cols-2">
      <div>
        <Label htmlFor="set-currency">Currency label</Label>
        <Input id="set-currency" defaultValue={settings.currencyLabel} onBlur={(e) => saveSettings({ currencyLabel: e.target.value.trim() || "USD" })} />
      </div>
      <div>
        <Label htmlFor="set-tz">Timezone label</Label>
        <Input id="set-tz" defaultValue={settings.timezoneLabel} onBlur={(e) => saveSettings({ timezoneLabel: e.target.value.trim() })} />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor="set-bal">Starting balance for aggregate views</Label>
        <NumberInput
          id="set-bal"
          value={settings.aggregateStartingBalance}
          onValue={(v) => v !== undefined && v > 0 && saveSettings({ aggregateStartingBalance: v })}
        />
        <p className="mt-1 text-xs text-muted-foreground">
          Used on the dashboard, Analytics and Charts when trades from several sessions are combined. A single session uses its own starting balance.
        </p>
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-2">
        Labels are display only. Market times are stored exactly as entered, in the exchange-local time of the instrument.
      </p>
    </div>
  );
}
