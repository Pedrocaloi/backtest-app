"use client";

import * as React from "react";
import { ChevronRight, ImagePlus, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label, Select, ToggleChip } from "@/components/ui/controls";
import { cn } from "@/lib/utils";
import { focusFieldAfterDialog } from "@/shared/lib/focus-field";
import { useNowDate } from "@/shared/lib/use-market-now";
import { MISTAKE_OPTIONS, optionLabel, type Option } from "../domain/constants";
import { STAGE_CHOICES, stageChoiceOf, stageFromChoice, type StageChoice } from "../domain/screenshots";
import { marketTimeNow } from "../domain/market-time";
import { detectBrowserTimeZone, exchangeClock, futureEntryWarning, suggestShiftedEntry } from "../domain/time-zone";
import type { AttachmentStage } from "../domain/types";

/** Collapsible section on native <details>. */
export function Collapsible({
  id,
  title,
  hint,
  defaultOpen = false,
  children,
  forceOpen,
}: {
  id?: string;
  title: string;
  hint?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
  /** Opens the section when true (e.g. it contains a validation error). */
  forceOpen?: boolean;
}) {
  const ref = React.useRef<HTMLDetailsElement>(null);
  React.useEffect(() => {
    if (forceOpen && ref.current) ref.current.open = true;
  }, [forceOpen]);
  return (
    <details id={id} ref={ref} open={defaultOpen} className="group scroll-mt-16 rounded-xl border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
        {title}
        {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
      </summary>
      <div className="grid grid-cols-2 gap-3 border-t border-border p-4 md:grid-cols-3">{children}</div>
    </details>
  );
}

export function F({
  label,
  htmlFor,
  error,
  errorHints,
  children,
  wide,
  hint,
  highlight,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  /** Contextual hints shown under the inline error (the same ones the validation dialog lists). */
  errorHints?: string[];
  children: React.ReactNode;
  wide?: boolean;
  hint?: string;
  /** Draws attention to the field (the close flow highlights "After I exited, price..."). */
  highlight?: boolean;
}) {
  return (
    <div className={cn(wide && "col-span-2 md:col-span-3", highlight && "rounded-lg bg-primary/10 p-2 ring-2 ring-primary/40")}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && !error && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
      <FieldError message={error} />
      {error &&
        errorHints?.map((h) => (
          <p key={h} className="mt-1 text-[11px] text-muted-foreground">
            {h}
          </p>
        ))}
    </div>
  );
}

export function OptionSelect<T extends string>({
  id,
  value,
  options,
  onChange,
  allowEmpty,
  invalid,
}: {
  id: string;
  value: T | undefined;
  options: Option<T>[];
  onChange: (v: T | undefined) => void;
  allowEmpty?: boolean;
  invalid?: boolean;
}) {
  return (
    <Select id={id} value={value ?? ""} aria-invalid={invalid || undefined} onChange={(e) => onChange((e.target.value || undefined) as T | undefined)}>
      {allowEmpty && <option value="">Not set</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </Select>
  );
}

/**
 * Mistakes as toggle chips: the presets, then every custom value used on any trade (distinct), plus an input
 * to add a new one. Custom values are stored as the text typed; typing a preset label picks the preset.
 */
export function MistakesPicker({ value, onChange, known }: { value: string[]; onChange: (v: string[]) => void; known: string[] }) {
  const [draft, setDraft] = React.useState("");
  const presetIds = React.useMemo(() => new Set(MISTAKE_OPTIONS.map((o) => o.value as string)), []);
  const custom = React.useMemo(() => [...new Set([...known, ...value])].filter((m) => !presetIds.has(m)).sort((a, b) => a.localeCompare(b)), [known, value, presetIds]);
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

  function commit() {
    const text = draft.trim();
    setDraft("");
    if (!text) return;
    const preset = MISTAKE_OPTIONS.find((o) => o.label.toLowerCase() === text.toLowerCase() || o.value === text.toLowerCase());
    const id = preset ? preset.value : (custom.find((c) => c.toLowerCase() === text.toLowerCase()) ?? text);
    if (!value.includes(id)) onChange([...value, id]);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Mistakes">
        {MISTAKE_OPTIONS.map((o) => (
          <ToggleChip key={o.value} active={value.includes(o.value)} onClick={() => toggle(o.value)}>
            {o.label}
          </ToggleChip>
        ))}
        {custom.map((m) => (
          <ToggleChip key={m} active={value.includes(m)} onClick={() => toggle(m)} title="Custom mistake">
            {optionLabel("mistakes", m)}
          </ToggleChip>
        ))}
      </div>
      <Input
        aria-label="Add a custom mistake"
        className="max-w-xs"
        placeholder="Add your own mistake and press Enter"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            commit();
          }
        }}
        onBlur={commit}
      />
    </div>
  );
}

/**
 * Input for an exchange-local (New York) time. Under it: "New York now: 17:30 (your time 19:30)" so the user can
 * compare the clocks, refreshed every minute. For the entry time (`kind="entry"`) it also shows a non-blocking
 * warning when the value is more than 5 minutes ahead of New York now.
 */
export function DateTimeInput({
  id,
  value,
  onChange,
  invalid,
  kind = "other",
}: {
  id: string;
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  invalid?: boolean;
  kind?: "entry" | "other";
}) {
  const now = useNowDate();
  const browserTimeZone = detectBrowserTimeZone();
  const clock = exchangeClock(now, browserTimeZone);
  const warning = kind === "entry" ? futureEntryWarning(value, marketTimeNow(now)) : null;
  // "Use 17:30 (New York)": the typed time moved back by the browser offset, only when that lands in the past.
  const shift = warning && value ? suggestShiftedEntry(value, now, browserTimeZone) : null;
  return (
    <>
      <Input id={id} type="datetime-local" value={value ?? ""} aria-invalid={invalid || undefined} aria-describedby={`${id}-clock`} onChange={(e) => onChange(e.target.value || undefined)} />
      <p id={`${id}-clock`} className="mt-1 text-[11px] text-muted-foreground">
        {clock.text}
      </p>
      {warning && (
        <p role="status" className="mt-1 flex items-start gap-1 text-[11px] font-medium text-warn">
          <TriangleAlert className="mt-px size-3 shrink-0" aria-hidden="true" />
          {warning}
        </p>
      )}
      {shift && (
        <Button type="button" variant="outline" size="xs" className="mt-1" onClick={() => {
            onChange(shift.entryTime);
            // This button unmounts once the warning clears: hand focus to the input so it does not fall back to <body>.
            focusFieldAfterDialog([id]);
          }}
        >
          {shift.label}
        </Button>
      )}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Screenshots                                                                 */
/* -------------------------------------------------------------------------- */

export interface PendingImage {
  id: string;
  blob: Blob;
  caption: string;
  /** Stage the screenshot is saved with. Absent = untagged. */
  stage?: AttachmentStage;
}

/** Small Entry / Result / Untagged selector under a screenshot thumbnail. */
export function StageSelect({ value, onChange, label = "Screenshot stage" }: { value: AttachmentStage | undefined; onChange: (v: AttachmentStage | undefined) => void; label?: string }) {
  return (
    <Select aria-label={label} className="h-7 w-32 text-xs" value={stageChoiceOf({ stage: value })} onChange={(e) => onChange(stageFromChoice(e.target.value as StageChoice))}>
      {STAGE_CHOICES.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </Select>
  );
}

export function useBlobUrl(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = React.useState<string>();
  React.useEffect(() => {
    if (!blob) return;
    let alive = true;
    const reader = new FileReader();
    reader.onload = () => {
      if (alive) setUrl(reader.result as string);
    };
    reader.readAsDataURL(blob);
    return () => {
      alive = false;
    };
  }, [blob]);
  return url;
}

export function Thumb({ blob, caption, onRemove, onOpen }: { blob: Blob; caption?: string; onRemove?: () => void; onOpen?: () => void }) {
  const url = useBlobUrl(blob);
  return (
    <figure className="relative w-32">
      <button type="button" onClick={onOpen} className="block w-full overflow-hidden rounded-md border border-border bg-muted" aria-label={`Open screenshot${caption ? `: ${caption}` : ""}`}>
        {url && <img src={url} alt={caption || "Trade screenshot"} className="h-20 w-full object-cover" />}
      </button>
      {caption && <figcaption className="mt-0.5 truncate text-[11px] text-muted-foreground">{caption}</figcaption>}
      {onRemove && (
        <Button type="button" variant="secondary" size="icon-xs" className="absolute right-1 top-1" aria-label="Remove screenshot" onClick={onRemove}>
          <X />
        </Button>
      )}
    </figure>
  );
}

/** Drop zone + file picker. Paste is handled by the form (global listener). */
export function ImageDropZone({ onFiles, label }: { onFiles: (files: File[]) => void; label?: string }) {
  const [over, setOver] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onFiles([...e.dataTransfer.files].filter((f) => f.type.startsWith("image/")));
      }}
      className={cn(
        "flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-4 py-5 text-center text-sm text-muted-foreground",
        over ? "border-primary bg-primary/10" : "border-border",
      )}
    >
      <ImagePlus className="size-5" aria-hidden="true" />
      {label && <span className="text-xs font-medium text-foreground">{label}</span>}
      <span>Paste a screenshot (Ctrl+V), drop images here, or</span>
      <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
        Choose files
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        aria-label={label ? `Choose files for the ${label.toLowerCase()}` : "Choose screenshot files"}
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
