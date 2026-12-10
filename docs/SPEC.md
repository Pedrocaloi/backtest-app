# Backtest Journal — Product & Technical Spec

Local-first web app to log manual backtest sessions of **futures** strategies, capture every parameter that matters when taking a trade, and analyze performance with statistics and charts.

All UI copy is English. Option labels live in one constants file per module so the UI can be translated later.

---

> **Update:** the cross-trading, Notion-field, Gallery and demo-data deltas are specified in [SPEC-v2.md](./SPEC-v2.md) and implemented; read both together. The forward-testing and Compare deltas are in [SPEC-v3.md](./SPEC-v3.md) (implemented as well).

---

## 1. Stack (fixed)

- Next.js latest (App Router, TypeScript `strict`, `src/` dir, Turbopack), Tailwind CSS v4, ESLint
- shadcn/ui (dark-first, light mode via `next-themes`), lucide-react icons
- Dexie 4 + dexie-react-hooks (IndexedDB). All data stays in the browser. No backend, no auth, no external APIs.
- react-hook-form + zod (+ `@hookform/resolvers`)
- Recharts for every chart
- papaparse for CSV
- Vitest for domain unit tests

Next.js gotchas to respect:
- Data lives in IndexedDB, so data pages are client components (`"use client"`); `useLiveQuery` returns `undefined` on first render → render skeletons, never crash.
- Any component using `useSearchParams` must sit under a `<Suspense>` boundary or `next build` fails.
- Use `useParams()` in client pages for dynamic segments.

## 2. Architecture (screaming / hexagonal-lite)

```
src/
  app/                       # routes only: thin, compose module UI
  modules/
    instruments/
      domain/                # InstrumentSpec type, CME presets, helpers
      ui/
    sessions/
      domain/                # BacktestSession type + zod schema + defaults
      infrastructure/        # sessions repository + hooks (Dexie)
      ui/
    trades/
      domain/                # Trade type + zod schema, trade-math.ts, market-time.ts, validation
      infrastructure/        # trades + attachments repository + hooks
      ui/                    # TradeForm, TradeTable, TradeLadder, TradeDetail, LivePreview
    analytics/
      domain/                # metrics.ts, equity.ts, breakdowns.ts, monte-carlo.ts, optimizer.ts, prop-sim.ts, filters.ts
      ui/                    # KpiGrid, BreakdownExplorer, MistakesTable, MonteCarloPanel, OptimizerHeatmap, PropSimPanel, FilterBar
    charts/
      ui/                    # one component per chart + ChartCard wrapper
    data-transfer/
      domain/                # backup format, CSV mapping/validation, demo data generator
      ui/
  shared/
    db/                      # Dexie database class + schema versions
    lib/                     # format.ts, prng.ts (mulberry32), stats.ts (mean, std, percentile)
    ui/                      # StatTile, EmptyState, PageHeader, ConfirmDialog, etc.
  components/ui/             # shadcn generated
```

Rules:
- Every `domain/` folder is pure TypeScript: no React, no Dexie, no `window`, no `Date.now()` inside calculations (pass time in). Everything there is unit tested.
- Components never touch Dexie directly: they use repository hooks (`useSessions()`, `useSession(id)`, `useTrades(filter)`, `useAttachments(tradeId)`).
- Container/presentational: route containers load data + call domain functions inside `useMemo`; chart/table components receive plain props.

## 3. Time conventions (important)

- Market times are stored as naive strings `YYYY-MM-DDTHH:mm` meaning **exchange-local time** (default label: New York / ET for CME products). Never run them through `new Date(str)` for display or bucketing (timezone shifts). Parse components with `parseMarketTime()`; compute durations with `Date.UTC` on the parsed components.
- **Trading date**: the futures trading day starts at 18:00 ET. `tradingDate = entry calendar date`, plus one day when entry hour ≥ 18. Friday 18:00+ rolls to Monday is NOT needed (market closed) — just +1 day.
- **Market session** auto-suggested from entry time (user can override in the form):

| Session | ET window |
|---|---|
| `asia` | 18:00 – 02:59 |
| `london` | 03:00 – 08:29 |
| `ny-premarket` | 08:30 – 09:29 |
| `ny-am` | 09:30 – 11:29 |
| `ny-lunch` | 11:30 – 13:29 |
| `ny-pm` | 13:30 – 15:59 |
| `after-hours` | 16:00 – 17:59 |

- `isRTH` = 09:30 ≤ time < 16:00.

## 4. Data model

### 4.1 InstrumentSpec

```ts
interface InstrumentSpec {
  symbol: string;               // "ES"
  name: string;                 // "E-mini S&P 500"
  exchange: string;             // "CME" | "CBOT" | "NYMEX" | "COMEX"
  category: 'equity-index' | 'energy' | 'metals' | 'rates' | 'fx' | 'ags' | 'crypto' | 'other';
  tickSize: number;
  tickValue: number;            // in account currency (USD)
  isMicro: boolean;
  defaultCommissionRT: number;  // per contract, round turn, approximate — user editable
  isCustom: boolean;
}
// pointValue = tickValue / tickSize
```

Presets (verify these exact values in tests):

| Symbol | Name | Tick size | Tick value |
|---|---|---|---|
| ES | E-mini S&P 500 | 0.25 | 12.50 |
| MES | Micro E-mini S&P 500 | 0.25 | 1.25 |
| NQ | E-mini Nasdaq-100 | 0.25 | 5.00 |
| MNQ | Micro E-mini Nasdaq-100 | 0.25 | 0.50 |
| YM | E-mini Dow | 1 | 5.00 |
| MYM | Micro E-mini Dow | 1 | 0.50 |
| RTY | E-mini Russell 2000 | 0.10 | 5.00 |
| M2K | Micro E-mini Russell 2000 | 0.10 | 0.50 |
| CL | Crude Oil | 0.01 | 10.00 |
| MCL | Micro Crude Oil | 0.01 | 1.00 |
| NG | Natural Gas | 0.001 | 10.00 |
| GC | Gold | 0.10 | 10.00 |
| MGC | Micro Gold | 0.10 | 1.00 |
| SI | Silver | 0.005 | 25.00 |
| SIL | Micro Silver (1,000 oz) | 0.005 | 5.00 |
| HG | Copper | 0.0005 | 12.50 |
| ZB | 30-Year T-Bond | 0.03125 | 31.25 |
| ZN | 10-Year T-Note | 0.015625 | 15.625 |
| ZF | 5-Year T-Note | 0.0078125 | 7.8125 |
| ZT | 2-Year T-Note | 0.00390625 | 7.8125 |
| 6E | Euro FX | 0.00005 | 6.25 |
| M6E | Micro Euro FX | 0.0001 | 1.25 |
| 6B | British Pound | 0.0001 | 6.25 |
| 6J | Japanese Yen | 0.0000005 | 6.25 |
| 6A | Australian Dollar | 0.00005 | 5.00 |
| 6C | Canadian Dollar | 0.00005 | 5.00 |
| BTC | Bitcoin | 5 | 25.00 |
| MBT | Micro Bitcoin | 5 | 0.50 |
| ZC | Corn | 0.25 | 12.50 |
| ZS | Soybeans | 0.25 | 12.50 |
| ZW | Wheat | 0.25 | 12.50 |

Default commission RT: standard $4.50, micro $1.30 (labelled "approximate — edit to match your broker").
Presets are code constants; the `instruments` table stores only custom instruments and per-symbol commission overrides.

### 4.2 BacktestSession

```ts
interface BacktestSession {
  id: string;
  name: string;
  strategyName: string;
  strategyVersion?: string;
  hypothesis?: string;              // what this session is testing
  entryRules?: string;
  exitRules?: string;
  checklist: string[];              // entry checklist items, ticked per trade
  instruments: string[];            // allowed symbols
  defaultSymbol: string;
  timeframes: string[];             // free chips: "1m", "5m", "2000 tick", "500 vol", "10 range"
  chartType?: 'time' | 'tick' | 'volume' | 'range' | 'renko' | 'footprint' | 'other';
  platform?: string;                // free text with suggestions: ATAS, NinjaTrader, Sierra Chart, TradingView, Quantower, MotiveWave, Bookmap
  dataFrom?: string;                // YYYY-MM-DD, market data range tested
  dataTo?: string;
  startingBalance: number;
  riskModel: 'fixed-dollar' | 'percent-equity' | 'fixed-contracts';
  riskValue: number;                // $ | % | contracts
  commissionPerContractRT: number;
  slippageTicksPerSide: number;
  breakevenThresholdR: number;      // default 0.1 — |R| below this = breakeven
  propRules?: PropRules;            // optional, see §7.3
  status: 'active' | 'completed' | 'archived';
  tags: string[];
  notes?: string;
  isDemo?: boolean;
  createdAt: string;                // ISO
  updatedAt: string;
}
```

### 4.3 Trade

```ts
type Direction = 'long' | 'short';
type ExitReason = 'target' | 'stop' | 'breakeven-stop' | 'trailing-stop' | 'partial-target' | 'manual' | 'time-exit' | 'end-of-session' | 'invalidation';

interface ExitLeg { price: number; contracts: number; time?: string; reason?: ExitReason }

interface Trade {
  id: string;
  sessionId: string;
  tradeNumber: number;              // auto-increment per session
  symbol: string;
  instrumentSnapshot: { tickSize: number; tickValue: number }; // frozen at save; spec edits never rewrite history
  direction: Direction;

  // timing (market-local, §3)
  entryTime: string;
  exitTime?: string;                // defaults to last leg time
  timeframe?: string;

  // execution
  entryPrice: number;
  contracts: number;
  entryType: 'limit' | 'market' | 'stop';
  stopLoss: number;                 // INITIAL stop (defines 1R)
  takeProfit?: number;              // INITIAL target
  exits: ExitLeg[];                 // empty = open trade (excluded from stats)

  // excursion while the trade was open
  maePrice?: number;                // worst price against the position
  mfePrice?: number;                // best price in favor of the position

  // costs (undefined = use session defaults)
  commission?: number;              // total $
  slippageTicks?: number;           // total ticks per contract, round trip

  // setup
  setup: string;                    // free text, combobox with previous values
  setupGrade: 'A+' | 'A' | 'B' | 'C';
  checklistMet: string[];           // subset of session.checklist
  entryTrigger?: string;

  // market context
  marketSession: 'asia' | 'london' | 'ny-premarket' | 'ny-am' | 'ny-lunch' | 'ny-pm' | 'after-hours';
  marketCondition: 'trending-up' | 'trending-down' | 'range' | 'volatile' | 'quiet';
  dayType?: 'trend' | 'normal' | 'normal-variation' | 'neutral' | 'neutral-extreme' | 'double-distribution' | 'non-trend' | 'p-shape' | 'b-shape';
  openType?: 'open-drive' | 'open-test-drive' | 'open-rejection-reverse' | 'open-auction-in-range' | 'open-auction-out-of-range';
  htfBias: 'bullish' | 'bearish' | 'neutral';
  locationVsValue?: 'above-vah' | 'at-vah' | 'inside-value' | 'at-poc' | 'at-val' | 'below-val';
  locationVsVwap?: 'above-2sd' | 'above-1sd' | 'at-vwap' | 'below-1sd' | 'below-2sd';
  keyLevels: string[];              // PDH, PDL, PDC, ONH, ONL, IBH, IBL, VWAP, POC, VAH, VAL, nPOC, HVN, LVN, Settlement, Weekly open, Round number, Gap fill
  orderFlowSignals: string[];       // Absorption, Exhaustion, Delta divergence, CVD divergence, Stacked imbalances, Big trades, Iceberg, Initiative buying, Initiative selling, Unfinished auction, Trapped traders, Single prints, Liquidity sweep
  atrPoints?: number;               // ATR at entry, in points
  newsEvent: 'none' | 'pre-news' | 'post-news' | 'during-news';
  newsName?: string;

  // execution quality & psychology
  followedPlan: boolean;
  mistakes: string[];               // early-entry, late-entry, chased, moved-stop, no-stop, oversized, fomo, revenge, early-exit, late-exit, ignored-htf, counter-trend, overtrading, hesitation
  confidence: 1 | 2 | 3 | 4 | 5;
  exitReason: ExitReason;

  tags: string[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}
```

### 4.4 Attachment

`{ id, tradeId, blob: Blob, mimeType, caption?, createdAt }` — chart screenshots (paste with Ctrl+V or drag & drop).

### 4.5 AppSettings (single row, id `"app"`)

`{ id: 'app', currencyLabel: 'USD', timezoneLabel: 'New York (ET)', aggregateStartingBalance: 50000, commissionOverrides: Record<symbol, number> }`

`aggregateStartingBalance` is the equity base when analytics span more than one session (one session selected → that session's `startingBalance`).

### 4.6 Dexie schema (version 1)

```
sessions:    'id, status, createdAt, updatedAt'
trades:      'id, sessionId, symbol, entryTime, setup, [sessionId+tradeNumber]'
attachments: 'id, tradeId'
instruments: 'symbol'
settings:    'id'
```

Deleting a session cascades to its trades and their attachments (single Dexie transaction).

## 5. Per-trade math — `computeTradeMetrics(trade, session)`

`dir = +1` long / `−1` short, `pointValue = tickValue / tickSize` (from `instrumentSnapshot`).

| Field | Formula |
|---|---|
| `isClosed` | `exits.length > 0 && Σ exits.contracts === contracts` |
| `avgExitPrice` | `Σ(price·qty) / Σqty` |
| `grossPnl` | `Σ dir·(legPrice − entry)·pointValue·legQty` |
| `pointsPnl` | `dir·(avgExitPrice − entry)` |
| `ticksPnl` | `pointsPnl / tickSize` |
| `commission` | `trade.commission ?? session.commissionPerContractRT · contracts` |
| `slippageCost` | `(trade.slippageTicks ?? session.slippageTicksPerSide · 2) · tickValue · contracts` |
| `netPnl` | `grossPnl − commission − slippageCost` |
| `riskPoints` / `riskTicks` / `riskDollars` | `|entry − stopLoss|`, `/ tickSize`, `riskPoints·pointValue·contracts` |
| `rMultiple` | `netPnl / riskDollars` (null if risk 0) — R includes costs (conservative) |
| `grossR` | `grossPnl / riskDollars` |
| `plannedRR` | `|takeProfit − entry| / riskPoints` (null without TP) |
| `maePoints` / `maeTicks` / `maeR` | `max(0, dir·(entry − maePrice))`, `/tickSize`, `/riskPoints` |
| `mfePoints` / `mfeTicks` / `mfeR` | `max(0, dir·(mfePrice − entry))`, … |
| `exitEfficiency` | `pointsPnl / mfePoints` when `mfePoints > 0` (share of the favorable move captured; may be negative) |
| `stopHeat` | `maeR` (>1 means price went beyond the planned stop → stop moved/ignored) |
| `targetReached` | TP defined and `mfePrice` reached it |
| `durationMinutes` | entry → `exitTime ?? last leg time` |
| `outcome` | `|R| < breakevenThresholdR` → `breakeven`; R > 0 → `win`; R < 0 → `loss` (fallback to `netPnl` sign when R is null) |
| `hour`, `weekday`, `tradingDate`, `month`, `isRTH` | from §3 |
| `htfAlignment` | `with` (long+bullish / short+bearish), `against`, `neutral` |
| `checklistScore` | `checklistMet.length / session.checklist.length` (null when no checklist) |
| `positionSizeSuggestion` | contracts for the session risk model: fixed-dollar → `floor(riskValue / (riskTicks·tickValue))`; percent-equity → same with `equity·riskValue/100` (equity passed in); fixed-contracts → `riskValue` |

Validation (zod, shown inline in the form):
- long: `stopLoss < entry`; short: `stopLoss > entry`. TP, if present, on the profit side.
- Σ exit contracts equals `contracts` (or no exits = open trade).
- MAE/MFE must be physically possible: long → `maePrice ≤ entry` and `≤ min(exit prices)`, `mfePrice ≥ entry` and `≥ max(exit prices)`; short mirrored.
- `exitTime ≥ entryTime`.
- Soft warning (not an error): prices not on a tick multiple (`|round(p/tick)·tick − p| > 1e-9`).

## 6. Aggregate metrics — `computeMetrics(trades, ctx)`

Closed trades only, ordered by `entryTime` then `tradeNumber`. `ctx = { startingBalance }`. Every ratio with a zero denominator returns `null` (UI shows "—"); profit factor with profit and no losses returns `Infinity` (UI shows "∞").

Performance: `n, wins, losses, breakevens, winRate = wins/(wins+losses)` (BE excluded), `winRateInclBE`, `netPnl, grossProfit (Σ positive net), grossLoss (Σ negative net), profitFactor, avgWin, avgLoss, payoffRatio = avgWin/|avgLoss|, largestWin, largestLoss, expectancy = netPnl/n, expectancyR = mean R, totalR, avgWinR, avgLossR, returnPct = netPnl/startingBalance`.

Risk: equity curve starts at `startingBalance`; `maxDrawdown$ = max(peak − equity)` (peak includes starting balance), `maxDrawdownPct`, `maxDrawdownR` on the cumulative-R curve from 0, `maxDrawdownDurationTrades`, `currentDrawdown$`, `recoveryFactor = netPnl / maxDrawdown$`, `stopViolationPct` = share of trades with `R < −1.1`, `kellyPct = W − (1 − W)/payoff` and half-Kelly (informational).

Consistency: `stdR` (sample), `SQN = √min(n,100) · meanR / stdR` (n ≥ 2) with Van Tharp bands (<1.6 poor, 1.6–2 below average, 2–2.5 average, 2.5–3 good, 3–5 excellent, 5–7 superb, >7 holy grail — "check for errors"), `sharpePerTrade = mean(net)/std(net)`, `sortinoPerTrade = mean(net)/downsideDev` (`√(Σmin(0,x)²/n)`), daily series by `tradingDate`: `tradingDays, greenDaysPct, avgDailyPnl, bestDay, worstDay, dailySharpeAnnualized = mean/std·√252`, `maxConsecWins, maxConsecLosses` (breakeven breaks a streak), `currentStreak`.

Execution: `planAdherencePct`, `expectancyR` and `netPnl` for followed-plan vs broke-plan trades, `avgExitEfficiency` (winners only — a loser's gain/MFE ratio explodes toward −∞ when MFE is tiny), `avgMaeRWinners` (how much heat winners needed), `avgMfeRLosers` (how far losers went in favor first), `targetHitRate` (TP reached via MFE / trades with TP), `avgPlannedRR`, `avgDurationWin`, `avgDurationLoss`, `totalCommissions, totalSlippage, costPerTrade, costsToGrossProfitPct`, `avgChecklistScore`.

Side split: the same core metrics for longs and shorts.

## 7. Advanced analysis

### 7.1 Breakdowns — `breakdown(trades, dimension)`

Row: `{ key, label, count, wins, losses, winRate, netPnl, expectancy, expectancyR, totalR, profitFactor, avgMaeR, avgMfeR }`.

Dimensions: setup, setupGrade, symbol, direction, session (backtest session name), marketSession, hour, weekday, month, timeframe, marketCondition, dayType, openType, htfAlignment, locationVsValue, locationVsVwap, keyLevels*, orderFlowSignals*, entryType, exitReason, mistakes*, followedPlan, confidence, newsEvent, isRTH, tags*, checklistMet*, plannedRR bucket (`<1`, `1–2`, `2–3`, `3+`, `none`), risk size bucket by riskTicks (`≤4`, `5–8`, `9–16`, `17–32`, `>32`).

`*` multi-valued: a trade counts in every value it has; no values → `(none)`. The UI notes that rows overlap. Rows with `count < 20` show a "low sample" badge.

Mistakes cost table: per mistake → count, net P&L, total R, and "net P&L if these trades were skipped".

### 7.2 Monte Carlo — `runMonteCarlo(input)`

Input: `{ values, mode: 'dollar' | 'r-fixed-fraction', runs = 1000, tradesPerRun = n, startingBalance, riskPct, ddThresholdPct, ruinThresholdPct, seed }`.
- `dollar`: resample `netPnl` with replacement, add to equity.
- `r-fixed-fraction`: resample R multiples, each trade P&L = `R · equity · riskPct/100`.
- Output: per-step percentile bands p5/p25/p50/p75/p95 (fan chart), final-equity percentiles, max-DD percentiles (p50, p95, worst), `probLoss` (final < start), `probDdOverThreshold`, `riskOfRuin` (equity ever ≤ start·(1 − ruinThresholdPct/100)).
- Seeded PRNG (`mulberry32`) → deterministic and testable.

### 7.3 Stop/target optimizer — `optimizeStopTarget(trades, grid)`

Uses only trades with MAE and MFE. R is always measured in units of the ORIGINAL risk. For stop `S ∈ {0.5, 0.6, …, 1.5}` and target `T ∈ {0.5, 1.0, …, 5.0}`:
- `maeR ≥ S` → `−S` (conservative: when both stop and target were reachable, assume the stop hit first)
- else `mfeR ≥ T` → `+T`
- else → original `grossR` clamped to `(−S, T)`
- subtract the trade's cost in R (`(commission + slippage)/riskDollars`).

Output per cell: expectancyR, winRate, n. Heatmap (diverging color around 0), mark the current cell (S=1, T≈avg planned RR) and the best cell. Mandatory disclaimer: intrabar path order is unknown, results are an approximation, and optimizing on the same sample overfits; warn below 30 trades.

### 7.4 Prop evaluation simulator — `simulatePropEvaluation(trades, rules)`

```ts
interface PropRules {
  accountSize: number;
  profitTarget: number;
  maxTrailingDrawdown: number;
  trailingMode: 'end-of-day' | 'per-trade';    // high-water mark updated at day close or after every trade
  lockAtStartingBalance: boolean;              // threshold stops trailing once it reaches accountSize
  dailyLossLimit?: number;
  consistencyMaxDayPct?: number;               // best day must be ≤ X% of total profit
  minTradingDays?: number;
}
```

Walk trades grouped by `tradingDate`, track balance, high-water mark and threshold (`hwm − maxTrailingDrawdown`, capped at `accountSize` when locked). Fail when balance ≤ threshold or the day's P&L ≤ −dailyLossLimit. Pass when balance ≥ accountSize + profitTarget AND min days AND consistency are satisfied. Output: `status: 'passed' | 'failed' | 'in-progress'`, event trade/day, reason, balance path and threshold path (one $ axis), plus Monte Carlo over shuffled/resampled trading days → pass %, fail %, median days to pass. Templates are generic ("50K: target 3,000 · trailing 2,000 · EOD"), never named after a real firm.

## 8. Pages & UX

App shell: left sidebar (Dashboard, Sessions, Analytics, Charts, Settings), top bar with a "Log trade" action (asks for the session when not inside one) and a theme toggle. Dense, keyboard-friendly, responsive down to tablet.

1. **Dashboard `/`** — hero KPIs (net P&L, win rate, profit factor, expectancy R, max DD, trades), all-trades equity curve, recent 10 trades, sessions summary. Empty state: "Create session" + "Load demo data".
2. **Sessions `/sessions`** — table: name, strategy, instruments, data range, trades, WR, PF, net, total R, max DD, status. Actions: edit, duplicate (without trades), archive, delete (confirm; cascades).
3. **Session form `/sessions/new`, `/sessions/[id]/edit`** — sections: General · Market & data · Risk & costs · Rules & checklist (editable list) · Prop rules (optional toggle) · Notes.
4. **Session detail `/sessions/[id]`** — header with key params + KPI strip; tabs: Trades | Analytics | Charts | Rules & notes. Trades tab: dense sortable table with column-visibility toggle (#, date, time, symbol, dir, setup, grade, qty, entry, avg exit, stop, target, risk ticks, ticks, net $, R, MAE R, MFE R, duration, exit reason, plan ✓, mistakes), row click → trade detail, bulk delete. Analytics and Charts tabs reuse the global views scoped to the session.
5. **Trade form `/sessions/[id]/trades/new`, `/trades/[id]/edit`**
   - Left: form in collapsible section cards. Right: sticky **live preview** — direction, risk ticks/$, planned R:R, position-size suggestion, ticks, gross, costs, net, R, MAE/MFE R, exit efficiency, outcome badge, validation warnings, and a mini TradeLadder.
   - Sections: (1) Instrument & entry — symbol, Long/Short toggle, entry date+time, entry price, contracts, entry type, timeframe; (2) Risk & targets — stop, target, "use suggested size"; (3) Exits — legs (price, qty, time, reason), add/remove leg, quick "Stopped out" / "Target hit" buttons that fill one full leg; (4) Excursion — MAE price, MFE price (with hint text); (5) Costs — overrides with session defaults shown as placeholders; (6) Market context — market session (auto from time), condition, day type, open type, HTF bias, vs value, vs VWAP, ATR, news; (7) Levels & order flow — toggle chips; (8) Setup & checklist — setup combobox (previous values), grade, checklist checkboxes, entry trigger; (9) Execution & psychology — followed plan, mistake chips, confidence 1–5, exit reason; (10) Notes, tags, screenshots (paste/drag-drop, thumbnails, remove).
   - Buttons: **Save** and **Save & next**. "Save & next" keeps symbol, timeframe and the day-level context (day type, open type, HTF bias, market condition) when the next trade is on the same trading date, clears prices, focuses entry price. Shortcuts: `Ctrl+Enter` save, `Ctrl+Shift+Enter` save & next.
6. **Trade detail `/trades/[id]`** — header (symbol, direction, outcome, net, R), **TradeLadder** (SVG vertical price axis with stop, entry, target, MAE, MFE and each exit leg; risk zone and reward zone shaded; labels in ticks and R), metrics grid, context chips, screenshot gallery with lightbox, notes, prev/next within session, edit/duplicate/delete.
7. **Analytics `/analytics`** — FilterBar synced to URL search params (sessions, trading-date range, symbols, direction, setups, grades, market sessions, outcome, followed plan, tags). Sections: KPI grid in four groups (Performance, Risk, Consistency, Execution — each KPI has a tooltip with its formula; SQN shows its band), Breakdown explorer (dimension select, sortable table, inline bar), Mistakes cost, Long vs short, Monte Carlo panel (+ fan chart), Stop/target optimizer, Prop evaluation simulator.
8. **Charts `/charts`** — same FilterBar, grid of ChartCards (§9).
9. **Settings `/settings`** — Instruments (presets with commission override; custom CRUD), Defaults, Data (export full JSON backup incl. attachments as base64; import with merge or replace; export trades CSV for all/filtered; import trades CSV into a chosen session with template download and per-row validation report), Demo data (load/remove), Danger zone (wipe everything, type `DELETE` to confirm).

## 9. Charts (Recharts)

Each chart lives in a `ChartCard`: title, one-line "How to read it", table-view toggle, expand to full width. Follow the dataviz skill rules: one y-axis per chart (never dual axis), thin marks, crosshair tooltip on line/area, per-mark tooltip on bars/dots/cells, legend whenever ≥2 series, color validated in dark and light.

1. Equity curve — toggle $ / R; x = trade # or trading date.
2. Underwater drawdown — separate chart under the equity curve, same x.
3. Daily P&L bars + **P&L calendar** (month grid, diverging color, sign shown, click day → that day's trades).
4. R-multiple distribution — 0.5R bins from ≤−3R to ≥+5R, mean/median reference lines.
5. MAE (R) vs final R scatter — reference line at the planned stop.
6. MFE (R) vs final R scatter — `y = x` reference (perfect capture).
7. MAE vs MFE scatter colored by outcome.
8. Exit-efficiency histogram.
9. Expectancy R by hour of day (+ n in tooltip).
10. Expectancy R by weekday.
11. Hour × weekday heatmap (expectancy R, diverging, n in cell tooltip).
12. Net P&L by setup (horizontal bars, sorted) and **edge map**: win rate (x) vs expectancy R (y) per setup, bubble size = count.
13. Cumulative R by setup — top 6 setups + "Other".
14. Rolling 20-trade win rate and rolling 20-trade expectancy R (two small charts, not one dual-axis chart).
15. Small multiples: expectancy R by market session, HTF alignment, location vs value, day type, open type.
16. Duration vs R scatter.
17. Long vs short grouped bars (win rate, expectancy R, profit factor — one small chart each).
18. Risk size (ticks) vs R scatter.
19. Planned R:R vs realized R scatter.
20. Monte Carlo fan chart (shared with Analytics).

## 10. Import / export

- Backup JSON: `{ app: 'backtest-journal', version: 1, exportedAt, sessions, trades, customInstruments, settings, attachments: [{ id, tradeId, mimeType, caption, dataBase64 }] }`. Validate with zod on import; merge (skip existing ids) or replace.
- Trades CSV columns (one exit leg): `symbol,direction,entryTime,exitTime,entryPrice,exitPrice,contracts,stopLoss,takeProfit,maePrice,mfePrice,commission,slippageTicks,entryType,setup,setupGrade,marketSession,marketCondition,dayType,openType,htfBias,locationVsValue,locationVsVwap,keyLevels,orderFlowSignals,exitReason,followedPlan,mistakes,confidence,tags,notes` — list fields pipe-separated (`PDH|VWAP`). Missing optional columns get defaults (market session from time, etc.). Import report: valid rows imported, invalid rows listed with reasons.

## 11. Demo data

Seeded generator (`mulberry32`) producing two sessions, flagged `isDemo`:
- "ES Opening Range Breakout v1" — ES/MES, ~160 trades across ~3 months, mostly NY AM.
- "NQ VWAP Reversion v2" — NQ/MNQ, ~120 trades, mixed sessions.

Realistic and internally consistent: prices near current levels (ES ~6000, NQ ~21000) on tick multiples; win rate 40–55%; winners with `maeR < 1` and `mfe ≥ exit`; losers mostly stopped at −1R with `mfeR` 0–1.5; some partial exits; ~85% followed plan, mistakes on the rest (worse expectancy); varied context so every breakdown and chart has data; a few screenshots NOT generated (no fake images).

## 12. Design

- Dark-first, refined "trading terminal": near-black surface, subtle borders, compact density, Geist Sans + Geist Mono, `tabular-nums` on every number. Light mode supported.
- P&L polarity: color from the dataviz reference palette **plus** sign and icon — never color alone. Direction: arrow icon + "Long"/"Short" label.
- `shared/lib/format.ts`: currency (`+$1,234.50`, `−$320.00`), R (`+1.25R`), percent, ticks, price with decimals derived from the tick size, durations (`1h 25m`).
- Every empty state explains what to do next. Every destructive action asks for confirmation.

## 13. Acceptance

- `npm run build`, `npm run lint` and `npm test` all pass.
- Unit tests (Vitest) cover: instrument presets values; trade math (long, short, partial exits, costs, R, breakeven threshold, MAE/MFE, exit efficiency, position sizing); market time (parsing, trading-date rollover at 18:00, session classification, duration across midnight); validation rules; metrics (PF ∞/null, expectancy, drawdown including starting balance, streaks with breakeven, SQN, daily grouping); breakdowns (multi-valued, buckets); Monte Carlo (determinism with a seed, ordered percentiles); optimizer grid logic; prop simulator (pass, trailing fail, daily-loss fail, lock at starting balance, consistency); CSV parse/validate; backup serialization (pure parts).
- `README.md`: how to run, feature tour, metrics glossary with formulas, and a warning that data lives in this browser profile's IndexedDB → back up from Settings › Data.
