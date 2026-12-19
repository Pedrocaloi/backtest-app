# Trading Journal

A local-first web app for logging manual futures backtests and forward tests trade by trade and analyzing them: equity, expectancy, breakdowns, Monte Carlo, a stop/target optimizer, a prop-firm evaluation simulator, and a Compare page that checks whether a forward test matches its backtested edge. No account, no server, no network calls (the only request the app makes is for its own files, including the RAR reader below, from the same origin).

> **Your data lives in this browser's IndexedDB.** Clearing site data, using a private window or switching browser profile removes it. Export a JSON backup regularly from **Settings > Data**, and use **Protect storage** there so the browser does not delete it when the disk is full.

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

- **Dashboard** headline KPIs, equity and drawdown, recent trades, sessions summary. It follows the **Data shown** control (see Choosing the data shown). The empty state offers demo data.
- **Sessions** (with a **Sessions manager** to move sessions between computers, see below) one session is one strategy test, either a **backtest** or a **forward test** (see below): rules, checklist, instruments, risk model (fixed dollar, percent of equity, fixed contracts), costs, optional prop rules. Duplicate, archive, delete (cascades to trades and screenshots).
- **Trade form** ten collapsible sections, a live preview (risk, R:R, suggested size, P&L, R, MAE/MFE) and a price ladder. `Ctrl+Enter` saves, `Ctrl+Shift+Enter` saves and starts the next trade. Paste or drop screenshots. In Exits, the "Stopped out" and "Target hit" buttons fill a single full-size exit leg at the stop or take profit (disabled until that price and the contracts are set).
- **Trade detail** price ladder, execution, excursion, context, review, screenshot gallery with lightbox, previous/next.
- **Session detail** KPI strip and tabs: sortable trades table (column picker, bulk delete), session-scoped Analytics and Charts, rules and notes.
- **Analytics** four KPI groups with formula hints, 29 breakdown dimensions, mistakes cost, long vs short, Monte Carlo, stop/target optimizer, prop evaluation. Filters are stored in the URL.
- **Compare** per strategy, backtest versus forward side by side in R, with a verdict, a confidence interval, two charts and a per-setup table (see below).
- **Charts** 20 charts, each with a table view, expand and a "how to read" note.
- **Gallery** screenshot cards (price ladder when a trade has no screenshot) with tabs All, Winners, Losers, the same URL filters as Analytics, lazy thumbnails and a Show more button past 60 cards.
- **Settings** 31 CME instrument presets (editable commissions) plus custom instruments, defaults, JSON backup (merge or replace), screenshot optimizer, storage protection, CSV export and import with a per-row error report, demo data, danger zone.

## Conventions

- **Market times** are naive `YYYY-MM-DDTHH:mm` strings in exchange-local time. They are never parsed with `new Date(string)`. The **trading date** is the calendar date, plus one day when the entry hour is 18 or later. Weekday, hour and month come from the entry calendar date.
- **Market sessions** (ET): Asia 18:00-02:59, London 03:00-08:29, NY pre-market 08:30-09:29, NY AM 09:30-11:29, NY lunch 11:30-13:29, NY PM 13:30-15:59, after hours 16:00-17:59. RTH is 09:30 up to, but excluding, 16:00.
- Ratios and percentages (win rate, drawdown %, Kelly, probabilities) are stored as fractions 0-1 and formatted for display.
- The instrument tick size and tick value are **frozen on each trade**, so editing an instrument never changes history.
- **Open trades** (no exits) are saved but excluded from every statistic.

## Forward testing and Compare

A session is a **backtest** (historical replay, the default for every existing session) or a **forward test**: the strategy traded in real time on a sim, evaluation, funded or live account. Pick the type first in the session form; it only changes labels and filters, never stored trades. Forward sessions record account type, broker / platform, an account label (a nickname, never an account number) and the start and end dates, and default to 0 slippage because fills already include it.

- **Planned entry.** Forward trades have an optional "Planned entry" price. Measured slippage is in ticks, positive meaning adverse: entry `(fill - planned) * dir / tick`, stop exits `(stop - leg price) * dir / tick` (quantity-weighted over legs with reason *stop*), and the per-trade value is the mean of the sides available. In a forward session the new-trade entry time defaults to now in America/New_York.
- **Session type.** The Type choice of the **Data shown** control (All, Backtest, Forward) applies to Dashboard, Analytics, Charts, Gallery and Compare; Session type is also a breakdown dimension. The old `?type=` and `?sessions=` URL parameters are no longer read.
- **Compare (`/compare`).** Strategies pair by normalized strategy name (trim, lowercase, collapsed spaces), so give a forward session the same strategy name as its backtest. All numbers are in R. Verdict: fewer than 30 forward trades is "too few to judge"; otherwise forward / backtest expectancy of at least 0.8 is *in line*, 0.5 to 0.8 *degraded*, below 0.5 or not positive *diverging*; a non-positive backtest expectancy has *no edge to compare against*. A 95% interval for the forward mean R (`mean +/- 1.96 sd / sqrt(n)`) says whether the backtest expectancy is statistically compatible. The demo data includes a gold forward test that reads *Degraded*.
- Backups carry `kind` and `forward` automatically, the trade CSV has an optional `plannedEntryPrice` column, and older backups and CSV files import as backtests. The product contract is in [docs/SPEC-v3.md](docs/SPEC-v3.md).

## Choosing the data shown

Dashboard, Analytics, Charts, Gallery and Compare share one **Data shown** control under the page title:

- **Sessions:** a dropdown with checkboxes. "All sessions" is checked when nothing is chosen; tick sessions one by one to combine any of them, backtests and forward tests together. A search box appears past 8 sessions.
- **Type:** All, Backtest or Forward.
- **Show mock sessions (N):** off by default, so the panels show real results. A *mock* session is demo data (the demo flag or one of the demo ids) or a session tagged `mock`, `mocked`, `mock-data` or `mocked-data` (case and spaces ignored, so you can mark your own test sessions). The tag `demo` alone does not count. Mock sessions get a **Mock** badge. **Load demo data** turns the checkbox on; **Remove demo data** only deletes real demo sessions, never one that merely carries a mock tag.

The choice is stored in this browser (`localStorage`, key `backtest-journal.data-scope`), kept between pages, reloads and open tabs, and is not part of the settings, the backup or the session files. If none of the chosen sessions is left (deleted, hidden or of the other type), every session of the chosen type is shown, and the stored choice comes back when the type widens again. Every number, chart, list and filter option on those five pages comes only from the sessions shown. The Dashboard open-trades panel follows it too and says when real sessions outside it have open trades. On the Sessions page only the mock checkbox applies; the Sessions manager export list and the Log trade session picker leave hidden mock sessions out. A session's own pages, trade pages and Settings are not affected. The starting balance is the session's own when exactly one session is shown, otherwise the aggregate one from Settings. The product contract is in [docs/SPEC-v7.md](docs/SPEC-v7.md).

## Live logging and discipline

Log trades at the click, not from memory. Each session has a **Default trade logging** setting (forward tests default to Quick log, backtests to Full form); the Log trade buttons open it, and the form has a Quick log / Full form switch that keeps the same draft.

- **Quick log** (`?mode=quick`) holds only what you need at the entry: symbol, direction, entry time (defaults to now), entry price, planned entry (forward), stop, take profit, contracts, setup, checklist, an entry screenshot and a note, with the live preview beside it. It always saves the trade as open and returns to the session.
- **Frozen plan.** A trade first saved as open stores its plan (entry, stop, target, contracts and the log time). Edits within 2 minutes of logging rewrite the plan (typo grace); after that the plan stays and every change to stop, target, size or entry is added to a change log shown on the trade. Editing is never blocked: you only get an informational note, for example when a stop is being widened. Trades created already closed, imported or older than this feature have no plan and show as *Not live-logged*.
- **Open trades.** A panel on the Dashboard (following the Data shown control) and on each session lists open trades with entry, stop, target, size, how long they have been open and a **Close trade** button. Open trades are excluded from every statistic.
- **Close flow.** *Close trade* opens the trade form on the exits (`?close=1`) with the other sections collapsed: Stopped out / Target hit buttons, a result screenshot, and the "After I exited, price..." field highlighted. In a forward test the exit time defaults to now.
- **Screenshots** are tagged Entry, Result or untagged (older ones are untagged). The trade page shows entry and result side by side when both exist, and the gallery card uses the result screenshot.
- **Discipline** (Analytics, and the session Trades tab; only when the filter has live-logged trades): live-logged share, logged on time (within 5 minutes of the entry), stop widened, stop tightened, size increased, early exits (closed with an explicit main reason *Manual*; a reason left *Not set* is never an early exit), early-exit R impact, kept the plan, R lost beyond plan and expectancy kept vs did not keep the plan. The early-exit impact compares actual R with what the plan would have given: target R when price then reached the target, -1R when it reached the stop; answers of neither, not checked or blank are excluded and counted. A Discipline breakdown dimension and an optional Discipline column in the trades table use one category per trade (not live-logged, stop widened, early exit, size increased, logged late, kept plan). *Kept the plan* is measured against the frozen plan; it is not the self-assessed review checkbox, now labelled *Followed my rules (self-assessed)* (analytics filter: *Rules (self-assessed): any / followed / broken*). On a trade with a plan the main exit reason starts as *Not set*, a leg priced exactly at the stop or target suggests that reason, and when every leg shares one reason it becomes the main reason on save. *R on planned risk* (net P&L over the planned entry-to-stop distance, plan size and the frozen point value) is shown on the trade's Plan card when it differs from R by 0.05 or more; *R lost beyond plan* sums the difference over stop-widened or size-increased trades.
- Backups carry plan, plan changes, `loggedLive`, the session default and screenshot stage. The trade CSV gets optional `loggedLive`, `plannedStop`, `plannedTarget`, `plannedContracts` and `loggedAt` columns only when some trade has a plan; older files import unchanged. The product contract is in [docs/SPEC-v4.md](docs/SPEC-v4.md). Error handling is specified in [docs/SPEC-v5.md](docs/SPEC-v5.md).

## Cross-trading

Analyze on one contract and execute on another, for example read the chart on GC and trade MGC. Enable it per session (Cross-trading section) and the trade form defaults to that pair; a trade can also switch it on by itself ("Analyzed on a different contract"). Instruments carry a family (ES/MES, NQ/MNQ, GC/MGC, HG/MHG, ...) so the picker only offers related contracts.

- A trade stores `chartSymbol` plus a frozen `chartInstrumentSnapshot` (tick size, tick value, commission). Prices are always the chart contract's prices.
- **P&L basis** (filter bar, `basis=analyzed` in the URL): *Executed* uses the executed contract's tick value; *Analyzed contract* re-prices every cross-traded trade with the chart contract's tick value, same quantity. A banner shows when it is active. The switch lives once in the analysis pipeline, so KPIs, breakdowns and charts all follow it.
- Filter "Analyzed on", breakdown dimensions `chartSymbol` and `crossPair`, a Contract column and a CSV `chartSymbol` column. Older backups and CSVs load unchanged.

## Error handling

Every failure is explained in a dialog instead of a console message or a blank screen. The contract is in [docs/SPEC-v5.md](docs/SPEC-v5.md).

- **Validation summary.** Saving an invalid form opens a dialog ("This trade can't be saved yet", "This trade can't be closed yet" in the close flow, "This session can't be saved yet") that lists each problem grouped by section, with the human field name ("Exit leg 1 · Time"), a plain-English message, a hint, and a **Fix** button that expands the section, scrolls to the field and focuses it. The footer "N fields need attention" reopens it; inline errors stay.
- **Failure dialog.** Any async action that fails shows a friendly title, one sentence, what to try next and a collapsible "Technical details" with **Copy details**. `classifyError` (in `src/shared/lib`) covers full storage, closed or blocked database, records that no longer exist, invalid backups, screenshots that are not images or exceed 15 MB, and a generic fallback. `src/app/error.tsx` and `global-error.tsx` catch render errors ("Try again", "Go to dashboard"); one `unhandledrejection` listener in the app shell reports anything left over.
- **Hints.** Time-zone mismatch (entry time later than the current New York time), exit contracts that do not match the entry, prices off the tick grid ("Use 4130.3 or 4130.4."), stop or target on the wrong side, MAE/MFE outside the trade range. They appear in the dialog and under the inline error.
- **Time-zone guard.** Every exchange-local time input shows "New York now: 17:30" (plus your own time when your zone differs), refreshed every minute. An entry more than 5 minutes ahead of New York time gets a non-blocking warning, and the Open trades panel marks it with an "Entry time is in the future" badge.
- **CSV import report.** After an import: "N rows imported, M rejected", up to 50 rejected rows with reasons ("and K more"), and **Download rejected rows** (the same CSV plus an `error` column).

Forms covered: new/edit/close trade, quick log, new/edit session, Settings instrument commissions, custom-instrument form, Settings defaults, CSV import, backup import, delete-everything confirmation.

Async actions covered: saving, closing, duplicating and deleting trades (single and bulk), adding, removing and staging screenshots, saving, duplicating, archiving, restoring and deleting sessions, editing instruments and settings, backup export and import (merge and replace), session file export and import, screenshot optimizing, CSV export, template download and import, demo data load and removal, and wiping all data. Confirmations use a styled dialog; the app never calls `window.alert`, `confirm` or `prompt`.

## Working on two computers

The journal has no server, so each computer keeps its own data. Move sessions between them with a file, then keep both in sync by repeating the same steps in either direction. The product contract is in [docs/SPEC-v6.md](docs/SPEC-v6.md).

1. **Export.** On the first computer open **Sessions > Sessions manager**, tick one or more sessions and press **Export selected**. You get one ZIP with the sessions, their trades, the custom instruments they use and every screenshot (a single row also has an **Export** button). App settings are not included; they belong to each computer.
2. **Copy** the ZIP to the other computer (USB drive, cloud folder, chat). A **RAR** made with WinRAR from the same files, or from the extracted folder, also works. The app reads RAR files but cannot create them.
3. **Import.** On the second computer open **Sessions manager** and drop the file on it (or press **Choose file**). The type is detected from the file itself, not its extension. A JSON backup also works.
4. **Review the preview.** For each session it shows whether it is new or already here and how many trades and screenshots would be added, updated, left alone because this computer has a newer copy, or are only on this computer. Nothing changes until you press **Import**, and the import is all-or-nothing.
5. **Pick how to import** each session that already exists:
   - **Merge** (default): the newest version of every record wins, record by record, by its last-changed time. A trade you closed on the other computer replaces the open copy here; a trade you edited here after the export is kept. Merge never deletes anything.
   - **Replace**: the session ends up exactly as in the file. Trades and screenshots that exist only on this computer are deleted, which is how a deletion made on the other computer reaches this one. The preview shows how many will go, and **Import** asks once more before it deletes.

Details worth knowing:

- Trade numbers are per session. A trade that exists on both computers takes the higher of its two numbers. If different trades end up with the same number, the one created first keeps it and the others move to the next free numbers after the highest one. Only the number changes (never the edit date), and after importing in both directions both computers have the same numbers. Replace takes the numbers from the file.
- Replace can delete trades and screenshots that are not in the file, and can overwrite versions that are newer on this computer. Both are shown in the preview and in a second confirmation.
- Records never move: a trade that already exists in another session, or a screenshot that already exists on another trade, is skipped with a warning. A screenshot whose data is damaged in the ZIP is skipped with a warning and your local copy is kept.
- Screenshots keep a last-changed time of their own (caption and entry/result tag), so an edited caption travels too.
- Custom instruments in the file are added when missing; the ones you already have are kept.
- A screenshot that is listed but missing from the archive, or is not an image, or is over 15 MB, is skipped with a warning and its trade is still imported.
- If the ZIP was extracted and compressed again with the files inside a folder, it still works. Password-protected archives, files from a newer version of the app and damaged files are explained in a dialog and nothing is imported.
- The RAR reader (node-unrar-js, MIT) is loaded only when a RAR is dropped. Its WebAssembly file is a same-origin copy in `public/vendor/unrar.wasm`, with its license beside it; copy it again from `node_modules/node-unrar-js/esm/js/unrar.wasm` when you upgrade the package (a test checks they match).

**Smaller screenshots.** Every screenshot is compressed when it is saved. GIF, SVG, animated PNG or WebP, and any WebP whose longest side is 2560 px or less are kept as they are (so nothing is re-encoded twice). Anything longer than 2560 px is scaled down. Everything else is encoded twice as WebP, lossless and quality 0.9 (for many charts the lossless one is bigger than the PNG); the lossless one is used when it is at most 25% larger than the quality 0.9 one, otherwise the quality 0.9 one. The original is kept unless the result is at least 10% smaller, and any failure also keeps the original, so saving never fails because of compression. **Settings > Data > Screenshots** applies the same rule to the screenshots you already have (after a confirmation, one image at a time). **Settings > Data > Browser storage** shows whether the browser protects your data from being deleted, the space used, and a **Protect storage** button when it does not.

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
docs/SPEC.md           the product contract (plus SPEC-v2.md to SPEC-v7.md deltas)
```

Domain code has no React, Dexie or `window` access and never calls `Date.now()`, which keeps calculations deterministic and unit-testable.

## Limitations

- Single device, single browser profile. Use session files or a JSON backup to move data, see *Working on two computers*. There is no automatic sync, and a deletion only travels with **Replace**.
- Screenshots are stored as blobs, so large galleries enlarge the backup file (the JSON backup stores them as base64; a session ZIP stores them as they are).
- The optimizer and efficiency metrics need MAE/MFE prices; trades without them are skipped for those views.
