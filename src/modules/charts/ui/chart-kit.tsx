"use client";

import * as React from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { cn } from "@/lib/utils";

/* ----------------------------------------------------------------------------
 * Tokens (CSS variables defined in globals.css; validated palette, dark + light)
 * -------------------------------------------------------------------------- */
export const SERIES = [
  "var(--series-1)",
  "var(--series-2)",
  "var(--series-3)",
  "var(--series-4)",
  "var(--series-5)",
  "var(--series-6)",
  "var(--series-7)",
  "var(--series-8)",
] as const;
export const POS = "var(--pos-fill)";
export const NEG = "var(--neg-fill)";
export const NEUTRAL = "var(--neutral-fill)";
export const INK = "var(--viz-ink)";
export const INK2 = "var(--viz-ink-2)";
export const GRID = "var(--viz-grid)";
export const AXIS = "var(--viz-axis)";
export const SURFACE = "var(--viz-surface)";

export const AXIS_TICK = { fontSize: 11, fill: INK2 } as const;
const MARGIN = { top: 8, right: 16, bottom: 4, left: 4 };

/* ----------------------------------------------------------------------------
 * Tooltip
 * -------------------------------------------------------------------------- */
export interface TipRow {
  color?: string;
  label: string;
  value: string;
  kind?: "line" | "dot" | "rect";
}
export interface TipContent {
  title?: string;
  rows: TipRow[];
}
interface RechartsTipPayload {
  name?: string | number;
  value?: unknown;
  color?: string;
  dataKey?: unknown;
  payload?: Record<string, unknown>;
}
export interface RechartsTipProps {
  active?: boolean;
  payload?: readonly RechartsTipPayload[];
  label?: string | number;
}

export function TipBox({ title, rows }: TipContent) {
  return (
    <div className="pointer-events-none min-w-32 rounded-md border border-border bg-popover px-2.5 py-2 text-xs text-popover-foreground shadow-lg">
      {title && <div className="mb-1 text-muted-foreground">{title}</div>}
      <div className="flex flex-col gap-0.5">
        {rows.map((r, i) => (
          <div key={i} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              {r.color && (
                <span
                  aria-hidden="true"
                  className={cn("inline-block", r.kind === "rect" ? "size-2 rounded-sm" : r.kind === "dot" ? "size-2 rounded-full" : "h-0.5 w-3 rounded")}
                  style={{ background: r.color }}
                />
              )}
              {r.label}
            </span>
            <span className="tabular font-semibold text-popover-foreground">{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Wraps a render function into a Recharts `content` prop. */
export function tip(render: (p: RechartsTipProps) => TipContent | null) {
  const Content = (props: unknown) => {
    const p = props as RechartsTipProps;
    if (!p.active || !p.payload || p.payload.length === 0) return null;
    const c = render(p);
    return c ? <TipBox {...c} /> : null;
  };
  Content.displayName = "ChartTip";
  return <Tooltip cursor={false} content={Content as never} isAnimationActive={false} />;
}

export function crosshairTip(render: (p: RechartsTipProps) => TipContent | null) {
  const Content = (props: unknown) => {
    const p = props as RechartsTipProps;
    if (!p.active || !p.payload || p.payload.length === 0) return null;
    const c = render(p);
    return c ? <TipBox {...c} /> : null;
  };
  Content.displayName = "ChartCrosshairTip";
  return <Tooltip cursor={{ stroke: AXIS, strokeWidth: 1 }} content={Content as never} isAnimationActive={false} />;
}

/* ----------------------------------------------------------------------------
 * Legend (always present for >= 2 series)
 * -------------------------------------------------------------------------- */
export interface LegendItem {
  label: string;
  color: string;
  kind?: "line" | "rect" | "dot";
}
export function ChartLegend({ items, className }: { items: LegendItem[]; className?: string }) {
  if (items.length < 2) return null;
  return (
    <ul className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground", className)} aria-label="Legend">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cn("inline-block", i.kind === "rect" ? "size-2.5 rounded-sm" : i.kind === "dot" ? "size-2.5 rounded-full" : "h-0.5 w-4 rounded")}
            style={{ background: i.color }}
          />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/** Scale legend for the diverging heat encodings. */
export function DivergingScale({ min, max, format }: { min: number; max: number; format: (v: number) => string }) {
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <span className="tabular">{format(min)}</span>
      <span
        aria-hidden="true"
        className="h-2 w-32 rounded-full"
        style={{ background: "linear-gradient(90deg, var(--div-neg), var(--div-mid), var(--div-pos))" }}
      />
      <span className="tabular">{format(max)}</span>
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Bars: <= 24px thick, 4px rounded data end, square at the baseline
 * -------------------------------------------------------------------------- */
interface BarShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
  value?: number | [number, number];
  payload?: { value?: number | null };
  horizontal?: boolean;
}

function roundedBarPath(x: number, y: number, w: number, h: number, horizontal: boolean, positive: boolean): string {
  const r = Math.max(0, Math.min(4, (horizontal ? h : w) / 2, (horizontal ? w : h)));
  if (horizontal) {
    // grows along x from the baseline at the left (positive) or right (negative) edge
    return positive
      ? `M${x},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} H${x} Z`
      : `M${x + w},${y} H${x + r} Q${x},${y} ${x},${y + r} V${y + h - r} Q${x},${y + h} ${x + r},${y + h} H${x + w} Z`;
  }
  return positive
    ? `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`
    : `M${x},${y} H${x + w} V${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} H${x + r} Q${x},${y + h} ${x},${y + h - r} Z`;
}

function makeBarShape(horizontal: boolean) {
  const Shape = (props: unknown) => {
    const p = props as BarShapeProps;
    const { x = 0, y = 0, width = 0, height = 0, fill } = p;
    const w = Math.abs(width);
    const h = Math.abs(height);
    const left = Math.min(x, x + width);
    const top = Math.min(y, y + height);
    if (w === 0 || h === 0) return <g />;
    const v = typeof p.payload?.value === "number" ? p.payload.value : 0;
    return <path className="bj-bar" d={roundedBarPath(left, top, w, h, horizontal, v >= 0)} fill={fill} />;
  };
  Shape.displayName = horizontal ? "HBarShape" : "VBarShape";
  return Shape;
}
const VBarShape = makeBarShape(false);
const HBarShape = makeBarShape(true);

export interface BarDatum {
  key: string;
  label: string;
  value: number | null;
  /** Rows of the tooltip. */
  tip?: TipRow[];
  fill?: string;
}

export function BarsChart({
  data,
  horizontal = false,
  valueFormat,
  signed = true,
  color = SERIES[0],
  labelWidth = 120,
  tipTitle,
  valueLabel,
  tickFormat,
  zeroLine = true,
  refLinesX = [],
}: {
  /** Vertical reference lines at category labels (columns only). */
  refLinesX?: { label: string; text: string }[];
  data: BarDatum[];
  horizontal?: boolean;
  valueFormat: (v: number) => string;
  /** Color bars by sign (status colors) instead of a single series color. */
  signed?: boolean;
  color?: string;
  labelWidth?: number;
  tipTitle?: (d: BarDatum) => string;
  valueLabel?: string;
  tickFormat?: (v: number) => string;
  zeroLine?: boolean;
}) {
  const rows = data.map((d) => ({ ...d, value: d.value ?? 0, missing: d.value === null }));
  const vals = rows.map((r) => r.value);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(0, ...vals);
  const span = hi - lo || 1;
  const domain: [number, number] = [lo < 0 ? lo - span * 0.2 : 0, hi > 0 ? hi + span * 0.2 : 0];
  const showLabels = rows.length <= 14;
  const fillFor = (r: (typeof rows)[number]) => r.fill ?? (signed ? (r.value >= 0 ? POS : NEG) : color);

  const labelContent = (props: unknown) => {
    const p = props as { x?: number; y?: number; width?: number; height?: number; value?: number; index?: number };
    const { x = 0, y = 0, width = 0, height = 0, value = 0 } = p;
    if (p.index !== undefined && rows[p.index]?.missing) return null;
    const txt = valueFormat(value);
    if (horizontal) {
      const end = value >= 0 ? Math.max(x, x + width) + 6 : Math.min(x, x + width) - 6;
      return (
        <text x={end} y={y + height / 2} dy="0.35em" textAnchor={value >= 0 ? "start" : "end"} fontSize={11} fill={INK}>
          {txt}
        </text>
      );
    }
    const top = Math.min(y, y + height);
    const bottom = Math.max(y, y + height);
    return (
      <text x={x + width / 2} y={value >= 0 ? top - 5 : bottom + 13} textAnchor="middle" fontSize={11} fill={INK}>
        {txt}
      </text>
    );
  };

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} layout={horizontal ? "vertical" : "horizontal"} margin={{ ...MARGIN, right: horizontal ? 36 : 16 }} barCategoryGap="22%">
        <CartesianGrid stroke={GRID} strokeDasharray="" horizontal={!horizontal} vertical={horizontal} />
        {horizontal ? (
          <>
            <XAxis type="number" domain={domain} tick={AXIS_TICK} tickLine={false} axisLine={false} tickFormatter={tickFormat ?? valueFormat} />
            <YAxis type="category" dataKey="label" width={labelWidth} tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: AXIS }} interval={0} />
          </>
        ) : (
          <>
            <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: AXIS }} interval="preserveStartEnd" minTickGap={8} />
            <YAxis type="number" domain={domain} tick={AXIS_TICK} tickLine={false} axisLine={false} width={48} tickFormatter={tickFormat ?? valueFormat} />
          </>
        )}
        {zeroLine && (horizontal ? <ReferenceLine x={0} stroke={AXIS} /> : <ReferenceLine y={0} stroke={AXIS} />)}
        {!horizontal &&
          refLinesX.map((r, i) => (
            <ReferenceLine
              key={r.text}
              x={r.label}
              stroke={INK2}
              strokeWidth={1}
              label={{ value: r.text, position: i === 0 ? "insideTopRight" : "insideTopLeft", fill: INK2, fontSize: 11 }}
            />
          ))}
        {tip((p) => {
          const d = p.payload?.[0]?.payload as (BarDatum & { missing?: boolean }) | undefined;
          if (!d) return null;
          return {
            title: tipTitle ? tipTitle(d) : d.label,
            rows: [
              { label: valueLabel ?? "Value", value: d.missing ? "—" : valueFormat(d.value ?? 0), color: fillFor(d as never), kind: "rect" },
              ...(d.tip ?? []),
            ],
          };
        })}
        <Bar dataKey="value" maxBarSize={24} shape={horizontal ? HBarShape : VBarShape} isAnimationActive={false}>
          {showLabels && <LabelList dataKey="value" content={labelContent as never} />}
          {rows.map((r) => (
            <Cell key={r.key} fill={fillFor(r)} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export interface GroupedBarSeries {
  key: string;
  label: string;
  color: string;
}

/**
 * Grouped columns: one bar per series in each category, on one value axis. Bars are separated by a 2px surface
 * gap; the legend is the caller's (ChartLegend) and the tooltip lists every series of the hovered category.
 */
export function GroupedBarsChart({
  data,
  series,
  valueFormat,
  tipTitle,
}: {
  /** One row per category: `label` plus one numeric field per series key. */
  data: ({ label: string } & Record<string, unknown>)[];
  series: GroupedBarSeries[];
  valueFormat: (v: number) => string;
  tipTitle?: (d: { label: string }) => string;
}) {
  const hi = Math.max(0, ...data.flatMap((d) => series.map((s) => (typeof d[s.key] === "number" ? (d[s.key] as number) : 0))));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={MARGIN} barCategoryGap="18%" barGap={2}>
        <CartesianGrid stroke={GRID} strokeDasharray="" vertical={false} />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: AXIS }} interval="preserveStartEnd" minTickGap={8} />
        <YAxis type="number" domain={[0, hi > 0 ? hi * 1.15 : 1]} tick={AXIS_TICK} tickLine={false} axisLine={false} width={48} tickFormatter={valueFormat} />
        <ReferenceLine y={0} stroke={AXIS} />
        {tip((p) => {
          const d = p.payload?.[0]?.payload as ({ label: string } & Record<string, unknown>) | undefined;
          if (!d) return null;
          return {
            title: tipTitle ? tipTitle(d) : d.label,
            rows: series.map((s) => ({ color: s.color, kind: "rect" as const, label: s.label, value: valueFormat(typeof d[s.key] === "number" ? (d[s.key] as number) : 0) })),
          };
        })}
        {series.map((s) => (
          <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} maxBarSize={14} shape={VBarShape} isAnimationActive={false} stroke={SURFACE} strokeWidth={0} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

/* ----------------------------------------------------------------------------
 * Lines / areas (2px lines, 10% area wash, crosshair tooltip, end dot)
 * -------------------------------------------------------------------------- */
export interface LineSeriesDef {
  key: string;
  label: string;
  color: string;
  area?: boolean;
  /** Draw in a muted weight (e.g. "Other"). */
  muted?: boolean;
}

export function LinesChart({
  data,
  xKey,
  series,
  xFormat = (v) => String(v),
  yFormat,
  xTipTitle,
  refLines = [],
  yDomain,
  numericX = false,
  step = false,
  yWidth = 56,
}: {
  data: Record<string, unknown>[];
  xKey: string;
  series: LineSeriesDef[];
  xFormat?: (v: number | string) => string;
  yFormat: (v: number) => string;
  xTipTitle?: (point: Record<string, unknown>) => string;
  refLines?: { y: number; label?: string }[];
  yDomain?: [number | "auto" | "dataMin" | "dataMax", number | "auto" | "dataMin" | "dataMax"];
  numericX?: boolean;
  step?: boolean;
  yWidth?: number;
}) {
  // The end dot of each series sits on its own last point (series can be different lengths).
  const lastOf = (key: string) => {
    for (let i = data.length - 1; i >= 0; i--) if (typeof data[i][key] === "number") return data[i];
    return undefined;
  };
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ ...MARGIN, right: 24 }}>
        <CartesianGrid stroke={GRID} strokeDasharray="" vertical={false} />
        <XAxis
          dataKey={xKey}
          type={numericX ? "number" : "category"}
          domain={numericX ? ["dataMin", "dataMax"] : undefined}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={{ stroke: AXIS }}
          tickFormatter={(v) => xFormat(v as number | string)}
          minTickGap={36}
          interval={numericX ? undefined : "preserveStartEnd"}
        />
        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={yWidth} tickFormatter={(v) => yFormat(v as number)} domain={yDomain ?? ["auto", "auto"]} />
        {refLines.map((r) => (
          <ReferenceLine
            key={r.y + (r.label ?? "")}
            y={r.y}
            stroke={AXIS}
            label={r.label ? { value: r.label, position: "insideTopRight", fill: INK2, fontSize: 11 } : undefined}
          />
        ))}
        {crosshairTip((p) => {
          const point = p.payload?.[0]?.payload;
          if (!point) return null;
          return {
            title: xTipTitle ? xTipTitle(point) : xFormat(point[xKey] as number | string),
            rows: series
              .map((s) => ({ s, v: point[s.key] }))
              .filter((x) => typeof x.v === "number")
              .map((x) => ({ color: x.s.color, label: x.s.label, value: yFormat(x.v as number) })),
          };
        })}
        {series.map((s) =>
          s.area ? (
            <Area
              key={s.key}
              dataKey={s.key}
              type={step ? "stepAfter" : "linear"}
              stroke={s.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              fill={s.color}
              fillOpacity={0.1}
              dot={false}
              activeDot={{ r: 4, stroke: SURFACE, strokeWidth: 2, fill: s.color }}
              isAnimationActive={false}
              connectNulls
            />
          ) : (
            <Line
              key={s.key}
              dataKey={s.key}
              type={step ? "stepAfter" : "linear"}
              stroke={s.color}
              strokeWidth={s.muted ? 1.5 : 2}
              strokeLinejoin="round"
              strokeLinecap="round"
              dot={false}
              activeDot={{ r: 4, stroke: SURFACE, strokeWidth: 2, fill: s.color }}
              isAnimationActive={false}
              connectNulls
            />
          ),
        )}
        {series.map((s) => {
          const last = lastOf(s.key);
          return last ? (
            <ReferenceDot key={`end-${s.key}`} x={last[xKey] as number | string} y={last[s.key] as number} r={4} fill={s.color} stroke={SURFACE} strokeWidth={2} ifOverflow="visible" />
          ) : null;
        })}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/* ----------------------------------------------------------------------------
 * Scatter / bubble (>= 24px hit area, 8px+ dots with a 2px surface ring)
 * -------------------------------------------------------------------------- */
export interface ScatterPoint {
  x: number;
  y: number;
  tip: TipRow[];
  title?: string;
  /** Bubble radius in px (defaults to 4). */
  r?: number;
}
export interface ScatterSeries {
  name: string;
  color: string;
  points: ScatterPoint[];
}

function makeDot(color: string) {
  const Dot = (props: unknown) => {
    const p = props as { cx?: number; cy?: number; payload?: ScatterPoint };
    const { cx = 0, cy = 0 } = p;
    const r = p.payload?.r ?? 4;
    return (
      <g className="bj-dot">
        <circle cx={cx} cy={cy} r={Math.max(12, r + 4)} fill="transparent" />
        <circle cx={cx} cy={cy} r={r} fill={color} fillOpacity={0.85} stroke={SURFACE} strokeWidth={2} />
      </g>
    );
  };
  Dot.displayName = "ScatterDot";
  return Dot;
}

export function ScatterPlot({
  series,
  xLabel,
  yLabel,
  xFormat,
  yFormat,
  refLines = [],
  diagonal,
  xDomain,
  yDomain,
}: {
  series: ScatterSeries[];
  xLabel: string;
  yLabel: string;
  xFormat: (v: number) => string;
  yFormat: (v: number) => string;
  refLines?: { axis: "x" | "y"; value: number; label?: string }[];
  /** y = x reference over the given range. */
  diagonal?: { from: number; to: number; label?: string };
  xDomain?: [number | "auto" | "dataMin" | "dataMax", number | "auto" | "dataMin" | "dataMax"];
  yDomain?: [number | "auto" | "dataMin" | "dataMax", number | "auto" | "dataMin" | "dataMax"];
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ScatterChart margin={{ top: 8, right: 16, bottom: 18, left: 4 }}>
        <CartesianGrid stroke={GRID} strokeDasharray="" />
        <XAxis
          type="number"
          dataKey="x"
          name={xLabel}
          domain={xDomain ?? ["auto", "auto"]}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={{ stroke: AXIS }}
          tickFormatter={(v) => xFormat(v as number)}
          label={{ value: xLabel, position: "insideBottom", offset: -10, fill: INK2, fontSize: 11 }}
        />
        <YAxis
          type="number"
          dataKey="y"
          name={yLabel}
          domain={yDomain ?? ["auto", "auto"]}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          width={52}
          tickFormatter={(v) => yFormat(v as number)}
        />
        <ZAxis range={[40, 40]} />
        {refLines.map((r) =>
          r.axis === "x" ? (
            <ReferenceLine key={`x${r.value}`} x={r.value} stroke={AXIS} label={r.label ? { value: r.label, position: "insideTopRight", fill: INK2, fontSize: 11 } : undefined} />
          ) : (
            <ReferenceLine key={`y${r.value}`} y={r.value} stroke={AXIS} label={r.label ? { value: r.label, position: "insideTopRight", fill: INK2, fontSize: 11 } : undefined} />
          ),
        )}
        {diagonal && (
          <ReferenceLine
            segment={[
              { x: diagonal.from, y: diagonal.from },
              { x: diagonal.to, y: diagonal.to },
            ]}
            stroke={AXIS}
            label={diagonal.label ? { value: diagonal.label, position: "insideTopLeft", fill: INK2, fontSize: 11 } : undefined}
          />
        )}
        {tip((p) => {
          const pt = p.payload?.[0]?.payload as ScatterPoint | undefined;
          if (!pt?.tip) return null;
          return { title: pt.title, rows: pt.tip };
        })}
        {series.map((s) => (
          <Scatter key={s.name} name={s.name} data={s.points} fill={s.color} shape={makeDot(s.color) as never} isAnimationActive={false} />
        ))}
      </ScatterChart>
    </ResponsiveContainer>
  );
}

/* ----------------------------------------------------------------------------
 * Diverging cell color (blue <-> red around a neutral midpoint)
 * -------------------------------------------------------------------------- */
export function divergingColor(value: number, maxAbs: number): { background: string; strong: boolean } {
  if (!Number.isFinite(value) || maxAbs <= 0) return { background: "var(--div-mid)", strong: false };
  const pct = Math.min(1, Math.abs(value) / maxAbs) * 85;
  const arm = value >= 0 ? "var(--div-pos)" : "var(--div-neg)";
  return { background: `color-mix(in oklab, var(--div-mid), ${arm} ${pct.toFixed(1)}%)`, strong: pct > 45 };
}
