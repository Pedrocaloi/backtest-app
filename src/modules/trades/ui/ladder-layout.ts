export interface LabelAnchor {
  key: string;
  /** True y position of the mark (px, increasing downward). */
  y: number;
}

/**
 * Deterministic label de-collision for a vertical ladder.
 * Labels are ordered by y (ties keep input order), pushed apart to at least `minGap`,
 * and kept inside [top, bottom]. Marks keep their true y; only label positions move.
 * If the labels cannot all fit (n * minGap larger than the range), they are packed from `top` at `minGap`.
 */
export function layoutLabels(anchors: readonly LabelAnchor[], minGap: number, top: number, bottom: number): Map<string, number> {
  const order = anchors.map((a, i) => ({ ...a, i })).sort((a, b) => a.y - b.y || a.i - b.i);
  const ys = order.map((a) => Math.min(Math.max(a.y, top), bottom));

  // Forward pass: push down whatever overlaps the label above.
  for (let k = 1; k < ys.length; k++) ys[k] = Math.max(ys[k], ys[k - 1] + minGap);
  // Backward pass: if the stack overflowed the bottom, pull it back up.
  if (ys.length > 0 && ys[ys.length - 1] > bottom) {
    ys[ys.length - 1] = bottom;
    for (let k = ys.length - 2; k >= 0; k--) ys[k] = Math.min(ys[k], ys[k + 1] - minGap);
  }
  // Not enough room for everyone: keep the gap and let the stack start at the top.
  if (ys.length > 0 && ys[0] < top) {
    ys[0] = top;
    for (let k = 1; k < ys.length; k++) ys[k] = Math.max(ys[k], ys[k - 1] + minGap);
  }

  return new Map(order.map((a, k) => [a.key, ys[k]]));
}
