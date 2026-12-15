"use client";

import * as React from "react";
import { AlertCircle, Crosshair, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { cancelFocusFieldAfterDialog, focusFieldAfterDialog } from "@/shared/lib/focus-field";
import { attentionLabel, groupIssues, type FormIssue } from "@/shared/lib/form-issues";

/**
 * The summary shown when a form cannot be saved: one row per error, grouped by form section, each with the human
 * field label, the message, the hints that apply and a Fix button that closes the dialog and jumps to the field.
 * The inline errors stay in the form; this adds the overview on top of them.
 */
export interface ValidationBanner {
  title: string;
  /** One paragraph per item. */
  lines: readonly string[];
  /** Buttons under the text. Each one decides for itself whether the dialog closes. */
  actions: readonly { key: string; label: string; onClick: () => void }[];
}

export function ValidationDialog({
  open,
  title,
  issues,
  onClose,
  description,
  banner,
}: {
  open: boolean;
  title: string;
  issues: readonly FormIssue[];
  onClose: () => void;
  description?: string;
  /** An explanation shown once above the rows (the time-zone case), with its own actions. */
  banner?: ValidationBanner | null;
}) {
  const groups = React.useMemo(() => groupIssues(issues), [issues]);
  const firstFixKey = issues.find((i) => i.anchors.length > 0)?.key;

  // A jump scheduled by a Fix button must not fire after the dialog (or its form) is gone.
  React.useEffect(() => cancelFocusFieldAfterDialog, []);

  function fix(issue: FormIssue) {
    onClose();
    focusFieldAfterDialog(issue.anchors);
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      role="alertdialog"
      className="bj-dialog-md"
      title={title}
      description={description ?? `${attentionLabel(issues.length)}. Fix them and try again.`}
      footer={
        <Button variant="outline" onClick={onClose} data-autofocus={firstFixKey ? undefined : true}>
          Close
        </Button>
      }
    >
      <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-1" data-testid="validation-issues">
        {banner && (
          <div role="note" aria-label={banner.title} data-testid="validation-banner" className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
            <p className="flex items-center gap-1.5 font-medium">
              <TriangleAlert className="size-4 shrink-0 text-warn" aria-hidden="true" />
              {banner.title}
            </p>
            {banner.lines.map((line) => (
              <p key={line} className="mt-1 text-xs text-muted-foreground">
                {line}
              </p>
            ))}
            {banner.actions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {banner.actions.map((a) => (
                  <Button key={a.key} variant="outline" size="sm" onClick={a.onClick}>
                    {a.label}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}
        {groups.map((g) => (
          <section key={g.sectionId} aria-label={g.sectionTitle}>
            <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.sectionTitle}</h3>
            <ul className="flex flex-col gap-2">
              {g.issues.map((issue) => (
                <li key={issue.key} className="flex items-start justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
                  <div className="min-w-0 text-sm">
                    <p className="font-medium">{issue.label}</p>
                    <p className="text-destructive">{issue.message}</p>
                    {issue.hints.map((h) => (
                      <p key={h} className="mt-1 text-xs text-muted-foreground">
                        {h}
                      </p>
                    ))}
                  </div>
                  {issue.anchors.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      data-autofocus={issue.key === firstFixKey ? true : undefined}
                      onClick={() => fix(issue)}
                      aria-label={`Fix ${issue.label}`}
                    >
                      <Crosshair data-icon="inline-start" />
                      Fix
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

/** The footer status of a form with errors ("3 fields need attention"); it reopens the summary dialog. */
export function ValidationStatusButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <span role="alert" className="mr-auto">
      <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={onClick}>
        <AlertCircle data-icon="inline-start" />
        {attentionLabel(count)}
        <span className="text-xs font-normal underline underline-offset-2">Show details</span>
      </Button>
    </span>
  );
}
