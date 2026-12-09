"use client";

import * as React from "react";
import { Input } from "./controls";

/**
 * Numeric text input that keeps what the user types (e.g. "5000.") while reporting
 * a parsed number, or undefined when empty / invalid.
 */
export function NumberInput({
  value,
  onValue,
  ...props
}: Omit<React.ComponentProps<"input">, "value" | "onChange" | "type"> & {
  value: number | undefined;
  onValue: (v: number | undefined) => void;
}) {
  const [text, setText] = React.useState(value === undefined ? "" : String(value));
  const last = React.useRef(value);

  React.useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setText(value === undefined ? "" : String(value));
    }
  }, [value]);

  return (
    <Input
      {...props}
      type="text"
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        const t = e.target.value;
        setText(t);
        const trimmed = t.trim().replace(/,/g, "");
        const n = trimmed === "" ? undefined : Number(trimmed);
        const parsed = n !== undefined && Number.isFinite(n) ? n : undefined;
        last.current = parsed;
        onValue(parsed);
      }}
    />
  );
}
