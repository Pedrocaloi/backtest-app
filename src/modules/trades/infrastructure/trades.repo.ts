"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/shared/db/db";
import { newId, nowIso } from "@/shared/lib/id";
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
 */
export async function saveTrade(trade: Trade, opts: { isNew: boolean; freezePlan?: boolean }): Promise<Trade> {
  return db.transaction("rw", db.trades, async () => {
    const now = nowIso();
    const previous = opts.isNew ? undefined : await db.trades.get(trade.id);
    const stored: Trade = { ...applyPlanOnSave(trade, previous, now, { freezePlan: opts.freezePlan }), updatedAt: now };
    if (opts.isNew) stored.tradeNumber = await nextTradeNumber(trade.sessionId);
    await db.trades.put(stored);
    return stored;
  });
}

export async function duplicateTrade(id: string): Promise<string | null> {
  const src = await db.trades.get(id);
  if (!src) return null;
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

export async function addAttachment(tradeId: string, blob: Blob, caption?: string, stage?: AttachmentStage): Promise<Attachment> {
  const att: Attachment = { id: newId(), tradeId, blob, mimeType: blob.type || "image/png", caption, ...(stage ? { stage } : {}), createdAt: nowIso() };
  await db.attachments.add(att);
  return att;
}

export async function removeAttachment(id: string): Promise<void> {
  await db.attachments.delete(id);
}

export async function updateAttachmentCaption(id: string, caption: string): Promise<void> {
  await db.attachments.update(id, { caption });
}

/** Tags a screenshot as the entry or the result one, or clears the tag (untagged). */
export async function updateAttachmentStage(id: string, stage: AttachmentStage | undefined): Promise<void> {
  await db.attachments.update(id, { stage });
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
