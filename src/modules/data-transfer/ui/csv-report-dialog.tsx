"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { downloadText } from "@/shared/lib/download";
import { todayLocalDate } from "@/shared/lib/id";
import { useFailure } from "@/shared/ui/failure-dialog";
import { csvReportSummary, rejectedRowsToCsv, type CsvRejectedRow } from "../domain/csv";

export interface CsvReport {
  imported: number;
  rejected: CsvRejectedRow[];
  /** Header columns of the imported file, in order. */
  fields: string[];
}

/**
 * Shown after a CSV import: how many rows went in, which were rejected and why (plain English, up to 50 rows,
 * then "and K more"), and a download of the rejected rows with an added `error` column so they can be fixed and
 * imported again.
 */
export function CsvReportDialog({ report, onClose }: { report: CsvReport | null; onClose: () => void }) {
  const failure = useFailure();
  const summary = report ? csvReportSummary(report.imported, report.rejected) : null;
  const hasRejected = !!report && report.rejected.length > 0;

  return (
    <Dialog
      open={report !== null}
      onClose={onClose}
      role={hasRejected ? "alertdialog" : "dialog"}
      className="bj-dialog-md"
      title={summary?.title ?? "CSV import"}
      description={hasRejected ? "Rejected rows were not imported. Download them, fix the reasons listed and import the file again." : "Every row was imported."}
      footer={
        <>
          {hasRejected && report && (
            <Button
              variant="outline"
              onClick={() =>
                void failure.guard("exporting the rejected rows", () =>
                  downloadText(`rejected-rows-${todayLocalDate()}.csv`, rejectedRowsToCsv(report.fields, report.rejected), "text/csv"),
                )
              }
            >
              <Download data-icon="inline-start" />
              Download rejected rows
            </Button>
          )}
          <Button onClick={onClose} data-autofocus>
            Close
          </Button>
        </>
      }
    >
      {summary && hasRejected && (
        <div className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto pr-1">
          <ul className="flex flex-col gap-1.5">
            {summary.shown.map((r) => (
              <li key={r.row} className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-1.5 text-sm">
                <span className="font-medium">Line {r.row}</span>
                <ul className="mt-0.5 list-disc pl-5 text-xs text-muted-foreground">
                  {/* Messages can repeat within a row, so the index is part of the key. */}
                  {r.messages.map((m, i) => (
                    <li key={`${i}-${m}`}>{m}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {summary.more > 0 && <p className="text-sm text-muted-foreground">and {summary.more} more</p>}
        </div>
      )}
    </Dialog>
  );
}
