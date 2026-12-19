"use client";

import { Skeleton } from "@/components/ui/controls";
import { Segmented } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { sessionKind } from "@/modules/sessions/domain/types";
import { useTradeCounts } from "@/modules/trades/infrastructure/trades.repo";
import { toggleSessionChoice, type ScopeType } from "../domain/scope";
import { setDataScope } from "../infrastructure/scope-store";
import { ShowMockCheckbox } from "./mock-ui";
import { SessionPicker } from "./session-picker";
import { useScopedSessions } from "./use-data-scope";

const TYPE_OPTIONS: { value: ScopeType; label: string }[] = [
  { value: "all", label: "All" },
  { value: "backtest", label: "Backtest" },
  { value: "forward", label: "Forward" },
];

/**
 * "Data shown": which sessions feed the panels. The same bar sits under the page title on Dashboard, Analytics,
 * Charts, Gallery and Compare. The choice is stored on this computer, so it follows the user between pages.
 */
export function DataScopeBar({ className }: { className?: string }) {
  const { loading, scope, all, resolved } = useScopedSessions();
  const tradeCounts = useTradeCounts();

  if (loading) return <Skeleton className={cn("mb-4 h-14 rounded-xl", className)} />;
  if (all.length === 0) return null;

  const shownKinds = new Set(resolved.shown.map(sessionKind));
  const mixed = shownKinds.size > 1;
  const total = resolved.eligible.length;

  function toggle(id: string) {
    setDataScope({ sessionIds: toggleSessionChoice(all, scope, resolved, id) });
  }

  return (
    <section aria-labelledby="data-scope-h" className={cn("mb-4 flex flex-col gap-2 rounded-xl border border-border bg-card p-3", className)}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id="data-scope-h" className="basis-full text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:basis-auto">
          Data shown
        </h2>
        <SessionPicker
          className="w-64"
          options={resolved.options}
          selectedIds={resolved.selectedIds}
          tradeCounts={tradeCounts}
          onToggle={toggle}
          onSelectAll={() => setDataScope({ sessionIds: [] })}
        />
        <span className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Type</span>
          <Segmented<ScopeType> label="Session type" value={scope.type} onChange={(type) => setDataScope({ type })} options={TYPE_OPTIONS} />
        </span>
        <ShowMockCheckbox mockCount={resolved.mockCount} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <p aria-live="polite">
          Showing {resolved.shown.length} of {total} session{total === 1 ? "" : "s"}
        </p>
        {mixed && <p role="note">Mixing backtest and forward results. Filter by type to separate them.</p>}
      </div>
    </section>
  );
}
