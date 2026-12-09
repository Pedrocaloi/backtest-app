# Backtest Journal — Iteration 2 (delta over SPEC.md)

Everything in `SPEC.md` still holds. This document adds: **cross-trading** (analyze one contract, execute another — e.g. analyze GC, execute MGC), the fields the user's existing Notion journal tracks that the app was missing, an **MGC demo dataset**, and a **Gallery** page. UI copy stays in English.

Hard rule: **backward compatibility**. Trades, sessions and backups created before this iteration have none of the new fields. Every new field is optional in storage and in zod schemas; every reader treats `undefined` gracefully (breakdowns bucket it as `(none)`, metrics skip it). No Dexie index changes are needed (new fields are not indexed) → no schema version bump unless you add an index.

---

## 1. Cross-trading (analyzed contract ≠ executed contract)

The user analyzes the **GC** chart but executes **MGC**. Prices logged are the prices read on the analyzed chart (GC and MGC quote the same price). Long term the user is validating an edge on GC, so the analyzed contract must be visible everywhere and the stats must be viewable in GC terms.

### 1.1 Instrument families
- Add `family?: string` to `InstrumentSpec`. Preset families: `sp500` ES/MES · `nasdaq100` NQ/MNQ · `dow` YM/MYM · `russell2000` RTY/M2K · `crude` CL/MCL · `gold` GC/MGC · `silver` SI/SIL · `copper` HG/MHG · `euro` 6E/M6E · `bitcoin` BTC/MBT. Add preset **MHG** (Micro Copper, tick 0.0005, tick value 1.25, micro).
- Custom instruments get an optional Family field in Settings.
- Helper `relatedContracts(symbol, specs)` → other symbols in the same family.

### 1.2 Data model
- `Trade.chartSymbol?: string` — the analyzed contract. `undefined` (or equal to `symbol`) = not cross-traded.
- `Trade.chartInstrumentSnapshot?: { tickSize: number; tickValue: number; commissionRT: number }` — frozen at save, like `instrumentSnapshot`.
- `BacktestSession.crossTrading?: { enabled: boolean; chartSymbol: string; executionSymbol: string }` — default applied to new trades in that session.

### 1.3 Session form
"Cross-trading" section with a switch: **"I analyze one contract and execute another"**. When on: Analyzed contract select and Executed contract select (executed limited to the analyzed contract's family). Short helper text: "Prices are logged as read on the analyzed chart. P&L uses the executed contract. Analytics can switch to the analyzed contract."

### 1.4 Trade form
- Switch **"Analyzed on a different contract"**, prefilled from the session default. When on: "Analyzed on" select (same family as the executed symbol; soft warning if tick sizes differ). Execution symbol stays the existing symbol select.
- Live preview, when cross-traded, shows both: `Executed · 3 MGC · +$452.00 · +1.85R` and `On GC (same qty) · +$4,520.00`. R is shown once (it is basis-independent except for costs).
- Position-size suggestion keeps using the **executed** contract.

### 1.5 P&L basis switch (analytics, charts, session tabs)
- FilterBar gains a segmented control **"P&L basis: Executed | Analyzed contract"**, synced to the URL (`basis=analyzed`). Default `executed`.
- `analyzed` basis: for cross-traded trades, recompute every trade metric with `chartInstrumentSnapshot` — tick value of the analyzed contract, commission = `commissionRT × contracts`, slippage = same tick count × analyzed tick value, same quantity. Non-cross-traded trades are unchanged. Implement it once in the analysis pipeline (the function that builds analyzed rows) so every KPI, breakdown, chart, Monte Carlo and prop simulation follows the switch automatically.
- When the basis is `analyzed`, show a small banner: "Showing P&L as if every cross-traded trade had been executed on its analyzed contract (same quantity). R multiples barely change; dollar values scale with the contract."

### 1.6 Making the analyzed contract visible
- Trades table: column **"Contract"** showing `GC → MGC` for cross-trades, `MGC` otherwise.
- Trade detail header: "Analyzed on GC · Executed on MGC".
- Filters: "Analyzed on" multi-select. Breakdown dimensions: `chartSymbol` (label "Analyzed on" — falls back to `symbol` when not cross-traded) and `crossPair` (label "Contract pair", e.g. `GC → MGC`).
- Dashboard and sessions list: show the session's pair when cross-trading is enabled.

### 1.7 CSV / backup
- CSV gains optional `chartSymbol` (snapshot filled from presets on import).
- Backup import accepts old backups (no new fields) and new ones.

## 2. Fields from the user's Notion journal that were missing

| Notion field | Add to the app |
|---|---|
| "Noticias" (FOMC, CPI, PPI, PMI, Unemployment Claims, NFP, Consumer Sentiment, Fed Chair, JOLTS, PCE) | `Trade.newsType?: string` single select: `fomc, cpi, ppi, pmi, ism, jobless-claims, nfp, consumer-sentiment, fed-chair, jolts, pce, gdp, retail-sales, eia-crude, other`. Shown next to the existing news timing field. Breakdown dimension "News type". |
| "Cómo estaba psicológicamente" (Confiado, Normal, Ansioso, Calmado, Enojado, Triste) | `Trade.emotionalState?: 'confident' \| 'calm' \| 'neutral' \| 'anxious' \| 'fearful' \| 'angry' \| 'sad' \| 'euphoric' \| 'tired'`. Breakdown dimension "Emotional state". Keep the existing confidence 1–5. |
| "Riesgo en %", "Profit en %" | Derived, not typed: `riskPct = riskDollars / equityBefore`, `profitPct = netPnl / equityBefore`, where `equityBefore` = that trade's session `startingBalance` + net P&L of the session's earlier closed trades (in trade order). Computed in the analysis pipeline (basis-aware). Show in the trades table, trade detail and live preview (preview uses current session equity). KPIs (Risk group): avg risk %, max risk %, avg P&L % per trade. |
| "Errores" list | Add mistake presets: `went-in-favor-then-stopped` ("Went my way, then hit stop"), `stopped-then-target` ("Stopped out, then target hit"), `outside-session` ("Traded outside my session"), `not-focused` ("Not in my zone"), `target-too-close` ("Target too close"), `stop-too-tight` ("Stop too tight"), `early-breakeven` ("Moved to breakeven too early"), `bias-fixation` ("Fixated on a bias"), `rushed-entry` ("Rushed entry"). Relabel `oversized` to "Oversized / increased risk". **Custom mistakes**: the mistakes chip input accepts new values; previously used custom values are offered as chips next time (distinct values across all trades). |
| Strategy table "RR Max / RR Min" | Breakdown rows gain `maxR` and `minR` columns (best and worst trade R). |
| "Cuentas" (capital inicial, profit %) | Sessions list gains a **Return %** column (`netPnl / startingBalance`). |
| "Gallery" view, "Only Winners / Only Losers" | New **Gallery** page (§4). |
| Sessions "New York Futures" | Relabel `ny-premarket` to "NY futures open (08:30–09:29)". |

### 2.1 Post-exit behavior (feeds two Notion mistakes with data)
- `Trade.postExit?: 'reached-target' | 'reached-stop' | 'neither' | 'not-checked'` — "After I exited, price…" reached my original target / reached my original stop / neither.
- KPIs (Execution group):
  - **Stopped, then target hit** = losses with `postExit = reached-target` / losses with `postExit` recorded (not `not-checked`).
  - **Early exits that would have hit target** = wins that exited below their target (`targetReached === false` at exit, i.e. avg exit short of TP) with `postExit = reached-target` / those with `postExit` recorded.
  - **Losers that were +1R first** (from MAE/MFE, no input needed) = losses with `mfeR ≥ 1` / losses with MFE.
- Breakdown dimension "After exit".

## 3. MGC demo dataset

Add a third demo session (flagged `isDemo`, created first so it is the most prominent):
- **"Gold London/NY — GC analysis, MGC execution"**: `crossTrading { enabled: true, chartSymbol: 'GC', executionSymbol: 'MGC' }`, starting balance 50,000, fixed-dollar risk 300, commission RT 1.30, slippage 1 tick/side, prop rules on (generic 50K template), checklist of 4 items, timeframes `5m`, `1m`.
- ~180 trades over ~4 months ending at the current date. `symbol: 'MGC'`, `chartSymbol: 'GC'`, both snapshots frozen. Prices around 4,000–4,400 on 0.10 ticks. Stops 3–9 points, 2–6 contracts (sized from the risk), targets 1.5–4R. Mostly London (03:00–08:29 ET) and NY AM; a few NY futures open around 08:30 news.
- Setups: "London OB", "Sup OB", "H1 Fibo", "NY open sweep". Different edge per setup (one clearly negative) so the breakdowns tell a story.
- Fill every new field realistically: emotional state (worse expectancy when anxious/angry), news type on ~20% of trades (CPI, NFP, FOMC, PPI, jobless claims), post-exit on most trades (~30% of stop-outs later reached target), mistakes from the new presets on non-followed trades, some partial exits.
- Also cross-trade part of the existing demo: in the ES session, MES trades get `chartSymbol: 'ES'`; in the NQ session, MNQ trades get `chartSymbol: 'NQ'`. Fill the new fields in those sessions too.
- "Load demo data" is idempotent: it removes existing demo sessions (and their trades/attachments) before inserting.

## 4. Gallery page (`/gallery`)

- Sidebar item "Gallery" between Charts and Settings.
- Uses the FilterBar (so P&L basis and all filters apply) plus quick tabs **All · Winners · Losers**.
- Responsive card grid: first screenshot as thumbnail (object URL from the attachment Blob, revoked on unmount; load attachments lazily per visible card) or, when the trade has no screenshot, a compact TradeLadder. Card text: trade #, contract (`GC → MGC`), trading date + time, setup, direction, outcome badge, R, net $.
- Click → trade detail. Paginate or virtualize past ~60 cards.

## 5. Tests to add (Vitest)

Families and `relatedContracts`; MHG preset values; trade math with the analyzed snapshot; analysis pipeline in both bases (cross-traded trade changes, non-cross-traded does not); `equityBefore` / `riskPct` / `profitPct` across a sequence; breakdown `maxR`/`minR` and the new dimensions (`chartSymbol` fallback, `crossPair`, `emotionalState`, `newsType`, `postExit`); post-exit KPIs; CSV `chartSymbol`; backup import of an old-format backup; MGC demo invariants (prices on 0.10 ticks, `chartSymbol === 'GC'`, stop on the correct side, MAE/MFE physically consistent, idempotent load at the domain level).

## 6. Docs

Update `README.md` (cross-trading section, new KPIs in the glossary, Gallery) and fold this delta into `SPEC.md` where it changes existing sections (or link to this file from `SPEC.md`).
