"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { classifyError, formatTechnicalDetails, type ClassifiedError } from "@/shared/lib/classify-error";
import { createRejectionFilter } from "@/shared/lib/rejection-filter";

/* -------------------------------------------------------------------------- */
/* Technical details with a Copy button (also used by the route error boundary) */
/* -------------------------------------------------------------------------- */

export function failureReportText(classified: ClassifiedError, action?: string): string {
  return formatTechnicalDetails(classified, {
    action,
    url: typeof window === "undefined" ? undefined : window.location.href,
    at: new Date().toISOString(),
  });
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API unavailable (insecure context, denied permission): fall back to a temporary textarea.
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function TechnicalDetails({ classified, action }: { classified: ClassifiedError; action?: string }) {
  const [copied, setCopied] = React.useState<"idle" | "ok" | "failed">("idle");
  const text = React.useMemo(() => failureReportText(classified, action), [classified, action]);
  React.useEffect(() => {
    if (copied === "idle") return;
    const id = window.setTimeout(() => setCopied("idle"), 2500);
    return () => window.clearTimeout(id);
  }, [copied]);

  return (
    <details className="group rounded-lg border border-border bg-muted/30">
      <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium">Technical details</summary>
      <div className="flex flex-col gap-2 border-t border-border p-3">
        <p className="text-xs">
          <span className="font-medium">{classified.technical.name}</span>: <span className="break-words">{classified.technical.message || "(no message)"}</span>
        </p>
        <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-background p-2 text-[11px] leading-snug text-muted-foreground">{text}</pre>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={async () => setCopied((await copyText(text)) ? "ok" : "failed")}
          >
            {copied === "ok" ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
            Copy details
          </Button>
          <span role="status" className="text-xs text-muted-foreground">
            {copied === "ok" ? "Copied to the clipboard." : copied === "failed" ? "Could not copy. Select the text above and copy it." : ""}
          </span>
        </div>
      </div>
    </details>
  );
}

/* -------------------------------------------------------------------------- */
/* Provider                                                                     */
/* -------------------------------------------------------------------------- */

interface FailureState {
  error: unknown;
  action?: string;
  id: number;
}

export type GuardResult<T> = { ok: true; value: T } | { ok: false };

export interface FailureApi {
  /** Opens the failure dialog for anything thrown. `action` is a gerund phrase: "saving the trade". */
  report: (error: unknown, action?: string) => void;
  /** Runs an async user action; a failure opens the dialog and resolves `{ ok: false }` instead of throwing. */
  guard: <T>(action: string, run: () => Promise<T> | T) => Promise<GuardResult<T>>;
}

const FALLBACK: FailureApi = {
  report: (error) => console.error(error),
  guard: async (action, run) => {
    try {
      return { ok: true, value: await run() };
    } catch (error) {
      console.error(`Failed while ${action}`, error);
      return { ok: false };
    }
  },
};

const FailureContext = React.createContext<FailureApi>(FALLBACK);

export function useFailure(): FailureApi {
  return React.useContext(FailureContext);
}

let counter = 0;

/** Owns the single failure dialog of the app. Mounted once by the app shell. */
export function FailureProvider({ children }: { children: React.ReactNode }) {
  const [failure, setFailure] = React.useState<FailureState | null>(null);

  const report = React.useCallback((error: unknown, action?: string) => {
    console.error(error);
    setFailure({ error, action, id: ++counter });
  }, []);

  const api = React.useMemo<FailureApi>(
    () => ({
      report,
      guard: async (action, run) => {
        try {
          return { ok: true, value: await run() };
        } catch (error) {
          report(error, action);
          return { ok: false };
        }
      },
    }),
    [report],
  );

  const classified = React.useMemo(() => (failure ? classifyError(failure.error, { action: failure.action }) : null), [failure]);

  return (
    <FailureContext.Provider value={api}>
      {children}
      <Dialog
        open={failure !== null}
        onClose={() => setFailure(null)}
        role="alertdialog"
        className="bj-dialog-md"
        title={classified?.title ?? "Something went wrong"}
        description={classified?.message}
        footer={
          <Button onClick={() => setFailure(null)} data-autofocus>
            Close
          </Button>
        }
      >
        {classified && failure && (
          <div className="flex flex-col gap-3">
            {classified.detail && <p className="text-sm">{classified.detail}</p>}
            <div className="text-sm">
              <p className="font-medium">What to try next</p>
              <p className="text-muted-foreground">{classified.advice}</p>
            </div>
            <TechnicalDetails key={failure.id} classified={classified} action={failure.action} />
          </div>
        )}
      </Dialog>
    </FailureContext.Provider>
  );
}

/**
 * Installs the single `unhandledrejection` safety net: an error from the app's own code that escapes an action opens
 * the failure dialog. Extension noise, non-Error reasons, AbortErrors and repeats are ignored (see rejection-filter).
 */
export function UnhandledRejectionGuard() {
  const { report } = useFailure();
  React.useEffect(() => {
    const filter = createRejectionFilter({ origin: window.location.origin });
    const onRejection = (event: PromiseRejectionEvent) => {
      if (filter.shouldReport(event.reason)) report(event.reason);
    };
    window.addEventListener("unhandledrejection", onRejection);
    return () => window.removeEventListener("unhandledrejection", onRejection);
  }, [report]);
  return null;
}
