import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/shared/db/db";
import { deleteSession } from "@/modules/sessions/infrastructure/sessions.repo";
import { updateAttachmentCaption } from "@/modules/trades/infrastructure/trades.repo";
import type { Attachment } from "@/modules/trades/domain/types";
import { ImportChangedError } from "@/shared/lib/app-errors";
import { buildBackup, serializeBackup } from "../domain/backup";
import { fixtureInput, pseudoBytes } from "../test-fixtures/session-fixtures";
import { readImportFile, type ImportBundle, type RarEngine, type ReadDeps } from "./session-archive";
import { applyBundle, exportSessionsFile, importSessionFile, previewImport } from "./session-transfer";
import { importBackup } from "./data-ops";

const wasm = readFileSync(path.resolve(import.meta.dirname, "../../../../public/vendor/unrar.wasm"));
const deps: ReadDeps = {
  loadRar: async (): Promise<RarEngine> => {
    const { createExtractorFromData } = await import("node-unrar-js");
    const wasmBinary = wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer;
    return (data) => createExtractorFromData({ wasmBinary, data });
  },
};

const input = fixtureInput();

async function seed() {
  await db.sessions.bulkPut(input.sessions);
  await db.trades.bulkPut(input.trades);
  await db.instruments.bulkPut(input.customInstruments);
  await db.attachments.bulkPut(
    input.attachments.map<Attachment>((a) => ({
      id: a.id,
      tradeId: a.tradeId,
      blob: new Blob([a.bytes as unknown as BlobPart], { type: a.mimeType }),
      mimeType: a.mimeType,
      caption: a.caption,
      ...(a.stage ? { stage: a.stage } : {}),
      createdAt: a.createdAt,
      ...(a.updatedAt ? { updatedAt: a.updatedAt } : {}),
    })),
  );
}

async function clearAll() {
  await Promise.all([db.sessions.clear(), db.trades.clear(), db.attachments.clear(), db.instruments.clear(), db.settings.clear()]);
}

async function exportBundle(ids: string[]): Promise<ImportBundle> {
  const file = await exportSessionsFile(ids);
  return readImportFile(new Uint8Array(await file.blob.arrayBuffer()), deps);
}

async function imageBytes(id: string) {
  return new Uint8Array(await (await db.attachments.get(id))!.blob.arrayBuffer());
}

beforeEach(clearAll);

describe("export, delete, import", () => {
  it("brings a session back with its trades, screenshots and image bytes", async () => {
    await seed();
    const file = await exportSessionsFile(["session-1"]);
    expect(file.fileName).toMatch(/^cafe-es-breakout-1-v2-0-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(file.blob.type).toBe("application/zip");
    const bundle = await readImportFile(new Uint8Array(await file.blob.arrayBuffer()), deps);
    expect(bundle.sessions.map((s) => s.id)).toEqual(["session-1"]);
    expect(bundle.customInstruments).toEqual([]); // session 1 uses no custom instrument

    await deleteSession("session-1");
    expect(await db.trades.where("sessionId").equals("session-1").count()).toBe(0);
    expect(await db.attachments.count()).toBe(1); // only the one of session 2 is left

    const preview = await previewImport(bundle);
    expect(preview.totals.added).toMatchObject({ sessions: 1, trades: 2, screenshots: 3 });
    expect(await db.sessions.count()).toBe(1); // a preview stores nothing

    const outcome = await importSessionFile(bundle);
    expect(outcome.totals.added).toMatchObject({ sessions: 1, trades: 2, screenshots: 3 });
    expect(await db.sessions.get("session-1")).toEqual(input.sessions[0]);
    expect((await db.trades.where("sessionId").equals("session-1").toArray()).map((t) => t.id).sort()).toEqual(["trade-1", "trade-2"]);
    for (const a of input.attachments.filter((x) => x.tradeId !== "trade-3")) {
      expect(await imageBytes(a.id), a.id).toEqual(a.bytes);
      const stored = (await db.attachments.get(a.id))!;
      expect(stored.mimeType).toBe(a.mimeType);
      expect(stored.stage).toBe(a.stage);
      expect(stored.updatedAt).toBe(a.updatedAt);
    }
  });

  it("exports several sessions with the custom instrument they use", async () => {
    await seed();
    const file = await exportSessionsFile(["session-1", "session-2"]);
    expect(file.fileName).toMatch(/^sessions-\d{4}-\d{2}-\d{2}\.zip$/);
    const bundle = await readImportFile(new Uint8Array(await file.blob.arrayBuffer()), deps);
    expect(bundle.customInstruments.map((i) => i.symbol)).toEqual(["XYZ"]);
    await clearAll();
    await importSessionFile(bundle);
    expect(await db.instruments.get("XYZ")).toBeDefined();
    expect(await db.attachments.count()).toBe(4);
  });

  it("the preview already shows the warnings found while reading the file", async () => {
    await seed();
    const bundle = await exportBundle(["session-1"]);
    const warning = "Skipped 1 screenshot whose data is damaged.";
    const preview = await previewImport({ ...bundle, warnings: [warning] });
    expect(preview.warnings).toEqual([warning]);
    expect((await importSessionFile({ ...bundle, warnings: [warning] })).warnings).toEqual([warning]); // not repeated
  });

  it("refuses to export sessions that no longer exist", async () => {
    await expect(exportSessionsFile(["gone"])).rejects.toMatchObject({ name: "RecordNotFoundError" });
  });
});

describe("the newest version wins", () => {
  it("updates a trade closed on the other computer, a caption edited there, and keeps what is newer here", async () => {
    await seed();
    const other = await exportBundle(["session-1"]);
    // The other computer closed trade 2 and re-captioned a screenshot later than anything stored here.
    const later = "2025-04-01T00:00:00.000Z";
    const closed = { ...other.trades.find((t) => t.id === "trade-2")!, exits: [{ price: 5010, contracts: 1 }], updatedAt: later };
    other.trades = other.trades.map((t) => (t.id === "trade-2" ? closed : t));
    other.attachments = other.attachments.map((a) => (a.id === "jpg-without-stage" ? { ...a, caption: "Closed at target", updatedAt: later } : a));
    // Here trade 1 was edited after the file was made.
    await db.trades.update("trade-1", { notes: "edited here", updatedAt: "2025-05-01T00:00:00.000Z" });

    const outcome = await importSessionFile(other);
    expect(outcome.totals.updated).toMatchObject({ trades: 1, screenshots: 1 });
    expect(outcome.totals.keptHere.trades).toBe(1); // trade 1: newer here
    expect((await db.trades.get("trade-2"))!.exits).toEqual([{ price: 5010, contracts: 1 }]);
    expect((await db.attachments.get("jpg-without-stage"))!.caption).toBe("Closed at target");
    expect((await db.trades.get("trade-1"))!.notes).toBe("edited here"); // the file's copy is older
    expect(await db.attachments.count()).toBe(4); // nothing deleted
  });

  it("a caption edit sets updatedAt, so it wins on the other computer", async () => {
    await seed();
    await updateAttachmentCaption("AbC-123-entry", "edited here");
    const edited = (await db.attachments.get("AbC-123-entry"))!;
    expect(edited.updatedAt).toBeDefined();
    const bundle = await exportBundle(["session-1"]);
    expect(bundle.attachments.find((a) => a.id === "AbC-123-entry")!.updatedAt).toBe(edited.updatedAt);
  });

  it("the JSON backup merge updates a trade that was closed on the other computer", async () => {
    await seed();
    const closed = { ...input.trades[1], exits: [{ price: 5003, contracts: 1 }], updatedAt: "2025-04-01T00:00:00.000Z" };
    const backup = buildBackup({
      exportedAt: "2025-04-01T00:00:00.000Z",
      sessions: [...input.sessions],
      trades: [input.trades[0], closed, input.trades[2]],
      customInstruments: [],
      settings: null,
      attachments: [],
    });
    const parsed = JSON.parse(serializeBackup(backup));
    const summary = await importBackup(parsed, "merge");
    expect(summary.totals.updated.trades).toBe(1);
    expect((await db.trades.get("trade-2"))!.exits).toEqual([{ price: 5003, contracts: 1 }]);
    expect(await db.attachments.count()).toBe(4);
  });
});

describe("replace", () => {
  it("makes the session exactly as in the file, deleting what exists only here", async () => {
    await seed();
    const fileBundle = await exportBundle(["session-1"]);
    // Extra data created here after the file was made.
    await db.trades.put({ ...input.trades[0], id: "only-here", tradeNumber: 3 });
    await db.attachments.put({ id: "shot-only-here", tradeId: "only-here", blob: new Blob([pseudoBytes(8, 10) as unknown as BlobPart], { type: "image/png" }), mimeType: "image/png", createdAt: "2025-03-01T00:00:00.000Z" });

    const preview = await previewImport(fileBundle, new Set(["session-1"]));
    expect(preview.sessions[0].deleted).toEqual({ trades: 1, screenshots: 1 });
    expect(await db.trades.get("only-here")).toBeDefined();

    const outcome = await importSessionFile(fileBundle, new Set(["session-1"]));
    expect(outcome.totals.deleted).toEqual({ trades: 1, screenshots: 1 });
    expect(await db.trades.get("only-here")).toBeUndefined();
    expect(await db.attachments.get("shot-only-here")).toBeUndefined();
    expect(await db.trades.where("sessionId").equals("session-2").count()).toBe(1); // other sessions untouched
    expect(await db.attachments.count()).toBe(4);
  });
});

describe("replace refuses to go beyond what was confirmed", () => {
  it("writes nothing when more would be deleted or overwritten than the preview showed", async () => {
    await seed();
    const fileBundle = await exportBundle(["session-1"]);
    const replace = new Set(["session-1"]);
    const confirmed = (await previewImport(fileBundle, replace)).totals;
    expect(confirmed.deleted).toEqual({ trades: 0, screenshots: 0 });
    // After the preview: a trade is added here, and an existing one is edited here (newer than the file).
    await db.trades.put({ ...input.trades[0], id: "late-trade", tradeNumber: 3 });
    await db.trades.update("trade-1", { notes: "edited after the preview", updatedAt: "2099-01-01T00:00:00.000Z" });
    const before = await db.trades.toArray();

    await expect(importSessionFile(fileBundle, replace, { deleted: confirmed.deleted, overwritten: confirmed.overwritten })).rejects.toBeInstanceOf(ImportChangedError);
    expect(await db.trades.toArray()).toEqual(before);
    expect(await db.trades.get("late-trade")).toBeDefined();

    // The refreshed preview shows both, and importing with that confirmation goes through.
    const fresh = (await previewImport(fileBundle, replace)).totals;
    expect(fresh.deleted.trades).toBe(1);
    expect(fresh.overwritten.trades).toBe(1);
    await importSessionFile(fileBundle, replace, { deleted: fresh.deleted, overwritten: fresh.overwritten });
    expect(await db.trades.get("late-trade")).toBeUndefined();
    expect((await db.trades.get("trade-1"))!.updatedAt).not.toBe("2099-01-01T00:00:00.000Z");
  });
});

describe("one transaction", () => {
  it("applies completely or not at all", async () => {
    await seed();
    const bundle = await exportBundle(["session-1", "session-2"]);
    await clearAll();
    // An image that cannot be stored makes the last write fail, after sessions and trades were written.
    bundle.attachments[bundle.attachments.length - 1] = { ...bundle.attachments[bundle.attachments.length - 1], blob: (() => 1) as unknown as Blob };
    await expect(importSessionFile(bundle)).rejects.toThrow();
    expect(await db.sessions.count()).toBe(0);
    expect(await db.trades.count()).toBe(0);
    expect(await db.attachments.count()).toBe(0);
    expect(await db.instruments.count()).toBe(0);
  });

  it("plans again from what is stored when it applies, because data can change while the preview is open", async () => {
    await seed();
    const bundle = await exportBundle(["session-1"]);
    await clearAll();
    const stale = await previewImport(bundle);
    expect(stale.totals.added.trades).toBe(2);
    await seed(); // another tab imported the same data meanwhile
    const outcome = await db.transaction("rw", [db.sessions, db.trades, db.attachments, db.instruments], () => applyBundle(bundle));
    expect(outcome.totals.added).toMatchObject({ sessions: 0, trades: 0, screenshots: 0 });
    expect(await db.trades.count()).toBe(3);
  });
});

describe("trade numbers across two computers", () => {
  it("importing A into B and B into A gives the same numbers on both", async () => {
    const make = (id: string, number: number, createdAt: string) => ({ ...input.trades[0], id, sessionId: "session-1", tradeNumber: number, createdAt, updatedAt: createdAt });
    const a = [make("a1", 1, "2025-03-01T09:00:00.000Z"), make("a2", 2, "2025-03-01T11:00:00.000Z")];
    const b = [make("b1", 1, "2025-03-01T10:00:00.000Z"), make("b2", 2, "2025-03-01T12:00:00.000Z")];

    async function run(local: typeof a, remote: typeof a) {
      await clearAll();
      await db.sessions.put(input.sessions[0]);
      await db.trades.bulkPut(remote);
      const bundle = await exportBundle(["session-1"]);
      await clearAll();
      await db.sessions.put(input.sessions[0]);
      await db.trades.bulkPut(local);
      await importSessionFile(bundle);
      return Object.fromEntries((await db.trades.toArray()).map((t) => [t.id, t.tradeNumber]));
    }

    const inA = await run(a, b);
    const inB = await run(b, a);
    expect(inA).toEqual(inB);
    expect(new Set(Object.values(inA)).size).toBe(4);
    expect((await db.trades.get("b1"))!.updatedAt).toBe("2025-03-01T10:00:00.000Z");
  });
});
