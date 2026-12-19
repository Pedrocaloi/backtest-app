"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/shared/db/db";
import { RecordNotFoundError } from "@/shared/lib/app-errors";
import { newId, nowIso } from "@/shared/lib/id";
import { assertAttachable } from "../domain/image-rules";
import { compressImage } from "./image-compress";
import { applyPlanOnSave } from "../domain/plan";
import { coverOf } from "../domain/screenshots";
import type { Attachment, AttachmentStage, Trade } from "../domain/types";

export interface TradeFilter {
  sessionId?: string;
}

/** undefined while loading. */
export function useTrades(filter: TradeFilter = {}): Trade[] | undefined {
  const { sessionId } = filter;
  return useLiveQuery(
    () => (sessionId ? db.trades.where("sessionId").equals(sessionId).toArray() : db.trades.toArray()),
    [sessionId],
  );
}

/** Trade count per session id (open and closed), read from the index. undefined while loading. */
export function useTradeCounts(): Map<string, number> | undefined {
  return useLiveQuery(async () => {
    const counts = new Map<string, number>();
    const ids = (await db.trades.orderBy("sessionId").uniqueKeys()) as string[];
    for (const id of ids) counts.set(id, await db.trades.where("sessionId").equals(id).count());
    return counts;
  }, []);
}

/** undefined = loading, null = not found. */
export function useTrade(id: string | undefined): Trade | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.trades.get(id)) ?? null) : null), [id]);
}

/** Distinct setup names (for the combobox). */
export function useSetupNames(): string[] | undefined {
  return useLiveQuery(async () => ((await db.trades.orderBy("setup").uniqueKeys()) as string[]).filter(Boolean), []);
}

/** Distinct mistake values used on any trade (preset ids and custom text), for the mistakes picker. */
export function useMistakeValues(): string[] | undefined {
  return useLiveQuery(async () => {
    const set = new Set<string>();
    await db.trades.each((t) => {
      for (const m of t.mistakes ?? []) set.add(m);
    });
    return [...set].sort();
  }, []);
}

export function useAttachments(tradeId: string | undefined): Attachment[] | undefined {
  return useLiveQuery(
    async (): Promise<Attachment[]> =>
      tradeId ? db.attachments.where("tradeId").equals(tradeId).sortBy("createdAt") : [],
    [tradeId],
  );
}

export async function nextTradeNumber(sessionId: string): Promise<number> {
  const last = await db.trades.where("[sessionId+tradeNumber]").between([sessionId, 0], [sessionId, Infinity]).last();
  return (last?.tradeNumber ?? 0) + 1;
}

export async function getTrade(id: string): Promise<Trade | undefined> {
  return db.trades.get(id);
}

/**
 * Insert (assigning the next number in the session) or update. Returns the stored trade.
 * The plan is frozen / logged here (see applyPlanOnSave), so every save path goes through the same rules.
 * Saving an existing trade that was deleted meanwhile (another tab) throws RecordNotFoundError instead of silently recreating it.
 */
export async function saveTrade(trade: Trade, opts: { isNew: boolean; freezePlan?: boolean }): Promise<Trade> {
  return db.transaction("rw", db.trades, async () => {
    const now = nowIso();
    const previous = opts.isNew ? undefined : await db.trades.get(trade.id);
    if (!opts.isNew && !previous) throw new RecordNotFoundError("trade");
    const stored: Trade = { ...applyPlanOnSave(trade, previous, now, { freezePlan: opts.freezePlan }), updatedAt: now };
    if (opts.isNew) stored.tradeNumber = await nextTradeNumber(trade.sessionId);
    await db.trades.put(stored);
    return stored;
  });
}

/** Copies a trade and returns the id of the copy. Throws RecordNotFoundError when the source is gone. */
export async function duplicateTrade(id: string): Promise<string> {
  const src = await db.trades.get(id);
  if (!src) throw new RecordNotFoundError("trade");
  // A duplicate is a plain trade: it never inherits or freezes a plan (see applyPlanOnSave).
  const copy: Trade = { ...src, id: newId(), createdAt: nowIso(), updatedAt: nowIso() };
  const stored = await saveTrade(copy, { isNew: true, freezePlan: false });
  return stored.id;
}

export async function deleteTrades(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.transaction("rw", db.trades, db.attachments, async () => {
    await db.attachments.where("tradeId").anyOf(ids).delete();
    await db.trades.bulkDelete(ids);
  });
}

/**
 * Stores a screenshot. The 15 MB limit applies to the original; the image is then compressed (it falls back to the original on any failure).
 * Throws ImageRejectedError for a non-image or an image over 15 MB, RecordNotFoundError when the trade is gone.
 */
export async function addAttachment(tradeId: string, blob: Blob, caption?: string, stage?: AttachmentStage): Promise<Attachment> {
  assertAttachable(blob);
  // Compression is async work outside IndexedDB, so it runs before the transaction opens.
  const stored = await compressImage(blob);
  return db.transaction("rw", db.trades, db.attachments, async () => {
    if ((await db.trades.where("id").equals(tradeId).count()) === 0) throw new RecordNotFoundError("trade");
    const att: Attachment = { id: newId(), tradeId, blob: stored, mimeType: stored.type || "image/png", caption, ...(stage ? { stage } : {}), createdAt: nowIso() };
    await db.attachments.add(att);
    return att;
  });
}

export async function removeAttachment(id: string): Promise<void> {
  await db.attachments.delete(id);
}

/**
 * Dexie's update() resolves 0 both for a missing key and for a value that is already stored, so its count is not an
 * existence check. Existence is verified with get() inside the same transaction as the write.
 */
export async function updateAttachmentCaption(id: string, caption: string): Promise<void> {
  await db.transaction("rw", db.attachments, async () => {
    if (!(await db.attachments.get(id))) throw new RecordNotFoundError("screenshot");
    await db.attachments.update(id, { caption, updatedAt: nowIso() });
  });
}

/** Tags a screenshot as the entry or the result one, or clears the tag (untagged). */
export async function updateAttachmentStage(id: string, stage: AttachmentStage | undefined): Promise<void> {
  await db.transaction("rw", db.attachments, async () => {
    if (!(await db.attachments.get(id))) throw new RecordNotFoundError("screenshot");
    await db.attachments.update(id, { stage, updatedAt: nowIso() });
  });
}

/** The screenshot shown as the card image of a trade: the result one when it exists, otherwise the first. */
export async function getCoverAttachment(tradeId: string): Promise<Attachment | undefined> {
  return coverOf(await db.attachments.where("tradeId").equals(tradeId).toArray());
}

/** First screenshot of a trade (oldest first), or undefined. Loaded on demand, e.g. by the gallery cards. */
export async function getFirstAttachment(tradeId: string): Promise<Attachment | undefined> {
  const list = await db.attachments.where("tradeId").equals(tradeId).sortBy("createdAt");
  return list[0];
}
