import type { InstrumentSpec } from "@/modules/instruments/domain/instruments";
import type { BacktestSession } from "@/modules/sessions/domain/types";
import type { Trade } from "@/modules/trades/domain/types";

/**
 * Merge planner (SPEC-v6 section 4), shared by the session files and the "merge" mode of the JSON backup.
 * Pure: it receives light snapshots of what is stored and of what is incoming, and returns what to write and delete.
 *
 * Merge (default): the newest `updatedAt` wins record by record, nothing is ever deleted.
 * Replace (opt-in, per session): the session ends up exactly as in the file; records that exist only here are deleted and
 * versions that are newer here are overwritten. Both are counted so the user can confirm them.
 * Records are never moved: an id that exists under another session (trade) or trade (screenshot) is skipped with a warning.
 */

export interface IncomingAttachment {
  id: string;
  tradeId: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ExistingTrade {
  id: string;
  sessionId: string;
  tradeNumber: number;
  createdAt: string;
  updatedAt: string;
}

export interface ExistingAttachment {
  id: string;
  tradeId: string;
  createdAt: string;
  updatedAt?: string;
}

/** What is stored now. Attachments carry no image data here, only what the comparison needs. */
export interface ExistingState {
  sessions: readonly Pick<BacktestSession, "id" | "name" | "updatedAt">[];
  trades: readonly ExistingTrade[];
  attachments: readonly ExistingAttachment[];
  instrumentSymbols: ReadonlySet<string>;
}

export interface IncomingData<A extends IncomingAttachment = IncomingAttachment> {
  sessions: readonly BacktestSession[];
  trades: readonly Trade[];
  attachments: readonly A[];
  customInstruments: readonly InstrumentSpec[];
  /** Listed in the file but their image could not be read. They are skipped, and a replace never deletes the stored copy. */
  unreadableAttachmentIds?: ReadonlySet<string>;
}

export interface MergeOptions {
  /** Sessions (present in the file and already stored) to replace instead of merge. */
  replaceSessionIds?: ReadonlySet<string>;
}

export type SessionMode = "merge" | "replace";
export type RecordDecision = "add" | "update" | "unchanged" | "keep-local";

export interface RecordCounts {
  added: number;
  updated: number;
  unchanged: number;
  /** Merge only: this computer has a later `updatedAt`, so its copy is kept. */
  newerHere: number;
  /** Merge only: stored here and not in the file. They are kept. */
  onlyHere: number;
}

export interface SessionPlan {
  sessionId: string;
  name: string;
  /** Not stored yet. */
  isNew: boolean;
  /** False for a stored session that only receives trades because the file has trades of it. */
  inFile: boolean;
  mode: SessionMode;
  /** What happens to the session record itself. */
  record: RecordDecision;
  trades: RecordCounts;
  screenshots: RecordCounts;
  /** Replace only. */
  deleted: { trades: number; screenshots: number };
  /** Replace only: records whose version here is newer and is replaced by the older one in the file. Also counted as updated. */
  overwritten: { sessions: number; trades: number; screenshots: number };
}

export interface PlanTotals {
  added: { sessions: number; trades: number; screenshots: number; instruments: number };
  updated: { sessions: number; trades: number; screenshots: number };
  deleted: { trades: number; screenshots: number };
  /** Replace only: newer versions on this computer that the file replaces. */
  overwritten: { sessions: number; trades: number; screenshots: number };
  /** Records kept as they are: newer here, or only here. */
  keptHere: { trades: number; screenshots: number };
  renumbered: number;
}

export interface MergePlan<A extends IncomingAttachment = IncomingAttachment> {
  sessions: SessionPlan[];
  writes: { sessions: BacktestSession[]; trades: Trade[]; attachments: A[]; customInstruments: InstrumentSpec[] };
  deletes: { tradeIds: string[]; attachmentIds: string[] };
  /** Stored trades that only change their number (their `updatedAt` stays). Written trades already carry their final number. */
  renumberLocal: { id: string; tradeNumber: number }[];
  totals: PlanTotals;
  warnings: string[];
}

function emptyCounts(): RecordCounts {
  return { added: 0, updated: 0, unchanged: 0, newerHere: 0, onlyHere: 0 };
}

/** A missing time sorts before every real one, so a record with no date never beats a dated one. */
function compareTimes(incoming: string | undefined, local: string | undefined): -1 | 0 | 1 {
  const a = incoming ?? "";
  const b = local ?? "";
  return a > b ? 1 : a < b ? -1 : 0;
}

function decide(isKnown: boolean, replace: boolean, incoming: string | undefined, local: string | undefined): RecordDecision {
  if (!isKnown) return "add";
  const cmp = compareTimes(incoming, local);
  if (replace) return cmp === 0 ? "unchanged" : "update";
  return cmp > 0 ? "update" : cmp < 0 ? "keep-local" : "unchanged";
}

/** Replace only: the file's copy is older than the stored one and still wins. */
function overwritesNewer(isKnown: boolean, replace: boolean, incoming: string | undefined, local: string | undefined): boolean {
  return isKnown && replace && compareTimes(incoming, local) < 0;
}

function count(counts: RecordCounts, d: RecordDecision) {
  if (d === "add") counts.added += 1;
  else if (d === "update") counts.updated += 1;
  else if (d === "unchanged") counts.unchanged += 1;
  else counts.newerHere += 1;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export interface NumberedTrade {
  id: string;
  tradeNumber: number;
  createdAt: string;
}

/**
 * Numbers are per session. Two computers can give the same number to different trades; after merging, in each group that
 * shares a number the trade with the earliest `createdAt` (then the lowest id) keeps it and the others move to the numbers
 * after the highest one, in that same order. Both computers reach the same numbers because the result depends only on the
 * trades, never on which side imported.
 */
export function reconcileTradeNumbers(trades: readonly NumberedTrade[]): Map<string, number> {
  const byNumber = new Map<number, NumberedTrade[]>();
  let highest = 0;
  for (const t of trades) {
    highest = Math.max(highest, t.tradeNumber);
    const list = byNumber.get(t.tradeNumber);
    if (list) list.push(t);
    else byNumber.set(t.tradeNumber, [t]);
  }
  const changes = new Map<string, number>();
  for (const number of [...byNumber.keys()].sort((a, b) => a - b)) {
    const group = byNumber.get(number)!;
    if (group.length < 2) continue;
    const ordered = [...group].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const t of ordered.slice(1)) {
      highest += 1;
      changes.set(t.id, highest);
    }
  }
  return changes;
}

export function planMerge<A extends IncomingAttachment>(
  existing: ExistingState,
  incoming: IncomingData<A>,
  opts: MergeOptions = {},
): MergePlan<A> {
  const localSessions = new Map(existing.sessions.map((s) => [s.id, s]));
  const localTrades = new Map(existing.trades.map((t) => [t.id, t]));
  const localAttachments = new Map(existing.attachments.map((a) => [a.id, a]));
  const fileSessionIds = new Set(incoming.sessions.map((s) => s.id));
  const replaceIds = opts.replaceSessionIds ?? new Set<string>();
  const isReplace = (sessionId: string) => replaceIds.has(sessionId) && fileSessionIds.has(sessionId) && localSessions.has(sessionId);

  const groups = new Map<string, SessionPlan>();
  const groupOf = (sessionId: string): SessionPlan => {
    let g = groups.get(sessionId);
    if (!g) {
      g = {
        sessionId,
        name: localSessions.get(sessionId)?.name ?? sessionId,
        isNew: false,
        inFile: false,
        mode: "merge",
        record: "unchanged",
        trades: emptyCounts(),
        screenshots: emptyCounts(),
        deleted: { trades: 0, screenshots: 0 },
        overwritten: { sessions: 0, trades: 0, screenshots: 0 },
      };
      groups.set(sessionId, g);
    }
    return g;
  };

  const writes: MergePlan<A>["writes"] = { sessions: [], trades: [], attachments: [], customInstruments: [] };
  const deleteTradeIds = new Set<string>();
  const deleteAttachmentIds = new Set<string>();

  // Sessions.
  for (const s of incoming.sessions) {
    const local = localSessions.get(s.id);
    const replace = isReplace(s.id);
    const record = decide(!!local, replace, s.updatedAt, local?.updatedAt);
    const g = groupOf(s.id);
    g.name = s.name;
    g.isNew = !local;
    g.inFile = true;
    g.mode = replace ? "replace" : "merge";
    g.record = record;
    if (overwritesNewer(!!local, replace, s.updatedAt, local?.updatedAt)) g.overwritten.sessions = 1;
    if (record === "add" || record === "update") writes.sessions.push(s);
  }

  // Trades. A trade needs its session, in the file or already stored.
  const knownSessionIds = new Set([...localSessions.keys(), ...fileSessionIds]);
  const acceptedTrades = new Map<string, Trade>();
  const incomingTradeIds = new Set(incoming.trades.map((t) => t.id));
  const movedTradeIds = new Set<string>();
  let orphanTrades = 0;
  for (const t of incoming.trades) {
    if (localTrades.get(t.id) && localTrades.get(t.id)!.sessionId !== t.sessionId) {
      movedTradeIds.add(t.id);
      continue;
    }
    if (!knownSessionIds.has(t.sessionId)) {
      orphanTrades += 1;
      continue;
    }
    acceptedTrades.set(t.id, t);
  }
  const writtenTrades = new Map<string, Trade>();
  for (const t of acceptedTrades.values()) {
    const local = localTrades.get(t.id);
    const d = decide(!!local, isReplace(t.sessionId), t.updatedAt, local?.updatedAt);
    count(groupOf(t.sessionId).trades, d);
    if (overwritesNewer(!!local, isReplace(t.sessionId), t.updatedAt, local?.updatedAt)) groupOf(t.sessionId).overwritten.trades += 1;
    if (d === "add" || d === "update") writtenTrades.set(t.id, t);
  }

  // Stored trades that are not in the file, in sessions the file covers: kept in merge mode, deleted in replace mode.
  for (const t of existing.trades) {
    if (incomingTradeIds.has(t.id) || !fileSessionIds.has(t.sessionId)) continue;
    const g = groupOf(t.sessionId);
    if (g.mode === "replace") {
      deleteTradeIds.add(t.id);
      g.deleted.trades += 1;
    } else {
      g.trades.onlyHere += 1;
    }
  }

  // Screenshots. A screenshot needs its trade, in the file or stored and not about to be deleted.
  const finalTradeSession = new Map<string, string>();
  for (const t of existing.trades) if (!deleteTradeIds.has(t.id)) finalTradeSession.set(t.id, t.sessionId);
  for (const t of acceptedTrades.values()) finalTradeSession.set(t.id, t.sessionId);

  const fileAttachmentIds = new Set<string>(incoming.unreadableAttachmentIds ?? []);
  for (const a of incoming.attachments) fileAttachmentIds.add(a.id);

  let orphanScreenshots = 0;
  let movedScreenshots = 0;
  for (const a of incoming.attachments) {
    const stored = localAttachments.get(a.id);
    if ((stored && stored.tradeId !== a.tradeId) || movedTradeIds.has(a.tradeId)) {
      movedScreenshots += 1;
      continue;
    }
    const sessionId = finalTradeSession.get(a.tradeId);
    if (sessionId === undefined) {
      orphanScreenshots += 1;
      continue;
    }
    const local = localAttachments.get(a.id);
    const d = decide(!!local, isReplace(sessionId), a.updatedAt ?? a.createdAt, local ? (local.updatedAt ?? local.createdAt) : undefined);
    count(groupOf(sessionId).screenshots, d);
    if (overwritesNewer(!!local, isReplace(sessionId), a.updatedAt ?? a.createdAt, local ? (local.updatedAt ?? local.createdAt) : undefined)) groupOf(sessionId).overwritten.screenshots += 1;
    if (d === "add" || d === "update") writes.attachments.push(a);
  }

  // Stored screenshots that are not in the file.
  const tradeSessionNow = new Map(existing.trades.map((t) => [t.id, t.sessionId]));
  for (const a of existing.attachments) {
    const sessionId = tradeSessionNow.get(a.tradeId);
    if (sessionId === undefined) continue;
    if (deleteTradeIds.has(a.tradeId)) {
      deleteAttachmentIds.add(a.id);
      groupOf(sessionId).deleted.screenshots += 1;
      continue;
    }
    // A trade skipped because the file has it under another session keeps all its screenshots.
    if (fileAttachmentIds.has(a.id) || !fileSessionIds.has(sessionId) || movedTradeIds.has(a.tradeId)) continue;
    const g = groupOf(sessionId);
    if (g.mode === "replace") {
      deleteAttachmentIds.add(a.id);
      g.deleted.screenshots += 1;
    } else {
      g.screenshots.onlyHere += 1;
    }
  }

  // Custom instruments: add the unknown ones, keep the stored ones.
  for (const i of incoming.customInstruments) if (!existing.instrumentSymbols.has(i.symbol)) writes.customInstruments.push(i);

  // Trade numbers, per session, on the state after this import. A trade known on both sides takes the higher of its two
  // numbers whichever version wins (in a replaced session the file's number), then shared numbers are resolved.
  const finalBySession = new Map<string, NumberedTrade[]>();
  const winning = new Map<string, number>(); // the number carried by the version that ends up stored
  const pushFinal = (sessionId: string, t: NumberedTrade) => {
    const list = finalBySession.get(sessionId);
    if (list) list.push(t);
    else finalBySession.set(sessionId, [t]);
  };
  for (const t of existing.trades) {
    if (deleteTradeIds.has(t.id)) continue;
    const file = acceptedTrades.get(t.id);
    const desired = !file ? t.tradeNumber : isReplace(t.sessionId) ? file.tradeNumber : Math.max(t.tradeNumber, file.tradeNumber);
    winning.set(t.id, writtenTrades.has(t.id) ? file!.tradeNumber : t.tradeNumber);
    pushFinal(t.sessionId, { id: t.id, tradeNumber: desired, createdAt: t.createdAt });
  }
  for (const t of writtenTrades.values()) {
    if (localTrades.has(t.id)) continue;
    winning.set(t.id, t.tradeNumber);
    pushFinal(t.sessionId, t);
  }
  const finalNumber = new Map<string, number>();
  for (const [sessionId, list] of finalBySession) {
    if (!groups.has(sessionId)) continue;
    const resolved = reconcileTradeNumbers(list);
    for (const t of list) finalNumber.set(t.id, resolved.get(t.id) ?? t.tradeNumber);
  }
  let renumberedCount = 0;
  for (const [id, n] of finalNumber) if (n !== winning.get(id)) renumberedCount += 1;
  writes.trades = [...writtenTrades.values()].map((t) => (finalNumber.has(t.id) && finalNumber.get(t.id) !== t.tradeNumber ? { ...t, tradeNumber: finalNumber.get(t.id)! } : t));
  const renumberLocal = existing.trades
    .filter((t) => !deleteTradeIds.has(t.id) && !writtenTrades.has(t.id) && finalNumber.has(t.id) && finalNumber.get(t.id) !== t.tradeNumber)
    .map((t) => ({ id: t.id, tradeNumber: finalNumber.get(t.id)! }));

  const sessions = [...groups.values()];
  const totals: PlanTotals = {
    added: { sessions: 0, trades: 0, screenshots: 0, instruments: writes.customInstruments.length },
    updated: { sessions: 0, trades: 0, screenshots: 0 },
    deleted: { trades: 0, screenshots: 0 },
    overwritten: { sessions: 0, trades: 0, screenshots: 0 },
    keptHere: { trades: 0, screenshots: 0 },
    renumbered: renumberedCount,
  };
  for (const g of sessions) {
    if (g.record === "add") totals.added.sessions += 1;
    if (g.record === "update") totals.updated.sessions += 1;
    totals.added.trades += g.trades.added;
    totals.updated.trades += g.trades.updated;
    totals.added.screenshots += g.screenshots.added;
    totals.updated.screenshots += g.screenshots.updated;
    totals.deleted.trades += g.deleted.trades;
    totals.deleted.screenshots += g.deleted.screenshots;
    totals.overwritten.sessions += g.overwritten.sessions;
    totals.overwritten.trades += g.overwritten.trades;
    totals.overwritten.screenshots += g.overwritten.screenshots;
    totals.keptHere.trades += g.trades.newerHere + g.trades.onlyHere;
    totals.keptHere.screenshots += g.screenshots.newerHere + g.screenshots.onlyHere;
  }

  const warnings: string[] = [];
  if (orphanTrades > 0) warnings.push(`Skipped ${plural(orphanTrades, "trade")} whose session is not in the file or in this journal.`);
  if (orphanScreenshots > 0) warnings.push(`Skipped ${plural(orphanScreenshots, "screenshot")} whose trade is not in the file or in this journal.`);
  if (movedTradeIds.size > 0) warnings.push(`Skipped ${plural(movedTradeIds.size, "trade")} that already exist${movedTradeIds.size === 1 ? "s" : ""} in a different session on this computer. An import never moves records.`);
  if (movedScreenshots > 0) warnings.push(`Skipped ${plural(movedScreenshots, "screenshot")} that already exist${movedScreenshots === 1 ? "s" : ""} on a different trade, or belong to a skipped trade. An import never moves records.`);

  return {
    sessions,
    writes,
    deletes: { tradeIds: [...deleteTradeIds], attachmentIds: [...deleteAttachmentIds] },
    renumberLocal,
    totals,
    warnings,
  };
}

/** True when applying the plan would change anything stored. */
export function planHasChanges(plan: Pick<MergePlan, "totals">): boolean {
  const t = plan.totals;
  return (
    t.renumbered > 0 ||
    t.added.sessions + t.added.trades + t.added.screenshots + t.added.instruments > 0 ||
    t.updated.sessions + t.updated.trades + t.updated.screenshots > 0 ||
    t.deleted.trades + t.deleted.screenshots > 0
  );
}

/** "1 trade, 2 screenshots": zero counts are left out; undefined when everything is zero. */
export function listCounts(parts: [number, string, string?][]): string | undefined {
  const text = parts.filter(([n]) => n > 0).map(([n, one, many]) => plural(n, one, many));
  return text.length > 0 ? text.join(", ") : undefined;
}

export interface TotalsText {
  added?: string;
  updated?: string;
  deleted?: string;
  /** Replace only: newer versions on this computer that were (or will be) replaced by older ones from the file. */
  overwritten?: string;
  /** Records left as they were because this computer's copy is newer, or because they exist only here. */
  keptHere?: string;
  renumbered?: string;
}

/**
 * Plain-English lines for a plan ("2 sessions, 14 trades"); a line is left out when it would be empty.
 * `tense` only changes the renumbering sentence: "will get" in the preview, "got" in the result.
 */
export function describeTotals(t: PlanTotals, tense: "past" | "future" = "past"): TotalsText {
  return {
    added: listCounts([[t.added.sessions, "session"], [t.added.trades, "trade"], [t.added.screenshots, "screenshot"], [t.added.instruments, "custom instrument"]]),
    updated: listCounts([[t.updated.sessions, "session"], [t.updated.trades, "trade"], [t.updated.screenshots, "screenshot"]]),
    deleted: listCounts([[t.deleted.trades, "trade"], [t.deleted.screenshots, "screenshot"]]),
    overwritten: listCounts([[t.overwritten.sessions, "session"], [t.overwritten.trades, "trade"], [t.overwritten.screenshots, "screenshot"]]),
    keptHere: listCounts([[t.keptHere.trades, "trade"], [t.keptHere.screenshots, "screenshot"]]),
    renumbered: t.renumbered > 0 ? `${plural(t.renumbered, "trade")} ${tense === "future" ? "will get" : "got"} a new number to avoid duplicates` : undefined,
  };
}

/** "3 added · 1 updated · 2 newer on this computer"; zero counts are left out. Empty string when there is nothing to say. */
export function describeCounts(c: RecordCounts): string {
  return [
    c.added > 0 && `${c.added} added`,
    c.updated > 0 && `${c.updated} updated`,
    c.newerHere > 0 && `${c.newerHere} newer on this computer`,
    c.onlyHere > 0 && `${c.onlyHere} only on this computer`,
    c.unchanged > 0 && `${c.unchanged} unchanged`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What the user agreed to in the second confirmation. */
export type ImportConfirmation = Pick<PlanTotals, "deleted" | "overwritten">;

/** True when a plan would delete or overwrite more than was confirmed. The importer refuses to write in that case. */
export function exceedsConfirmation(totals: PlanTotals, confirmed: ImportConfirmation): boolean {
  return (
    totals.deleted.trades > confirmed.deleted.trades ||
    totals.deleted.screenshots > confirmed.deleted.screenshots ||
    totals.overwritten.sessions > confirmed.overwritten.sessions ||
    totals.overwritten.trades > confirmed.overwritten.trades ||
    totals.overwritten.screenshots > confirmed.overwritten.screenshots
  );
}

/** True when importing needs the second confirmation: something is deleted or a newer version is overwritten. */
export function needsConfirmation(totals: PlanTotals): boolean {
  return exceedsConfirmation(totals, { deleted: { trades: 0, screenshots: 0 }, overwritten: { sessions: 0, trades: 0, screenshots: 0 } });
}
