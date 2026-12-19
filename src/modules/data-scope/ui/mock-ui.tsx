"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { Badge, Checkbox } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/shared/ui/primitives";
import { LinkButton } from "@/shared/ui/link-button";
import { SHOW_ALL_SESSIONS, isNarrowedScope } from "../domain/scope";
import { setDataScope } from "../infrastructure/scope-store";
import { useDataScope } from "./use-data-scope";

export const MOCK_ONLY_TITLE = "Only mock sessions here, and they are hidden";

export function MockBadge({ className }: { className?: string }) {
  return (
    <Badge tone="warn" className={className} title="Mock data: demo or test sessions that are hidden unless Show mock sessions is on">
      Mock
    </Badge>
  );
}

/** The "Show mock sessions (N)" checkbox. Renders nothing when there are no mock sessions. */
export function ShowMockCheckbox({ mockCount, className }: { mockCount: number; className?: string }) {
  const { showMock } = useDataScope();
  const id = React.useId();
  if (mockCount === 0) return null;
  return (
    <label htmlFor={id} className={cn("flex cursor-pointer items-center gap-2 text-sm", className)}>
      <Checkbox id={id} checked={showMock} onChange={(e) => setDataScope({ showMock: e.target.checked })} />
      Show mock sessions ({mockCount})
    </label>
  );
}

/**
 * Turns on the mock sessions. With `widen` (the five panels), a type or chosen ids that would keep the panel empty are
 * cleared too, and the label says so. Without it only the mock checkbox changes.
 */
export function ShowMockButton({ widen = false, variant = "default" }: { widen?: boolean; variant?: "default" | "outline" }) {
  const scope = useDataScope();
  const wide = widen && isNarrowedScope(scope);
  return (
    <Button variant={variant} onClick={() => setDataScope(wide ? { ...SHOW_ALL_SESSIONS, showMock: true } : { showMock: true })}>
      {wide ? "Show all sessions, mock included" : "Show mock sessions"}
    </Button>
  );
}

/** Every session is mock and hidden. `compact` is the version for dialogs; `widen` is for the five panels. */
export function HiddenMockState({ compact = false, widen = false, onNavigate }: { compact?: boolean; widen?: boolean; onNavigate?: () => void }) {
  const actions = (
    <>
      <ShowMockButton widen={widen} />
      <LinkButton href="/sessions/new" variant="outline" onClick={onNavigate}>
        <Plus data-icon="inline-start" />
        Create session
      </LinkButton>
    </>
  );
  if (compact) {
    return (
      <div role="status" className="flex flex-col gap-3 rounded-lg border border-dashed border-border p-4">
        <div>
          <p className="text-sm font-semibold">{MOCK_ONLY_TITLE}</p>
          <p className="mt-1 text-sm text-muted-foreground">Mock sessions are demo or test data. Show them, or create a real session.</p>
        </div>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </div>
    );
  }
  return <EmptyState title={MOCK_ONLY_TITLE} description="Mock sessions are demo or test data, so the panels leave them out. Show them, or create a real session." actions={actions} />;
}
