import Papa from "papaparse";
import type { BacktestSession } from "@/modules/sessions/domain/types";
import {
  DAY_TYPE_OPTIONS,
  ENTRY_TYPE_OPTIONS,
  EXIT_REASON_OPTIONS,
  HTF_BIAS_OPTIONS,
  LOCATION_VS_VALUE_OPTIONS,
  LOCATION_VS_VWAP_OPTIONS,
  MARKET_CONDITION_OPTIONS,
  MARKET_SESSION_OPTIONS,
  OPEN_TYPE_OPTIONS,
  SETUP_GRADE_OPTIONS,
  type Option,
} from "@/modules/trades/domain/constants";
import { classifyMarketSession, isValidMarketTime, marketTimeToIso } from "@/modules/trades/domain/market-time";
import { lastLegTime as lastLegTimeOf } from "@/modules/trades/domain/trade-math";
import type { ExitReason, Trade, TradePlan } from "@/modules/trades/domain/types";
import { describeTradePath } from "@/modules/trades/domain/field-labels";
import { validateTrade } from "@/modules/trades/domain/validation";
import { humanizeZodMessage } from "@/shared/lib/zod-messages";

export const CSV_COLUMNS = [
  "symbol",
  "chartSymbol",
  "direction",
  "entryTime",
  "exitTime",
  "entryPrice",
  "exitPrice",
  "contracts",
  "stopLoss",
  "takeProfit",
  "maePrice",
  "mfePrice",
  "commission",
  "slippageTicks",
  "entryType",
  "setup",
  "setupGrade",
  "marketSession",
  "marketCondition",
  "dayType",
  "openType",
  "htfBias",
  "locationVsValue",
  "locationVsVwap",
  "keyLevels",
  "orderFlowSignals",
  "exitReason",
  "followedPlan",
  "mistakes",
  "confidence",
  "tags",
  "notes",
  "plannedEntryPrice",
] as const;

/**
 * Optional live-logging columns. They are written only when at least one exported trade has a plan (so files of
 * legacy data keep their exact shape) and read whenever the header has them. `loggedAt` is naive exchange-local.
 * Plan changes are not part of the CSV, only of the JSON backup.
 */
export const PLAN_CSV_COLUMNS = ["loggedLive", "plannedStop", "plannedTarget", "plannedContracts", "loggedAt"] as const;

export type CsvColumn = (typeof CSV_COLUMNS)[number];
type PlanCsvColumn = (typeof PLAN_CSV_COLUMNS)[number];
const REQUIRED: CsvColumn[] = ["symbol", "direction", "entryTime", "entryPrice", "contracts", "stopLoss"];

export const LIST_SEPARATOR = "|";

function csvEscape(v: unknown): string {
  if (v === undefined || v === null) return "";
  return String(v);
}

/** Serialize trades (one exit leg per row: weighted average exit price). */
export function tradesToCsv(trades: readonly Trade[]): string {
  const withPlan = trades.some((t) => t.plan !== undefined || t.loggedLive !== undefined);
  const columns: readonly (CsvColumn | PlanCsvColumn)[] = withPlan ? [...CSV_COLUMNS, ...PLAN_CSV_COLUMNS] : CSV_COLUMNS;
  const rows = trades.map((t) => {
    const qty = t.exits.reduce((s, e) => s + e.contracts, 0);
    const avgExit = qty > 0 ? t.exits.reduce((s, e) => s + e.price * e.contracts, 0) / qty : undefined;
    const decimals = 8;
    const rec: Record<CsvColumn | PlanCsvColumn, unknown> = {
      loggedLive: t.loggedLive === undefined ? "" : t.loggedLive,
      plannedStop: t.plan?.stopLoss,
      plannedTarget: t.plan?.takeProfit,
      plannedContracts: t.plan?.contracts,
      loggedAt: t.plan?.loggedAtMarket,
      symbol: t.symbol,
      chartSymbol: t.chartSymbol && t.chartSymbol !== t.symbol ? t.chartSymbol : "",
      direction: t.direction,
      entryTime: t.entryTime,
      exitTime: t.exitTime ?? lastLegTimeOf(t.exits),
      entryPrice: t.entryPrice,
      exitPrice: avgExit === undefined ? "" : Number(avgExit.toFixed(decimals)),
      contracts: t.contracts,
      stopLoss: t.stopLoss,
      takeProfit: t.takeProfit,
      maePrice: t.maePrice,
      mfePrice: t.mfePrice,
      commission: t.commission,
      slippageTicks: t.slippageTicks,
      entryType: t.entryType,
      setup: t.setup,
      setupGrade: t.setupGrade,
      marketSession: t.marketSession,
      marketCondition: t.marketCondition,
      dayType: t.dayType,
      openType: t.openType,
      htfBias: t.htfBias,
      locationVsValue: t.locationVsValue,
      locationVsVwap: t.locationVsVwap,
      keyLevels: t.keyLevels.join(LIST_SEPARATOR),
      orderFlowSignals: t.orderFlowSignals.join(LIST_SEPARATOR),
      exitReason: t.exitReason,
      followedPlan: t.followedPlan,
      mistakes: t.mistakes.join(LIST_SEPARATOR),
      confidence: t.confidence,
      tags: t.tags.join(LIST_SEPARATOR),
      notes: t.notes,
      plannedEntryPrice: t.plannedEntryPrice,
    };
    return columns.map((c) => csvEscape(rec[c]));
  });
  return Papa.unparse({ fields: [...columns], data: rows }, { newline: "\n" });
}

export function csvTemplate(): string {
  const example: Record<CsvColumn, string> = {
    symbol: "ES",
    chartSymbol: "",
    direction: "long",
    entryTime: "2025-03-11T09:47",
    exitTime: "2025-03-11T10:12",
    entryPrice: "5750.25",
    exitPrice: "5757.75",
    contracts: "2",
    stopLoss: "5746.25",
    takeProfit: "5758.25",
    maePrice: "5748.25",
    mfePrice: "5758.00",
    commission: "",
    slippageTicks: "",
    entryType: "limit",
    setup: "ORB breakout",
    setupGrade: "A",
    marketSession: "ny-am",
    marketCondition: "trending-up",
    dayType: "trend",
    openType: "open-drive",
    htfBias: "bullish",
    locationVsValue: "above-vah",
    locationVsVwap: "above-1sd",
    keyLevels: "PDH|VWAP",
    orderFlowSignals: "Initiative buying|Stacked imbalances",
    exitReason: "target",
    followedPlan: "true",
    mistakes: "",
    confidence: "4",
    tags: "demo",
    notes: "Example row - delete before importing",
    plannedEntryPrice: "",
  };
  return Papa.unparse({ fields: [...CSV_COLUMNS], data: [CSV_COLUMNS.map((c) => example[c])] }, { newline: "\n" });
}

export interface CsvImportContext {
  session: BacktestSession;
  getInstrument: (symbol: string) => { tickSize: number; tickValue: number; defaultCommissionRT?: number } | undefined;
  startTradeNumber: number;
  newId: () => string;
  nowIso: string;
}

export interface CsvRowError {
  /** Line of the file where the row starts, as a text editor shows it (the header is line 1; blank lines count). */
  row: number;
  messages: string[];
}

/** A rejected row with its original cells, so it can be fixed and re-imported. */
export interface CsvRejectedRow extends CsvRowError {
  record: Record<string, string>;
}

export interface CsvImportResult {
  totalRows: number;
  trades: Trade[];
  errors: CsvRowError[];
  /** The same rows as `errors`, with their original cells. */
  rejected: CsvRejectedRow[];
  /** Header columns of the file, in file order. */
  fields: string[];
  missingColumns: string[];
}

function normalizeTime(v: string): string {
  let s = v.trim().replace(" ", "T");
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(s)) s = s.slice(0, 16);
  return s;
}

function parseNum(v: string | undefined, label: string, errs: string[]): number | undefined {
  if (v === undefined || v.trim() === "") return undefined;
  const n = Number(v.trim().replace(/,/g, ""));
  if (!Number.isFinite(n)) {
    errs.push(`${label} "${v}" is not a number`);
    return undefined;
  }
  return n;
}

function parseEnum<T extends string>(
  v: string | undefined,
  label: string,
  options: readonly Option<T>[],
  errs: string[],
  fallback: T,
): T;
function parseEnum<T extends string>(
  v: string | undefined,
  label: string,
  options: readonly Option<T>[],
  errs: string[],
  fallback?: undefined,
): T | undefined;
function parseEnum<T extends string>(
  v: string | undefined,
  label: string,
  options: readonly Option<T>[],
  errs: string[],
  fallback?: T,
): T | undefined {
  const raw = v?.trim();
  if (!raw) return fallback;
  const hit = options.find((o) => o.value.toLowerCase() === raw.toLowerCase() || o.label.toLowerCase() === raw.toLowerCase());
  if (!hit) {
    errs.push(`${label} "${raw}" is invalid (allowed: ${options.map((o) => o.value).join(", ")})`);
    return fallback;
  }
  return hit.value;
}

function parseList(v: string | undefined): string[] {
  return v ? v.split(LIST_SEPARATOR).map((x) => x.trim()).filter(Boolean) : [];
}

function parseBool(v: string | undefined, fallback: boolean): boolean {
  if (v === undefined || v.trim() === "") return fallback;
  return ["true", "yes", "1", "y"].includes(v.trim().toLowerCase());
}

const LINE_BREAK = /\r\n|\r|\n/g;
// Rows with only whitespace and commas (e.g. ",,,") count as blank, like Papa's greedy skipEmptyLines.
const LEADING_BLANK_LINES = /^(?:[ \t,]*(?:\r\n|\r|\n))+/;

/** A data row with the 1-based line of the FILE where it starts (the header is line 1). */
export interface CsvLineRecord {
  line: number;
  record: Record<string, string>;
}

function isBlankRecord(rec: Record<string, unknown>): boolean {
  return Object.values(rec).every((v) => typeof v === "string" && v.trim() === "");
}

/**
 * Reads a CSV into records tagged with their real file line. Blank rows are dropped (as `skipEmptyLines: "greedy"`
 * does) but still counted as lines, and a quoted cell that spans several lines moves the next row down accordingly.
 * Papa's own cursor (the index after each row) is used instead of counting rows, so the numbers match what a text
 * editor shows. Exported for tests.
 */
export function readCsvRecords(text: string): { fields: string[]; records: CsvLineRecord[] } {
  const body0 = text.replace(/^﻿/, "");
  const leading = LEADING_BLANK_LINES.exec(body0)?.[0] ?? "";
  const body = body0.slice(leading.length);
  const countBreaks = (s: string) => s.match(LINE_BREAK)?.length ?? 0;

  // The header row ends where the first data row starts; it can only be located by parsing one row. Papa's fast mode
  // (used when the text has no quotes) reads one row too many with `preview`, so it is disabled for this probe.
  let pos = Papa.parse(body, { header: false, preview: 1, fastMode: false }).meta.cursor;
  let line = 1 + countBreaks(leading);
  let counted = 0;
  const records: CsvLineRecord[] = [];
  const parsed = Papa.parse<Record<string, string>>(body, {
    header: true,
    skipEmptyLines: false,
    transformHeader: (h) => h.trim(),
    step: (row) => {
      line += countBreaks(body.slice(counted, pos));
      counted = pos;
      pos = row.meta.cursor;
      if (!isBlankRecord(row.data)) records.push({ line, record: row.data });
    },
  });
  return { fields: parsed.meta.fields ?? [], records };
}

/** Parse + validate a trades CSV for import into `ctx.session`. Invalid rows are reported, valid rows returned. */
export function parseTradesCsv(text: string, ctx: CsvImportContext): CsvImportResult {
  const { fields: headers, records } = readCsvRecords(text);
  const missingColumns = REQUIRED.filter((c) => !headers.includes(c));
  const result: CsvImportResult = { totalRows: records.length, trades: [], errors: [], rejected: [], fields: headers, missingColumns };
  const reject = (row: number, messages: string[], record: Record<string, string>) => {
    result.errors.push({ row, messages });
    result.rejected.push({ row, messages, record });
  };
  if (missingColumns.length > 0) return result;

  let next = ctx.startTradeNumber;
  records.forEach(({ line, record: rec }) => {
    const errs: string[] = [];
    const symbol = (rec.symbol ?? "").trim().toUpperCase();
    const spec = symbol ? ctx.getInstrument(symbol) : undefined;
    if (!symbol) errs.push("symbol is required");
    else if (!spec) errs.push(`unknown instrument "${symbol}" (add it as a custom instrument in Settings)`);

    const chartRaw = (rec.chartSymbol ?? "").trim().toUpperCase();
    const chartSymbol = chartRaw && chartRaw !== symbol ? chartRaw : undefined;
    const chartSpec = chartSymbol ? ctx.getInstrument(chartSymbol) : undefined;
    if (chartSymbol && !chartSpec) errs.push(`unknown analyzed instrument "${chartSymbol}" (add it as a custom instrument in Settings)`);

    const direction = parseEnum(rec.direction, "direction", [{ value: "long", label: "Long" }, { value: "short", label: "Short" }] as Option<"long" | "short">[], errs);
    if (!rec.direction?.trim()) errs.push("direction is required");
    const entryTime = normalizeTime(rec.entryTime ?? "");
    if (!isValidMarketTime(entryTime)) errs.push(`entryTime "${rec.entryTime ?? ""}" must look like 2025-03-11T09:47`);
    const exitTimeRaw = rec.exitTime?.trim() ? normalizeTime(rec.exitTime) : undefined;
    if (exitTimeRaw && !isValidMarketTime(exitTimeRaw)) errs.push(`exitTime "${rec.exitTime}" must look like 2025-03-11T10:12`);

    const entryPrice = parseNum(rec.entryPrice, "entryPrice", errs);
    const exitPrice = parseNum(rec.exitPrice, "exitPrice", errs);
    const contracts = parseNum(rec.contracts, "contracts", errs);
    const stopLoss = parseNum(rec.stopLoss, "stopLoss", errs);
    const takeProfit = parseNum(rec.takeProfit, "takeProfit", errs);
    const maePrice = parseNum(rec.maePrice, "maePrice", errs);
    const mfePrice = parseNum(rec.mfePrice, "mfePrice", errs);
    const commission = parseNum(rec.commission, "commission", errs);
    const slippageTicks = parseNum(rec.slippageTicks, "slippageTicks", errs);
    const plannedEntryPrice = parseNum(rec.plannedEntryPrice, "plannedEntryPrice", errs);
    const plannedStop = parseNum(rec.plannedStop, "plannedStop", errs);
    const plannedTarget = parseNum(rec.plannedTarget, "plannedTarget", errs);
    const plannedContracts = parseNum(rec.plannedContracts, "plannedContracts", errs);
    const loggedAtRaw = rec.loggedAt?.trim() ? normalizeTime(rec.loggedAt) : undefined;
    if (loggedAtRaw && !isValidMarketTime(loggedAtRaw)) errs.push(`loggedAt "${rec.loggedAt}" must look like 2025-03-11T09:47`);
    const loggedLiveFlag = parseBool(rec.loggedLive, false);
    const confidenceNum = parseNum(rec.confidence, "confidence", errs);
    if (entryPrice === undefined && !errs.some((e) => e.startsWith("entryPrice"))) errs.push("entryPrice is required");
    if (contracts === undefined && !errs.some((e) => e.startsWith("contracts"))) errs.push("contracts is required");
    if (stopLoss === undefined && !errs.some((e) => e.startsWith("stopLoss"))) errs.push("stopLoss is required");

    const entryType = parseEnum(rec.entryType, "entryType", ENTRY_TYPE_OPTIONS, errs, "market");
    const setupGrade = parseEnum(rec.setupGrade, "setupGrade", SETUP_GRADE_OPTIONS, errs, "B");
    const marketSession = parseEnum(rec.marketSession, "marketSession", MARKET_SESSION_OPTIONS, errs, isValidMarketTime(entryTime) ? classifyMarketSession(entryTime) : "ny-am");
    const marketCondition = parseEnum(rec.marketCondition, "marketCondition", MARKET_CONDITION_OPTIONS, errs, "range");
    const dayType = parseEnum(rec.dayType, "dayType", DAY_TYPE_OPTIONS, errs);
    const openType = parseEnum(rec.openType, "openType", OPEN_TYPE_OPTIONS, errs);
    const htfBias = parseEnum(rec.htfBias, "htfBias", HTF_BIAS_OPTIONS, errs, "neutral");
    const locationVsValue = parseEnum(rec.locationVsValue, "locationVsValue", LOCATION_VS_VALUE_OPTIONS, errs);
    const locationVsVwap = parseEnum(rec.locationVsVwap, "locationVsVwap", LOCATION_VS_VWAP_OPTIONS, errs);

    if (confidenceNum !== undefined && !(Number.isInteger(confidenceNum) && confidenceNum >= 1 && confidenceNum <= 5)) {
      errs.push("confidence must be an integer from 1 to 5");
    }

    const parsedExitReason: ExitReason | undefined = parseEnum(rec.exitReason, "exitReason", EXIT_REASON_OPTIONS, errs);

    if (errs.length > 0 || !spec || !direction || entryPrice === undefined || contracts === undefined || stopLoss === undefined) {
      reject(line, errs.length ? errs : ["row is incomplete"], rec);
      return;
    }

    // A plan is rebuilt only from a live-logged row that carries its planned columns; the planned entry is the entry price.
    const loggedAtIso = loggedAtRaw && isValidMarketTime(loggedAtRaw) ? marketTimeToIso(loggedAtRaw) : null;
    const plan: TradePlan | undefined =
      loggedLiveFlag && plannedStop !== undefined && plannedContracts !== undefined && loggedAtRaw && loggedAtIso
        ? {
            entryPrice,
            stopLoss: plannedStop,
            ...(plannedTarget !== undefined ? { takeProfit: plannedTarget } : {}),
            contracts: plannedContracts,
            loggedAt: loggedAtIso,
            loggedAtMarket: loggedAtRaw,
          }
        : undefined;
    // "unset" is only meaningful on an open trade that carries a plan; everywhere else it falls back to the usual default.
    let exitReason: ExitReason;
    if (plan && exitPrice === undefined && (parsedExitReason === undefined || parsedExitReason === "unset")) exitReason = "unset";
    else if (parsedExitReason !== undefined && parsedExitReason !== "unset") exitReason = parsedExitReason;
    else if (exitPrice !== undefined && Math.abs(exitPrice - stopLoss) < 1e-9) exitReason = "stop";
    else if (exitPrice !== undefined && takeProfit !== undefined && Math.abs(exitPrice - takeProfit) < 1e-9) exitReason = "target";
    else exitReason = "manual";
    const exits = exitPrice === undefined ? [] : [{ price: exitPrice, contracts, time: exitTimeRaw, reason: exitReason }];
    const trade: Trade = {
      id: ctx.newId(),
      sessionId: ctx.session.id,
      tradeNumber: next,
      symbol,
      instrumentSnapshot: { tickSize: spec.tickSize, tickValue: spec.tickValue },
      ...(chartSymbol && chartSpec
        ? {
            chartSymbol,
            chartInstrumentSnapshot: {
              tickSize: chartSpec.tickSize,
              tickValue: chartSpec.tickValue,
              commissionRT: chartSpec.defaultCommissionRT ?? ctx.session.commissionPerContractRT,
            },
          }
        : {}),
      direction,
      entryTime,
      exitTime: exitTimeRaw,
      timeframe: ctx.session.timeframes[0],
      entryPrice,
      ...(plannedEntryPrice !== undefined ? { plannedEntryPrice } : {}),
      contracts,
      entryType,
      stopLoss,
      takeProfit,
      exits,
      maePrice,
      mfePrice,
      commission,
      slippageTicks,
      setup: rec.setup?.trim() || "Imported",
      setupGrade,
      checklistMet: [],
      marketSession,
      marketCondition,
      dayType,
      openType,
      htfBias,
      locationVsValue,
      locationVsVwap,
      keyLevels: parseList(rec.keyLevels),
      orderFlowSignals: parseList(rec.orderFlowSignals),
      newsEvent: "none",
      followedPlan: parseBool(rec.followedPlan, true),
      mistakes: parseList(rec.mistakes),
      confidence: (confidenceNum ?? 3) as Trade["confidence"],
      exitReason,
      tags: parseList(rec.tags),
      notes: rec.notes?.trim() || undefined,
      ...(plan ? { plan, loggedLive: true } : {}),
      createdAt: ctx.nowIso,
      updatedAt: ctx.nowIso,
    };
    const v = validateTrade(trade);
    if (!v.ok) {
      reject(
        line,
        Object.entries(v.errors).map(([k, m]) => `${k ? describeTradePath(k).label : "Trade"}: ${humanizeZodMessage(m)}`),
        rec,
      );
      return;
    }
    result.trades.push(trade);
    next += 1;
  });
  return result;
}

/** Maximum rejected rows listed in the import report before "and K more". */
export const REJECTED_ROWS_SHOWN = 50;

/**
 * The rejected rows as a CSV the user can fix and import again: the original columns, in the original order,
 * plus a `row` column (the line in the original file) and an `error` column with the reasons. Columns already
 * named "row" or "error" are replaced. The import ignores both extra columns, so the file can be re-imported as is.
 */
export function rejectedRowsToCsv(fields: readonly string[], rejected: readonly CsvRejectedRow[]): string {
  const columns = fields.filter((f) => f !== "error" && f !== "row");
  const rows = rejected.map((r) => [...columns.map((c) => r.record[c] ?? ""), String(r.row), r.messages.join("; ")]);
  return Papa.unparse({ fields: [...columns, "row", "error"], data: rows }, { newline: "\n" });
}

export interface CsvReportSummary {
  /** "12 rows imported, 3 rejected". */
  title: string;
  /** The first REJECTED_ROWS_SHOWN rejected rows. */
  shown: CsvRejectedRow[];
  /** How many more rejected rows are not listed ("and K more"). */
  more: number;
}

/** What the import report dialog shows after an import. */
export function csvReportSummary(imported: number, rejected: readonly CsvRejectedRow[]): CsvReportSummary {
  const rows = (n: number) => `${n} row${n === 1 ? "" : "s"}`;
  return {
    title: `${rows(imported)} imported, ${rejected.length} rejected`,
    shown: rejected.slice(0, REJECTED_ROWS_SHOWN),
    more: Math.max(0, rejected.length - REJECTED_ROWS_SHOWN),
  };
}
