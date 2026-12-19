"use client";

import * as React from "react";
import { Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Checkbox, Skeleton } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/shared/ui/primitives";
import { ImportChangedError } from "@/shared/lib/app-errors";
import { useFailure } from "@/shared/ui/failure-dialog";
import { downloadBlob } from "@/shared/lib/download";
import { formatBytes } from "@/shared/lib/format";
import { withoutHiddenMock } from "@/modules/data-scope/domain/scope";
import { HiddenMockState } from "@/modules/data-scope/ui/mock-ui";
import { useDataScope } from "@/modules/data-scope/ui/use-data-scope";
import { useSessions } from "@/modules/sessions/infrastructure/sessions.repo";
import { sessionKindLabel } from "@/modules/sessions/domain/types";
import {
  describeCounts,
  describeTotals,
  listCounts,
  needsConfirmation,
  planHasChanges,
  type ImportConfirmation,
  type MergePlan,
  type SessionMode,
  type SessionPlan,
} from "../domain/merge";
import type { ImportAttachment, ImportBundle } from "../infrastructure/session-archive";
import {
  exportSessionsFile,
  importSessionFile,
  previewImport,
  readSessionFile,
  useSessionFootprints,
  type ImportOutcome,
} from "../infrastructure/session-transfer";

type View = "start" | "preview" | "result";
type Busy = "reading" | "previewing" | "importing" | "exporting" | null;
type Plan = MergePlan<ImportAttachment>;

const ACCEPT = ".zip,.rar,.json,application/zip,application/x-rar-compressed,application/vnd.rar,application/json";

function hasFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes("Files");
}

function formatExportedAt(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

/**
 * Export sessions to a ZIP and import one made on another computer (SPEC-v6 sections 3 to 5).
 * The flow is read -> preview -> import: nothing is stored until the user confirms the preview, and the
 * import is a single transaction. The dialog cannot be closed while it is reading, importing or exporting.
 */
export function SessionsManagerDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const failure = useFailure();
  const [view, setView] = React.useState<View>("start");
  const [busy, setBusy] = React.useState<Busy>(null);
  const busyRef = React.useRef(false);
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());
  const [dragging, setDragging] = React.useState(false);
  const [fileName, setFileName] = React.useState("");
  const [bundle, setBundle] = React.useState<ImportBundle | null>(null);
  const [replaceIds, setReplaceIds] = React.useState<ReadonlySet<string>>(new Set());
  const [plan, setPlan] = React.useState<Plan | null>(null);
  const [result, setResult] = React.useState<ImportOutcome | null>(null);
  /** What the user agreed to in the second confirmation; null while that dialog is closed. */
  const [confirmation, setConfirmation] = React.useState<ImportConfirmation | null>(null);
  const [changedNotice, setChangedNotice] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);

  const acceptsFiles = open && (view === "start" || view === "preview");

  function reset() {
    setView("start");
    setSelected(new Set());
    setDragging(false);
    setFileName("");
    setBundle(null);
    setReplaceIds(new Set());
    setPlan(null);
    setResult(null);
    setConfirmation(null);
    setChangedNotice(false);
  }

  function close() {
    if (busyRef.current) return;
    reset();
    onClose();
  }

  /** Runs one slow action at a time: a second click or drop while busy is ignored. */
  const exclusive = React.useCallback(async (kind: Exclude<Busy, null>, run: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(kind);
    try {
      await run();
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }, []);

  const readFile = React.useCallback(
    (file: File) =>
      exclusive("reading", async () => {
        const read = await failure.guard("reading the session file", async () => {
          const next = await readSessionFile(file);
          return { next, preview: await previewImport(next) };
        });
        if (!read.ok) return;
        setChangedNotice(false);
        setFileName(file.name);
        setBundle(read.value.next);
        setPlan(read.value.preview);
        setReplaceIds(new Set());
        setView("preview");
      }),
    [exclusive, failure],
  );

  // The whole dialog takes the drop, and a file dropped anywhere else must not make the browser open it.
  React.useEffect(() => {
    if (!open) return;
    const stop = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    const dialog = rootRef.current?.closest("dialog") ?? null;
    const over = (event: DragEvent) => {
      if (!acceptsFiles || !hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!dialog?.contains(event.relatedTarget as Node | null)) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      setDragging(false);
      if (!acceptsFiles || !hasFiles(event)) return;
      event.preventDefault();
      const file = event.dataTransfer?.files?.[0];
      if (file) void readFile(file);
    };
    dialog?.addEventListener("dragenter", over);
    dialog?.addEventListener("dragover", over);
    dialog?.addEventListener("dragleave", leave);
    dialog?.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
      dialog?.removeEventListener("dragenter", over);
      dialog?.removeEventListener("dragover", over);
      dialog?.removeEventListener("dragleave", leave);
      dialog?.removeEventListener("drop", drop);
    };
  }, [open, acceptsFiles, readFile]);

  /**
   * The choice and the plan change together: the new choice is only stored once its preview arrived, so a failed preview
   * leaves the previous choice (and the plan that matches it) on screen. Import and the mode control are disabled meanwhile.
   */
  function changeMode(sessionId: string, mode: SessionMode) {
    if (!bundle) return;
    const next = new Set(replaceIds);
    if (mode === "replace") next.add(sessionId);
    else next.delete(sessionId);
    void exclusive("previewing", async () => {
      const preview = await failure.guard("updating the preview", () => previewImport(bundle, next));
      if (!preview.ok) return;
      setReplaceIds(next);
      setPlan(preview.value);
    });
  }

  /** Throws on failure; the callers decide how it is reported. Refuses (ImportChangedError) when more than `confirmed` would go. */
  async function runImport(confirmed: ImportConfirmation) {
    if (!bundle) return;
    busyRef.current = true;
    setBusy("importing");
    try {
      setResult(await importSessionFile(bundle, replaceIds, confirmed));
      setView("result");
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  /** The data changed since the preview: nothing was written. Show the new plan and ask again if it needs it. */
  async function refreshAfterChange() {
    if (!bundle) return;
    const preview = await previewImport(bundle, replaceIds);
    setPlan(preview);
    setChangedNotice(true);
    setConfirmation(needsConfirmation(preview.totals) ? { deleted: preview.totals.deleted, overwritten: preview.totals.overwritten } : null);
  }

  /** Runs the import; a refusal because the data changed refreshes the preview instead of failing. Returns whether it ran. */
  async function importOrRefresh(confirmed: ImportConfirmation): Promise<boolean> {
    try {
      await runImport(confirmed);
      return true;
    } catch (error) {
      if (!(error instanceof ImportChangedError)) throw error;
      await refreshAfterChange();
      return false;
    }
  }

  function startImport() {
    if (busyRef.current || !plan) return;
    setChangedNotice(false);
    // Always decided from the plan on screen, which always matches the current choice (see changeMode).
    const confirmed: ImportConfirmation = { deleted: plan.totals.deleted, overwritten: plan.totals.overwritten };
    if (needsConfirmation(plan.totals)) setConfirmation(confirmed);
    else void failure.guard("importing the sessions", () => importOrRefresh(confirmed));
  }

  function exportSelected() {
    void exclusive("exporting", async () => {
      await failure.guard("exporting the sessions", async () => {
        const file = await exportSessionsFile([...selected]);
        downloadBlob(file.fileName, file.blob);
      });
    });
  }

  const changes = plan ? planHasChanges(plan) : false;

  let footer: React.ReactNode;
  if (view === "start") {
    footer = (
      <>
        <Button variant="outline" onClick={close} disabled={busy !== null}>
          Close
        </Button>
        <Button onClick={exportSelected} disabled={selected.size === 0 || busy !== null} aria-busy={busy === "exporting" || undefined}>
          <Download data-icon="inline-start" />
          {busy === "exporting" ? "Exporting..." : `Export selected (${selected.size})`}
        </Button>
      </>
    );
  } else if (view === "preview") {
    footer = (
      <>
        <Button
          variant="outline"
          disabled={busy !== null}
          onClick={() => {
            setView("start");
            setChangedNotice(false);
            setBundle(null);
            setPlan(null);
            setReplaceIds(new Set());
          }}
        >
          Back
        </Button>
        <Button onClick={startImport} disabled={!changes || busy !== null || !plan} aria-busy={busy === "importing" || undefined}>
          <Upload data-icon="inline-start" />
          {busy === "importing" ? "Importing..." : "Import"}
        </Button>
      </>
    );
  } else {
    footer = (
      <Button onClick={close} data-autofocus>
        Done
      </Button>
    );
  }

  return (
    <>
      <Dialog
        open={open}
        onClose={close}
        title="Sessions manager"
        description={view === "start" ? "Export sessions to a ZIP file, or drop a file made on another computer to bring its newest data here." : undefined}
        className="bj-dialog-wide"
        dismissible={busy === null}
        footer={footer}
      >
        <div ref={rootRef} className="flex flex-col gap-4">
          {(busy === "reading" || busy === "previewing") && (
            <p role="status" aria-busy="true" className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
              {busy === "reading" ? "Reading the file..." : "Updating the preview..."}
            </p>
          )}
          {changedNotice && view === "preview" && (
            <p role="status" className="rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
              The data on this computer changed after the preview. Nothing was imported; review the updated preview.
            </p>
          )}
          {view === "start" && (
            <StartView
              dragging={dragging}
              busy={busy !== null}
              selected={selected}
              onSelected={setSelected}
              onFile={(file) => void readFile(file)}
            />
          )}
          {view === "preview" && plan && (
            <PreviewView
              fileName={fileName}
              exportedAt={bundle?.exportedAt ?? ""}
              plan={plan}
              replaceIds={replaceIds}
              busy={busy !== null}
              dragging={dragging}
              changes={changes}
              onMode={changeMode}
            />
          )}
          {view === "result" && result && <ResultView outcome={result} />}
        </div>
      </Dialog>
      <ConfirmDialog
        open={confirmation !== null}
        title={confirmation && confirmation.deleted.trades + confirmation.deleted.screenshots > 0 ? "Import, delete and overwrite?" : "Import and overwrite newer versions?"}
        description={confirmation ? confirmationText(confirmation, changedNotice) : ""}
        confirmLabel="Import"
        failureAction="importing the sessions"
        onCancel={() => setConfirmation(null)}
        onConfirm={async () => {
          if (!confirmation) return;
          const ran = await importOrRefresh(confirmation);
          if (ran) setConfirmation(null);
        }}
      />
    </>
  );
}

/** What the second confirmation says it will do, in the user's terms. */
function confirmationText(c: ImportConfirmation, changed: boolean): string {
  const deleted = listCounts([[c.deleted.trades, "trade"], [c.deleted.screenshots, "screenshot"]]);
  const overwritten = listCounts([
    [c.overwritten.sessions, "session"],
    [c.overwritten.trades, "trade"],
    [c.overwritten.screenshots, "screenshot"],
  ]);
  const parts: string[] = [];
  if (changed) parts.push("The data on this computer changed after the preview, so nothing was imported yet.");
  if (deleted) parts.push(`It will delete from this computer (not in the file): ${deleted}.`);
  if (overwritten) parts.push(`It will replace newer versions on this computer with the older ones from the file: ${overwritten}.`);
  parts.push("This cannot be undone.");
  return parts.join(" ");
}

/* -------------------------------------------------------------------------- */
/* Start view                                                                   */
/* -------------------------------------------------------------------------- */

function StartView({
  dragging,
  busy,
  selected,
  onSelected,
  onFile,
}: {
  dragging: boolean;
  busy: boolean;
  selected: ReadonlySet<string>;
  onSelected: (next: ReadonlySet<string>) => void;
  onFile: (file: File) => void;
}) {
  const allSessions = useSessions();
  const { showMock } = useDataScope();
  const footprints = useSessionFootprints();
  const inputRef = React.useRef<HTMLInputElement>(null);
  // Hidden mock sessions are not listed, so Select all never exports them.
  const sessions = React.useMemo(() => (allSessions ? withoutHiddenMock(allSessions, showMock) : undefined), [allSessions, showMock]);
  const ids = (sessions ?? []).map((s) => s.id);
  const idsKey = ids.join("\u0000");
  React.useEffect(() => {
    // A session that stops being listed (mock checkbox turned off elsewhere) must not stay selected.
    const listed = new Set(idsKey ? idsKey.split("\u0000") : []);
    if (sessions && [...selected].some((id) => !listed.has(id))) onSelected(new Set([...selected].filter((id) => listed.has(id))));
  }, [sessions, idsKey, selected, onSelected]);
  const allSelected = ids.length > 0 && ids.every((id) => selected.has(id));

  function toggle(id: string, on: boolean) {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    onSelected(next);
  }

  return (
    <>
      <div
        className={cn(
          "flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-6 text-center transition-colors",
          dragging ? "border-primary bg-primary/10" : "border-border bg-muted/30",
        )}
      >
        <Upload className="size-5 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm font-medium">Drop a ZIP or RAR file here</p>
        <p className="text-xs text-muted-foreground">Made by this app on another computer. A JSON backup works too.</p>
        <Button variant="outline" disabled={busy} onClick={() => inputRef.current?.click()}>
          Choose file
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // choosing the same file again must still fire
            if (file) onFile(file);
          }}
        />
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">Export sessions</h3>
          {ids.length > 0 && (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <Checkbox checked={allSelected} disabled={busy} onChange={(e) => onSelected(e.target.checked ? new Set(ids) : new Set())} />
              Select all
            </label>
          )}
        </div>
        {!sessions || !footprints ? (
          <Skeleton className="h-24" />
        ) : sessions.length === 0 ? (
          allSessions && allSessions.length > 0 ? (
            <HiddenMockState compact />
          ) : (
            <p className="rounded-lg border border-border px-3 py-6 text-center text-sm text-muted-foreground">No sessions to export yet.</p>
          )
        ) : (
          <div className="max-h-[40vh] overflow-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
                <tr>
                  <th className="w-9 px-3 py-2" aria-label="Select" />
                  <th className="px-3 py-2 text-left font-medium">Session</th>
                  <th className="px-3 py-2 text-left font-medium">Type</th>
                  <th className="px-3 py-2 text-right font-medium">Trades</th>
                  <th className="px-3 py-2 text-right font-medium">Screenshots</th>
                  <th className="px-3 py-2 text-right font-medium">Size</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => {
                  const f = footprints.get(s.id);
                  return (
                    <tr key={s.id} className="border-t border-border hover:bg-muted/40">
                      <td className="px-3 py-2">
                        <Checkbox
                          aria-label={`Select ${s.name}`}
                          checked={selected.has(s.id)}
                          disabled={busy}
                          onChange={(e) => toggle(s.id, e.target.checked)}
                        />
                      </td>
                      <td className="max-w-64 truncate px-3 py-2 font-medium" title={s.name}>
                        {s.name}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{sessionKindLabel(s)}</td>
                      <td className="px-3 py-2 text-right tabular">{f?.trades ?? 0}</td>
                      <td className="px-3 py-2 text-right tabular">{f?.screenshots ?? 0}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular">{f?.bytes ? formatBytes(f.bytes) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Preview view                                                                 */
/* -------------------------------------------------------------------------- */

function PreviewView({
  fileName,
  exportedAt,
  plan,
  replaceIds,
  busy,
  dragging,
  changes,
  onMode,
}: {
  fileName: string;
  exportedAt: string;
  plan: Plan;
  replaceIds: ReadonlySet<string>;
  busy: boolean;
  dragging: boolean;
  changes: boolean;
  onMode: (sessionId: string, mode: SessionMode) => void;
}) {
  const instruments = plan.totals.added.instruments;
  return (
    <div className={cn("flex flex-col gap-3 rounded-lg", dragging && "outline-2 outline-dashed outline-primary")}>
      <p className="text-sm">
        <span className="font-medium">{fileName}</span>
        {exportedAt && <span className="text-muted-foreground"> · exported {formatExportedAt(exportedAt)}</span>}
      </p>
      <ul className="flex max-h-[40vh] flex-col gap-2 overflow-auto">
        {plan.sessions.map((s) => (
          <SessionRow key={s.sessionId} session={s} replace={replaceIds.has(s.sessionId)} busy={busy} onMode={(mode) => onMode(s.sessionId, mode)} />
        ))}
        {plan.sessions.length === 0 && <li className="text-sm text-muted-foreground">The file has no sessions.</li>}
      </ul>
      {instruments > 0 && (
        <p className="text-xs text-muted-foreground">
          {instruments} custom instrument{instruments === 1 ? "" : "s"} will be added.
        </p>
      )}
      {plan.totals.renumbered > 0 && (
        <p className="text-xs text-muted-foreground">
          {describeTotals(plan.totals, "future").renumbered}: two computers gave the same number to different trades. Only the number changes.
        </p>
      )}
      {plan.warnings.length > 0 && (
        <div role="status" className="rounded-md border border-warn/40 bg-warn/10 p-3 text-sm">
          <p className="font-medium">Warnings</p>
          <ul className="mt-1 list-disc pl-5 text-muted-foreground">
            {plan.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      {!changes && (
        <p role="status" className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm font-medium">
          Everything is already up to date
        </p>
      )}
    </div>
  );
}

function SessionRow({ session: s, replace, busy, onMode }: { session: SessionPlan; replace: boolean; busy: boolean; onMode: (mode: SessionMode) => void }) {
  const tradeLine = describeCounts(s.trades);
  const shotLine = describeCounts(s.screenshots);
  const deletedText = listCounts([[s.deleted.trades, "trade"], [s.deleted.screenshots, "screenshot"]]);
  const overwrittenText = listCounts([[s.overwritten.sessions, "session"], [s.overwritten.trades, "trade"], [s.overwritten.screenshots, "screenshot"]]);
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium" title={s.name}>
            {s.name}
          </span>
          <Badge tone={s.isNew ? "pos" : "neutral"}>{s.isNew ? "New" : "Already here"}</Badge>
          {s.record === "update" && !s.isNew && <Badge tone="info">Details updated</Badge>}
          {s.record === "keep-local" && <Badge tone="neutral">Details newer on this computer</Badge>}
        </div>
        {!s.isNew && s.inFile && (
          <Segmented<SessionMode>
            label={`How to import ${s.name}`}
            value={replace ? "replace" : "merge"}
            onChange={onMode}
            disabled={busy}
            options={[
              { value: "merge", label: "Merge" },
              { value: "replace", label: "Replace" },
            ]}
          />
        )}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        {tradeLine && (
          <>
            <dt>Trades</dt>
            <dd>{tradeLine}</dd>
          </>
        )}
        {shotLine && (
          <>
            <dt>Screenshots</dt>
            <dd>{shotLine}</dd>
          </>
        )}
      </dl>
      {replace && deletedText && (
        <p className="text-xs font-medium text-destructive">Will delete from this computer: {deletedText}, not in the file.</p>
      )}
      {replace && overwrittenText && (
        <p className="text-xs font-medium text-destructive">Will replace newer versions on this computer with the older ones from the file: {overwrittenText}.</p>
      )}
      {replace && !deletedText && !overwrittenText && (
        <p className="text-xs text-muted-foreground">Replace: nothing here is missing from or newer than the file, so nothing will be lost.</p>
      )}
    </li>
  );
}

/* -------------------------------------------------------------------------- */
/* Result view                                                                  */
/* -------------------------------------------------------------------------- */

function ResultView({ outcome }: { outcome: ImportOutcome }) {
  const text = describeTotals(outcome.totals);
  const lines: [string, string | undefined][] = [
    ["Added", text.added],
    ["Updated", text.updated],
    ["Deleted", text.deleted],
    ["Newer versions replaced", text.overwritten],
    ["Kept as they were", text.keptHere],
  ];
  const nothing = lines.every(([, v]) => !v);
  return (
    <div role="status" className="flex flex-col gap-3">
      <p className="text-sm font-medium">{nothing ? "Nothing changed." : "Import finished."}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {lines.map(([label, value]) =>
          value ? (
            <React.Fragment key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{value}</dd>
            </React.Fragment>
          ) : null,
        )}
      </dl>
      {text.renumbered && <p className="text-xs text-muted-foreground">{text.renumbered}. Only the number changed.</p>}
      {outcome.warnings.length > 0 && (
        <ul className="list-disc pl-5 text-sm text-muted-foreground">
          {outcome.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
