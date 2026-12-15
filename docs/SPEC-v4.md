# Spec v4: Live logging, open trades and discipline

This is a delta on top of `SPEC.md`, `SPEC-v2.md` and `SPEC-v3.md`. Everything not mentioned here stays as it is.

## Goal

The user trades forward tests with a strict habit: **every click is logged in the app at the moment it happens**. This is meant to stop impulsive entries and early exits. Later the user returns to the same trade to close it, attach a screenshot of how it ended, and adjust fields, without recreating it.

Editing trades and saving them as "Still open" already exist. This spec adds four things:

- the workflow around them (quick log, open trades panel, close flow);
- screenshot stages;
- a frozen original plan with a change log;
- discipline metrics that measure whether the habit holds.

The workflow is the default in forward sessions and optional in backtest sessions, which is useful with market replay.

## Hard rules

- **Backward compatible.** All new fields are optional.
  - Legacy trades have no plan and are "not live-logged".
  - Old backups and CSV files must import, and no existing number may change.
  - No Dexie schema version bump is needed, because none of the new fields are indexed.
- **Plan scope.** The frozen plan is never rewritten after the grace window (below). Editing remains completely free: the app records what changed, but never blocks the user.
- **Conventions.** UI copy, code and docs are in English. Market times are naive exchange-local `YYYY-MM-DDTHH:mm` strings (America/New_York) and never pass through `new Date(naive)`. The dataviz rules from v1 apply.
- **Tests.** All existing tests stay green, and new domain logic gets unit tests.

## Data model

```ts
type AttachmentStage = "entry" | "result";

interface Attachment {
  // ...existing fields
  stage?: AttachmentStage; // absent = untagged (legacy)
}

type PlanField = "entryPrice" | "stopLoss" | "takeProfit" | "contracts";

interface TradePlan {
  entryPrice: number;
  stopLoss: number;
  takeProfit?: number;
  contracts: number;
  loggedAt: string;       // ISO UTC timestamp of the first save
  loggedAtMarket: string; // the same instant as naive exchange-local time
}

interface PlanChange {
  field: PlanField;
  from?: number;
  to?: number;
  at: string;       // ISO UTC
  atMarket: string; // naive exchange-local
}

interface Trade {
  // ...existing fields
  plan?: TradePlan;
  planChanges?: PlanChange[]; // append-only
  loggedLive?: boolean;       // true when the trade was first saved as open
}

interface BacktestSession {
  // ...existing fields
  defaultLogMode?: "quick" | "full"; // absent: forward → "quick", backtest → "full"
}
```

## Plan rules (pure domain, e.g. `src/modules/trades/domain/plan.ts`)

1. **Freezing.** A trade gets `plan` and `loggedLive: true` the first time it is saved **as open**, whether from quick log or from the full form with "Still open", in any session type. A trade created already closed gets no plan, because it was logged after the fact.
2. **Grace window.** For 2 minutes after `plan.loggedAt`, edits to plan fields update `plan` itself instead of being recorded as changes, so typos can be fixed. The constant is `PLAN_GRACE_MINUTES = 2`.
3. **Change log.** After the grace window, every save of a trade that has a `plan` compares the four plan fields with the **previously stored** values. It appends one `PlanChange` per field that differs. `plan` itself is never modified again.
4. **Legacy trades.** Editing a trade that has no plan never creates one.

Derived flags compare the **final** values with `plan`. Here `dir` is +1 for long and −1 for short.

| Flag | Condition | Meaning |
|---|---|---|
| `stopWidened` | `(plan.stopLoss − stopLoss) × dir > 0` | the stop moved away from the entry, adding risk |
| `stopTightened` | `(stopLoss − plan.stopLoss) × dir > 0` | the stop was trailed or moved to breakeven |
| `targetMoved` | `takeProfit !== plan.takeProfit` | the target changed |
| `sizeIncreased` | `contracts > plan.contracts` | the position grew |
| `earlyExit` | the trade is closed, has a plan, and its main `exitReason` is **explicitly** `"manual"` | a discretionary close before the stop or target. Rule-based reasons (target, stop, breakeven-stop, trailing-stop, partial-target, time-exit, end-of-session, invalidation) and an unset reason (`"unset"`, "Not set") are not early exits. |
| `loggedOnTime` | `|minutes(plan.loggedAtMarket) − minutes(entryTime)| ≤ 5` | logged at the click; works across midnight. The constant is `LOG_ON_TIME_MINUTES = 5`. |
| `followedPlan` (UI: "Kept the plan") | live-logged, not `stopWidened`, not `sizeIncreased`, not `earlyExit`, and `loggedOnTime` | the trade stayed within the frozen plan. Not the self-assessed review field (see "Naming" below). |

**Early-exit R impact**, for each early exit with a known `postExit`:

- **`reached-target`:** the hypothetical result is the plan's gross R, `(plan.takeProfit − plan.entryPrice) × dir / ((plan.entryPrice − plan.stopLoss) × dir)`. The trade contributes `actualR − hypotheticalR`.
- **`reached-stop`:** the hypothetical result is −1R, and the trade contributes `actualR − (−1)`.
- **`neither` or `not-checked`:** the outcome is unknown and the trade is excluded. Show how many were excluded.

The aggregate is the sum of the contributions. A negative value means "closing early cost you R".

### Main exit reason of planned trades

`ExitReason` gains the value `"unset"` (label "Not set"), used only by trades that have a plan; trades without a plan keep today's behavior (the main reason defaults to "Manual" and "Not set" is not offered).

- A trade first saved as open stores `exitReason: "unset"` (it has no exit yet), and an open planned trade loaded into the form shows "Not set" even if an older value was stored. A forgotten reason therefore never turns into a false early exit.
- Exit legs already default to "Not set" (no reason). On a planned trade, typing a leg price equal to the current stop or target fills that leg's reason with "Stop" or "Target" when it has none.
- On save, a planned trade whose main reason is still "unset" takes the reason that **every** leg shares (all legs "Target" → "Target"). An explicit main reason is never replaced; mixed or missing leg reasons leave it "unset".
- Close-flow nudge, while the (derived) main reason is still unset on a closed draft: "Set the main exit reason so the discipline stats stay accurate." It never blocks saving.
- Pure helpers (`suggestLegReason`, `deriveMainExitReason`) live in `plan.ts` and are unit-tested.

### R on planned risk

R is measured on the final stop and size, so a widened stop or a bigger position can make a larger loss still read as about -1R. The derived `planR` is:

```
planR = netPnl / (|plan.entryPrice − plan.stopLoss| × plan.contracts × tickValue / tickSize)
```

using the trade's frozen instrument snapshot for the point value (`tickValue / tickSize`; on the analyzed basis, the same point value the analytics rows use). The cost basis matches the app's own risk (`riskDollars`): price distance only, **no commission or slippage** in the denominator, which is already in the net P&L numerator. It is null without a plan or when the planned distance is zero.

- **Trade detail, Plan card.** "R on planned risk" is shown when the trade is closed and `|planR − R| ≥ 0.05` (`PLAN_R_MIN_DIFFERENCE`).
- **Discipline KPI "R lost beyond plan".** Σ (`planR − R`) over closed live-logged trades that are stop-widened or size-increased, with the n of trades counted. Negative means the departure from the plan cost R that R itself does not show; a winner with a widened stop adds a positive amount.

## Aggregates (pure domain, e.g. `src/modules/analytics/domain/discipline.ts`)

These are computed over the closed trades in the current filter that are live-logged.

| Metric | Definition |
|---|---|
| Live-logged trades | count, and % of all closed trades in the filter |
| Logged on time | % of live-logged trades with `loggedOnTime` |
| Stop widened | % of live-logged trades |
| Stop tightened / trailed | % of live-logged trades |
| Size increased | % of live-logged trades |
| Early exits | % of live-logged trades |
| Early-exit R impact | net R, the number of trades with a known outcome, and the number excluded |
| Kept the plan | % of live-logged trades |
| R lost beyond plan | Σ (`planR − R`) over live-logged stop-widened or size-increased trades, with its n |
| Expectancy: kept vs did not keep the plan | expectancy in R of each group, with its n |

A new breakdown dimension, **"Discipline"**, assigns each closed trade exactly one category, checked in this order: Not live-logged, Stop widened, Early exit, Size increased, Logged late, Kept plan.

## Naming: two different "followed the plan" notions

- **Kept the plan** (derived): measured against the frozen plan (the metric above). It is called "Kept the plan" / "Kept plan" / "Did not keep the plan" everywhere in the UI (Discipline KPIs, trade-detail badges, the Discipline breakdown category, the expectancy KPI, README).
- **Followed my rules (self-assessed)** (manual): the pre-existing review checkbox `followedPlan`. Its label is "Followed my rules (self-assessed)", the analytics filter reads "Rules (self-assessed): any / followed / broken", and the breakdown, KPI and table copy use the same wording.
- UI copy only: stored field names (`followedPlan`), CSV columns and URL params (`plan=yes|no`) are unchanged.

## Quick log

- **Route.** `/sessions/[id]/trades/new?mode=quick`. The header "Log trade" button and session "Log trade" buttons open quick mode when the session's effective `defaultLogMode` is "quick". A "Full form" / "Quick log" switch moves between the modes and keeps every typed value.
- **Fields.** Only these, in one compact card:
  - symbol, with "Analyzed on" when cross-trading
  - direction
  - entry time, defaulting to now in exchange-local time
  - entry price
  - planned entry (forward sessions only)
  - stop loss
  - take profit
  - contracts, with the suggested size and its "Use" button
  - setup
  - the session checklist ticks
  - an **Entry screenshot** paste/drop zone
  - a short note
- **Preview.** A small live preview shows risk in $, R:R and the price ladder.
- **Saving.** Quick log always saves the trade as open, which freezes the plan. Ctrl+Enter saves. After saving, it goes to the session page with the new open trade visible in the Open trades panel.
- **Session form.** A new "Default trade logging" field offers Quick log or Full form. It defaults by session type and is editable.

## Open trades panel

- **Placement.**
  - On the **Dashboard**, the panel shows the open trades of all sessions and respects `?type=`.
  - On **session detail**, it shows only that session's open trades.
  - The panel is hidden when there are none.
- **Rows.** Each row shows the session (Dashboard only), symbol with the cross pair, direction, entry time, entry, stop, target and contracts. It also shows the **time open**, computed from the naive entry time against now in exchange-local time, for example "2h 14m" or "3d 4h". Each row has a **Close trade** button and opens the trade detail on click.
- **Trades table.** Open trades show an "Open" badge.

## Close flow

The **Close trade** button opens `/trades/[id]/edit?close=1`, the existing edit form in a focused state:

- The outcome mode is "Closed". The Exits section is expanded and scrolled into view, and every other section is collapsed.
- The quick exit buttons (Stopped out / Target hit) stay available.
- In forward sessions, the exit time defaults to now in exchange-local time.
- A **Result screenshot** paste/drop zone sits right in the Exits section.
- The "After I exited, price…" select is highlighted.

Non-blocking nudges appear while editing any trade with a plan:

- If the stop is set wider than the plan: "This widens your stop from the plan (4095.0 → 4092.0). It will be recorded."
- If the main exit reason is "manual": "Closing before your stop or target. It will be recorded as an early exit. Come back later and set what price did after you exited."
- If the main exit reason is still "Not set" once the legs are in: "Set the main exit reason so the discipline stats stay accurate."

## Screenshot stages

- **Tagging.** Screenshots added in quick log or the entry zone are tagged `entry`, and those added in the close-flow result zone are tagged `result`. In the full form, each thumbnail gets a small stage selector: Entry, Result or Untagged.
- **Trade detail.** When both stages exist, the detail page shows **Entry** and **Result** side by side as before/after, with the other screenshots below.
- **Gallery.** The gallery uses the result screenshot as the card image when one exists.

## Plan card on trade detail

For trades with a plan, a "Plan" card shows:

- The original plan next to the final values: entry, stop, target and contracts.
- The logged-at time, with a badge: "Logged at entry", or "Logged N min after entry" / "before entry".
- The change log, with the time in exchange-local and a label for each change, for example "Stop widened 4095.0 → 4092.0 · 10:42".
- The discipline flags as badges.

## Discipline in the UI

- **Analytics.** A "Discipline" section with the KPIs above, shown only when the filter contains live-logged trades. Each KPI has a hint explaining it. It respects every filter, including `?type=`.
- **Session detail.** The same section, scoped to the session.
- **Breakdowns.** The "Discipline" dimension is available in the breakdown explorer.

## Data transfer

- **Backup JSON** carries `plan`, `planChanges`, `loggedLive`, `defaultLogMode` and the attachment `stage`.
- **Trade CSV** gets optional columns `loggedLive`, `plannedStop`, `plannedTarget`, `plannedContracts` and `loggedAt`, where `loggedAt` is naive exchange-local time.
  - On import, a plan is built when `loggedLive` is true and the planned columns are present. The planned entry uses `entryPrice`.
  - Plan changes are only exported in the backup, not in the CSV.
  - Old CSV files still import.

## Demo data

The forward demo session gets realistic discipline data **without changing any closed trade's P&L or R**, so the Compare verdict stays "Degraded" (the existing 90-date test must still pass):

- **Plans.** Every forward demo trade gets a plan and `loggedLive: true`.
  - About 85% are logged 0–3 minutes after entry; the rest 10–40 minutes late.
  - About 15% have the stop widened by 1–3 ticks, with a matching `PlanChange`. The final stop is the stored stop, and the plan holds the original one. These tags go to **losing** trades (R ≤ −0.5).
  - About 15% are logged late; about 80% of those are losing trades.
  - About 20% are early exits: the trades already closed by hand plus re-tagged trades whose exit lies between the stop and the target with a small R (|R| ≤ 1). Their main `exitReason` is "manual", and the post-exit answer is mostly `reached-target` with a few `reached-stop`, `neither` and `not-checked`.
  - A few trailing-stop / breakeven-stop exits get a plan whose original stop is wider, so "Stop tightened / trailed" is non-zero.
  - Only the tags change, never a trade's price, size, exit, P&L or R. The lesson: the trades that kept the plan clearly out-earn the ones that did not, and early exits cost R.
- **Open trades.** Add 2 open trades dated on the demo end date, so the Open trades panel has content. Open trades are excluded from all statistics.
- **Determinism.** Generation stays deterministic and seeded.

## Tests (minimum)

- **Plan freezing:** a trade first saved as open gets a plan; a trade first saved as closed gets none; editing a legacy trade never adds one.
- **Grace window:** an edit at 1m59s updates the plan; an edit at 2m01s appends a change.
- **Change log:** one entry per changed field, compared with the previously stored values.
- **Flags:** stop widened and tightened for long and short, target moved, size increased, and early exit for every exit reason.
- **Logged on time:** the 5-minute boundary, late and early logging, and across midnight.
- **Early-exit R impact:** all post-exit branches, and the excluded count.
- **Aggregates:** the discipline aggregates and the breakdown category priority.
- **Attachments:** a missing stage behaves as untagged.
- **CSV:** a round trip with and without the plan columns.
- **Demo:** the forward demo has plans and 2 open trades, its closed-trade R values are unchanged from before this spec, and Compare is still "Degraded" for 90 consecutive end dates. Kept-plan expectancy is above not-kept, the early-exit R impact is negative and stop tightened is non-zero for 90 consecutive end dates.
- **Exit reasons:** a new open trade is stored with an unset main reason (never an early exit); a leg at the stop / target suggests Stop / Target; the main reason is derived from legs that share one reason and otherwise left alone.
- **planR:** long, short, widened stop, increased size, and no plan (null). The discipline aggregate "R lost beyond plan" and its n.

## Acceptance

- `npm test`, `npm run lint`, `npx tsc --noEmit` and `npm run build` pass.
- Existing data loads unchanged, with legacy trades shown as "Not live-logged".
- With demo data:
  - The Dashboard shows the Open trades panel with 2 trades.
  - Close trade → Target hit → save closes the trade.
  - The Discipline section shows non-zero stop-widened, stop-tightened, early-exit and logged-late values, kept-plan expectancy above not-kept, a negative early-exit R impact and a negative "R lost beyond plan".
