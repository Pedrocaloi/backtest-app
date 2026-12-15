"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Columns3, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, ToggleChip } from "@/components/ui/controls";
import { ConfirmDialog, DirectionLabel, EmptyState, OutcomeBadge, Signed } from "@/shared/ui/primitives";
import { LinkButton } from "@/shared/ui/link-button";
import { formatCurrency, formatDuration, formatPercent, formatPrice, formatR } from "@/shared/lib/format";
import { annotateEquity } from "@/modules/analytics/domain/analyzed";
import { logTradeHref, sessionKind, type BacktestSession } from "@/modules/sessions/domain/types";
import { DISCIPLINE_LABELS, disciplineCategory } from "../domain/plan";
import { computeTradeMetrics, type TradeMetrics } from "../domain/trade-math";
import type { Trade } from "../domain/types";
import { deleteTrades } from "../infrastructure/trades.repo";
import { formatMarketTimeDisplay } from "./trade-detail";

interface Row {
  trade: Trade;
  m: TradeMetrics;
  /** Risk and P&L as a share of the session equity right before the trade (closed trades only). */
  riskPct: number | null;
  profitPct: number | null;
}

/** "GC → MGC" for cross-traded trades, the plain symbol otherwise. */
export function contractLabel(t: Pick<Trade, "symbol" | "chartSymbol">): string {
  return t.chartSymbol && t.chartSymbol !== t.symbol ? `${t.chartSymbol} → ${t.symbol}` : t.symbol;
}

interface Column {
  id: string;
  label: string;
  align?: "right";
  defaultOn: boolean;
  sortValue: (r: Row) => number | string | null;
  render: (r: Row) => React.ReactNode;
}

const COLUMNS: Column[] = [
  { id: "num", label: "#", defaultOn: true, sortValue: (r) => r.trade.tradeNumber, render: (r) => r.trade.tradeNumber },
  { id: "entry", label: "Entry time", defaultOn: true, sortValue: (r) => r.trade.entryTime, render: (r) => formatMarketTimeDisplay(r.trade.entryTime) },
  { id: "symbol", label: "Contract", defaultOn: true, sortValue: (r) => contractLabel(r.trade), render: (r) => contractLabel(r.trade) },
  { id: "dir", label: "Side", defaultOn: true, sortValue: (r) => r.trade.direction, render: (r) => <DirectionLabel direction={r.trade.direction} /> },
  { id: "setup", label: "Setup", defaultOn: true, sortValue: (r) => r.trade.setup, render: (r) => r.trade.setup || "—" },
  { id: "grade", label: "Grade", defaultOn: false, sortValue: (r) => r.trade.setupGrade, render: (r) => r.trade.setupGrade },
  { id: "qty", label: "Qty", align: "right", defaultOn: true, sortValue: (r) => r.trade.contracts, render: (r) => r.trade.contracts },
  { id: "entryPx", label: "Entry", align: "right", defaultOn: true, sortValue: (r) => r.trade.entryPrice, render: (r) => formatPrice(r.trade.entryPrice, r.trade.instrumentSnapshot.tickSize) },
  {
    id: "exitPx",
    label: "Avg exit",
    align: "right",
    defaultOn: true,
    sortValue: (r) => r.m.avgExitPrice,
    render: (r) => (r.m.avgExitPrice === null ? "—" : formatPrice(r.m.avgExitPrice, r.trade.instrumentSnapshot.tickSize)),
  },
  { id: "pnl", label: "Net P&L", align: "right", defaultOn: true, sortValue: (r) => (r.m.hasExits ? r.m.netPnl : null), render: (r) => (r.m.hasExits ? <Signed value={r.m.netPnl} format={(v) => formatCurrency(v)} /> : "—") },
  { id: "r", label: "R", align: "right", defaultOn: true, sortValue: (r) => (r.m.hasExits ? r.m.rMultiple : null), render: (r) => (r.m.hasExits ? <Signed value={r.m.rMultiple} format={(v) => formatR(v)} /> : "—") },
  { id: "riskPct", label: "Risk %", align: "right", defaultOn: true, sortValue: (r) => r.riskPct, render: (r) => formatPercent(r.riskPct, 2) },
  { id: "profitPct", label: "P&L %", align: "right", defaultOn: true, sortValue: (r) => r.profitPct, render: (r) => (r.profitPct === null ? "—" : <Signed value={r.profitPct} format={(v) => formatPercent(v, 2, true)} />) },
  { id: "outcome", label: "Outcome", defaultOn: true, sortValue: (r) => r.m.outcome ?? "open", render: (r) => <OutcomeBadge outcome={r.m.outcome} /> },
  { id: "duration", label: "Duration", align: "right", defaultOn: false, sortValue: (r) => r.m.durationMinutes, render: (r) => formatDuration(r.m.durationMinutes) },
  { id: "mae", label: "MAE R", align: "right", defaultOn: false, sortValue: (r) => r.m.maeR, render: (r) => (r.m.maeR === null ? "—" : formatR(r.m.maeR, { sign: false })) },
  { id: "mfe", label: "MFE R", align: "right", defaultOn: false, sortValue: (r) => r.m.mfeR, render: (r) => (r.m.mfeR === null ? "—" : formatR(r.m.mfeR, { sign: false })) },
  { id: "plan", label: "Rules (self-assessed)", defaultOn: false, sortValue: (r) => (r.trade.followedPlan ? 1 : 0), render: (r) => (r.trade.followedPlan ? "Followed" : "Broke") },
  { id: "logging", label: "Discipline", defaultOn: false, sortValue: (r) => DISCIPLINE_LABELS[disciplineCategory(r.trade)], render: (r) => (r.m.isClosed ? DISCIPLINE_LABELS[disciplineCategory(r.trade)] : r.trade.plan ? "Live-logged (open)" : "Not live-logged") },
  { id: "msession", label: "Market session", defaultOn: false, sortValue: (r) => r.trade.marketSession, render: (r) => r.trade.marketSession },
];

/** Sortable trades table with column visibility and bulk delete. */
export function TradesTable({ session, trades }: { session: BacktestSession; trades: Trade[] }) {
  const [visible, setVisible] = React.useState<Set<string>>(() => new Set(COLUMNS.filter((c) => c.defaultOn).map((c) => c.id)));
  const [showCols, setShowCols] = React.useState(false);
  const [sort, setSort] = React.useState<{ id: string; dir: 1 | -1 }>({ id: "num", dir: -1 });
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [confirm, setConfirm] = React.useState(false);

  const rows = React.useMemo<Row[]>(() => {
    const base = trades.map((t) => ({ trade: t, m: computeTradeMetrics(t, session) }));
    const pct = new Map(
      annotateEquity(
        base.filter((r) => r.m.isClosed).map((r) => ({ ...r, sessionName: session.name, sessionKind: sessionKind(session) })),
        () => session.startingBalance,
      ).map((r) => [r.trade.id, r] as const),
    );
    return base.map((r) => ({ ...r, riskPct: pct.get(r.trade.id)?.riskPct ?? null, profitPct: pct.get(r.trade.id)?.profitPct ?? null }));
  }, [trades, session]);
  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => !q || [r.trade.setup, r.trade.symbol, r.trade.chartSymbol ?? "", r.trade.notes ?? "", ...r.trade.tags].some((s) => s.toLowerCase().includes(q)));
  }, [rows, query]);
  const sorted = React.useMemo(() => {
    const col = COLUMNS.find((c) => c.id === sort.id) ?? COLUMNS[0];
    return [...filtered].sort((a, b) => {
      const x = col.sortValue(a);
      const y = col.sortValue(b);
      if (x === null && y === null) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return c * sort.dir || a.trade.tradeNumber - b.trade.tradeNumber;
    });
  }, [filtered, sort]);

  const cols = COLUMNS.filter((c) => visible.has(c.id));
  const allSelected = sorted.length > 0 && sorted.every((r) => selected.has(r.trade.id));

  if (trades.length === 0) {
    return (
      <EmptyState
        title="No trades in this session"
        description="Log your first trade to start building statistics. Screenshots, MAE/MFE and context tags are all optional."
        actions={<LinkButton href={logTradeHref(session)}>Log a trade</LinkButton>}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Search trades" placeholder="Search setup, symbol, tag, note..." className="w-64" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Button variant="outline" size="sm" aria-expanded={showCols} onClick={() => setShowCols((v) => !v)}>
          <Columns3 data-icon="inline-start" />
          Columns
        </Button>
        {selected.size > 0 && (
          <Button variant="destructive" size="sm" onClick={() => setConfirm(true)}>
            <Trash2 data-icon="inline-start" />
            Delete {selected.size} selected
          </Button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {sorted.length} of {trades.length} trades
        </span>
      </div>
      {showCols && (
        <div className="flex flex-wrap gap-1.5 rounded-lg border border-border p-2" role="group" aria-label="Visible columns">
          {COLUMNS.map((c) => (
            <ToggleChip
              key={c.id}
              active={visible.has(c.id)}
              onClick={() =>
                setVisible((cur) => {
                  const n = new Set(cur);
                  if (n.has(c.id)) n.delete(c.id);
                  else n.add(c.id);
                  return n;
                })
              }
            >
              {c.label}
            </ToggleChip>
          ))}
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-xs text-muted-foreground">
            <tr>
              <th className="w-9 px-2 py-2">
                <Checkbox
                  aria-label="Select all visible trades"
                  checked={allSelected}
                  onChange={(e) => setSelected(e.target.checked ? new Set(sorted.map((r) => r.trade.id)) : new Set())}
                />
              </th>
              {cols.map((c) => {
                const active = sort.id === c.id;
                return (
                  <th key={c.id} scope="col" aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className={`px-2 py-2 font-medium ${c.align === "right" ? "text-right" : "text-left"}`}>
                    <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort((s) => (s.id === c.id ? { id: c.id, dir: (s.dir * -1) as 1 | -1 } : { id: c.id, dir: 1 }))}>
                      {c.label}
                      {active && (sort.dir === 1 ? <ArrowUp className="size-3" aria-hidden="true" /> : <ArrowDown className="size-3" aria-hidden="true" />)}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.trade.id} className="border-t border-border hover:bg-muted/40">
                <td className="px-2 py-1.5">
                  <Checkbox
                    aria-label={`Select trade ${r.trade.tradeNumber}`}
                    checked={selected.has(r.trade.id)}
                    onChange={(e) =>
                      setSelected((cur) => {
                        const n = new Set(cur);
                        if (e.target.checked) n.add(r.trade.id);
                        else n.delete(r.trade.id);
                        return n;
                      })
                    }
                  />
                </td>
                {cols.map((c, i) => (
                  <td key={c.id} className={`px-2 py-1.5 tabular ${c.align === "right" ? "text-right" : ""}`}>
                    {i === 0 ? (
                      <Link href={`/trades/${r.trade.id}`} className="font-medium underline-offset-2 hover:underline">
                        {c.render(r)}
                      </Link>
                    ) : (
                      c.render(r)
                    )}
                  </td>
                ))}
              </tr>
            ))}
            {sorted.length === 0 && (
              <tr>
                <td colSpan={cols.length + 1} className="px-3 py-8 text-center text-muted-foreground">
                  No trades match the search.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <ConfirmDialog
        open={confirm}
        title={`Delete ${selected.size} trade${selected.size === 1 ? "" : "s"}?`}
        description="The selected trades and their screenshots are removed permanently."
        confirmLabel="Delete trades"
        failureAction="deleting the selected trades"
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          await deleteTrades([...selected]);
          setSelected(new Set());
          setConfirm(false);
        }}
      />
    </div>
  );
}
