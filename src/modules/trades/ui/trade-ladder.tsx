import * as React from "react";
import { formatPrice } from "@/shared/lib/format";
import type { Direction, ExitLeg } from "../domain/types";
import { layoutLabels } from "./ladder-layout";

export interface LadderInput {
  direction: Direction;
  entryPrice: number;
  stopLoss: number;
  takeProfit?: number;
  maePrice?: number;
  mfePrice?: number;
  exits: readonly ExitLeg[];
  tickSize: number;
}

interface Mark {
  key: string;
  price: number;
  label: string;
  color: string;
  dash?: string;
  /** Marker shape drawn on the rail. */
  shape: "line" | "dot" | "tri";
}

const finite = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n);

/**
 * Vertical price ladder: stop, entry, target, exit legs and the MAE/MFE excursion on a shared price axis.
 * Pure SVG, no interaction required; every mark carries a text label so color is never the only cue.
 */
export function TradeLadder({ input, height = 320, compact = false }: { input: LadderInput; height?: number; compact?: boolean }) {
  const { entryPrice, stopLoss, takeProfit, maePrice, mfePrice, exits, tickSize, direction } = input;
  if (!finite(entryPrice) || !finite(stopLoss)) {
    return <p className="text-sm text-muted-foreground">Enter an entry price and a stop to see the ladder.</p>;
  }

  const marks: Mark[] = [
    { key: "stop", price: stopLoss, label: "Stop", color: "var(--neg)", dash: "5 3", shape: "line" },
    { key: "entry", price: entryPrice, label: "Entry", color: "var(--foreground)", shape: "line" },
  ];
  if (finite(takeProfit)) marks.push({ key: "target", price: takeProfit, label: "Target", color: "var(--pos)", dash: "5 3", shape: "line" });
  exits.forEach((e, i) => {
    if (finite(e.price)) marks.push({ key: `exit-${i}`, price: e.price, label: `Exit ${exits.length > 1 ? i + 1 : ""}`.trim(), color: "var(--series-1)", shape: "tri" });
  });
  if (finite(maePrice)) marks.push({ key: "mae", price: maePrice, label: "MAE", color: "var(--neg)", shape: "dot" });
  if (finite(mfePrice)) marks.push({ key: "mfe", price: mfePrice, label: "MFE", color: "var(--pos)", shape: "dot" });

  const prices = marks.map((m) => m.price);
  let lo = Math.min(...prices);
  let hi = Math.max(...prices);
  if (hi - lo < tickSize * 2) {
    lo -= tickSize * 2;
    hi += tickSize * 2;
  }
  const pad = (hi - lo) * 0.08;
  lo -= pad;
  hi += pad;

  const W = compact ? 230 : 320;
  const top = 12;
  const bottom = height - 12;
  const railX = 78;
  const y = (p: number) => bottom - ((p - lo) / (hi - lo)) * (bottom - top);

  // Marks stay at their true price; only the labels are pushed apart (min 13px) inside the ladder bounds.
  const labelY = layoutLabels(marks.map((m) => ({ key: m.key, y: y(m.price) })), 13, top, bottom);

  const entryY = y(entryPrice);
  const stopY = y(stopLoss);
  const targetY = finite(takeProfit) ? y(takeProfit) : null;
  const desc = marks.map((m) => `${m.label} ${formatPrice(m.price, tickSize)}`).join(", ");

  return (
    <svg
      viewBox={`0 0 ${W} ${height}`}
      width="100%"
      style={{ maxWidth: W }}
      role="img"
      aria-label={`Trade ladder, ${direction}: ${desc}`}
      className="select-none text-[11px]"
    >
      <title>{`Trade ladder (${direction}): ${desc}`}</title>
      {/* risk and reward zones */}
      <rect x={railX - 8} y={Math.min(entryY, stopY)} width={16} height={Math.abs(stopY - entryY)} fill="var(--neg)" opacity={0.18} />
      {targetY !== null && <rect x={railX - 8} y={Math.min(entryY, targetY)} width={16} height={Math.abs(targetY - entryY)} fill="var(--pos)" opacity={0.18} />}
      {/* rail */}
      <line x1={railX} x2={railX} y1={top} y2={bottom} stroke="var(--viz-grid, var(--border))" strokeWidth={1} />
      {/* excursion bar */}
      {finite(maePrice) && finite(mfePrice) && (
        <rect x={railX + 10} y={Math.min(y(maePrice), y(mfePrice))} width={3} height={Math.abs(y(maePrice) - y(mfePrice))} rx={1.5} fill="var(--muted-foreground)" opacity={0.5} />
      )}
      {marks.map((m) => {
        const py = y(m.price);
        const ly = labelY.get(m.key) ?? py;
        return (
          <g key={m.key}>
            {m.shape === "line" && <line x1={railX - 14} x2={railX + 14} y1={py} y2={py} stroke={m.color} strokeWidth={2} strokeDasharray={m.dash} />}
            {m.shape === "dot" && <circle cx={railX} cy={py} r={4} fill={m.color} stroke="var(--background)" strokeWidth={1.5} />}
            {m.shape === "tri" && <path d={`M${railX - 6} ${py - 5} L${railX + 6} ${py} L${railX - 6} ${py + 5} Z`} fill={m.color} stroke="var(--background)" strokeWidth={1} />}
            <line x1={railX + 16} x2={railX + 24} y1={py} y2={ly} stroke="var(--muted-foreground)" strokeWidth={0.5} opacity={0.6} />
            <text x={railX + 28} y={ly + 4} fill="var(--foreground)">
              <tspan fontWeight={600}>{m.label}</tspan>
              <tspan fill="var(--muted-foreground)" dx={5} className="tabular">
                {formatPrice(m.price, tickSize)}
              </tspan>
            </text>
          </g>
        );
      })}
      <text x={railX - 20} y={top + 4} textAnchor="end" fill="var(--muted-foreground)">
        {formatPrice(hi, tickSize)}
      </text>
      <text x={railX - 20} y={bottom + 4} textAnchor="end" fill="var(--muted-foreground)">
        {formatPrice(lo, tickSize)}
      </text>
    </svg>
  );
}
