# Spec v5: Error handling

This is a delta on top of `SPEC.md` through `SPEC-v4.md`. Anything not mentioned here stays as is.

## Goal

When a form cannot be saved, or an action fails, the app must say clearly **what is wrong, where, and how to fix it**. Today, validation errors show inline plus a small footer line ("2 fields need attention"). Errors inside collapsed sections, and errors that come from time zones, are easy to miss. A real case: a user could not close a forward-test trade because the entry time had been typed in local time, which is ahead of New York. The default exit time ("now" in New York) was therefore before the entry, and the save was blocked with no obvious explanation.

## Hard rules

- **Styled dialogs only.** Every dialog uses the existing `Dialog` component and design tokens, in light and dark mode. No `window.alert`, `window.confirm` or `window.prompt` may remain anywhere in `src/`. Replace any that exist with styled dialogs.
- **Accessibility.** Dialogs use `role="alertdialog"` for errors and confirmations. They trap focus, close on Esc, and return focus to the element that opened them.
- **Inline errors stay.** The dialog adds a summary on top of them; it does not replace them.
- **Language and tests.** UI copy and code are in English. Pure logic, such as message mapping and error classification, lives in domain or shared lib code with unit tests. No existing behavior or number changes, and all tests stay green.

## 1. Validation summary dialog (all forms)

When the user submits a form that has validation errors:

- **The dialog opens.** It is titled with the intent, for example:
  - "This trade can't be saved yet"
  - "This trade can't be closed yet" (close flow)
  - "This session can't be saved yet"
- **The error list.** One row per error, grouped by form section. Each row shows:
  - the section name, for example "3. Exits";
  - a human field label, for example "Exit leg 1 · Time" rather than `exits.0.time`;
  - the message;
  - a contextual **hint** when one exists (see §3).
- **The Fix button.** Each row has a **Fix** button that closes the dialog, expands the section and scrolls the field into view, then focuses it. The focus happens after the dialog has closed (two animation frames, not a fixed delay); a newer Fix, or leaving the page, cancels a pending one.
- **The time-zone banner.** When the time-zone hint applies (§3), the explanation is shown **once** in a banner at the top of the dialog, not repeated in every row. The rows keep their own Fix buttons.
- **The footer.** The footer status ("N fields need attention") becomes a button that reopens the dialog.
- **Close flow.** The close flow collapses sections (SPEC-v4), so the dialog is the main way to see errors in Basics, Entry & risk or Excursion.

This applies to these forms:

- the trade form: new, edit and close flow;
- quick log;
- the session form: new and edit;
- the Settings instrument commission edits and the Defaults tab;
- any other form found in `src/` (list them in the README).

**Message quality.** Map raw zod messages to plain English. For example, "Expected number, received nan" becomes "Enter a number", and invalid enum values become "Pick an option". Map every dotted path to a label, including exit legs and checklist items. Put the path-to-label map in one module and unit-test it.

## 2. Failure dialog (unexpected errors)

Every async user action is wrapped, and any failure opens an **error dialog** with:

- a friendly title and one sentence on what happened;
- what to try next;
- a collapsible "Technical details" section (error name and message) with a **Copy details** button.

The wrapped actions are:

- save, delete and duplicate for trades and sessions;
- add and remove screenshots;
- import and export of backups and CSV;
- loading and removing demo data;
- deleting all data;
- saving settings.

Errors are classified in a pure function (`classifyError`) with these known cases:

| Case | Message |
|---|---|
| `QuotaExceededError` | "Browser storage is full. Delete old screenshots or export a backup and remove old sessions." |
| Dexie / IndexedDB errors by name (`DatabaseClosedError`, `VersionError`, `VersionChangeError`, `OpenFailedError`, `UpgradeError`, `BlockedError`, `NoSuchDatabaseError`), or a message that mentions "blocked" next to a database word (database, transaction, version change). A bare "blocked", such as "pop-up blocked", is not a database error. | "The database is busy or open in another tab with a different version. Close other tabs of the app and reload." |
| The record no longer exists | "This trade (or session) no longer exists. It may have been deleted in another tab." |
| Invalid backup file (JSON parse or schema) | "This file is not a valid Trading Journal backup." Include the first schema problem in plain English. |
| Screenshot not an image, or larger than 15 MB | "Only images can be attached" / "This image is larger than 15 MB." |
| Anything else | "Something went wrong" plus the technical details. |

**Safety nets.**

- Add a route error boundary (`src/app/error.tsx`) and `global-error.tsx`, styled like the app, with "Try again" and "Go to dashboard".
- The app shell installs one `unhandledrejection` listener that shows the failure dialog for errors from the app's own code that escape. It ignores (pure predicate, `rejection-filter.ts`): reasons that are not `Error` objects (extensions reject with strings or foreign objects), errors whose stack does not contain the page origin or `/_next/`, `AbortError` (unless it wraps another error), and an identical error (same name and message) seen in the last 5 seconds.
- **Confirm dialogs while busy.** While a confirmed action runs, Cancel, the X button, Esc and a click on the backdrop do nothing, and the confirm button reads "Working...". If the action fails the dialog stays open, as before.
- **Saving a trade.** A save is guarded against a second submit (button, Ctrl+Enter, Ctrl+Shift+Enter) while one is in flight, in the trade form (full and quick log) and the session form. After the first successful `saveTrade`, the form treats the trade as existing: a retry after a failed screenshot updates it (same id and trade number, no gap) and each screenshot leaves the pending list as soon as it is stored, so none is attached twice.
- **Existence checks.** Dexie `update()` resolves 0 for a missing key and for an unchanged record, so "not found" is decided with an explicit `get()` (screenshot caption and stage, session status), never with the update count.

## 3. Contextual hints

Hints are pure functions with tests. They are shown in the validation dialog and also under the inline error when they apply.

- **Time zone.** Applies to "Exit time must not be before entry time" and "Leg time is before entry time".
  - When the entry time is **later than now in New York**, add: "The entry time (19:30) is later than the current New York time (17:30). Times in this app are New York (exchange) time."
  - If the browser's time zone differs from New York, add: "Your computer is in UTC−3, 2 h ahead of New York. You may have typed your local time."
  - Suggest the fix: correct the entry time in 1. Basics. (Under the inline error only. In the validation dialog this becomes the banner below.)
  - **Banner in the validation dialog.** Shown once above the rows, titled "Check the time zone", with the two sentences above and two buttons:
    - **Go to entry time**: closes the dialog, expands 1. Basics and focuses the entry time input (the quick log focuses its entry time field).
    - **Use HH:MM (New York)**, for example "Use 17:30 (New York)": sets the entry time to the typed time moved back by the browser-vs-New-York offset at the current instant (UTC−3 vs New York: 2 h in winter, 1 h in summer), then validates again; the dialog closes when nothing else is wrong. The date changes when the shift crosses midnight, and the label then includes it ("Use 2025-01-15 23:15 (New York)"). The button is offered only when the offset is non-zero and ahead of New York and the shifted time is not later than now in New York. The shift works on naive strings, never `new Date(naive)`.
- **Exit contracts mismatch.** Show the difference: "Exits add up to 3 of 5 contracts: add 2 more or mark the trade as Still open."
- **Tick size.** Show the nearest valid prices: "Use 4130.3 or 4130.4."
- **Stop or target on the wrong side.** State the direction and the entry: "For a long entered at 4140.0, the stop must be below 4140.0."
- **MAE / MFE inconsistent with exits.** Explain the rule with the actual numbers.

## 4. Time-zone guard where times are entered

- **Exchange time hint.** Next to every exchange-local time input (entry time, exit time, leg times), show a small helper: "New York now: 17:30". When the browser time zone differs, it also shows "(your time 19:30)". It updates every minute.
- **Future entry warning.** When the quick log or the full form has an entry time more than 5 minutes later than now in New York, show a non-blocking inline warning before saving: "This entry time is in the future in New York time. Did you type your local time?" Next to the warning, when the shifted time is valid (see §3), a **Use HH:MM (New York)** button sets the entry time. The quick log keeps this inline warning and has no banner.
- **Open trades panel.** When an open trade's entry time is in the future, the "Time open" cell shows a warning badge, "Entry time is in the future", instead of being blank.

## 5. Imports

- **CSV import report.** CSV import shows a styled report dialog: "N rows imported, M rejected". It lists each rejected row by its **line in the file** ("Line 4": the header is line 1, skipped blank lines and multi-line quoted cells are counted) with plain-English reasons (up to 50 rows, then "and K more"), and has a **Download rejected rows** button that exports those rows as CSV with added `row` (the file line) and `error` columns.
- **Backup import.** Backup import keeps its confirmation, now as a styled dialog, and uses the failure dialog for invalid files.

## Tests (minimum)

- Path-to-label mapping for every top-level trade and session field, exit legs and nested paths.
- The zod message humanizer.
- `classifyError` for each known case and the fallback.
- The time-zone hint:
  - entry in the future relative to now in New York;
  - the browser in UTC−3 versus New York in both winter and summer (offset 2 h and 1 h);
  - no hint when the entry is in the past.
- Exit-contracts, tick-size and stop/target hints.
- The CSV rejected-rows export, including the `row` column and file-line numbers (blank lines, CRLF, quoted multi-line cells, BOM, leading blank lines).
- `classifyError` does not treat "pop-up blocked" as a busy database.
- The unhandled-rejection predicate and its 5-second de-duplication.
- The latest-wins frame scheduler behind the Fix focus.
- `planTradeSave` (retry after a partial failure keeps the stored trade number).
- `suggestShiftedEntry`: winter (UTC−3 → −2 h), summer (−1 h), midnight rollover, still-in-the-future and no-offset cases; `buildTimeZoneBanner`.

## Acceptance

- `npm test`, `npm run lint`, `npx tsc --noEmit` and `npm run build` pass.
- `rg "window\.(alert|confirm|prompt)|\balert\(|\bconfirm\(" src` finds nothing.
- In the browser, closing an open trade whose entry time is 2 h ahead of New York opens the dialog. It lists the exit-time and leg-time errors under one time-zone banner ("Go to entry time" and "Use HH:MM (New York)"), and each row's Fix jumps to its field.
