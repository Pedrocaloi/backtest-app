# Spec v7: Choose which sessions feed the panels

Delta over SPEC.md and SPEC-v2 to v6. Everything not mentioned here stays as it is.

## Goal

1. On every panel, the user picks which sessions are shown, in any combination, not only "Backtest" or "Forward".
2. Mock sessions (demo data) are hidden by default, with a "Show mock sessions" checkbox, so the panels show real results.
3. The choice is made once and kept when moving between pages and after a reload.

## 1. One shared scope

A single "data scope" replaces the two session filters that exist today (the Session type toggle and the Sessions list of the filter bar).

```ts
interface DataScope {
  type: "all" | "backtest" | "forward";
  sessionIds: string[]; // empty = all sessions
  showMock: boolean;    // default false
}
```

- Stored in `localStorage`, so each computer keeps its own. It is not part of the settings, the JSON backup or the session files.
- Read it with `useSyncExternalStore`. Changes reach every mounted component and other open tabs. A missing, blocked or invalid value falls back to the default without an error.
- `?type=` and `?sessions=` are no longer read or written. The other filters stay in the URL. Remove `sessionType` and `sessionIds` from `AnalyticsFilters`.

**Resolving the scope** (pure function, tested):

1. Start with all sessions. Drop the mock ones unless `showMock` is on.
2. Keep the chosen type. Sessions without `kind` are backtests.
3. Keep the chosen ids. If none of the chosen ids is left after steps 1 and 2 (deleted, hidden or of the other type), show every session from step 2.

The stored ids are not changed by step 3, so going back to "All" brings the earlier choice back. The control always shows what is really displayed.

Ticking or unticking a session does change the stored ids: those of deleted and hidden mock sessions are dropped, and those of the other type stay, so a backtest and a forward test picked under different types are combined under "All". If no chosen session is left among the options, every id is cleared.

## 2. What is a mock session

`isMockSession(session)`: `isDemo` is true, its id is one of the known demo ids, or it has the tag `mock`, `mocked`, `mock-data` or `mocked-data` (ignore case and surrounding spaces; a space or an underscore counts as a hyphen). With the tag, the user can mark their own test sessions.

- The tag `demo` alone does not count: a trader can use it for a real forward test on a demo account.
- "Remove demo data" and "Load demo data" must keep using `isDemoSession`. They must never delete a session only because it has a mock tag.
- The "Demo" badge and the "· demo" text on sessions become a "Mock" badge, shown for every mock session.

## 3. The control

One component, "Data shown", at the top of Dashboard, Analytics, Charts, Gallery and Compare, in the same position on all of them:

- **Sessions:** a dropdown with checkboxes. The first option is "All sessions", checked when nothing is chosen. Then one row per session allowed by the type and the mock checkbox, newest first, with name, type badge, "Mock" badge if it applies, and trade count. Choosing sessions one by one combines them. A search box appears with more than 8 sessions.
- **Type:** All, Backtest, Forward.
- **Show mock sessions (N):** a checkbox, only when there are mock sessions. N is how many there are.
- A summary: "Showing 3 of 5 sessions". The total counts the real sessions, plus the mock ones when they are shown.
- The existing note about mixing backtest and forward results, when the sessions shown include both.

The dropdown works with the keyboard, closes with Escape and gives the focus back to its button. Long names are cut with an ellipsis and keep the full name in `title`.

The filter bar keeps its other filters and loses Sessions and Session type. "Reset" there does not change the scope.

## 4. Where it applies

| Place | Behavior |
|---|---|
| Dashboard, Analytics, Charts, Gallery, Compare | Every number, chart, list and filter option comes only from the sessions in the scope |
| Open trades panel on the Dashboard | Follows the scope. If real sessions outside the scope have open trades, show "N open trades in sessions that are not shown" with a button that shows all sessions |
| Sessions page | Only the mock checkbox applies. Its own type and status filters stay. Mock rows are hidden when it is off |
| Sessions manager, export list | Hidden mock sessions are not listed, so "Select all" never exports them |
| "Log trade" session picker | Hidden mock sessions are not offered, so a real trade is not logged into demo data by mistake |
| A session's own pages, a trade's pages, Settings | Not affected |

The starting balance rule does not change: with exactly one session shown use its own balance, otherwise the aggregate one from Settings.

## 5. Empty states

- Only mock sessions exist and they are hidden: "Only mock sessions here, and they are hidden", with "Show mock sessions" and "Create session". Never a blank panel. This applies to the five panels, the Sessions page, the export list and the "Log trade" picker.
- The sessions shown have no closed trades, but others do: say so and offer "Show all sessions".
- Compare has no pair inside the scope, but there is one outside it: say so and offer "Show all sessions". If that pair is only in mock data, offer "Show mock sessions".
- "Load demo data" turns on "Show mock sessions", so the result is visible at once. "Show all sessions" sets type All and clears the chosen ids. It does not change the mock checkbox.
- On the five panels, if a type or chosen sessions would keep the panel empty after showing the mock sessions, the button reads "Show all sessions, mock included" and clears them too.

## Tests (minimum)

- Resolving the scope: default, mock on and off, each type, combined ids of both types, ids that are deleted or hidden, legacy sessions without `kind`.
- `isMockSession`: flag, known id, each tag and its variants, `demo` tag alone, no tags.
- Removing demo data keeps a user's session tagged `mocked-data`.
- Reading the stored value: valid, missing, broken JSON, wrong types, storage that throws.
- Filters: the URL round trip without the two removed fields, and an old URL with `?type=` or `?sessions=` is ignored.
- Starting balance with one session and with several.

## Acceptance

- `npm test`, `npm run lint`, `npx tsc --noEmit` and `npm run build` pass.
- In the browser, with demo data and real sessions: the panels show only real data at first. Combining two sessions changes every panel and survives changing pages and reloading. The checkbox shows and hides the demo sessions everywhere listed in section 4.
- README and the line about `?type=` are updated.
