/**
 * Checks the raw text of a number field (the settings fields that save as you type or on blur).
 * Returns a plain-English problem, or null when the text is acceptable.
 */
export function checkNumberText(text: string, opts: { allowEmpty?: boolean; min?: number; positive?: boolean } = {}): string | null {
  const t = text.trim().replace(/,/g, "");
  if (t === "") return opts.allowEmpty ? null : "Enter a number";
  const n = Number(t);
  if (!Number.isFinite(n)) return "Enter a number";
  if (opts.positive && n <= 0) return "Must be greater than 0";
  if (opts.min !== undefined && n < opts.min) return opts.min === 0 ? "Must be 0 or more" : `Must be at least ${opts.min}`;
  return null;
}
