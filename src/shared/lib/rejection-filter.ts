/**
 * Decides which unhandled promise rejections deserve the failure dialog. The rule is deliberately simple:
 *
 * 1. Only real `Error` objects count. Strings, `undefined`, plain objects and cross-realm errors (what browser
 *    extensions and ad blockers reject with, e.g. "Extension context invalidated") are ignored.
 * 2. The stack must point at this app: it contains the page origin or a Next.js `/_next/` bundle path. Errors thrown
 *    by extension scripts (chrome-extension://, moz-extension://) or by other origins are ignored.
 * 3. An `AbortError` is ignored: it is how cancelled fetches, closed dialogs and interrupted media report. The one
 *    exception is a Dexie AbortError that wraps another failure (`inner` / `cause`), e.g. a quota error.
 * 4. An identical error (same name and message) is reported once per window (5 s), so a loop that rejects
 *    repeatedly does not stack dialogs.
 *
 * Pure: the origin and the clock are arguments.
 */

export const REJECTION_DEDUPE_MS = 5000;

export interface RejectionFilterOptions {
  /** `window.location.origin`, e.g. "http://localhost:3000". */
  origin: string;
  /** Milliseconds clock; defaults to `Date.now`. */
  now?: () => number;
  windowMs?: number;
}

/** True when the rejection reason comes from this app's code (rules 1 to 3, without the de-duplication). */
export function isAppRejection(reason: unknown, origin: string): boolean {
  if (!(reason instanceof Error)) return false;
  const stack = typeof reason.stack === "string" ? reason.stack : "";
  if (!(origin && stack.includes(origin)) && !stack.includes("/_next/")) return false;
  if (reason.name === "AbortError") {
    const wrapped = (reason as { inner?: unknown }).inner ?? (reason as { cause?: unknown }).cause;
    if (wrapped === undefined || wrapped === null) return false;
  }
  return true;
}

export interface RejectionFilter {
  /** True when the rejection should open the failure dialog. Records it for the de-duplication window. */
  shouldReport: (reason: unknown) => boolean;
}

export function createRejectionFilter(options: RejectionFilterOptions): RejectionFilter {
  const clock = options.now ?? Date.now;
  const windowMs = options.windowMs ?? REJECTION_DEDUPE_MS;
  const seen = new Map<string, number>();
  return {
    shouldReport(reason) {
      if (!isAppRejection(reason, options.origin)) return false;
      const error = reason as Error;
      const at = clock();
      for (const [key, time] of seen) if (at - time >= windowMs) seen.delete(key);
      const key = `${error.name}\u0000${error.message}`;
      if (seen.has(key)) return false;
      seen.set(key, at);
      return true;
    },
  };
}
