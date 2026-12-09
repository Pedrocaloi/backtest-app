export type InstrumentCategory =
  | "equity-index"
  | "energy"
  | "metals"
  | "rates"
  | "fx"
  | "ags"
  | "crypto"
  | "other";

export interface InstrumentSpec {
  symbol: string;
  name: string;
  exchange: string;
  category: InstrumentCategory;
  tickSize: number;
  tickValue: number;
  isMicro: boolean;
  /** Per contract, round turn. Approximate - user editable. */
  defaultCommissionRT: number;
  isCustom: boolean;
  /** Contracts of the same underlying (e.g. ES/MES share "sp500"). Optional for backward compatibility. */
  family?: string;
}

export const STANDARD_COMMISSION_RT = 4.5;
export const MICRO_COMMISSION_RT = 1.3;

export const INSTRUMENT_CATEGORY_LABELS: Record<InstrumentCategory, string> = {
  "equity-index": "Equity index",
  energy: "Energy",
  metals: "Metals",
  rates: "Rates",
  fx: "FX",
  ags: "Agriculture",
  crypto: "Crypto",
  other: "Other",
};

type Row = [string, string, string, InstrumentCategory, number, number, boolean, string?];

const ROWS: Row[] = [
  ["ES", "E-mini S&P 500", "CME", "equity-index", 0.25, 12.5, false, "sp500"],
  ["MES", "Micro E-mini S&P 500", "CME", "equity-index", 0.25, 1.25, true, "sp500"],
  ["NQ", "E-mini Nasdaq-100", "CME", "equity-index", 0.25, 5, false, "nasdaq100"],
  ["MNQ", "Micro E-mini Nasdaq-100", "CME", "equity-index", 0.25, 0.5, true, "nasdaq100"],
  ["YM", "E-mini Dow", "CBOT", "equity-index", 1, 5, false, "dow"],
  ["MYM", "Micro E-mini Dow", "CBOT", "equity-index", 1, 0.5, true, "dow"],
  ["RTY", "E-mini Russell 2000", "CME", "equity-index", 0.1, 5, false, "russell2000"],
  ["M2K", "Micro E-mini Russell 2000", "CME", "equity-index", 0.1, 0.5, true, "russell2000"],
  ["CL", "Crude Oil", "NYMEX", "energy", 0.01, 10, false, "crude"],
  ["MCL", "Micro Crude Oil", "NYMEX", "energy", 0.01, 1, true, "crude"],
  ["NG", "Natural Gas", "NYMEX", "energy", 0.001, 10, false],
  ["GC", "Gold", "COMEX", "metals", 0.1, 10, false, "gold"],
  ["MGC", "Micro Gold", "COMEX", "metals", 0.1, 1, true, "gold"],
  ["SI", "Silver", "COMEX", "metals", 0.005, 25, false, "silver"],
  ["SIL", "Micro Silver (1,000 oz)", "COMEX", "metals", 0.005, 5, true, "silver"],
  ["HG", "Copper", "COMEX", "metals", 0.0005, 12.5, false, "copper"],
  ["MHG", "Micro Copper", "COMEX", "metals", 0.0005, 1.25, true, "copper"],
  ["ZB", "30-Year T-Bond", "CBOT", "rates", 0.03125, 31.25, false],
  ["ZN", "10-Year T-Note", "CBOT", "rates", 0.015625, 15.625, false],
  ["ZF", "5-Year T-Note", "CBOT", "rates", 0.0078125, 7.8125, false],
  ["ZT", "2-Year T-Note", "CBOT", "rates", 0.00390625, 7.8125, false],
  ["6E", "Euro FX", "CME", "fx", 0.00005, 6.25, false, "euro"],
  ["M6E", "Micro Euro FX", "CME", "fx", 0.0001, 1.25, true, "euro"],
  ["6B", "British Pound", "CME", "fx", 0.0001, 6.25, false],
  ["6J", "Japanese Yen", "CME", "fx", 0.0000005, 6.25, false],
  ["6A", "Australian Dollar", "CME", "fx", 0.00005, 5, false],
  ["6C", "Canadian Dollar", "CME", "fx", 0.00005, 5, false],
  ["BTC", "Bitcoin", "CME", "crypto", 5, 25, false, "bitcoin"],
  ["MBT", "Micro Bitcoin", "CME", "crypto", 5, 0.5, true, "bitcoin"],
  ["ZC", "Corn", "CBOT", "ags", 0.25, 12.5, false],
  ["ZS", "Soybeans", "CBOT", "ags", 0.25, 12.5, false],
  ["ZW", "Wheat", "CBOT", "ags", 0.25, 12.5, false],
];

export const INSTRUMENT_PRESETS: readonly InstrumentSpec[] = ROWS.map(
  ([symbol, name, exchange, category, tickSize, tickValue, isMicro, family]) => ({
    symbol,
    name,
    exchange,
    category,
    tickSize,
    tickValue,
    isMicro,
    defaultCommissionRT: isMicro ? MICRO_COMMISSION_RT : STANDARD_COMMISSION_RT,
    isCustom: false,
    ...(family ? { family } : {}),
  }),
);

export const PRESET_BY_SYMBOL: ReadonlyMap<string, InstrumentSpec> = new Map(
  INSTRUMENT_PRESETS.map((i) => [i.symbol, i]),
);

/** Dollar value of one full point. */
export function pointValue(spec: { tickSize: number; tickValue: number }): number {
  return spec.tickValue / spec.tickSize;
}

/** Other symbols in the same family as `symbol` (same underlying, e.g. GC -> MGC). Empty when the family is unknown. */
export function relatedContracts(symbol: string, specs: readonly InstrumentSpec[]): string[] {
  const family = specs.find((s) => s.symbol === symbol)?.family;
  if (!family) return [];
  return specs.filter((s) => s.family === family && s.symbol !== symbol).map((s) => s.symbol);
}

/** Frozen snapshot of the analyzed contract stored on cross-traded trades. */
export function chartSnapshotOf(spec: Pick<InstrumentSpec, "tickSize" | "tickValue" | "defaultCommissionRT">): {
  tickSize: number;
  tickValue: number;
  commissionRT: number;
} {
  return { tickSize: spec.tickSize, tickValue: spec.tickValue, commissionRT: spec.defaultCommissionRT };
}

export function roundToTick(price: number, tickSize: number): number {
  const rounded = Math.round(price / tickSize) * tickSize;
  // strip floating noise
  return Number(rounded.toPrecision(12));
}

export function isOnTick(price: number, tickSize: number): boolean {
  return Math.abs(Math.round(price / tickSize) * tickSize - price) <= 1e-9;
}

/**
 * Merge presets with custom instruments (custom wins on symbol clash) and apply
 * per-symbol commission overrides.
 */
export function resolveInstruments(
  custom: readonly InstrumentSpec[],
  commissionOverrides: Readonly<Record<string, number>> = {},
): InstrumentSpec[] {
  const map = new Map<string, InstrumentSpec>();
  for (const p of INSTRUMENT_PRESETS) map.set(p.symbol, p);
  for (const c of custom) map.set(c.symbol, { ...c, isCustom: true });
  return [...map.values()].map((i) =>
    commissionOverrides[i.symbol] !== undefined ? { ...i, defaultCommissionRT: commissionOverrides[i.symbol] } : i,
  );
}
