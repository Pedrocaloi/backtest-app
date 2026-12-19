/** Formatting helpers. Ratios (win rate, drawdown %, ...) are fractions in [0, 1]. */

export const MINUS = "−";
export const DASH = "—";

function isNum(v: number | null | undefined): v is number {
  return typeof v === "number" && !Number.isNaN(v);
}

const nf = (decimals: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

const cache = new Map<number, Intl.NumberFormat>();
function fmt(decimals: number): Intl.NumberFormat {
  let f = cache.get(decimals);
  if (!f) {
    f = nf(decimals);
    cache.set(decimals, f);
  }
  return f;
}

/** Plain number with fixed decimals; negative numbers use a true minus sign. */
export function formatNumber(v: number | null | undefined, decimals = 2): string {
  if (!isNum(v)) return DASH;
  if (!Number.isFinite(v)) return v > 0 ? "∞" : `${MINUS}∞`;
  const s = fmt(decimals).format(Math.abs(v));
  return v < 0 && Number(s.replace(/,/g, "")) !== 0 ? `${MINUS}${s}` : s;
}

/** Currency: +$1,234.50 / −$320.00. `sign` forces a leading + for positive values. */
export function formatCurrency(
  v: number | null | undefined,
  opts: { sign?: boolean; decimals?: number } = {},
): string {
  const { sign = true, decimals = 2 } = opts;
  if (!isNum(v)) return DASH;
  if (!Number.isFinite(v)) return v > 0 ? "∞" : `${MINUS}∞`;
  const body = fmt(decimals).format(Math.abs(v));
  const isZero = Number(body.replace(/,/g, "")) === 0;
  if (v < 0 && !isZero) return `${MINUS}$${body}`;
  if (v > 0 && sign && !isZero) return `+$${body}`;
  return `$${body}`;
}

/** R multiple: +1.25R / −0.50R. */
export function formatR(v: number | null | undefined, opts: { sign?: boolean; decimals?: number } = {}): string {
  const { sign = true, decimals = 2 } = opts;
  if (!isNum(v)) return DASH;
  const body = fmt(decimals).format(Math.abs(v));
  const isZero = Number(body.replace(/,/g, "")) === 0;
  if (v < 0 && !isZero) return `${MINUS}${body}R`;
  if (v > 0 && sign && !isZero) return `+${body}R`;
  return `${body}R`;
}

/** Fraction -> percent string. 0.4567 -> "45.7%". */
export function formatPercent(v: number | null | undefined, decimals = 1, sign = false): string {
  if (!isNum(v)) return DASH;
  const body = fmt(decimals).format(Math.abs(v * 100));
  const isZero = Number(body.replace(/,/g, "")) === 0;
  if (v < 0 && !isZero) return `${MINUS}${body}%`;
  if (v > 0 && sign && !isZero) return `+${body}%`;
  return `${body}%`;
}

/** Profit factor and similar ratios: Infinity -> "∞", null -> "—". */
export function formatRatio(v: number | null | undefined, decimals = 2): string {
  if (v === Infinity) return "∞";
  return formatNumber(v, decimals);
}

export function formatTicks(v: number | null | undefined, opts: { sign?: boolean; decimals?: number } = {}): string {
  const { sign = false, decimals = 1 } = opts;
  if (!isNum(v)) return DASH;
  let body = fmt(decimals).format(Math.abs(v));
  if (body.includes(".")) body = body.replace(/\.?0+$/, "");
  const isZero = Number(body.replace(/,/g, "")) === 0;
  const unit = Math.abs(v) === 1 ? "tick" : "ticks";
  if (v < 0 && !isZero) return `${MINUS}${body} ${unit}`;
  if (v > 0 && sign) return `+${body} ${unit}`;
  return `${body} ${unit}`;
}

/** Number of decimals needed to print prices on a given tick size. */
export function decimalsFromTick(tickSize: number): number {
  if (!(tickSize > 0)) return 2;
  for (let d = 0; d <= 8; d++) {
    const scaled = tickSize * 10 ** d;
    const r = Math.round(scaled);
    if (r >= 1 && Math.abs(r - scaled) <= 1e-7 * r) return d;
  }
  return 8;
}

export function formatPrice(v: number | null | undefined, tickSize: number): string {
  if (!isNum(v)) return DASH;
  const body = fmt(decimalsFromTick(tickSize)).format(Math.abs(v));
  return v < 0 ? `${MINUS}${body}` : body;
}

/** 85 -> "1h 25m"; 45 -> "45m"; 1500 -> "1d 1h". */
export function formatDuration(minutes: number | null | undefined): string {
  if (!isNum(minutes)) return DASH;
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m}m`;
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  if (d > 0) return h > 0 ? `${d}d ${h}h` : `${d}d`;
  return mm > 0 ? `${h}h ${mm}m` : `${h}h`;
}

export function signOf(v: number | null | undefined): -1 | 0 | 1 {
  if (!isNum(v) || v === 0) return 0;
  return v > 0 ? 1 : -1;
}

/** Compact currency for axis ticks: 12,500 -> $12.5K. */
export function formatCompactCurrency(v: number): string {
  const a = Math.abs(v);
  const s = v < 0 ? MINUS : "";
  if (a >= 1_000_000) return `${s}$${trim(a / 1_000_000)}M`;
  if (a >= 10_000) return `${s}$${trim(a / 1_000)}K`;
  return `${s}$${fmt(0).format(a)}`;
}

function trim(n: number): string {
  return fmt(1).format(n).replace(/\.0$/, "");
}

/** File sizes in binary units: "0 B", "812 B", "1.5 KB", "12 MB", "1.25 GB". */
export function formatBytes(bytes: number | null | undefined): string {
  if (!isNum(bytes) || bytes < 0) return DASH;
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  const text = value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2);
  return `${text.includes(".") ? text.replace(/\.?0+$/, "") : text} ${units[i]}`;
}
