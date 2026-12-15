import type { FormIssue } from "@/shared/lib/form-issues";
import { humanizeZodMessage } from "@/shared/lib/zod-messages";
import { describeSessionPath, SESSION_SECTIONS } from "./field-labels";

export interface SessionIssueContext {
  /** DOM ids the Fix button tries for a path, field first. Supplied by the form. */
  anchorsFor?: (path: string, sectionId: string) => string[];
}

/** Contextual hints for session errors (only the ones that benefit from the actual values). */
function sessionHints(path: string, message: string): string[] {
  if (path === "instruments") return ["Tap at least one instrument chip under Market & data."];
  if (path === "defaultSymbol" && message.startsWith("Default symbol must be")) return ["Pick one of the allowed instruments, or allow this symbol first."];
  if (path === "dataTo" || path === "forward.endedOn") return ["The end date cannot be earlier than the start date."];
  if (path === "riskValue" && message.startsWith("Percent risk")) return ["With the percent-of-equity risk model the value is a percentage between 0 and 100."];
  if (path === "riskValue" && message.startsWith("Use a whole number")) return ["With the fixed-contracts risk model the value is a number of contracts."];
  return [];
}

/** One row per session error, grouped by form section in form order. `errors` comes from `validateSession`. */
export function buildSessionIssues(errors: Record<string, string>, ctx: SessionIssueContext = {}): FormIssue[] {
  const rank = new Map(SESSION_SECTIONS.map((s, i) => [s.id, i]));
  const rows = Object.entries(errors).map(([key, raw], position) => {
    const d = describeSessionPath(key);
    const message = humanizeZodMessage(raw);
    const issue: FormIssue = {
      key: key || "session",
      sectionId: d.sectionId,
      sectionTitle: d.sectionTitle,
      label: d.label,
      message,
      hints: sessionHints(key, message),
      anchors: ctx.anchorsFor ? ctx.anchorsFor(key, d.sectionId) : [],
    };
    return { issue, rank: rank.get(d.sectionId) ?? 99, order: d.order, position };
  });
  rows.sort((a, b) => a.rank - b.rank || a.order - b.order || a.position - b.position);
  return rows.map((r) => r.issue);
}
