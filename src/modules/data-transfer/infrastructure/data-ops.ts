"use client";

import { db } from "@/shared/db/db";
import { newId, nowIso, todayLocalDate } from "@/shared/lib/id";
import { resolveInstruments } from "@/modules/instruments/domain/instruments";
import type { BacktestSession } from "@/modules/sessions/domain/types";
import type { Attachment } from "@/modules/trades/domain/types";
import {
  base64ToBytes,
  buildBackup,
  bytesToBase64,
  planMerge,
  serializeBackup,
  type AttachmentExport,
  type BackupFile,
  type MergePlan,
} from "../domain/backup";
import { parseTradesCsv, type CsvImportResult } from "../domain/csv";
import { generateDemoData, isDemoSession } from "../domain/demo";
import { nextTradeNumber } from "@/modules/trades/infrastructure/trades.repo";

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
      dataBase64: bytesToBase64(new Uint8Array(await a.blob.arrayBuffer())),
    });
  }
  return serializeBackup(
    buildBackup({ exportedAt: nowIso(), sessions, trades, customInstruments, settings: settings ?? null, attachments: encoded }),
  );
}

function toAttachment(a: AttachmentExport): Attachment {
  const bytes = base64ToBytes(a.dataBase64);
  return {
    id: a.id,
    tradeId: a.tradeId,
    blob: new Blob([bytes.buffer as ArrayBuffer], { type: a.mimeType }),
    mimeType: a.mimeType,
    caption: a.caption,
    ...(a.stage ? { stage: a.stage } : {}),
    createdAt: a.createdAt ?? nowIso(),
  };
}

export interface ImportSummary {
  mode: "merge" | "replace";
  added: { sessions: number; trades: number; attachments: number; customInstruments: number };
  skipped: MergePlan["skipped"];
}

export async function importBackup(backup: BackupFile, mode: "merge" | "replace"): Promise<ImportSummary> {
  return db.transaction("rw", [db.sessions, db.trades, db.attachments, db.instruments, db.settings], async () => {
    if (mode === "replace") {
      await Promise.all([db.sessions.clear(), db.trades.clear(), db.attachments.clear(), db.instruments.clear(), db.settings.clear()]);
    }
    const [sessionIds, tradeIds, attachmentIds, symbols] = await Promise.all([
      db.sessions.toCollection().primaryKeys(),
      db.trades.toCollection().primaryKeys(),
      db.attachments.toCollection().primaryKeys(),
      db.instruments.toCollection().primaryKeys(),
    ]);
    const plan = planMerge(
      {
        sessionIds: new Set(sessionIds as string[]),
        tradeIds: new Set(tradeIds as string[]),
        attachmentIds: new Set(attachmentIds as string[]),
        instrumentSymbols: new Set(symbols as string[]),
      },
      backup,
    );
    await db.sessions.bulkAdd(plan.sessions);
    await db.trades.bulkAdd(plan.trades);
    await db.attachments.bulkAdd(plan.attachments.map(toAttachment));
    await db.instruments.bulkPut(plan.customInstruments);
    if (backup.settings && (mode === "replace" || !(await db.settings.get("app")))) await db.settings.put(backup.settings);
    return {
      mode,
      added: {
        sessions: plan.sessions.length,
        trades: plan.trades.length,
        attachments: plan.attachments.length,
        customInstruments: plan.customInstruments.length,
      },
      skipped: plan.skipped,
    };
  });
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

/** Idempotent: existing demo sessions (and their trades and attachments) are replaced, never duplicated. */
export async function loadDemoData(): Promise<{ sessions: number; trades: number }> {
  const demo = generateDemoData({ endDate: todayLocalDate(), nowIso: nowIso() });
  return db.transaction("rw", db.sessions, db.trades, db.attachments, async () => {
    await deleteDemoSessions();
    await db.sessions.bulkPut(demo.sessions);
    await db.trades.bulkPut(demo.trades);
    return { sessions: demo.sessions.length, trades: demo.trades.length };
  });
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
