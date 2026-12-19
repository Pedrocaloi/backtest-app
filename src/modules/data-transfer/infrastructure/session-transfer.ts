"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/shared/db/db";
import { ImportChangedError, RecordNotFoundError } from "@/shared/lib/app-errors";
import { nowIso, todayLocalDate } from "@/shared/lib/id";
import { requestPersistentStorage } from "@/shared/lib/storage-persistence";
import type { Attachment } from "@/modules/trades/domain/types";
import { exportFileName, type ExportAttachment } from "../domain/session-file";
import {
  exceedsConfirmation,
  planMerge,
  type ImportConfirmation,
  type ExistingAttachment,
  type ExistingState,
  type ExistingTrade,
  type MergePlan,
  type PlanTotals,
} from "../domain/merge";
import { buildSessionArchive, readImportFile, type ImportAttachment, type ImportBundle } from "./session-archive";
import { loadRarEngine } from "./unrar-loader";

/* -------------------------------------------------------------------------- */
/* Reading a file                                                               */
/* -------------------------------------------------------------------------- */

/** Reads a dropped or chosen file. Nothing is stored. */
export async function readSessionFile(file: File): Promise<ImportBundle> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return readImportFile(bytes, { loadRar: loadRarEngine });
}

/* -------------------------------------------------------------------------- */
/* Planning and applying                                                        */
/* -------------------------------------------------------------------------- */

/** Light snapshot of what is stored. Screenshots are read without their image data. Call it inside the transaction that applies the plan. */
export async function readExistingState(): Promise<ExistingState> {
  const trades: ExistingTrade[] = [];
  const attachments: ExistingAttachment[] = [];
  const [sessions, symbols] = await Promise.all([
    db.sessions.toArray(),
    db.instruments.toCollection().primaryKeys(),
    db.trades.each((t) => {
      trades.push({ id: t.id, sessionId: t.sessionId, tradeNumber: t.tradeNumber, createdAt: t.createdAt, updatedAt: t.updatedAt });
    }),
    db.attachments.each((a) => {
      attachments.push({ id: a.id, tradeId: a.tradeId, createdAt: a.createdAt, ...(a.updatedAt ? { updatedAt: a.updatedAt } : {}) });
    }),
  ]);
  return { sessions, trades, attachments, instrumentSymbols: new Set(symbols as string[]) };
}

/** What importing the bundle would do right now, with the warnings found while reading the file first. Read only. */
export async function previewImport(bundle: ImportBundle, replaceSessionIds: ReadonlySet<string> = new Set()): Promise<MergePlan<ImportAttachment>> {
  const existing = await db.transaction("r", [db.sessions, db.trades, db.attachments, db.instruments], readExistingState);
  const plan = planMerge(existing, bundle, { replaceSessionIds });
  return { ...plan, warnings: [...bundle.warnings, ...plan.warnings] };
}

export interface ImportOutcome {
  totals: PlanTotals;
  warnings: string[];
}

function toStoredAttachment(a: ImportAttachment, fallbackCreatedAt: string): Attachment {
  return {
    id: a.id,
    tradeId: a.tradeId,
    blob: a.blob,
    mimeType: a.mimeType,
    caption: a.caption,
    ...(a.stage ? { stage: a.stage } : {}),
    createdAt: a.createdAt ?? fallbackCreatedAt,
    ...(a.updatedAt ? { updatedAt: a.updatedAt } : {}),
  };
}

/**
 * Plans again from what is stored right now (it can change while the preview is open) and writes the result.
 * Must run inside a read-write transaction on sessions, trades, attachments and instruments; everything async that is not
 * IndexedDB (decoding images, building blobs) happened before, in the bundle.
 * With `confirmed`, it throws ImportChangedError before writing anything when the plan would delete or overwrite more than
 * the user agreed to (the data grew after the preview).
 */
export async function applyBundle(
  bundle: ImportBundle,
  replaceSessionIds: ReadonlySet<string> = new Set(),
  confirmed?: ImportConfirmation,
): Promise<ImportOutcome> {
  const plan = planMerge(await readExistingState(), bundle, { replaceSessionIds });
  if (confirmed && exceedsConfirmation(plan.totals, confirmed)) throw new ImportChangedError();
  await db.attachments.bulkDelete(plan.deletes.attachmentIds);
  await db.trades.bulkDelete(plan.deletes.tradeIds);
  await db.sessions.bulkPut(plan.writes.sessions);
  await db.trades.bulkPut(plan.writes.trades);
  await db.attachments.bulkPut(plan.writes.attachments.map((a) => toStoredAttachment(a, bundle.exportedAt)));
  await db.instruments.bulkPut(plan.writes.customInstruments);
  for (const change of plan.renumberLocal) await db.trades.update(change.id, { tradeNumber: change.tradeNumber });
  return { totals: plan.totals, warnings: [...bundle.warnings, ...plan.warnings] };
}

/** One transaction: the import applies completely or not at all. */
export async function importSessionFile(
  bundle: ImportBundle,
  replaceSessionIds: ReadonlySet<string> = new Set(),
  confirmed?: ImportConfirmation,
): Promise<ImportOutcome> {
  const outcome = await db.transaction("rw", [db.sessions, db.trades, db.attachments, db.instruments], () => applyBundle(bundle, replaceSessionIds, confirmed));
  void requestPersistentStorage();
  return outcome;
}

/* -------------------------------------------------------------------------- */
/* Exporting                                                                    */
/* -------------------------------------------------------------------------- */

export interface SessionFileDownload {
  fileName: string;
  blob: Blob;
}

/** Builds the ZIP of the given sessions with their trades and screenshots. Throws RecordNotFoundError when none of them exists. */
export async function exportSessionsFile(sessionIds: readonly string[]): Promise<SessionFileDownload> {
  const snapshot = await db.transaction("r", [db.sessions, db.trades, db.attachments, db.instruments], async () => {
    const found = (await db.sessions.bulkGet([...sessionIds])).filter((s) => s !== undefined);
    const trades = found.length ? await db.trades.where("sessionId").anyOf(found.map((s) => s.id)).toArray() : [];
    const attachments = trades.length ? await db.attachments.where("tradeId").anyOf(trades.map((t) => t.id)).toArray() : [];
    return { sessions: found, trades, attachments, customInstruments: await db.instruments.toArray() };
  });
  if (snapshot.sessions.length === 0) throw new RecordNotFoundError("session");

  const order = new Map(snapshot.sessions.map((s, i) => [s.id, i]));
  const trades = [...snapshot.trades].sort((a, b) => order.get(a.sessionId)! - order.get(b.sessionId)! || a.tradeNumber - b.tradeNumber || (a.id < b.id ? -1 : 1));
  const tradeRank = new Map(trades.map((t, i) => [t.id, i]));
  const stored = [...snapshot.attachments].sort(
    (a, b) => tradeRank.get(a.tradeId)! - tradeRank.get(b.tradeId)! || (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1),
  );
  // Reading the image data is not IndexedDB work, so it happens after the transaction.
  const attachments: ExportAttachment[] = [];
  for (const a of stored) {
    attachments.push({
      id: a.id,
      tradeId: a.tradeId,
      mimeType: a.mimeType,
      ...(a.caption !== undefined ? { caption: a.caption } : {}),
      ...(a.stage ? { stage: a.stage } : {}),
      createdAt: a.createdAt,
      ...(a.updatedAt ? { updatedAt: a.updatedAt } : {}),
      bytes: new Uint8Array(await a.blob.arrayBuffer()),
    });
  }
  const bytes = buildSessionArchive({
    sessions: snapshot.sessions,
    trades,
    attachments,
    customInstruments: snapshot.customInstruments,
    exportedAt: nowIso(),
  });
  return {
    fileName: exportFileName(snapshot.sessions, todayLocalDate()),
    blob: new Blob([bytes as unknown as BlobPart], { type: "application/zip" }),
  };
}

/* -------------------------------------------------------------------------- */
/* Sessions manager list                                                        */
/* -------------------------------------------------------------------------- */

export interface SessionFootprint {
  trades: number;
  screenshots: number;
  bytes: number;
}

/** Trades, screenshots and image size per session (live). undefined while loading. */
export function useSessionFootprints(): Map<string, SessionFootprint> | undefined {
  return useLiveQuery(async () => {
    const tradeSession = new Map<string, string>();
    const out = new Map<string, SessionFootprint>();
    const of = (sessionId: string) => {
      let f = out.get(sessionId);
      if (!f) {
        f = { trades: 0, screenshots: 0, bytes: 0 };
        out.set(sessionId, f);
      }
      return f;
    };
    await db.trades.each((t) => {
      tradeSession.set(t.id, t.sessionId);
      of(t.sessionId).trades += 1;
    });
    await db.attachments.each((a) => {
      const sessionId = tradeSession.get(a.tradeId);
      if (!sessionId) return;
      const f = of(sessionId);
      f.screenshots += 1;
      f.bytes += a.blob.size;
    });
    return out;
  }, []);
}
