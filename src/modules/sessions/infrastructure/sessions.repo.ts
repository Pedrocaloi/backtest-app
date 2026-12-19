"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/shared/db/db";
import { RecordNotFoundError } from "@/shared/lib/app-errors";
import { newId, nowIso } from "@/shared/lib/id";
import { requestPersistentStorage } from "@/shared/lib/storage-persistence";
import { DEFAULT_SETTINGS, type AppSettings, type BacktestSession } from "../domain/types";

/** undefined while loading. */
export function useSessions(): BacktestSession[] | undefined {
  return useLiveQuery(() => db.sessions.orderBy("createdAt").reverse().toArray(), []);
}

/** undefined = loading, null = not found. */
export function useSession(id: string | undefined): BacktestSession | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.sessions.get(id)) ?? null) : null), [id]);
}

/** Saves a session. With `isNew: false`, a session deleted meanwhile (another tab) throws RecordNotFoundError instead of being recreated. */
export async function saveSession(session: BacktestSession, opts: { isNew?: boolean } = {}): Promise<void> {
  if (opts.isNew === false && (await db.sessions.get(session.id)) === undefined) throw new RecordNotFoundError("session");
  await db.sessions.put({ ...session, updatedAt: nowIso() });
  // Once there is something worth keeping, ask the browser not to evict it (SPEC-v6 section 6). Never blocks or fails the save.
  if (opts.isNew) void requestPersistentStorage();
}

/** Copies a session (rules, risk, checklist) without its trades. */
export async function duplicateSession(id: string): Promise<string> {
  const src = await db.sessions.get(id);
  if (!src) throw new RecordNotFoundError("session");
  const copyId = newId();
  const now = nowIso();
  await db.sessions.add({
    ...src,
    id: copyId,
    name: `${src.name} (copy)`,
    isDemo: false,
    status: "active",
    createdAt: now,
    updatedAt: now,
  });
  void requestPersistentStorage();
  return copyId;
}

export async function setSessionStatus(id: string, status: BacktestSession["status"]): Promise<void> {
  // update() resolves 0 for a missing key AND for an unchanged record, so existence is checked explicitly.
  await db.transaction("rw", db.sessions, async () => {
    if (!(await db.sessions.get(id))) throw new RecordNotFoundError("session");
    await db.sessions.update(id, { status, updatedAt: nowIso() });
  });
}

/** Deleting a session cascades to its trades and their attachments in one transaction. */
export async function deleteSession(id: string): Promise<void> {
  await db.transaction("rw", db.sessions, db.trades, db.attachments, async () => {
    const tradeIds = (await db.trades.where("sessionId").equals(id).primaryKeys()) as string[];
    if (tradeIds.length > 0) await db.attachments.where("tradeId").anyOf(tradeIds).delete();
    await db.trades.where("sessionId").equals(id).delete();
    await db.sessions.delete(id);
  });
}

export function useSettings(): AppSettings | undefined {
  return useLiveQuery(async () => ({ ...DEFAULT_SETTINGS, ...((await db.settings.get("app")) ?? {}) }), []);
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<void> {
  const current = { ...DEFAULT_SETTINGS, ...((await db.settings.get("app")) ?? {}) };
  await db.settings.put({ ...current, ...patch, id: "app" });
}
