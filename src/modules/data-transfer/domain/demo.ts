import { PRESET_BY_SYMBOL, chartSnapshotOf, roundToTick } from "@/modules/instruments/domain/instruments";
import { PROP_TEMPLATES, type BacktestSession } from "@/modules/sessions/domain/types";
import { MISTAKE_OPTIONS, KEY_LEVEL_OPTIONS, ORDER_FLOW_SIGNAL_OPTIONS } from "@/modules/trades/domain/constants";
import { addDays, addMinutes, classifyMarketSession, weekdayOfDate } from "@/modules/trades/domain/market-time";
import { computeTradeMetrics, suggestPositionSize } from "@/modules/trades/domain/trade-math";
import type {
  DayType,
  Direction,
  EmotionalState,
  ExitLeg,
  ExitReason,
  HtfBias,
  MarketCondition,
  NewsType,
  OpenType,
  PostExit,
  SetupGrade,
  Trade,
} from "@/modules/trades/domain/types";
import { mulberry32, pick, pickWeighted, randInt, randNormal, type Rng } from "@/shared/lib/prng";

/** Gold first: it is the cross-trading showcase (analyze GC, execute MGC). */
export const DEMO_SESSION_IDS = [
  "demo-session-mgc-london-ny",
  "demo-session-es-orb",
  "demo-session-nq-vwap",
  "demo-session-mgc-forward",
] as const;

/** True for sessions created by the demo loader (flagged, or one of the known demo ids). */
export function isDemoSession(session: Pick<BacktestSession, "id" | "isDemo">): boolean {
  return !!session.isDemo || (DEMO_SESSION_IDS as readonly string[]).includes(session.id);
}

/**
 * Pure model of "Load demo data": drops existing demo sessions (and their trades) and appends the fresh demo set.
 * Applying it twice yields the same state as applying it once.
 */
export function replaceDemoData(existing: DemoData, demo: DemoData): DemoData {
  const removed = new Set(existing.sessions.filter(isDemoSession).map((s) => s.id));
  return {
    sessions: [...existing.sessions.filter((s) => !removed.has(s.id)), ...demo.sessions],
    trades: [...existing.trades.filter((t) => !removed.has(t.sessionId)), ...demo.trades],
  };
}

export interface DemoOptions {
  /** Last calendar date (YYYY-MM-DD) of the generated range. */
  endDate: string;
  nowIso: string;
  seed?: number;
}

export interface DemoData {
  sessions: BacktestSession[];
  trades: Trade[];
}

interface Profile {
  key: string;
  sessionId: string;
  symbols: [string, number][];
  basePrice: number;
  dayVol: number;
  priceOffsetSd: number;
  riskTicks: [number[], number[]];
  rrChoices: number[];
  rrWeights: number[];
  baseWinProb: number;
  tradesPerDayWeights: number[]; // index 0 => 1 trade
  windows: { w: number; from: number; to: number; prevDay?: boolean; news?: boolean }[]; // minutes since midnight
  /** edge = additive win-probability adjustment of the setup (one setup can be clearly negative). */
  setups: { name: string; w: number; trigger: string; edge?: number }[];
  atr: number;
  maxContracts: Record<string, number>;
  vwapStyle: boolean;
  /** Calendar days covered, ending on the end date. */
  calendarDays: number;
  /** Fixed-dollar risk used to size positions. */
  riskDollars: number;
  minContracts?: number;
  minWinProb?: number;
  /** Executed symbol -> analyzed symbol (cross-trading), e.g. MES executed from the ES chart. */
  chartOf?: Record<string, string>;
  /** Entry prices are clamped into this band. */
  priceBand?: [number, number];
  /** Weights for none / pre / during / post news on trades outside a news window. */
  newsWeights?: number[];
  newsNames?: string[];
  /** Emotional state changes the win probability (worse when anxious or angry). */
  emotionEdge?: boolean;
}

/** Win-probability base of the forward demo, tuned so its expectancy lands near 70% of the backtest's. */
const FORWARD_BASE_WIN_PROB = 0.4;
const FORWARD_WIN_PROBS = [0.26, 0.29, 0.32, 0.35, 0.38, 0.41, 0.44, 0.47];

const NEWS_TYPE_BY_NAME: Record<string, NewsType> = {
  CPI: "cpi",
  FOMC: "fomc",
  NFP: "nfp",
  PPI: "ppi",
  "Jobless claims": "jobless-claims",
};

const EMOTION_FOLLOWED: [EmotionalState, number][] = [
  ["confident", 24],
  ["calm", 26],
  ["neutral", 32],
  ["tired", 6],
  ["euphoric", 5],
  ["anxious", 5],
  ["fearful", 1],
  ["angry", 0.5],
  ["sad", 0.5],
];
const EMOTION_BROKE: [EmotionalState, number][] = [
  ["anxious", 22],
  ["angry", 14],
  ["fearful", 8],
  ["euphoric", 12],
  ["tired", 12],
  ["sad", 5],
  ["neutral", 15],
  ["confident", 6],
  ["calm", 6],
];
const EMOTION_EDGE: Record<EmotionalState, number> = {
  confident: 0.03,
  calm: 0.04,
  neutral: 0,
  tired: -0.04,
  euphoric: -0.05,
  anxious: -0.09,
  fearful: -0.07,
  angry: -0.12,
  sad: -0.05,
};

const ES: Profile = {
  key: "es",
  sessionId: DEMO_SESSION_IDS[1],
  symbols: [
    ["ES", 80],
    ["MES", 20],
  ],
  basePrice: 5985,
  dayVol: 32,
  priceOffsetSd: 10,
  riskTicks: [[8, 10, 12, 14, 16, 20, 24], [8, 14, 20, 16, 14, 10, 4]],
  rrChoices: [1, 1.5, 2, 2.5, 3],
  rrWeights: [15, 25, 30, 15, 15],
  baseWinProb: 0.47,
  tradesPerDayWeights: [15, 35, 35, 15],
  windows: [
    { w: 3, from: 3 * 60, to: 8 * 60 + 25 },
    { w: 5, from: 8 * 60 + 30, to: 9 * 60 + 25 },
    { w: 70, from: 9 * 60 + 35, to: 11 * 60 + 25 },
    { w: 10, from: 11 * 60 + 30, to: 13 * 60 + 25 },
    { w: 12, from: 13 * 60 + 30, to: 15 * 60 + 55 },
  ],
  setups: [
    { name: "ORB breakout", w: 40, trigger: "5m close outside the opening range" },
    { name: "ORB retest", w: 25, trigger: "Retest of range edge holds" },
    { name: "ORB failed break fade", w: 15, trigger: "Failed break back inside the range" },
    { name: "Pullback to OR mid", w: 20, trigger: "Pullback into range midpoint with delta turn" },
  ],
  atr: 14,
  maxContracts: { ES: 5, MES: 10 },
  vwapStyle: false,
  calendarDays: 91,
  riskDollars: 400,
  chartOf: { MES: "ES" },
};

const NQ: Profile = {
  key: "nq",
  sessionId: DEMO_SESSION_IDS[2],
  symbols: [
    ["NQ", 70],
    ["MNQ", 30],
  ],
  basePrice: 21150,
  dayVol: 170,
  priceOffsetSd: 60,
  riskTicks: [[40, 60, 80, 100, 120], [15, 30, 30, 15, 10]],
  rrChoices: [1, 1.5, 2],
  rrWeights: [35, 40, 25],
  baseWinProb: 0.5,
  tradesPerDayWeights: [30, 50, 20],
  windows: [
    { w: 12, from: 20 * 60, to: 23 * 60 + 30, prevDay: true },
    { w: 20, from: 3 * 60, to: 8 * 60 + 25 },
    { w: 8, from: 8 * 60 + 30, to: 9 * 60 + 25 },
    { w: 30, from: 9 * 60 + 35, to: 11 * 60 + 25 },
    { w: 10, from: 11 * 60 + 30, to: 13 * 60 + 25 },
    { w: 15, from: 13 * 60 + 30, to: 15 * 60 + 55 },
    { w: 5, from: 16 * 60, to: 17 * 60 + 30 },
  ],
  setups: [
    { name: "VWAP 2SD fade", w: 40, trigger: "Rejection candle at +/-2 SD with absorption" },
    { name: "VWAP 1SD reversion", w: 35, trigger: "Pullback to 1 SD band, delta flips" },
    { name: "Failed auction reversal", w: 25, trigger: "Failed auction at the extreme, trapped traders" },
  ],
  atr: 70,
  maxContracts: { NQ: 3, MNQ: 10 },
  vwapStyle: true,
  calendarDays: 91,
  riskDollars: 400,
  chartOf: { MNQ: "NQ" },
};

/** Gold: analyzed on the GC chart, executed on MGC (same price, 1/10th the size). */
const MGC: Profile = {
  key: "mgc",
  sessionId: DEMO_SESSION_IDS[0],
  symbols: [["MGC", 100]],
  basePrice: 4200,
  dayVol: 28,
  priceOffsetSd: 14,
  // 3-9 point stops on 0.10 ticks
  riskTicks: [[30, 40, 50, 60, 70, 80, 90], [8, 14, 20, 20, 16, 12, 10]],
  rrChoices: [1.5, 2, 2.5, 3, 4],
  rrWeights: [25, 30, 20, 15, 10],
  baseWinProb: 0.43,
  tradesPerDayWeights: [28, 42, 24, 6],
  windows: [
    { w: 55, from: 3 * 60, to: 8 * 60 + 25 }, // London
    { w: 10, from: 8 * 60 + 30, to: 9 * 60 + 25, news: true }, // NY futures open, news at 08:30
    { w: 30, from: 9 * 60 + 35, to: 11 * 60 + 25 },
    { w: 3, from: 11 * 60 + 30, to: 13 * 60 + 25 },
    { w: 2, from: 13 * 60 + 30, to: 15 * 60 + 55 },
  ],
  setups: [
    { name: "London OB", w: 35, trigger: "Order block retest in London after the Asia sweep", edge: 0.08 },
    { name: "Sup OB", w: 25, trigger: "Supply order block rejection with displacement", edge: 0.03 },
    { name: "H1 Fibo", w: 25, trigger: "H1 fib 0.62-0.79 retracement into an order block", edge: 0 },
    { name: "NY open sweep", w: 15, trigger: "Liquidity sweep at the NY open, then reclaim", edge: -0.28 },
  ],
  atr: 8,
  maxContracts: { MGC: 6 },
  vwapStyle: false,
  calendarDays: 120,
  riskDollars: 300,
  minContracts: 2,
  minWinProb: 0.1,
  chartOf: { MGC: "GC" },
  priceBand: [4000, 4400],
  newsWeights: [88, 4, 3, 5],
  newsNames: ["CPI", "NFP", "FOMC", "PPI", "Jobless claims"],
  emotionEdge: true,
};

/**
 * Forward test of the gold strategy on a sim account: about one trade per day for eight weeks, a little worse
 * than the backtest. Fills are real, so slippage is added to the generated trades afterwards (see `applyForwardFills`).
 */
const MGC_FORWARD: Profile = {
  ...MGC,
  key: "mgc-fwd",
  sessionId: DEMO_SESSION_IDS[3],
  tradesPerDayWeights: [88, 12, 0, 0],
  baseWinProb: FORWARD_BASE_WIN_PROB,
  calendarDays: 55, // 56 calendar days = 8 full weeks = 40 business days, whatever the weekday of the end date
};

const GRADE_ADJ: Record<SetupGrade, number> = { "A+": 0.08, A: 0.03, B: -0.02, C: -0.08 };
const TAG_POOL = ["gap-day", "fomc-week", "opex", "month-end", "holiday-week"];
const MISTAKES = MISTAKE_OPTIONS.map((m) => m.value);

function businessDays(endDate: string, calendarDays: number): string[] {
  const days: string[] = [];
  for (let i = calendarDays; i >= 0; i--) {
    const d = addDays(endDate, -i);
    const wd = weekdayOfDate(d);
    if (wd !== 0 && wd !== 6) days.push(d);
  }
  return days;
}

const p2 = (n: number) => String(n).padStart(2, "0");
const timeStr = (date: string, minutes: number) => `${date}T${p2(Math.floor(minutes / 60))}:${p2(minutes % 60)}`;

function sample<T>(rng: Rng, items: readonly T[], count: number): T[] {
  const pool = [...items];
  const out: T[] = [];
  while (out.length < count && pool.length > 0) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  return out;
}

interface DayContext {
  date: string;
  price: number;
  dayType: DayType;
  openType: OpenType;
  condition: MarketCondition;
  bias: HtfBias;
}

function buildDays(rng: Rng, p: Profile, dates: string[]): DayContext[] {
  let price = p.basePrice;
  return dates.map((date) => {
    price = Math.min(p.basePrice * 1.05, Math.max(p.basePrice * 0.95, price + randNormal(rng) * p.dayVol + (p.basePrice - price) * 0.04));
    const dayType = pickWeighted<DayType>(
      rng,
      ["trend", "normal", "normal-variation", "neutral", "neutral-extreme", "double-distribution", "non-trend", "p-shape", "b-shape"],
      [14, 18, 22, 12, 6, 8, 6, 8, 6],
    );
    const openType = pickWeighted<OpenType>(
      rng,
      ["open-drive", "open-test-drive", "open-rejection-reverse", "open-auction-in-range", "open-auction-out-of-range"],
      [20, 22, 18, 25, 15],
    );
    const bias = pickWeighted<HtfBias>(rng, ["bullish", "bearish", "neutral"], [40, 30, 30]);
    const condition: MarketCondition =
      dayType === "trend"
        ? bias === "bearish"
          ? "trending-down"
          : "trending-up"
        : pickWeighted<MarketCondition>(rng, ["range", "volatile", "quiet", "trending-up", "trending-down"], [40, 18, 18, 12, 12]);
    return { date, price, dayType, openType, condition, bias };
  });
}

/** `rx` feeds only the fields added in iteration 2, so the core trade stream of a profile stays reproducible. */
function makeTrades(rng: Rng, rx: Rng, p: Profile, days: DayContext[], nowIso: string, checklist: string[], timeframes: string[]): Trade[] {
  const raw: Trade[] = [];
  for (const day of days) {
    const count = pickWeighted(rng, [1, 2, 3, 4], [...p.tradesPerDayWeights, 0, 0, 0, 0].slice(0, 4));
    for (let k = 0; k < count; k++) {
      const symbol = pickWeighted(
        rng,
        p.symbols.map((s) => s[0]),
        p.symbols.map((s) => s[1]),
      );
      const spec = PRESET_BY_SYMBOL.get(symbol)!;
      const tick = spec.tickSize;
      const snapshot = { tickSize: spec.tickSize, tickValue: spec.tickValue };
      const chartSymbol = p.chartOf?.[symbol];
      const chartSpec = chartSymbol ? PRESET_BY_SYMBOL.get(chartSymbol) : undefined;

      // timing
      const win = pickWeighted(rng, p.windows, p.windows.map((w) => w.w));
      const minutes = randInt(rng, win.from, win.to);
      const calendarDate = win.prevDay ? addDays(day.date, -1) : day.date;
      const entryTime = timeStr(calendarDate, minutes);

      // direction, grade, plan adherence
      const biasDir: Direction | null = day.bias === "bullish" ? "long" : day.bias === "bearish" ? "short" : null;
      const direction: Direction = biasDir && rng() < 0.6 ? biasDir : rng() < 0.5 ? "long" : "short";
      const dir = direction === "long" ? 1 : -1;
      const aligned = biasDir === null ? 0 : biasDir === direction ? 1 : -1;
      const grade = pickWeighted<SetupGrade>(rng, ["A+", "A", "B", "C"], [15, 35, 35, 15]);
      const followedPlan = rng() < 0.85;
      const setup = pickWeighted(rng, p.setups, p.setups.map((s) => s.w));
      const emotional = followedPlan ? EMOTION_FOLLOWED : EMOTION_BROKE;
      const emotionalState = pickWeighted(rx, emotional.map((e) => e[0]), emotional.map((e) => e[1]));

      // geometry
      const riskTicks = pickWeighted(rng, p.riskTicks[0], p.riskTicks[1]);
      const rawEntry = day.price + randNormal(rng) * p.priceOffsetSd;
      const entryPrice = roundToTick(p.priceBand ? Math.min(p.priceBand[1], Math.max(p.priceBand[0], rawEntry)) : rawEntry, tick);
      const rr = pickWeighted(rng, p.rrChoices, p.rrWeights);
      const priceAtR = (r: number) => roundToTick(entryPrice + dir * Math.round(r * riskTicks) * tick, tick);
      const stopLoss = priceAtR(-1);
      const takeProfit = priceAtR(rr);

      // size
      const session = { riskModel: "fixed-dollar" as const, riskValue: p.riskDollars };
      const suggested = suggestPositionSize({ entryPrice, stopLoss, instrumentSnapshot: snapshot }, session) ?? 1;
      const mistakes: string[] = [];
      if (!followedPlan) mistakes.push(...sample(rng, MISTAKES, rng() < 0.3 ? 2 : 1));
      let contracts = Math.min(p.maxContracts[symbol] ?? 3, Math.max(p.minContracts ?? 1, suggested));
      if (mistakes.includes("oversized")) contracts = Math.min((p.maxContracts[symbol] ?? 3) * 2, contracts * 2);

      // outcome
      const winProb = Math.min(
        0.7,
        Math.max(
          p.minWinProb ?? 0.25,
          p.baseWinProb +
            GRADE_ADJ[grade] +
            (setup.edge ?? 0) +
            (p.emotionEdge ? EMOTION_EDGE[emotionalState] : 0) +
            (aligned === 1 ? 0.05 : aligned === -1 ? -0.06 : 0) -
            (followedPlan ? 0 : 0.2),
        ),
      );
      const kind: "win" | "loss" | "be" = rng() < 0.07 ? "be" : rng() < winProb ? "win" : "loss";
      const durWin = randInt(rng, 6, 95);
      const durLoss = randInt(rng, 2, 45);

      const exits: ExitLeg[] = [];
      let exitReason: ExitReason = "manual";
      let maeTicks = 0;
      let mfeTicks = 0;
      let duration = durLoss;
      const jitter = () => rng();

      if (kind === "win") {
        duration = durWin;
        const style = pickWeighted(rng, ["target", "partial", "trail"], [55, 30, 15]);
        maeTicks = Math.round(Math.pow(jitter(), 1.5) * 0.85 * riskTicks);
        if (style === "partial" && contracts >= 2) {
          const q1 = Math.floor(contracts / 2);
          const firstR = Math.min(1, rr * 0.6);
          const second = rng() < 0.6 ? { r: rr, reason: "target" as ExitReason } : { r: Math.max(firstR, rr * 0.7), reason: "trailing-stop" as ExitReason };
          exits.push({ price: priceAtR(firstR), contracts: q1, time: addMinutes(entryTime, Math.max(1, Math.round(duration * 0.5))), reason: "partial-target" });
          exits.push({ price: priceAtR(second.r), contracts: contracts - q1, time: addMinutes(entryTime, duration), reason: second.reason });
          exitReason = second.reason;
          mfeTicks = Math.round((second.r + jitter() * 0.6) * riskTicks);
        } else if (style === "trail") {
          const r = Math.max(0.5, rr * (0.55 + jitter() * 0.3));
          exits.push({ price: priceAtR(r), contracts, time: addMinutes(entryTime, duration), reason: "trailing-stop" });
          exitReason = "trailing-stop";
          mfeTicks = Math.round((r + 0.15 + jitter() * 0.7) * riskTicks);
        } else {
          exits.push({ price: takeProfit, contracts, time: addMinutes(entryTime, duration), reason: "target" });
          exitReason = "target";
          mfeTicks = Math.round((rr + jitter() * 0.5) * riskTicks);
        }
      } else if (kind === "loss") {
        if (rng() < 0.78) {
          exits.push({ price: stopLoss, contracts, time: addMinutes(entryTime, durLoss), reason: "stop" });
          exitReason = "stop";
          maeTicks = riskTicks;
          const cap = Math.min(1.2, rr * 0.9);
          mfeTicks = Math.round(Math.pow(jitter(), 1.3) * cap * riskTicks);
        } else {
          const lossR = 0.35 + jitter() * 0.55;
          const lossTicks = Math.max(1, Math.round(lossR * riskTicks));
          exitReason = pick(rng, ["manual", "invalidation", "time-exit"] as const);
          exits.push({ price: roundToTick(entryPrice - dir * lossTicks * tick, tick), contracts, time: addMinutes(entryTime, durLoss), reason: exitReason });
          maeTicks = Math.min(riskTicks, lossTicks + Math.round(jitter() * 0.1 * riskTicks));
          mfeTicks = Math.round(jitter() * 0.9 * riskTicks);
        }
      } else {
        duration = randInt(rng, 5, 60);
        const ticksOff = randInt(rng, 0, 2);
        exits.push({ price: roundToTick(entryPrice + dir * ticksOff * tick, tick), contracts, time: addMinutes(entryTime, duration), reason: "breakeven-stop" });
        exitReason = "breakeven-stop";
        maeTicks = Math.round(jitter() * 0.5 * riskTicks);
        mfeTicks = Math.round((0.4 + jitter() * 0.9) * riskTicks);
      }

      // MFE must cover every exit, MAE must reach every adverse exit
      const exitTicks = exits.map((e) => (dir * (e.price - entryPrice)) / tick);
      mfeTicks = Math.max(mfeTicks, Math.round(Math.max(...exitTicks, 0)));
      maeTicks = Math.max(maeTicks, Math.ceil(Math.max(...exitTicks.map((t) => -t), 0) - 1e-9));
      const maePrice = roundToTick(entryPrice - dir * maeTicks * tick, tick);
      const mfePrice = roundToTick(entryPrice + dir * mfeTicks * tick, tick);

      // context
      const locationVsVwap = p.vwapStyle
        ? direction === "long"
          ? pickWeighted(rng, ["below-2sd", "below-1sd", "at-vwap"] as const, [60, 30, 10])
          : pickWeighted(rng, ["above-2sd", "above-1sd", "at-vwap"] as const, [60, 30, 10])
        : pickWeighted(rng, ["above-2sd", "above-1sd", "at-vwap", "below-1sd", "below-2sd"] as const, [8, 27, 30, 27, 8]);
      const newsEvent = pickWeighted(
        rng,
        ["none", "pre-news", "during-news", "post-news"] as const,
        win.news ? [15, 25, 30, 30] : (p.newsWeights ?? [90, 4, 2, 4]),
      );
      const newsName = newsEvent === "none" ? undefined : pick(rng, p.newsNames ?? ["CPI", "FOMC", "NFP", "PPI"]);

      // After I exited, price...
      const lastExit = exits[exits.length - 1];
      const exitedShortOfTarget = kind === "win" && dir * (lastExit.price - takeProfit) < -1e-9;
      const postExitKind = rx() < 0.12 ? "not-checked" : kind;
      const postExit: PostExit =
        postExitKind === "not-checked"
          ? "not-checked"
          : postExitKind === "loss"
            ? pickWeighted(rx, ["reached-target", "neither"] as const, exitReason === "stop" ? [30, 70] : [12, 88])
            : postExitKind === "win"
              ? exitedShortOfTarget
                ? pickWeighted(rx, ["reached-target", "reached-stop", "neither"] as const, [40, 15, 45])
                : pickWeighted(rx, ["reached-stop", "neither"] as const, [25, 75])
              : pickWeighted(rx, ["reached-target", "reached-stop", "neither"] as const, [25, 25, 50]);
      const checklistMet = followedPlan
        ? rng() < 0.9
          ? [...checklist]
          : sample(rng, checklist, Math.max(0, checklist.length - 1))
        : sample(rng, checklist, Math.max(0, Math.round(checklist.length * (0.3 + rng() * 0.4))));
      const mkSession = classifyMarketSession(entryTime);
      const notes = rng() < 0.12 ? pick(rng, [
        "Clean execution, waited for confirmation.",
        "Entered a touch early; price needed more time to resolve.",
        "Good read of the day type, size was appropriate.",
        "Choppy tape, would skip this context next time.",
      ]) : undefined;

      raw.push({
        id: "",
        sessionId: p.sessionId,
        tradeNumber: 0,
        symbol,
        instrumentSnapshot: snapshot,
        ...(chartSymbol && chartSpec ? { chartSymbol, chartInstrumentSnapshot: chartSnapshotOf(chartSpec) } : {}),
        direction,
        entryTime,
        exitTime: exits[exits.length - 1].time,
        timeframe: pick(rng, timeframes),
        entryPrice,
        contracts,
        entryType: pickWeighted(rng, ["limit", "market", "stop"] as const, [45, 35, 20]),
        stopLoss,
        takeProfit,
        exits,
        maePrice,
        mfePrice,
        commission: spec.isMicro ? Number((1.3 * contracts).toFixed(2)) : undefined,
        slippageTicks: undefined,
        setup: setup.name,
        setupGrade: grade,
        checklistMet,
        entryTrigger: setup.trigger,
        marketSession: mkSession,
        marketCondition: day.condition,
        dayType: day.dayType,
        openType: day.openType,
        htfBias: day.bias,
        locationVsValue: pickWeighted(rng, ["above-vah", "at-vah", "inside-value", "at-poc", "at-val", "below-val"] as const, [10, 14, 30, 12, 14, 10]),
        locationVsVwap,
        keyLevels: sample(rng, KEY_LEVEL_OPTIONS, randInt(rng, 0, 3)),
        orderFlowSignals: sample(rng, ORDER_FLOW_SIGNAL_OPTIONS, randInt(rng, 0, 3)),
        atrPoints: Number((p.atr * (0.7 + rng() * 0.7)).toFixed(2)),
        newsEvent,
        newsName,
        newsType: newsName ? (NEWS_TYPE_BY_NAME[newsName] ?? "other") : undefined,
        followedPlan,
        mistakes,
        confidence: followedPlan ? pickWeighted(rng, [3, 4, 5] as const, [30, 45, 25]) : pickWeighted(rng, [1, 2, 3] as const, [20, 40, 40]),
        emotionalState,
        exitReason,
        postExit,
        tags: rng() < 0.15 ? [pick(rng, TAG_POOL)] : [],
        notes,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  }
  raw.sort((a, b) => (a.entryTime < b.entryTime ? -1 : a.entryTime > b.entryTime ? 1 : 0));
  return raw.map((t, i) => ({
    ...t,
    tradeNumber: i + 1,
    id: `demo-trade-${p.key}-${String(i + 1).padStart(4, "0")}`,
  }));
}

/**
 * Turns generated trades into forward-test fills: about half carry the planned entry with 0-3 ticks of adverse
 * entry slippage, and stop exits slip 0-2 ticks past the stop. MAE / MFE are widened so every trade stays valid.
 */
function applyForwardFills(rng: Rng, trades: Trade[]): Trade[] {
  return trades.map((t) => {
    const tick = t.instrumentSnapshot.tickSize;
    const dir = t.direction === "long" ? 1 : -1;
    let entryPrice = t.entryPrice;
    let plannedEntryPrice: number | undefined;
    if (rng() < 0.5) {
      const slip = pickWeighted(rng, [0, 1, 2, 3], [30, 35, 25, 10]);
      plannedEntryPrice = t.entryPrice;
      entryPrice = roundToTick(t.entryPrice + dir * slip * tick, tick);
    }
    let maePrice = t.maePrice;
    let mfePrice = t.mfePrice;
    const exits = t.exits.map((leg) => {
      if (leg.reason !== "stop") return leg;
      const slip = pickWeighted(rng, [0, 1, 2], [45, 35, 20]);
      const price = roundToTick(t.stopLoss - dir * slip * tick, tick);
      if (maePrice !== undefined) maePrice = dir === 1 ? Math.min(maePrice, price) : Math.max(maePrice, price);
      return { ...leg, price };
    });
    if (mfePrice !== undefined) mfePrice = dir === 1 ? Math.max(mfePrice, entryPrice) : Math.min(mfePrice, entryPrice);
    return { ...t, entryPrice, ...(plannedEntryPrice !== undefined ? { plannedEntryPrice } : {}), exits, maePrice, mfePrice };
  });
}

/** Mean R of the closed trades of a session (used to tune the forward demo against its backtest). */
function meanR(trades: readonly Trade[], session: BacktestSession): number {
  const rs = trades
    .map((t) => computeTradeMetrics(t, session))
    .filter((m) => m.isClosed && m.rMultiple !== null)
    .map((m) => m.rMultiple as number);
  return rs.length > 0 ? rs.reduce((a, b) => a + b, 0) / rs.length : 0;
}

/** Forward demo target: expectancy about 70% of the backtest, so the Compare page reads "Degraded". */
const FORWARD_TARGET_RATIO = 0.7;

/**
 * Forward demo trades. Eight weeks of one-a-day trading is a small, noisy sample, so a plain draw could land
 * anywhere relative to the backtest. The generator therefore tries a fixed grid of win probabilities and seeds
 * (all deterministic) and keeps the realistic draw whose expectancy is closest to 70% of the backtest's.
 */
function generateForwardTrades(seed: number, days: string[], session: BacktestSession, nowIso: string, backtestExpectancyR: number): Trade[] {
  const target = backtestExpectancyR * FORWARD_TARGET_RATIO;
  let best: { trades: Trade[]; distance: number } | null = null;
  for (let k = 0; k < 40; k++) {
    for (const winProb of FORWARD_WIN_PROBS) {
      const profile: Profile = { ...MGC_FORWARD, baseWinProb: winProb };
      const rng = mulberry32(seed + 32452843 + k * 977);
      const raw = makeTrades(rng, mulberry32(seed + 505 + k), profile, buildDays(rng, profile, days), nowIso, session.checklist, session.timeframes);
      const trades = applyForwardFills(mulberry32(seed + 404 + k), raw);
      const wins = trades.filter((t) => (computeTradeMetrics(t, session).rMultiple ?? 0) > 0.1).length;
      const winRate = wins / trades.length;
      const realistic = winRate >= 0.395 && winRate <= 0.55 && trades.some((t) => t.exits.length > 1) && trades.filter((t) => t.followedPlan).length / trades.length >= 0.78;
      if (!realistic) continue;
      const distance = Math.abs(meanR(trades, session) - target);
      if (!best || distance < best.distance) best = { trades, distance };
    }
  }
  if (best) return best.trades;
  // No candidate passed the realism filter (not expected): fall back to the untuned draw.
  const rng = mulberry32(seed + 32452843);
  return applyForwardFills(mulberry32(seed + 404), makeTrades(rng, mulberry32(seed + 505), MGC_FORWARD, buildDays(rng, MGC_FORWARD, days), nowIso, session.checklist, session.timeframes));
}

const shiftIso = (iso: string, ms: number): string => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t + ms).toISOString() : iso;
};

export function generateDemoData(opts: DemoOptions): DemoData {
  const seed = opts.seed ?? 20240611;
  const dates = businessDays(opts.endDate, ES.calendarDays);
  const firstDate = dates[0];
  const lastDate = dates[dates.length - 1];
  // The gold backtest ends exactly 8 weeks (a whole number of weeks, so its trades only move in date) before the
  // forward test starts; the forward test then runs up to the end date.
  const gold = businessDays(addDays(opts.endDate, -56), MGC.calendarDays);
  const goldForward = businessDays(opts.endDate, MGC_FORWARD.calendarDays);

  const sessionGold: BacktestSession = {
    id: MGC.sessionId,
    name: "Gold London/NY — GC analysis, MGC execution",
    strategyName: "Order Block + Fibo",
    strategyVersion: "1.0",
    hypothesis: "Order blocks formed after liquidity sweeps in London keep paying 2R+ when the H1 bias agrees. Analysis is done on GC, orders go to MGC.",
    entryRules: "Mark the H1 bias and the order block on the GC chart. Enter on the retest with a limit order and a stop beyond the block.",
    exitRules: "Stop beyond the order block. Take half at 1R and run the rest to the next liquidity pool or the 2-3R target.",
    checklist: ["H1 bias defined", "Order block marked on GC", "Liquidity swept before entry", "Risk defined before entry"],
    instruments: ["MGC"],
    defaultSymbol: "MGC",
    timeframes: ["5m", "1m"],
    chartType: "time",
    platform: "TradingView",
    dataFrom: gold[0],
    dataTo: gold[gold.length - 1],
    startingBalance: 50000,
    riskModel: "fixed-dollar",
    riskValue: 300,
    commissionPerContractRT: 1.3,
    slippageTicksPerSide: 1,
    breakevenThresholdR: 0.1,
    propRules: { ...PROP_TEMPLATES[0].rules },
    crossTrading: { enabled: true, chartSymbol: "GC", executionSymbol: "MGC" },
    status: "active",
    tags: ["demo", "gold", "cross-trading"],
    notes: "Demo data: synthetic trades generated locally. Safe to delete from Settings.",
    isDemo: true,
    createdAt: opts.nowIso,
    updatedAt: opts.nowIso,
  };
  const sessionForward: BacktestSession = {
    id: MGC_FORWARD.sessionId,
    name: "Gold London/NY — forward test (sim)",
    strategyName: sessionGold.strategyName,
    strategyVersion: sessionGold.strategyVersion,
    kind: "forward",
    forward: {
      accountType: "sim",
      broker: "ATAS + Rithmic",
      accountLabel: "Sim A",
      startedOn: goldForward[0],
      endedOn: goldForward[goldForward.length - 1],
    },
    hypothesis: "The backtested order-block edge survives real-time execution: real fills, real slippage, real discipline.",
    entryRules: sessionGold.entryRules,
    exitRules: sessionGold.exitRules,
    checklist: [...sessionGold.checklist],
    instruments: ["MGC"],
    defaultSymbol: "MGC",
    timeframes: ["5m", "1m"],
    chartType: "time",
    platform: "ATAS",
    startingBalance: 50000,
    riskModel: "fixed-dollar",
    riskValue: 300,
    commissionPerContractRT: 1.3,
    slippageTicksPerSide: 0, // fills already include slippage
    breakevenThresholdR: 0.1,
    crossTrading: { enabled: true, chartSymbol: "GC", executionSymbol: "MGC" },
    status: "active",
    tags: ["demo", "gold", "forward"],
    notes: "Demo data: synthetic trades generated locally. Safe to delete from Settings.",
    isDemo: true,
    createdAt: shiftIso(opts.nowIso, 1),
    updatedAt: opts.nowIso,
  };
  const sessionA: BacktestSession = {
    id: ES.sessionId,
    name: "ES Opening Range Breakout v1",
    strategyName: "Opening Range Breakout",
    strategyVersion: "1.0",
    hypothesis: "Breaks of the first 30-minute range with HTF alignment continue far enough to pay 2R more often than not.",
    entryRules: "Define the 09:30-10:00 ET range. Enter on a 5m close outside the range in the direction of the HTF bias.",
    exitRules: "Stop beyond the opposite side of the signal candle. Scale half at 1R, trail the rest or take the planned target.",
    checklist: ["Opening range defined", "Breakout candle closes outside range", "HTF bias aligned", "Risk defined before entry"],
    instruments: ["ES", "MES"],
    defaultSymbol: "ES",
    timeframes: ["5m", "2000 tick"],
    chartType: "time",
    platform: "ATAS",
    dataFrom: firstDate,
    dataTo: lastDate,
    startingBalance: 50000,
    riskModel: "fixed-dollar",
    riskValue: 400,
    commissionPerContractRT: 4.5,
    slippageTicksPerSide: 0.25,
    breakevenThresholdR: 0.1,
    propRules: { ...PROP_TEMPLATES[0].rules },
    status: "active",
    tags: ["demo", "intraday", "breakout"],
    notes: "Demo data: synthetic trades generated locally. Safe to delete from Settings.",
    isDemo: true,
    createdAt: shiftIso(opts.nowIso, -1),
    updatedAt: opts.nowIso,
  };
  const sessionB: BacktestSession = {
    id: NQ.sessionId,
    name: "NQ VWAP Reversion v2",
    strategyName: "VWAP Reversion",
    strategyVersion: "2.0",
    hypothesis: "Stretches beyond 2 SD of VWAP with absorption revert toward VWAP often enough to offset the tighter payoff.",
    entryRules: "Fade rejection candles at 2 SD or 1 SD bands when order flow shows absorption or exhaustion.",
    exitRules: "Target the VWAP or the nearest HVN. Stop beyond the extreme of the rejection.",
    checklist: ["Price at 1-2 SD from VWAP", "Absorption or exhaustion visible", "No high-impact news", "Target = VWAP / HVN"],
    instruments: ["NQ", "MNQ"],
    defaultSymbol: "NQ",
    timeframes: ["1m", "500 vol"],
    chartType: "volume",
    platform: "Sierra Chart",
    dataFrom: firstDate,
    dataTo: lastDate,
    startingBalance: 50000,
    riskModel: "fixed-dollar",
    riskValue: 400,
    commissionPerContractRT: 4.5,
    slippageTicksPerSide: 0.5,
    breakevenThresholdR: 0.1,
    status: "active",
    tags: ["demo", "mean-reversion", "vwap"],
    notes: "Demo data: synthetic trades generated locally. Safe to delete from Settings.",
    isDemo: true,
    createdAt: shiftIso(opts.nowIso, -2),
    updatedAt: opts.nowIso,
  };

  const rngA = mulberry32(seed);
  const rngB = mulberry32(seed + 7919);
  const rngG = mulberry32(seed + 15485863);
  const tradesA = makeTrades(rngA, mulberry32(seed + 101), ES, buildDays(rngA, ES, dates), opts.nowIso, sessionA.checklist, sessionA.timeframes);
  const tradesB = makeTrades(rngB, mulberry32(seed + 202), NQ, buildDays(rngB, NQ, dates), opts.nowIso, sessionB.checklist, sessionB.timeframes);
  const tradesG = makeTrades(rngG, mulberry32(seed + 303), MGC, buildDays(rngG, MGC, gold), opts.nowIso, sessionGold.checklist, sessionGold.timeframes);
  const tradesF = generateForwardTrades(seed, goldForward, sessionForward, opts.nowIso, meanR(tradesG, sessionGold));
  return {
    sessions: [sessionGold, sessionA, sessionB, sessionForward],
    trades: [...tradesG, ...tradesA, ...tradesB, ...tradesF],
  };
}
