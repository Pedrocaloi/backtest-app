"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Input } from "./controls";

/** Editable list of short strings. Enter or comma adds, the x removes. Optional datalist suggestions. */
export function ListInput({
  id,
  value,
  onChange,
  placeholder,
  suggestions,
  label,
}: {
  id?: string;
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  suggestions?: string[];
  label: string;
}) {
  const [draft, setDraft] = React.useState("");
  const listId = React.useId();

  function commit() {
    const t = draft.trim();
    if (t && !value.includes(t)) onChange([...value, t]);
    setDraft("");
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Input
        id={id}
        aria-label={label}
        value={draft}
        placeholder={placeholder ?? "Type and press Enter"}
        list={suggestions ? listId : undefined}
        onChange={(e) => {
          const v = e.target.value;
          if (v.endsWith(",")) {
            setDraft(v.slice(0, -1));
            const t = v.slice(0, -1).trim();
            if (t && !value.includes(t)) onChange([...value, t]);
            setDraft("");
          } else setDraft(v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Backspace" && draft === "" && value.length > 0) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={commit}
      />
      {suggestions && (
        <datalist id={listId}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={`${label} items`}>
          {value.map((v) => (
            <li key={v} className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-xs">
              {v}
              <button type="button" aria-label={`Remove ${v}`} className="text-muted-foreground hover:text-foreground" onClick={() => onChange(value.filter((x) => x !== v))}>
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
