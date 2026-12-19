"use client";

import { db } from "@/shared/db/db";
import { newId, nowIso, todayLocalDate } from "@/shared/lib/id";
import { resolveInstruments } from "@/modules/instruments/domain/instruments";
import type { BacktestSession } from "@/modules/sessions/domain/types";
import { requestPersistentStorage } from "@/shared/lib/storage-persistence";
import { buildBackup, bytesToBase64, serializeBackup, type AttachmentExport, type BackupFile } from "../domain/backup";
import type { PlanTotals } from "../domain/merge";
import { parseTradesCsv, type CsvImportResult } from "../domain/csv";
import { generateDemoData, isDemoSession } from "../domain/demo";
import { setDataScope } from "@/modules/data-scope/infrastructure/scope-store";
import { nextTradeNumber } from "@/modules/trades/infrastructure/trades.repo";
import { backupToBundle } from "./session-archive";
import { applyBundle } from "./session-transfer";

export async function exportBackupJson(): Promise<string> {
  const [sessions, trades, customInstruments, settings, attachments] = await Promise.all([
    db.sessions.toArray(),
    db.trades.toArray(),
    db.instruments.toArray(),
    db.settings.get("app"),
    db.attachments.toArray(),
  ]);
  const encoded: AttachmentExport[] = [];
  for (const a of attachments) {
    encoded.push({
      id: a.id,
      tradeId: a.tradeId,
      mimeType: a.mimeType,
      caption: a.caption,
      ...(a.stage ? { stage: a.stage } : {}),
      createdAt: a.createdAt,
      ...(a.updatedAt ? { updatedAt: a.updatedAt } : {}),
      dataBase64: bytesToBase64(new Uint8Array(await a.blob.arrayBuffer())),
    });
  }
  return serializeBackup(
    buildBackup({ exportedAt: nowIso(), sessions, trades, customInstruments, settings: settings ?? null, attachments: encoded }),
  );
}

export interface ImportSummary {
  mode: "merge" | "replace";
  totals: PlanTotals;
  warnings: string[];
}

/**
 * Merge: the newest version of each record wins and nothing is deleted (see planMerge). Replace: everything stored is
 * erased first. Images are turned into blobs before the transaction opens.
 */
export async function importBackup(backup: BackupFile, mode: "merge" | "replace"): Promise<ImportSummary> {
  const bundle = backupToBundle(backup);
  const summary = await db.transaction("rw", [db.sessions, db.trades, db.attachments, db.instruments, db.settings], async () => {
    if (mode === "replace") {
      await Promise.all([db.sessions.clear(), db.trades.clear(), db.attachments.clear(), db.instruments.clear(), db.settings.clear()]);
    }
    const outcome = await applyBundle(bundle);
    if (backup.settings && (mode === "replace" || !(await db.settings.get("app")))) await db.settings.put(backup.settings);
    return { mode, ...outcome };
  });
  void requestPersistentStorage();
  return summary;
}

export async function wipeEverything(): Promise<void> {
  await db.transaction("rw", [db.sessions, db.trades, db.attachments, db.instruments, db.settings], async () => {
    await Promise.all([db.sessions.clear(), db.trades.clear(), db.attachments.clear(), db.instruments.clear(), db.settings.clear()]);
  });
}

/** Deletes demo sessions with their trades and attachments. Must run inside a transaction on those tables. */
async function deleteDemoSessions(): Promise<number> {
  const demoSessions = (await db.sessions.toArray()).filter(isDemoSession);
  let removed = 0;
  for (const s of demoSessions) {
    const tradeIds = (await db.trades.where("sessionId").equals(s.id).primaryKeys()) as string[];
    if (tradeIds.length) await db.attachments.where("tradeId").anyOf(tradeIds).delete();
    await db.trades.where("sessionId").equals(s.id).delete();
    await db.sessions.delete(s.id);
    removed += 1;
  }
  return removed;
}

/** Idempotent: existing demo sessions (and their trades and attachments) are replaced, never duplicated. Also turns on Show mock sessions. */
export async function loadDemoData(): Promise<{ sessions: number; trades: number }> {
  const demo = generateDemoData({ endDate: todayLocalDate(), nowIso: nowIso() });
  const loaded = await db.transaction("rw", db.sessions, db.trades, db.attachments, async () => {
    await deleteDemoSessions();
    await db.sessions.bulkPut(demo.sessions);
    await db.trades.bulkPut(demo.trades);
    return { sessions: demo.sessions.length, trades: demo.trades.length };
  });
  // The demo sessions are mock data, which is hidden by default: turn it on so the result is visible at once.
  setDataScope({ showMock: true });
  return loaded;
}

export async function removeDemoData(): Promise<number> {
  return db.transaction("rw", db.sessions, db.trades, db.attachments, deleteDemoSessions);
}

/** Parses a CSV for a session and, when `commit` is true, stores the valid rows. */
export async function importTradesCsv(session: BacktestSession, text: string, commit: boolean): Promise<CsvImportResult> {
  const [custom, settings] = await Promise.all([db.instruments.toArray(), db.settings.get("app")]);
  const instruments = new Map(resolveInstruments(custom, settings?.commissionOverrides).map((i) => [i.symbol, i]));
  const result = parseTradesCsv(text, {
    session,
    getInstrument: (s) => instruments.get(s),
    startTradeNumber: await nextTradeNumber(session.id),
    newId,
    nowIso: nowIso(),
  });
  if (commit && result.trades.length > 0) await db.trades.bulkAdd(result.trades);
  return result;
}
