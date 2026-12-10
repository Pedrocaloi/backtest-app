# Trading Journal

A local-first web app for logging manual futures backtests and forward tests trade by trade and analyzing them: equity, expectancy, breakdowns, Monte Carlo, a stop/target optimizer, a prop-firm evaluation simulator, and a Compare page that checks whether a forward test matches its backtested edge. No account, no server, no network calls.

> **Your data lives in this browser's IndexedDB.** Clearing site data, using a private window or switching browser profile removes it. Export a JSON backup regularly from **Settings > Data**.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # Vitest, domain logic
npm run lint
npm run build && npm start
```

Requires Node 20.9 or newer. Next.js 16 (App Router, Turbopack), TypeScript strict, Tailwind v4, Dexie, Recharts, Vitest.

## Feature tour

- **Dashboard** headline KPIs, equity and drawdown, recent trades, sessions summary, with an All / Backtest / Forward toggle (`?type=`). The empty state offers demo data.
- **Sessions** one session is one strategy test, either a **backtest** or a **forward test** (see below): rules, checklist, instruments, risk model (fixed dollar, percent of equity, fixed contracts), costs, optional prop rules. Duplicate, archive, delete (cascades to trades and screenshots).
- **Trade form** ten collapsible sections, a live preview (risk, R:R, suggested size, P&L, R, MAE/MFE) and a price ladder. `Ctrl+Enter` saves, `Ctrl+Shift+Enter` saves and starts the next trade. Paste or drop screenshots. In Exits, the "Stopped out" and "Target hit" buttons fill a single full-size exit leg at the stop or take profit (disabled until that price and the contracts are set).
- **Trade detail** price ladder, execution, excursion, context, review, screenshot gallery with lightbox, previous/next.
- **Session detail** KPI strip and tabs: sortable trades table (column picker, bulk delete), session-scoped Analytics and Charts, rules and notes.
- **Analytics** four KPI groups with formula hints, 29 breakdown dimensions, mistakes cost, long vs short, Monte Carlo, stop/target optimizer, prop evaluation. Filters are stored in the URL.
- **Compare** per strategy, backtest versus forward side by side in R, with a verdict, a confidence interval, two charts and a per-setup table (see below).
- **Charts** 20 charts, each with a table view, expand and a "how to read" note.
- **Gallery** screenshot cards (price ladder when a trade has no screenshot) with tabs All, Winners, Losers, the same URL filters as Analytics, lazy thumbnails and a Show more button past 60 cards.
- **Settings** 31 CME instrument presets (editable commissions) plus custom instruments, defaults, JSON backup (merge or replace), CSV export and import with a per-row error report, demo data, danger zone.

## Conventions

- **Market times** are naive `YYYY-MM-DDTHH:mm` strings in exchange-local time. They are never parsed with `new Date(string)`. The **trading date** is the calendar date, plus one day when the entry hour is 18 or later. Weekday, hour and month come from the entry calendar date.
- **Market sessions** (ET): Asia 18:00-02:59, London 03:00-08:29, NY pre-market 08:30-09:29, NY AM 09:30-11:29, NY lunch 11:30-13:29, NY PM 13:30-15:59, after hours 16:00-17:59. RTH is 09:30 up to, but excluding, 16:00.
- Ratios and percentages (win rate, drawdown %, Kelly, probabilities) are stored as fractions 0-1 and formatted for display.
- The instrument tick size and tick value are **frozen on each trade**, so editing an instrument never changes history.
- **Open trades** (no exits) are saved but excluded from every statistic.

## Forward testing and Compare

A session is a **backtest** (historical replay, the default for every existing session) or a **forward test**: the strategy traded in real time on a sim, evaluation, funded or live account. Pick the type first in the session form; it only changes labels and filters, never stored trades. Forward sessions record account type, broker / platform, an account label (a nickname, never an account number) and the start and end dates, and default to 0 slippage because fills already include it.

- **Planned entry.** Forward trades have an optional "Planned entry" price. Measured slippage is in ticks, positive meaning adverse: entry `(fill - planned) * dir / tick`, stop exits `(stop - leg price) * dir / tick` (quantity-weighted over legs with reason *stop*), and the per-trade value is the mean of the sides available. In a forward session the new-trade entry time defaults to now in America/New_York.
- **Session type filter.** `?type=backtest|forward` in the filter bar applies to Analytics, Charts, Gallery and Dashboard; Session type is also a breakdown dimension.
- **Compare (`/compare`).** Strategies pair by normalized strategy name (trim, lowercase, collapsed spaces), so give a forward session the same strategy name as its backtest. All numbers are in R. Verdict: fewer than 30 forward trades is "too few to judge"; otherwise forward / backtest expectancy of at least 0.8 is *in line*, 0.5 to 0.8 *degraded*, below 0.5 or not positive *diverging*; a non-positive backtest expectancy has *no edge to compare against*. A 95% interval for the forward mean R (`mean +/- 1.96 sd / sqrt(n)`) says whether the backtest expectancy is statistically compatible. The demo data includes a gold forward test that reads *Degraded*.
- Backups carry `kind` and `forward` automatically, the trade CSV has an optional `plannedEntryPrice` column, and older backups and CSV files import as backtests. The product contract is in [docs/SPEC-v3.md](docs/SPEC-v3.md).

## Cross-trading

Analyze on one contract and execute on another, for example read the chart on GC and trade MGC. Enable it per session (Cross-trading section) and the trade form defaults to that pair; a trade can also switch it on by itself ("Analyzed on a different contract"). Instruments carry a family (ES/MES, NQ/MNQ, GC/MGC, HG/MHG, ...) so the picker only offers related contracts.

- A trade stores `chartSymbol` plus a frozen `chartInstrumentSnapshot` (tick size, tick value, commission). Prices are always the chart contract's prices.
- **P&L basis** (filter bar, `basis=analyzed` in the URL): *Executed* uses the executed contract's tick value; *Analyzed contract* re-prices every cross-traded trade with the chart contract's tick value, same quantity. A banner shows when it is active. The switch lives once in the analysis pipeline, so KPIs, breakdowns and charts all follow it.
- Filter "Analyzed on", breakdown dimensions `chartSymbol` and `crossPair`, a Contract column and a CSV `chartSymbol` column. Older backups and CSVs load unchanged.

## Metrics glossary

With `pv` = tick value / tick size and `dir` = +1 long, -1 short:

| Metric | Formula |
| --- | --- |
| Gross P&L | sum over exit legs of `dir * (exit - entry) * pv * legContracts` |
| Costs | commission (`session $/contract RT * contracts`, or the trade override) + slippage (`ticks * tickValue * contracts`, default two sides) |
| Net P&L | gross - costs |
| Initial risk $ | `abs(entry - stop) * pv * contracts` |
| R multiple | net P&L / initial risk $ (costs included) |
| Planned R:R | `abs(target - entry) / abs(entry - stop)` |
| MAE / MFE | adverse and favorable excursion in points, ticks and R |
| Exit efficiency | captured points / MFE points (the aggregate KPI and chart use winning trades only) |
| Outcome | breakeven when `abs(R) < threshold`, else win or loss |
| Win rate | wins / (wins + losses), breakevens excluded |
| Profit factor | gross profit / abs(gross loss) |
| Expectancy | net P&L / trades (and mean R) |
| Payoff ratio | average win / abs(average loss) |
| Risk % of equity | initial risk $ / equity before the trade (starting balance plus earlier net P&L) |
| P&L % of equity | net P&L / equity before the trade |
| Stopped then target hit | losing trades answered "price later hit target" / losing trades with that answer |
| Early exits that hit target | winners that exited short of the target and answered "price later hit target" / those answered |
| Losers that were +1R first | losing trades whose MFE reached 1R / losing trades with MFE data |
| Max drawdown | largest peak-to-trough fall of the equity curve; the peak includes the starting balance |
| Recovery factor | net P&L / max drawdown |
| SQN | `sqrt(n) * mean(R) / std(R)` |
| Kelly | `W - (1 - W) / payoff` |
| Monte Carlo | resampling or shuffling R sequences with a seeded PRNG; percentile bands of equity and drawdown |
| Optimizer | replays each trade with other stop/target multiples using MAE/MFE (needs excursion data) |
| Prop evaluation | trailing drawdown (end-of-day or per trade), lock at starting balance, daily loss limit, consistency and minimum days |

## CSV format

Download the template from **Settings > Data**. Multi-value columns (tags, checklist, mistakes, levels, signals) use `|` as separator. Each row is validated with the same rules as the form; valid rows import and invalid rows are listed with their reasons.

## Project layout

```
src/
  app/                 routes (thin pages)
  components/ui/       shadcn base-ui button, own native controls, dialog, tabs
  modules/<feature>/   domain (pure TypeScript, tested) / infrastructure (Dexie) / ui
  shared/              db, formatting, stats, PRNG, primitives
docs/SPEC.md           the product contract (plus SPEC-v2.md and SPEC-v3.md deltas)
```

Domain code has no React, Dexie or `window` access and never calls `Date.now()`, which keeps calculations deterministic and unit-testable.

## Limitations

- Single device, single browser profile. Use JSON export to move data.
- Screenshots are stored as blobs, so large galleries enlarge the backup file.
- The optimizer and efficiency metrics need MAE/MFE prices; trades without them are skipped for those views.
