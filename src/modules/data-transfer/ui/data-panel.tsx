"use client";

import * as React from "react";
import { Download, FileUp, ImageDown, ShieldCheck, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Label, Select } from "@/components/ui/controls";
import { Input } from "@/components/ui/controls";
import { ConfirmDialog } from "@/shared/ui/primitives";
import { useFailure } from "@/shared/ui/failure-dialog";
import { InvalidBackupError, RecordNotFoundError, SessionFileError } from "@/shared/lib/app-errors";
import { downloadText } from "@/shared/lib/download";
import { formatBytes, formatPercent } from "@/shared/lib/format";
import { todayLocalDate } from "@/shared/lib/id";
import { getStorageStatus, requestPersistentStorage, type StorageStatus } from "@/shared/lib/storage-persistence";
import { db } from "@/shared/db/db";
import { useSessions } from "@/modules/sessions/infrastructure/sessions.repo";
import { useTrades } from "@/modules/trades/infrastructure/trades.repo";
import {
  optimizeScreenshots,
  useScreenshotStats,
  type OptimizeProgress,
  type OptimizeReport,
} from "@/modules/trades/infrastructure/screenshot-optimizer";
import { csvTemplate, tradesToCsv, type CsvImportResult } from "../domain/csv";
import { CsvReportDialog, type CsvReport } from "./csv-report-dialog";
import { parseBackup, type BackupFile } from "../domain/backup";
import { isDemoSession } from "../domain/demo";
import { describeTotals } from "../domain/merge";
import {
  exportBackupJson,
  importBackup,
  importTradesCsv,
  loadDemoData,
  removeDemoData,
  wipeEverything,
  type ImportSummary,
} from "../infrastructure/data-ops";

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border p-4">
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <div className="flex flex-col gap-3">{children}</div>
    </div>
  );
}

export function DataPanel() {
  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
        Everything lives in this browser&apos;s IndexedDB. Clearing site data or switching browser profile deletes it, so export a JSON backup regularly.
      </p>
      <StorageBlock />
      <BackupBlock />
      <ScreenshotsBlock />
      <CsvExportBlock />
      <CsvImportBlock />
      <DemoBlock />
      <DangerBlock />
    </div>
  );
}

function BackupBlock() {
  const failure = useFailure();
  const [busy, setBusy] = React.useState(false);
  const [backup, setBackup] = React.useState<BackupFile | null>(null);
  const [fileName, setFileName] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [summary, setSummary] = React.useState<ImportSummary | null>(null);
  const [confirmReplace, setConfirmReplace] = React.useState(false);

  async function onFile(file: File | undefined) {
    setSummary(null);
    setBackup(null);
    setError(null);
    if (!file) return;
    setFileName(file.name);
    const read = await failure.guard("reading the backup file", () => file.text());
    if (!read.ok) return;
    const parsed = parseBackup(read.value);
    if (parsed.ok) {
      setBackup(parsed.backup);
      return;
    }
    // The inline message stays; the dialog explains the first problem in plain English.
    setError(parsed.error);
    failure.report(
      parsed.code === "newer-version" ? new SessionFileError("newer-version", parsed.problem) : new InvalidBackupError(parsed.error, parsed.problem),
      "reading the backup file",
    );
  }

  /** Throws on failure: callers decide how it is reported (the replace confirmation stays open). */
  async function run(mode: "merge" | "replace") {
    if (!backup) return;
    setBusy(true);
    try {
      setSummary(await importBackup(backup, mode));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Block title="JSON backup (full)">
      <p className="text-sm text-muted-foreground">
        Merge keeps the newest version of every record (a trade closed on another computer replaces the open copy here) and never deletes anything. To move only some sessions, use Sessions manager on the Sessions page.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await failure.guard("exporting the backup", async () =>
                downloadText(`backtest-journal-backup-${todayLocalDate()}.json`, await exportBackupJson(), "application/json"),
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <Download data-icon="inline-start" />
          Export backup
        </Button>
        <div>
          <Label htmlFor="backup-file">Import a backup file</Label>
          <Input id="backup-file" type="file" accept="application/json,.json" onChange={(e) => onFile(e.target.files?.[0])} className="h-auto py-1" />
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {backup && (
        <div className="flex flex-col gap-2 rounded-md border border-border p-3 text-sm">
          <div>
            <span className="font-medium">{fileName}</span>: {backup.sessions.length} sessions, {backup.trades.length} trades, {backup.attachments.length} attachments, {backup.customInstruments.length} custom instruments.
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={() => void failure.guard("merging the backup", () => run("merge"))}>
              <Upload data-icon="inline-start" />
              Merge (newest version wins)
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => setConfirmReplace(true)}>
              Replace everything
            </Button>
          </div>
        </div>
      )}
      {summary && <BackupSummary summary={summary} />}
      <ConfirmDialog
        open={confirmReplace}
        title="Replace all data with this backup?"
        description="Every session, trade, attachment and custom instrument currently stored in this browser is erased first. This cannot be undone."
        confirmLabel="Replace everything"
        failureAction="replacing your data with the backup"
        onCancel={() => setConfirmReplace(false)}
        onConfirm={async () => {
          await run("replace");
          setConfirmReplace(false);
        }}
      />
    </Block>
  );
}

function BackupSummary({ summary }: { summary: ImportSummary }) {
  const text = describeTotals(summary.totals);
  return (
    <div role="status" className="flex flex-col gap-1 text-sm">
      <p>
        <span className="font-medium">{summary.mode === "replace" ? "Replaced all data." : "Merged."}</span> Added: {text.added ?? "nothing"}.
        {text.updated && ` Updated: ${text.updated}.`}
        {text.keptHere && ` Kept as they were (newer or only on this computer): ${text.keptHere}.`}
        {text.renumbered && ` ${text.renumbered}.`}
      </p>
      {summary.warnings.map((w) => (
        <p key={w} className="text-muted-foreground">{w}</p>
      ))}
    </div>
  );
}

function ScreenshotsBlock() {
  const stats = useScreenshotStats();
  const [confirm, setConfirm] = React.useState(false);
  const [progress, setProgress] = React.useState<OptimizeProgress | null>(null);
  const [report, setReport] = React.useState<OptimizeReport | null>(null);
  const running = progress !== null;

  return (
    <Block title="Screenshots">
      <p className="text-sm text-muted-foreground">
        New screenshots are re-encoded as WebP (longest side at most 2560 px; lossless, or quality 0.9 when that is much smaller) when that saves at least 10%. GIF, SVG, animated images and WebP files that already fit are kept as they are. Optimize applies the same rule to the screenshots you already have.
      </p>
      <p className="text-sm" role="status">
        {stats ? `${stats.count} screenshot${stats.count === 1 ? "" : "s"}, ${formatBytes(stats.bytes)} in total.` : "Counting screenshots..."}
      </p>
      <div>
        <Button variant="outline" disabled={running || !stats || stats.count === 0} onClick={() => setConfirm(true)}>
          <ImageDown data-icon="inline-start" />
          Optimize screenshots
        </Button>
      </div>
      {progress && (
        <div className="flex flex-col gap-1" role="status" aria-busy="true">
          <progress className="h-2 w-full max-w-md" value={progress.done} max={Math.max(progress.total, 1)} aria-label="Optimizing screenshots" />
          <span className="text-xs text-muted-foreground">
            Optimizing {Math.min(progress.done + 1, progress.total)} of {progress.total}. Keep this page open.
          </span>
        </div>
      )}
      {report && !running && (
        <p role="status" className="text-sm">
          {report.replaced === 0
            ? `Nothing to optimize: ${report.total} screenshot${report.total === 1 ? " is" : "s are"} already as small as they can get (${formatBytes(report.bytesBefore)}).`
            : `Optimized ${report.replaced} of ${report.total} screenshots: ${formatBytes(report.bytesBefore)} before, ${formatBytes(report.bytesAfter)} after (saved ${formatBytes(report.bytesBefore - report.bytesAfter)}, ${formatPercent(report.bytesBefore > 0 ? (report.bytesBefore - report.bytesAfter) / report.bytesBefore : 0, 0)}).`}
        </p>
      )}
      <ConfirmDialog
        open={confirm}
        title="Optimize all screenshots?"
        description={`Each of the ${stats?.count ?? 0} screenshots is re-encoded when that makes it at least 10% smaller, and the original is replaced. Screenshots that cannot be made smaller are left alone. This cannot be undone, so export a backup first if you want to keep the originals.`}
        confirmLabel="Optimize"
        destructive={false}
        failureAction="optimizing the screenshots"
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          setReport(null);
          setProgress({ done: 0, total: stats?.count ?? 0 });
          try {
            setReport(await optimizeScreenshots(setProgress));
          } finally {
            setProgress(null);
          }
        }}
      />
    </Block>
  );
}

function StorageBlock() {
  const [status, setStatus] = React.useState<StorageStatus | null>(null);
  const [denied, setDenied] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    void getStorageStatus().then((s) => {
      if (!cancelled) setStatus(s);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function protect() {
    setBusy(true);
    setDenied(false);
    try {
      const granted = await requestPersistentStorage({ force: true });
      setDenied(!granted);
      setStatus(await getStorageStatus());
    } finally {
      setBusy(false);
    }
  }

  return (
    <Block title="Browser storage">
      {!status ? (
        <p className="text-sm text-muted-foreground">Checking...</p>
      ) : !status.supported ? (
        <p className="text-sm text-muted-foreground">
          This browser does not report whether storage is protected. Export a JSON backup or a session file regularly.
        </p>
      ) : (
        <>
          <p className="flex flex-wrap items-center gap-2 text-sm" role="status">
            <Badge tone={status.persisted ? "pos" : "warn"}>
              {status.persisted && <ShieldCheck className="size-3" aria-hidden="true" />}
              {status.persisted ? "Protected" : "Not protected"}
            </Badge>
            <span className="text-muted-foreground">
              {status.persisted
                ? "The browser will not delete this data to free disk space."
                : "If the disk gets full, the browser may delete this data without asking."}
            </span>
          </p>
          {status.usage !== undefined && (
            <p className="text-sm">
              Space used: {formatBytes(status.usage)}
              {status.quota ? ` of about ${formatBytes(status.quota)} available to this site` : ""}.
            </p>
          )}
          {!status.persisted && (
            <div>
              <Button variant="outline" disabled={busy} onClick={() => void protect()}>
                <ShieldCheck data-icon="inline-start" />
                {busy ? "Asking the browser..." : "Protect storage"}
              </Button>
            </div>
          )}
          {denied && (
            <p role="alert" className="text-sm text-muted-foreground">
              The browser did not grant it. Some browsers only protect sites you visit often or have installed. Keep exporting backups.
            </p>
          )}
        </>
      )}
    </Block>
  );
}

function CsvExportBlock() {
  const failure = useFailure();
  const sessions = useSessions();
  const [scope, setScope] = React.useState("all");
  const trades = useTrades(scope === "all" ? {} : { sessionId: scope });
  return (
    <Block title="CSV export (trades)">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <Label htmlFor="csv-scope">Scope</Label>
          <Select id="csv-scope" value={scope} onChange={(e) => setScope(e.target.value)} className="w-64">
            <option value="all">All sessions</option>
            {(sessions ?? []).map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </Select>
        </div>
        <Button
          variant="outline"
          disabled={!trades || trades.length === 0}
          onClick={() =>
            void failure.guard("exporting the trades", () => {
              const sorted = [...(trades ?? [])].sort((a, b) => a.entryTime.localeCompare(b.entryTime) || a.tradeNumber - b.tradeNumber);
              downloadText(`trades-${todayLocalDate()}.csv`, tradesToCsv(sorted), "text/csv");
            })
          }
        >
          <Download data-icon="inline-start" />
          Export {trades?.length ?? 0} trades
        </Button>
        <Button variant="ghost" onClick={() => void failure.guard("downloading the template", () => downloadText("trades-template.csv", csvTemplate(), "text/csv"))}>
          Download import template
        </Button>
      </div>
    </Block>
  );
}

function CsvImportBlock() {
  const failure = useFailure();
  const sessions = useSessions();
  const [sessionId, setSessionId] = React.useState("");
  const [text, setText] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<CsvImportResult | null>(null);
  const [done, setDone] = React.useState<number | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [report, setReport] = React.useState<CsvReport | null>(null);

  const session = (sessions ?? []).find((s) => s.id === sessionId);

  async function analyze(t: string, id: string) {
    await failure.guard("reading the CSV file", async () => {
      const s = await db.sessions.get(id);
      if (!s) throw new RecordNotFoundError("session");
      setPreview(await importTradesCsv(s, t, false));
    });
  }

  return (
    <Block title="CSV import (trades into a session)">
      <p className="text-sm text-muted-foreground">
        Use the template for the column format. Rows are validated one by one: valid rows import, invalid rows are listed with the reason.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <Label htmlFor="csv-import-session">Target session</Label>
          <Select
            id="csv-import-session"
            className="w-64"
            value={sessionId}
            onChange={(e) => {
              setSessionId(e.target.value);
              setDone(null);
              if (text && e.target.value) void analyze(text, e.target.value);
            }}
          >
            <option value="">Select a session...</option>
            {(sessions ?? []).map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="csv-file">CSV file</Label>
          <Input
            id="csv-file"
            type="file"
            accept=".csv,text/csv"
            className="h-auto py-1"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              setDone(null);
              setPreview(null);
              if (!f) return;
              const read = await failure.guard("reading the CSV file", () => f.text());
              if (!read.ok) return;
              setText(read.value);
              if (sessionId) await analyze(read.value, sessionId);
            }}
          />
        </div>
      </div>
      {preview && (
        <div className="flex flex-col gap-2 text-sm">
          {preview.missingColumns.length > 0 && (
            <p role="alert" className="text-destructive">Missing required columns: {preview.missingColumns.join(", ")}</p>
          )}
          <p>
            {preview.totalRows} rows read: <Badge tone="pos">{preview.trades.length} valid</Badge> <Badge tone={preview.errors.length ? "neg" : "neutral"}>{preview.errors.length} with errors</Badge>
          </p>
          {preview.errors.length > 0 && (
            <ul className="max-h-40 overflow-auto rounded-md border border-border p-2 text-xs">
              {preview.errors.map((er) => (
                <li key={er.row}>
                  Line {er.row}:{er.messages.join("; ")}
                </li>
              ))}
            </ul>
          )}
          <div>
            <Button
              disabled={busy || !session || preview.trades.length === 0}
              onClick={async () => {
                if (!session || text === null) return;
                setBusy(true);
                try {
                  const r = await failure.guard("importing the CSV", () => importTradesCsv(session, text, true));
                  if (!r.ok) return;
                  setDone(r.value.trades.length);
                  setReport({ imported: r.value.trades.length, rejected: r.value.rejected, fields: r.value.fields });
                  setPreview(null);
                  setText(null);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <FileUp data-icon="inline-start" />
              Import {preview.trades.length} valid rows
            </Button>
          </div>
        </div>
      )}
      {done !== null && <p role="status" className="text-sm">Imported {done} trades.</p>}
      <CsvReportDialog report={report} onClose={() => setReport(null)} />
    </Block>
  );
}

function DemoBlock() {
  const failure = useFailure();
  const sessions = useSessions();
  const hasDemo = (sessions ?? []).some(isDemoSession);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<string | null>(null);
  return (
    <Block title="Demo data">
      <p className="text-sm text-muted-foreground">
        Four synthetic sessions (a gold backtest and its forward test, an ES opening-range strategy and an NQ VWAP strategy) with about 330 trades. Removing demo data leaves your own sessions untouched.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await failure.guard("loading the demo data", loadDemoData);
              if (r.ok) setMsg(`Loaded ${r.value.sessions} sessions and ${r.value.trades} trades.`);
            } finally {
              setBusy(false);
            }
          }}
        >
          Load demo data
        </Button>
        <Button
          variant="outline"
          disabled={busy || !hasDemo}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await failure.guard("removing the demo data", removeDemoData);
              if (r.ok) setMsg(`Removed ${r.value} demo sessions.`);
            } finally {
              setBusy(false);
            }
          }}
        >
          Remove demo data
        </Button>
      </div>
      {msg && <p role="status" className="text-sm">{msg}</p>}
    </Block>
  );
}

function DangerBlock() {
  const [open, setOpen] = React.useState(false);
  const [typed, setTyped] = React.useState("");
  return (
    <div className="rounded-lg border border-destructive/50 p-4">
      <h3 className="mb-1 text-sm font-semibold text-destructive">Danger zone</h3>
      <p className="mb-3 text-sm text-muted-foreground">Erase every session, trade, screenshot, custom instrument and setting stored in this browser.</p>
      <Button variant="destructive" onClick={() => setOpen(true)}>
        <Trash2 data-icon="inline-start" />
        Delete all data
      </Button>
      <ConfirmDialog
        open={open}
        title="Delete all data?"
        description="This permanently removes everything stored by this app in this browser. Export a backup first if you might need it. It cannot be undone."
        confirmLabel="Delete everything"
        failureAction="deleting all data"
        confirmDisabled={typed !== "DELETE"}
        onCancel={() => {
          setOpen(false);
          setTyped("");
        }}
        onConfirm={async () => {
          await wipeEverything();
          setOpen(false);
          setTyped("");
        }}
      >
        <div className="mt-3">
          <Label htmlFor="danger-confirm">Type DELETE to confirm</Label>
          <Input id="danger-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </div>
      </ConfirmDialog>
    </div>
  );
}
