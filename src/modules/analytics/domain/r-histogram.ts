/** 0.5R buckets from -3R to +5R; the tails collect everything beyond. Shared by the R distribution charts. */
export const R_BINS: readonly number[] = Array.from({ length: 17 }, (_, i) => -3 + i * 0.5);

/** The bucket center a trade with this R falls into. */
export function rBinOf(r: number): number {
  const c = Math.min(5, Math.max(-3, Math.round(r * 2) / 2));
  return c === 0 ? 0 : c; // normalize -0
}

/** Trades per bucket, in R_BINS order. */
export function rHistogram(rs: readonly number[]): number[] {
  const counts = new Map<number, number>(R_BINS.map((b) => [b, 0]));
  for (const r of rs) {
    const c = rBinOf(r);
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return R_BINS.map((b) => counts.get(b) ?? 0);
}

/** Axis label of a bucket center ("≤−3", "−0.5", "0", "+1.5", "≥+5"). */
export function rBinLabel(c: number): string {
  return c <= -3 ? "≤−3" : c >= 5 ? "≥+5" : c === 0 ? "0" : `${c < 0 ? "−" : "+"}${Math.abs(c)}`;
}
