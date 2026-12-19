"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { Badge, Checkbox, Input } from "@/components/ui/controls";
import { cn } from "@/lib/utils";
import { SESSION_KIND_LABELS, sessionKind, type BacktestSession } from "@/modules/sessions/domain/types";
import { isMockSession } from "../domain/mock-session";
import { MockBadge } from "./mock-ui";

/** More sessions than this and the list gets a search box. */
export const SEARCH_THRESHOLD = 8;

/**
 * Dropdown with checkboxes for choosing sessions. The first row, "All sessions", is checked when nothing is chosen.
 * Native checkboxes keep it keyboard friendly: Tab moves through the rows, Space toggles, Escape closes and
 * returns the focus to the button.
 */
export function SessionPicker({
  options,
  selectedIds,
  tradeCounts,
  onToggle,
  onSelectAll,
  className,
}: {
  /** Sessions the picker offers. */
  options: readonly BacktestSession[];
  /** Chosen sessions that are among the options. Empty means all. */
  selectedIds: readonly string[];
  tradeCounts: ReadonlyMap<string, number> | undefined;
  onToggle: (id: string) => void;
  onSelectAll: () => void;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const rootRef = React.useRef<HTMLDivElement>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const panelId = React.useId();

  const sorted = React.useMemo(() => [...options].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [options]);
  const searchable = sorted.length > SEARCH_THRESHOLD;
  const needle = query.trim().toLowerCase();
  const visible = searchable && needle ? sorted.filter((s) => s.name.toLowerCase().includes(needle)) : sorted;

  const close = React.useCallback((restoreFocus: boolean) => {
    setOpen(false);
    setQuery("");
    if (restoreFocus) buttonRef.current?.focus();
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close(false);
    };
    // On the document, so Escape works even when the focused row has disappeared (search narrowed the list). Capture phase
    // and stopPropagation: the key closes this panel only, never a dialog around it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      close(true);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, close]);

  const allChosen = selectedIds.length === 0;
  const summary = allChosen ? "All sessions" : selectedIds.length === 1 ? (options.find((s) => s.id === selectedIds[0])?.name ?? "1 selected") : `${selectedIds.length} selected`;

  return (
    <div
      ref={rootRef}
      className={cn("relative", className)}
      onBlur={(e) => {
        // Focus left the picker (Tab out). Clicks inside the panel keep the focus on the panel itself.
        if (open && e.relatedTarget && !rootRef.current?.contains(e.relatedTarget as Node)) close(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? close(false) : setOpen(true))}
        className="flex h-8 w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent px-2.5 text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <span className="truncate" title={allChosen ? undefined : summary}>
          <span className="text-muted-foreground">Sessions: </span>
          {summary}
        </span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      {open && (
        <div
          id={panelId}
          role="group"
          aria-label="Choose sessions"
          tabIndex={-1}
          className="absolute left-0 top-full z-40 mt-1 flex max-h-80 w-[22rem] max-w-[calc(100vw-6rem)] flex-col gap-1 overflow-hidden rounded-md border border-border bg-popover p-1 shadow-lg outline-none"
        >
          {searchable && (
            <Input type="search" aria-label="Search sessions" placeholder="Search sessions" value={query} onChange={(e) => setQuery(e.target.value)} className="shrink-0" />
          )}
          <div className="flex min-h-0 flex-col overflow-auto">
            <Row checked={allChosen} onChange={(on) => on && onSelectAll()}>
              <span className="font-medium">All sessions</span>
            </Row>
            {visible.map((s) => {
              const kind = sessionKind(s);
              const count = tradeCounts?.get(s.id) ?? 0;
              return (
                <Row key={s.id} checked={selectedIds.includes(s.id)} onChange={() => onToggle(s.id)}>
                  {/* On a phone the details go under the name, so the name stays readable. */}
                  <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                    <span className="min-w-0 flex-1 truncate" title={s.name}>
                      {s.name}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <Badge tone={kind === "forward" ? "info" : "neutral"}>{SESSION_KIND_LABELS[kind]}</Badge>
                      {isMockSession(s) && <MockBadge />}
                      <span className="text-xs tabular text-muted-foreground">
                        {count} trade{count === 1 ? "" : "s"}
                      </span>
                    </span>
                  </span>
                </Row>
              );
            })}
            {visible.length === 0 && (
              <p className="px-2 py-1.5 text-xs text-muted-foreground">{sorted.length === 0 ? "No sessions of this type." : "No session matches the search."}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ checked, onChange, children }: { checked: boolean; onChange: (checked: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted has-[:focus-visible]:bg-muted">
      <Checkbox checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}
