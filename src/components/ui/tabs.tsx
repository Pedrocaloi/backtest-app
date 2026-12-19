"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface TabDef<T extends string> {
  value: T;
  label: React.ReactNode;
}

/** Controlled tab bar. The caller renders the matching panel. */
export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
  className,
  label,
}: {
  tabs: TabDef<T>[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
  label?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={cn("flex gap-1 border-b border-border", className)}>
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          type="button"
          aria-selected={t.value === value}
          onClick={() => onChange(t.value)}
          className={cn(
            "-mb-px h-9 border-b-2 px-3 text-sm transition-colors",
            t.value === value
              ? "border-primary font-medium text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Segmented control for small mutually exclusive choices. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className,
  label,
  disabled,
}: {
  options: { value: T; label: React.ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
  label?: string;
  /** Really disabled: not focusable and ignored by the keyboard. */
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className={cn("inline-flex rounded-md border border-border p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-6 rounded px-2 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-60",
            o.value === value ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
