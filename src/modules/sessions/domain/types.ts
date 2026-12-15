export type RiskModel = "fixed-dollar" | "percent-equity" | "fixed-contracts";
export type SessionStatus = "active" | "completed" | "archived";
export type ChartType = "time" | "tick" | "volume" | "range" | "renko" | "footprint" | "other";

export interface PropRules {
  accountSize: number;
  profitTarget: number;
  maxTrailingDrawdown: number;
  /** High-water mark updated at day close or after every trade. */
  trailingMode: "end-of-day" | "per-trade";
  /** Threshold stops trailing once it reaches accountSize. */
  lockAtStartingBalance: boolean;
  dailyLossLimit?: number;
  /** Best day must be <= X% of total profit. */
  consistencyMaxDayPct?: number;
  minTradingDays?: number;
}

/** Default cross-trading setup applied to new trades of a session (analyze one contract, execute another). */
export interface CrossTrading {
  enabled: boolean;
  chartSymbol: string;
  executionSymbol: string;
}

/** A session is a historical replay (backtest) or the strategy traded in real time (forward test). */
export type SessionKind = "backtest" | "forward";
export type ForwardAccountType = "sim" | "evaluation" | "funded" | "live";

export interface ForwardInfo {
  accountType: ForwardAccountType;
  /** Free text, e.g. "ATAS + Rithmic". */
  broker?: string;
  /** A nickname only, never an account number. */
  accountLabel?: string;
  /** YYYY-MM-DD trading date. */
  startedOn?: string;
  endedOn?: string;
}

/** "quick" = the compact live-logging card, "full" = the complete trade form. */
export type LogMode = "quick" | "full";

export interface BacktestSession {
  id: string;
  name: string;
  strategyName: string;
  strategyVersion?: string;
  hypothesis?: string;
  entryRules?: string;
  exitRules?: string;
  checklist: string[];
  instruments: string[];
  defaultSymbol: string;
  timeframes: string[];
  chartType?: ChartType;
  platform?: string;
  dataFrom?: string;
  dataTo?: string;
  startingBalance: number;
  riskModel: RiskModel;
  riskValue: number;
  commissionPerContractRT: number;
  slippageTicksPerSide: number;
  breakevenThresholdR: number;
  propRules?: PropRules;
  crossTrading?: CrossTrading;
  status: SessionStatus;
  tags: string[];
  notes?: string;
  isDemo?: boolean;
  /** Absent means "backtest" (legacy sessions). Read it through `sessionKind`. */
  kind?: SessionKind;
  /** Only meaningful when kind === "forward". */
  forward?: ForwardInfo;
  /** Which form "Log trade" opens. Absent: forward sessions use "quick", backtests "full". Read it through `effectiveLogMode`. */
  defaultLogMode?: LogMode;
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  id: "app";
  currencyLabel: string;
  timezoneLabel: string;
  aggregateStartingBalance: number;
  commissionOverrides: Record<string, number>;
}

export const DEFAULT_SETTINGS: AppSettings = {
  id: "app",
  currencyLabel: "USD",
  timezoneLabel: "New York (ET)",
  aggregateStartingBalance: 50000,
  commissionOverrides: {},
};

export const RISK_MODEL_LABELS: Record<RiskModel, string> = {
  "fixed-dollar": "Fixed dollar risk per trade",
  "percent-equity": "Percent of equity per trade",
  "fixed-contracts": "Fixed number of contracts",
};

export const CHART_TYPE_OPTIONS: { value: ChartType; label: string }[] = [
  { value: "time", label: "Time" },
  { value: "tick", label: "Tick" },
  { value: "volume", label: "Volume" },
  { value: "range", label: "Range" },
  { value: "renko", label: "Renko" },
  { value: "footprint", label: "Footprint" },
  { value: "other", label: "Other" },
];

export const SESSION_STATUS_LABELS: Record<SessionStatus, string> = {
  active: "Active",
  completed: "Completed",
  archived: "Archived",
};

export const SESSION_KIND_LABELS: Record<SessionKind, string> = {
  backtest: "Backtest",
  forward: "Forward test",
};

export const ACCOUNT_TYPE_LABELS: Record<ForwardAccountType, string> = {
  sim: "Sim / paper",
  evaluation: "Evaluation (prop)",
  funded: "Funded (prop)",
  live: "Live (own capital)",
};

/** Read-time default: sessions stored before forward testing existed have no `kind` and are backtests. */
export function sessionKind(session: Pick<BacktestSession, "kind"> | undefined | null): SessionKind {
  return session?.kind === "forward" ? "forward" : "backtest";
}

export function isForwardSession(session: Pick<BacktestSession, "kind"> | undefined | null): boolean {
  return sessionKind(session) === "forward";
}

/** Which form "Log trade" opens for a session: the stored choice, otherwise quick for forward tests and full for backtests. */
export function effectiveLogMode(session: Pick<BacktestSession, "kind" | "defaultLogMode"> | undefined | null): LogMode {
  if (session?.defaultLogMode === "quick" || session?.defaultLogMode === "full") return session.defaultLogMode;
  return sessionKind(session) === "forward" ? "quick" : "full";
}

/** Route of the "Log trade" form for a session, in the session's default mode. */
export function logTradeHref(session: Pick<BacktestSession, "id" | "kind" | "defaultLogMode"> | undefined | null, sessionId?: string): string {
  const id = session?.id ?? sessionId ?? "";
  return `/sessions/${id}/trades/new${effectiveLogMode(session) === "quick" ? "?mode=quick" : ""}`;
}

/** "Forward test · Sim / paper" or "Backtest". */
export function sessionKindLabel(session: Pick<BacktestSession, "kind" | "forward">): string {
  if (sessionKind(session) === "forward" && session.forward) {
    return `${SESSION_KIND_LABELS.forward} · ${ACCOUNT_TYPE_LABELS[session.forward.accountType]}`;
  }
  return SESSION_KIND_LABELS[sessionKind(session)];
}

/** "GC → MGC" when the session has cross-trading enabled, otherwise undefined. */
export function crossPairLabel(session: Pick<BacktestSession, "crossTrading">): string | undefined {
  const c = session.crossTrading;
  return c?.enabled && c.chartSymbol && c.executionSymbol ? `${c.chartSymbol} → ${c.executionSymbol}` : undefined;
}

export function riskValueUnit(model: RiskModel): string {
  return model === "fixed-dollar" ? "$" : model === "percent-equity" ? "%" : "contracts";
}

export const PROP_TEMPLATES: { label: string; rules: PropRules }[] = [
  {
    label: "50K: target 3,000 · trailing 2,000 · EOD",
    rules: {
      accountSize: 50000,
      profitTarget: 3000,
      maxTrailingDrawdown: 2000,
      trailingMode: "end-of-day",
      lockAtStartingBalance: true,
      minTradingDays: 5,
    },
  },
  {
    label: "100K: target 6,000 · trailing 3,000 · EOD",
    rules: {
      accountSize: 100000,
      profitTarget: 6000,
      maxTrailingDrawdown: 3000,
      trailingMode: "end-of-day",
      lockAtStartingBalance: true,
      minTradingDays: 5,
    },
  },
  {
    label: "150K: target 9,000 · trailing 4,500 · per-trade",
    rules: {
      accountSize: 150000,
      profitTarget: 9000,
      maxTrailingDrawdown: 4500,
      trailingMode: "per-trade",
      lockAtStartingBalance: false,
      dailyLossLimit: 3000,
    },
  },
];
