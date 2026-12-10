# Spec v3: Forward testing

Delta on top of `SPEC.md` (v1) and `SPEC-v2.md`. Everything not mentioned here stays as is.

## Goal

A session is either a **backtest** (historical replay) or a **forward test** (the strategy traded in real time on a sim, evaluation, funded or live account). The user picks the type when creating the session. Both types use the same trade form, analytics and charts. A new **Compare** page shows, per strategy, whether the forward results match the backtested edge.

## Hard rules

- **Backward compatible.** Every new field is optional. A session without `kind` is a backtest. Existing IndexedDB data, backups and CSV files must keep loading with no destructive migration. Prefer a read-time default through a helper (`sessionKind(s)`) over rewriting stored rows.
- UI copy, code and docs in English.
- Chart rules from v1 still apply: one y-axis, legend for two or more series, table view, tooltips, validated palette.
- All existing tests stay green. Every new piece of domain logic gets unit tests.

## Data model

```ts
export type SessionKind = "backtest" | "forward";
export type ForwardAccountType = "sim" | "evaluation" | "funded" | "live";

interface ForwardInfo {
  accountType: ForwardAccountType;
  broker?: string;        // free text, e.g. "ATAS + Rithmic"
  accountLabel?: string;  // a nickname only, never an account number
  startedOn?: string;     // YYYY-MM-DD trading date
  endedOn?: string;       // YYYY-MM-DD trading date
}

interface BacktestSession {
  // ...existing fields
  kind?: SessionKind;     // absent means "backtest"
  forward?: ForwardInfo;  // only meaningful when kind === "forward"
}

interface Trade {
  // ...existing fields
  plannedEntryPrice?: number; // price the plan called for; measures real entry slippage
}
```

Labels:

| Field | Value | Label |
|---|---|---|
| `kind` | `backtest` | Backtest |
| `kind` | `forward` | Forward test |
| `accountType` | `sim` | Sim / paper |
| `accountType` | `evaluation` | Evaluation (prop) |
| `accountType` | `funded` | Funded (prop) |
| `accountType` | `live` | Live (own capital) |

The `BacktestSession` type name stays, to avoid churn. Only the UI changes.

## Measured slippage (forward tests)

In a forward test the fills are real, so slippage is measured rather than assumed. All values are in ticks; positive means adverse.

- **Entry:** `(fill − plannedEntryPrice) × dir / tickSize`, only when `plannedEntryPrice` is set.
- **Stop exits:** for each exit leg with reason `stop`, `(stopLoss − legPrice) × dir / tickSize`. Combine the legs as a quantity-weighted average.
- **Per-trade value:** `measuredSlippageTicks` is the mean of the sides that are available, giving ticks per side. It is `null` when neither side can be measured.

Here `dir` is +1 for long and −1 for short, and `tickSize` is the executed contract's tick size.

Example: a long whose stop is at 4095.0 fills at 4094.8 with a tick size of 0.1. The stop-exit slippage is +2 ticks.

In a forward session the default session slippage (`slippageTicksPerSide`) is **0**, because the fills already include it. The session form hint says so.

## Session form

- **Type control.** The first control is a segmented "Session type" with Backtest and Forward test. It is editable after creation, but it only changes labels and filters, never stored trades.
- **Backtest sessions** show the existing data range fields (`dataFrom` / `dataTo`) and platform.
- **Forward sessions** hide the data range and show account type, broker / platform, account label (hint: "A nickname. Never enter account numbers."), and started on / ended on.
- **Strategy name suggestions.** The strategy name input suggests names already used by other sessions (a `datalist` is fine). Hint: "Use the same strategy name as its backtest to compare them."
- **Default slippage.** When the type switches to Forward test on a new session, the slippage default becomes 0.

## Trade form

- **Entry time.** In forward sessions, a new trade's entry time defaults to now in exchange-local time, using America/New_York and naive `YYYY-MM-DDTHH:mm` like every other market time. Backtest sessions keep their current default.
- **Planned entry.** Forward sessions get an optional "Planned entry" field in the Entry & risk section. The live preview shows "Entry slippage: N ticks" when it is set. The field also stays visible on any trade that already has a value.

## Lists, filters and dashboard

- **Sessions list.**
  - A "Type" column with a Backtest or Forward test badge; forward badges also show the account type.
  - Filter tabs: All, Backtest, Forward.
  - The session detail header shows the same badge plus the forward account info.
- **Global "Session type" filter.**
  - Options: All, Backtest, Forward.
  - Lives in the analytics filter bar and is kept in the URL as `?type=backtest|forward`.
  - Applies to Analytics, Charts, Gallery and Dashboard.
- **Dashboard.** Gets the same toggle, with All as the default. When All is selected and both types exist, show a one-line note: "Mixing backtest and forward results. Filter by type to separate them."
- **Breakdowns.** New dimension: "Session type". The existing strategy breakdown stays.

## Compare page (`/compare`, nav item "Compare")

**Strategy matching.** Strategies match by normalized `strategyName` (trimmed, lowercase, collapsed spaces). The selector lists only strategies with at least one closed trade in a backtest session and at least one in a forward session. If none exist, show an empty state that explains how to pair them (same strategy name).

**R basis.** All numbers are in R, so they are independent of position size and of the P&L basis.

### Side-by-side table

Columns: Metric, Backtest, Forward, Δ.

| Metric | Notes |
|---|---|
| Closed trades | |
| Win rate | |
| Avg win (R) | |
| Avg loss (R) | |
| Expectancy (R) | |
| Profit factor | |
| SQN | |
| Max drawdown (R) | |
| Trades per trading day | |
| Share of trades with mistakes | |
| Avg slippage (ticks/side) | Backtest shows the assumed session value. Forward shows the measured average, or the assumed value when nothing was measured, marked as assumed. |

### Verdict

**Sample size check.** If the forward side has fewer than 30 closed trades, the verdict is "Too few forward trades to judge (n < 30)". The numbers are still shown.

**Ratio rule.** Otherwise, compare forward expectancy with backtest expectancy (ratio = forward / backtest, when the backtest expectancy is > 0):

| Condition | Verdict |
|---|---|
| ratio ≥ 0.8 | In line with the backtest |
| 0.5 ≤ ratio < 0.8 | Degraded |
| ratio < 0.5, or forward expectancy ≤ 0 | Diverging |
| backtest expectancy ≤ 0 | No backtested edge to compare against |

**Confidence interval.** Also show a 95% confidence interval for the forward mean R (mean ± t·sd/√n, where t is the two-sided 97.5% Student's t critical value with n−1 degrees of freedom), and say whether the backtest expectancy falls inside it.

### Charts

Both charts follow the dataviz rules.

- **Cumulative R by trade number.** Two lines, Backtest and Forward, on one R axis.
- **R-multiple distribution.** Grouped bars with the same buckets as the existing R histogram, each series normalized to % of its own trades so they are comparable.

### Per-setup table

Columns: setup, backtest trades, backtest expectancy, forward trades, forward expectancy, Δ. Only setups present on both sides; sort by |Δ| descending. This shows which setup is losing its edge.

## Data transfer

- **Trade CSV.** Add an optional `plannedEntryPrice` column on export and import. Old CSV files without it still import.
- **Backup JSON.** Carries `kind` and `forward` on sessions automatically. Old backups import as backtests.

## Demo data

Add a forward session, keeping demo loading idempotent:

- Name "Gold London/NY — forward test (sim)".
- `kind: "forward"`, `accountType: "sim"`.
- The same `strategyName` as the existing MGC demo backtest, with cross-trading GC → MGC.
- About 45 trades over about 8 weeks dated after the backtest's data range. Use deterministic seeded generation like the other demos.
- Results somewhat worse than the backtest, with forward expectancy around 70% of backtest, so the Compare page shows "Degraded".
- About half the trades have `plannedEntryPrice`, with realistic adverse entry slippage of 0–3 ticks. Stop exits slip 0–2 ticks.

## App name

The display name changes from "Backtest Journal" to **"Trading Journal"**: sidebar, document title and README heading. The package and repo names stay.

## Tests (minimum)

- `sessionKind` defaults to backtest.
- Measured slippage: long and short, entry only, stop legs only, both, neither, and a quantity-weighted multi-leg case.
- Comparison metrics on known fixtures, all verdict branches, and the CI inclusion check.
- Session type filter: All, Backtest and Forward, including legacy sessions without `kind`.
- CSV round-trip with and without `plannedEntryPrice`.
- Demo loader: the forward session exists, loading is idempotent, and the strategy pairs with the MGC backtest.

## Acceptance

- `npm test`, `npm run lint`, `npx tsc --noEmit` and `npm run build` pass.
- Existing data shows up as Backtest with no change in any number.
- With demo data, `/compare` lists the gold strategy and shows the "Degraded" verdict.
