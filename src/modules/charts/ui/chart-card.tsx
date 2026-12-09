"use client";

import * as React from "react";
import { Maximize2, Minimize2, Table2, BarChart3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface ChartTable {
  columns: string[];
  rows: (string | number | null)[][];
}

interface ChartCardProps {
  title: string;
  /** One-line "How to read it". */
  howToRead: string;
  table?: ChartTable;
  /** Plot height in px (including the x axis band). */
  height?: number;
  /** Shown above the plot (legend, toggles). */
  toolbar?: React.ReactNode;
  /** Optional footer note under the plot. */
  note?: React.ReactNode;
  className?: string;
  empty?: boolean;
  emptyMessage?: string;
  children: React.ReactNode;
}

export function ChartCard({
  title,
  howToRead,
  table,
  height = 260,
  toolbar,
  note,
  className,
  empty,
  emptyMessage = "Not enough data yet for this chart.",
  children,
}: ChartCardProps) {
  const [showTable, setShowTable] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const plotHeight = expanded ? Math.round(height * 1.5) : height;
  return (
    <section
      aria-label={title}
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-3.5",
        expanded && "lg:col-span-2",
        className,
      )}
    >
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold">{title}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{howToRead}</p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {table && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-pressed={showTable}
              aria-label={showTable ? "Show chart" : "Show table view"}
              title={showTable ? "Show chart" : "Table view"}
              onClick={() => setShowTable((v) => !v)}
            >
              {showTable ? <BarChart3 /> : <Table2 />}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-pressed={expanded}
            aria-label={expanded ? "Collapse chart" : "Expand chart to full width"}
            title={expanded ? "Collapse" : "Expand"}
            className="hidden lg:inline-flex"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </Button>
        </div>
      </header>
      {toolbar && !showTable && <div className="flex flex-wrap items-center justify-between gap-2">{toolbar}</div>}
      <div style={{ height: plotHeight }} className="min-h-0 w-full">
        {empty ? (
          <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-border px-4 text-center text-xs text-muted-foreground">
            {emptyMessage}
          </div>
        ) : showTable && table ? (
          <DataTable table={table} />
        ) : (
          children
        )}
      </div>
      {note && <div className="text-xs text-muted-foreground">{note}</div>}
    </section>
  );
}

function DataTable({ table }: { table: ChartTable }) {
  const rows = table.rows.slice(0, 500);
  return (
    <div className="h-full overflow-auto rounded-lg border border-border">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-muted text-left text-muted-foreground">
          <tr>
            {table.columns.map((c) => (
              <th key={c} className="whitespace-nowrap px-2 py-1.5 font-medium">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-border">
              {r.map((v, j) => (
                <td key={j} className="whitespace-nowrap px-2 py-1 tabular">
                  {v ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {table.rows.length > rows.length && (
        <p className="p-2 text-xs text-muted-foreground">Showing the first {rows.length} of {table.rows.length} rows.</p>
      )}
    </div>
  );
}
