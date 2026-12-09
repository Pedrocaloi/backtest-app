"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/shared/db/db";
import { newId, nowIso } from "@/shared/lib/id";
import { DEFAULT_SETTINGS, type AppSettings, type BacktestSession } from "../domain/types";

/** undefined while loading. */
export function useSessions(): BacktestSession[] | undefined {
  return useLiveQuery(() => db.sessions.orderBy("createdAt").reverse().toArray(), []);
}

/** undefined = loading, null = not found. */
export function useSession(id: string | undefined): BacktestSession | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.sessions.get(id)) ?? null) : null), [id]);
}

export async function saveSession(session: BacktestSession): Promise<void> {
  await db.sessions.put({ ...session, updatedAt: nowIso() });
}

/** Copies a session (rules, risk, checklist) without its trades. */
export async function duplicateSession(id: string): Promise<string | null> {
  const src = await db.sessions.get(id);
  if (!src) return null;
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
  return copyId;
}

export async function setSessionStatus(id: string, status: BacktestSession["status"]): Promise<void> {
  await db.sessions.update(id, { status, updatedAt: nowIso() });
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
