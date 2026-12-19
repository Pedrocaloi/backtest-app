import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/shared/db/db";
import { makeSession, makeTrade } from "@/test/fixtures";
import { DEMO_SESSION_IDS } from "../domain/demo";
import { loadDemoData, removeDemoData } from "./data-ops";

const MINE = "mine-mocked";

async function seedUserMockSession() {
  await db.sessions.put(makeSession({ id: MINE, name: "My test session", tags: ["mocked-data"], isDemo: false }));
  await db.trades.put(makeTrade({ id: "mine-trade", sessionId: MINE }));
  await db.attachments.put({ id: "mine-shot", tradeId: "mine-trade", blob: new Blob(["x"], { type: "image/png" }), mimeType: "image/png", createdAt: "2025-01-01T00:00:00.000Z" });
}

async function expectUserDataIntact() {
  expect(await db.sessions.get(MINE)).toBeDefined();
  expect(await db.trades.get("mine-trade")).toBeDefined();
  expect(await db.attachments.get("mine-shot")).toBeDefined();
}

describe("demo data operations with the real database", () => {
  beforeEach(async () => {
    await Promise.all([db.sessions.clear(), db.trades.clear(), db.attachments.clear()]);
    await seedUserMockSession();
  });

  it("loading demo data keeps a user session that is only tagged as mock data", async () => {
    await loadDemoData();
    await loadDemoData(); // twice: the demo set is replaced, never duplicated
    await expectUserDataIntact();
    const ids = (await db.sessions.toArray()).map((s) => s.id);
    expect(ids.filter((id) => (DEMO_SESSION_IDS as readonly string[]).includes(id))).toHaveLength(DEMO_SESSION_IDS.length);
  });

  it("removing demo data deletes the demo sessions and keeps the tagged user session, its trade and its screenshot", async () => {
    await loadDemoData();
    const removed = await removeDemoData();
    expect(removed).toBe(DEMO_SESSION_IDS.length);
    expect((await db.sessions.toArray()).map((s) => s.id)).toEqual([MINE]);
    await expectUserDataIntact();
    expect(await db.trades.count()).toBe(1);
  });
});
