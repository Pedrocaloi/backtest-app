import { readFileSync } from "node:fs";
import path from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { InvalidBackupError, SessionFileError, type SessionFileProblem } from "@/shared/lib/app-errors";
import { classifyError } from "@/shared/lib/classify-error";
import { makeSession, makeTrade } from "@/test/fixtures";
import { buildBackup, serializeBackup } from "../domain/backup";
import { buildSessionFile } from "../domain/session-file";
import { fixtureInput, pseudoBytes } from "../test-fixtures/session-fixtures";
import { buildSessionArchive, readImportFile, type ImportBundle, type RarEngine, type ReadDeps } from "./session-archive";

const wasm = readFileSync(path.resolve(import.meta.dirname, "../../../../public/vendor/unrar.wasm"));
const fixture = (name: string) => new Uint8Array(readFileSync(path.resolve(import.meta.dirname, "../test-fixtures", name)));

/** Node has no fetch for the wasm, so the tests hand it over directly. The CJS build of the library is the one Node can load. */
const deps: ReadDeps = {
  loadRar: async (): Promise<RarEngine> => {
    const { createExtractorFromData } = await import("node-unrar-js");
    const wasmBinary = wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer;
    return (data) => createExtractorFromData({ wasmBinary, data });
  },
};

async function expectFailure(promise: Promise<unknown>, code: SessionFileProblem): Promise<SessionFileError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SessionFileError);
  expect((error as SessionFileError).code).toBe(code);
  return error as SessionFileError;
}

async function bytesOf(bundle: ImportBundle) {
  return Object.fromEntries(await Promise.all(bundle.attachments.map(async (a) => [a.id, new Uint8Array(await a.blob.arrayBuffer())] as const)));
}

/** The bundle has exactly what the fixture input has, image bytes included. */
async function expectFixtureContent(bundle: ImportBundle) {
  const input = fixtureInput();
  expect(bundle.sessions).toEqual(input.sessions);
  expect(bundle.trades).toEqual(input.trades);
  expect(bundle.customInstruments.map((i) => i.symbol)).toEqual(["XYZ"]);
  expect(bundle.warnings).toEqual([]);
  expect(bundle.attachments.map((a) => a.id)).toEqual(input.attachments.map((a) => a.id));
  const bytes = await bytesOf(bundle);
  for (const a of input.attachments) {
    expect(bytes[a.id], a.id).toEqual(a.bytes);
    const read = bundle.attachments.find((x) => x.id === a.id)!;
    expect(read.mimeType).toBe(a.mimeType);
    expect(read.blob.type).toBe(a.mimeType);
    expect(read.stage).toBe(a.stage);
    expect(read.caption).toBe(a.caption);
    expect(read.createdAt).toBe(a.createdAt);
    expect(read.updatedAt).toBe(a.updatedAt);
  }
}

/** The files of a session archive, to build variations of it. */
function entriesOf(zip: Uint8Array): Record<string, Uint8Array> {
  return unzipSync(zip);
}

const store = (files: Record<string, Uint8Array>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, data]) => [name, [data, { level: name.endsWith(".json") ? 6 : 0 }]])) as Parameters<typeof zipSync>[0]);

function editData(zip: Uint8Array, edit: (data: Record<string, unknown>) => void): Uint8Array {
  const files = entriesOf(zip);
  const data = JSON.parse(strFromU8(files["data.json"]));
  edit(data);
  files["data.json"] = strToU8(JSON.stringify(data));
  return store(files);
}

describe("session file: build and read back", () => {
  const zip = buildSessionArchive(fixtureInput());

  it("gives the same sessions, trades, instruments and image bytes", async () => {
    await expectFixtureContent(await readImportFile(zip, deps));
    const bundle = await readImportFile(zip, deps);
    expect(bundle.source).toBe("zip");
    expect(bundle.exportedAt).toBe("2025-03-15T12:00:00.000Z");
    expect(bundle.settings).toBeNull();
    expect(bundle.unreadableAttachmentIds.size).toBe(0);
  });

  it("stores data.json compressed and images as they are, with safe paths", () => {
    const files = entriesOf(zip);
    expect(Object.keys(files).sort()).toEqual([
      "data.json",
      "images/cafe-es-breakout-1-v2-0/1-entry-abc123en.png",
      "images/cafe-es-breakout-1-v2-0/1-result-abc123re.png",
      "images/cafe-es-breakout-1-v2-0/2-shot-jpgwitho.jpg",
      "images/gold-london-ny-forward-sim/1-entry-webpgold.webp",
    ]);
    // Stored entries make the archive about as big as its contents; deflating the (random) images would not.
    const imageBytes = Object.entries(files).filter(([n]) => n !== "data.json").reduce((sum, [, d]) => sum + d.length, 0);
    expect(zip.length).toBeGreaterThan(imageBytes);
    expect(zip.length).toBeLessThan(imageBytes + 4000);
    const compressionOf = (name: string) => {
      const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
      let offset = view.getUint32(zip.length - 22 + 16, true);
      for (;;) {
        const nameLength = view.getUint16(offset + 28, true);
        const entry = strFromU8(zip.subarray(offset + 46, offset + 46 + nameLength));
        if (entry === name) return view.getUint16(offset + 10, true);
        offset += 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
      }
    };
    expect(compressionOf("data.json")).toBe(8);
    expect(compressionOf("images/gold-london-ny-forward-sim/1-entry-webpgold.webp")).toBe(0);
  });
});

describe("reading ZIP files", () => {
  const zip = buildSessionArchive(fixtureInput());

  it("finds data.json inside a folder (a re-compressed export) and reads images relative to it", async () => {
    const nested = store(Object.fromEntries(Object.entries(entriesOf(zip)).map(([name, data]) => [`gold-export/${name}`, data])));
    await expectFixtureContent(await readImportFile(nested, deps));
    const deeper = store(Object.fromEntries(Object.entries(entriesOf(zip)).map(([name, data]) => [`a/b/${name}`, data])));
    await expectFixtureContent(await readImportFile(deeper, deps));
  });

  it("accepts backslashes as separators, in entry names and in the paths listed in data.json", async () => {
    const files = entriesOf(editData(zip, (data) => {
      for (const a of data.attachments as { file: string }[]) a.file = a.file.replace(/\//g, "\\");
    }));
    const backslashed = store(Object.fromEntries(Object.entries(files).map(([name, data]) => [`gold-export\\${name.replace(/\//g, "\\")}`, data])));
    await expectFixtureContent(await readImportFile(backslashed, deps));
  });

  it("ignores macOS leftovers and files it was not asked for", async () => {
    const files = entriesOf(zip);
    const noisy = store({ ...files, "__MACOSX/._data.json": strToU8("garbage"), "__MACOSX/data.json": strToU8("garbage"), "notes.txt": strToU8("x"), "images/unlisted.png": pseudoBytes(7, 20) });
    await expectFixtureContent(await readImportFile(noisy, deps));
  });

  it("skips a screenshot whose image is missing, with a warning, and keeps its trade", async () => {
    const files = entriesOf(zip);
    delete files["images/cafe-es-breakout-1-v2-0/2-shot-jpgwitho.jpg"];
    const bundle = await readImportFile(store(files), deps);
    expect(bundle.trades).toHaveLength(3);
    expect(bundle.attachments.map((a) => a.id)).toEqual(["AbC-123-entry", "AbC-123-result", "webp-gold"]);
    expect([...bundle.unreadableAttachmentIds]).toEqual(["jpg-without-stage"]);
    expect(bundle.warnings).toHaveLength(1);
    expect(bundle.warnings[0]).toMatch(/^Skipped 1 screenshot listed in the file but missing from the archive \(trade 2: images\/cafe-es-breakout-1-v2-0\/2-shot-jpgwitho\.jpg\)/);
  });

  it("skips images that the app would not attach (not an image, over 15 MB)", async () => {
    const notImage = editData(zip, (data) => {
      (data.attachments as { mimeType: string }[])[0].mimeType = "text/plain";
    });
    const a = await readImportFile(notImage, deps);
    expect(a.attachments).toHaveLength(3);
    expect(a.warnings[0]).toMatch(/^Skipped 1 file that is not an image/);

    const files = entriesOf(zip);
    files["images/gold-london-ny-forward-sim/1-entry-webpgold.webp"] = new Uint8Array(15 * 1024 * 1024 + 1);
    const b = await readImportFile(store(files), deps);
    expect(b.attachments.map((x) => x.id)).not.toContain("webp-gold");
    expect(b.warnings[0]).toMatch(/^Skipped 1 screenshot larger than 15 MB/);
    expect(b.unreadableAttachmentIds.has("webp-gold")).toBe(true);
  });
});

/** Position of `needle` inside `haystack`, to flip a byte of one stored entry. */
function find(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

describe("checksums of ZIP entries", () => {
  it("skips a screenshot whose bytes changed, keeps the rest, and never lists it as readable", async () => {
    const zip = buildSessionArchive(fixtureInput());
    const image = fixtureInput().attachments[2].bytes; // jpg-without-stage, stored uncompressed
    const at = find(zip, image.subarray(0, 16));
    expect(at).toBeGreaterThan(0);
    const broken = zip.slice();
    broken[at + 5] ^= 0xff;
    const bundle = await readImportFile(broken, deps);
    expect(bundle.attachments.map((a) => a.id)).toEqual(["AbC-123-entry", "AbC-123-result", "webp-gold"]);
    expect([...bundle.unreadableAttachmentIds]).toEqual(["jpg-without-stage"]);
    expect(bundle.trades).toHaveLength(3);
    expect(bundle.warnings).toEqual(["Skipped 1 screenshot whose data is damaged (the checksum does not match). Their trades are still imported."]);
  });

  it("treats a data.json that does not match its checksum as a damaged file", async () => {
    const files = entriesOf(buildSessionArchive(fixtureInput()));
    const zip = zipSync({ ...Object.fromEntries(Object.entries(files).map(([n, d]) => [n, [d, { level: 0 }]])) } as Parameters<typeof zipSync>[0]);
    const at = find(zip, strToU8("Café ES breakout"));
    expect(at).toBeGreaterThan(0);
    const broken = zip.slice();
    broken[at] = "X".charCodeAt(0); // still valid JSON, different content
    await expectFailure(readImportFile(broken, deps), "damaged");
  });
});

describe("reading failures", () => {
  const zip = buildSessionArchive(fixtureInput());

  it("a file that is neither an archive nor a backup", async () => {
    await expectFailure(readImportFile(strToU8("just some notes"), deps), "not-archive");
    await expectFailure(readImportFile(new Uint8Array(), deps), "not-archive");
    await expectFailure(readImportFile(pseudoBytes(5, 500), deps), "not-archive");
  });

  it("a damaged archive", async () => {
    await expectFailure(readImportFile(zip.slice(0, Math.floor(zip.length / 2)), deps), "damaged");
    const rar = fixture("session-flat.rar");
    await expectFailure(readImportFile(rar.slice(0, Math.floor(rar.length / 2)), deps), "damaged");
  });

  it("a password-protected archive", async () => {
    const encrypted = zip.slice();
    const view = new DataView(encrypted.buffer);
    view.setUint16(view.getUint32(encrypted.length - 22 + 16, true) + 8, 1, true);
    await expectFailure(readImportFile(encrypted, deps), "password");
    await expectFailure(readImportFile(fixture("session-password.rar"), deps), "password");
  });

  it("an archive without data.json", async () => {
    const files = entriesOf(zip);
    delete files["data.json"];
    await expectFailure(readImportFile(store(files), deps), "no-data");
    await expectFailure(readImportFile(zipSync({}), deps), "no-data");
  });

  it("a file from a newer version, and one with invalid data", async () => {
    const future = await expectFailure(readImportFile(editData(zip, (d) => (d.version = 2)), deps), "newer-version");
    expect(future.problem).toMatch(/version 2/);
    const invalid = await expectFailure(
      readImportFile(editData(zip, (d) => ((d.trades as { direction: string }[])[0].direction = "sideways")), deps),
      "invalid-data",
    );
    expect(invalid.problem).toMatch(/^Trade 1 · /);
    await expectFailure(readImportFile(editData(zip, (d) => (d.kind = "other")), deps), "invalid-data");
  });

  it("every case has its own title and advice in the failure dialog", () => {
    const titles = (["not-archive", "damaged", "password", "no-data", "newer-version", "invalid-data"] as const).map((code) => {
      const c = classifyError(new SessionFileError(code, "Trade 1 · Direction: Pick an option"));
      expect(c.kind).toBe("session-file");
      expect(c.advice).toMatch(/Nothing was imported or changed/);
      expect(c.detail).toBe("Trade 1 · Direction: Pick an option");
      return c.title;
    });
    expect(new Set(titles).size).toBe(6);
  });
});

describe("reading RAR files", () => {
  it("reads a RAR made with WinRAR, with the content at the top level", async () => {
    const bundle = await readImportFile(fixture("session-flat.rar"), deps);
    expect(bundle.source).toBe("rar");
    await expectFixtureContent(bundle);
  });

  it("reads a RAR whose content is inside a folder", async () => {
    const bundle = await readImportFile(fixture("session-in-folder.rar"), deps);
    expect(bundle.source).toBe("rar");
    await expectFixtureContent(bundle);
  });

  it("ships the same wasm that node-unrar-js does", () => {
    const packaged = readFileSync(path.resolve(import.meta.dirname, "../../../../node_modules/node-unrar-js/esm/js/unrar.wasm"));
    expect(Buffer.compare(wasm, packaged)).toBe(0);
  });
});

describe("reading JSON backups", () => {
  const input = fixtureInput();
  const backup = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      ...JSON.parse(
        serializeBackup(
          buildBackup({
            exportedAt: "2025-03-10T00:00:00.000Z",
            sessions: [...input.sessions],
            trades: [...input.trades],
            customInstruments: [],
            settings: null,
            attachments: [{ id: "a1", tradeId: "trade-1", mimeType: "image/png", dataBase64: "AAEC" }],
          }),
        ),
      ),
      ...over,
    });

  it("converts a backup to the same model", async () => {
    const bundle = await readImportFile(strToU8(backup()), deps);
    expect(bundle.source).toBe("json");
    expect(bundle.sessions).toEqual(input.sessions);
    expect(bundle.trades).toEqual(input.trades);
    expect(Array.from((await bytesOf(bundle)).a1)).toEqual([0, 1, 2]);
    expect(bundle.attachments[0].createdAt).toBeUndefined(); // an old backup: no time, so it never counts as newer
  });

  it("explains a backup that is invalid, foreign or from a newer version", async () => {
    const wrong = await readImportFile(strToU8(backup({ app: "other" })), deps).catch((e: unknown) => e);
    expect(wrong).toBeInstanceOf(InvalidBackupError);
    const bad = await readImportFile(strToU8(backup({ sessions: [{}] })), deps).catch((e: unknown) => e);
    expect(bad).toBeInstanceOf(InvalidBackupError);
    await expectFailure(readImportFile(strToU8(backup({ version: 9 })), deps), "newer-version");
  });
});

describe("a session file of a real session shape", () => {
  it("survives a round trip with a trade that has every optional field the app writes", async () => {
    const session = makeSession({ id: "x", name: "Full", kind: "forward", forward: { accountType: "sim", broker: "ATAS" } });
    const trade = makeTrade({ id: "tx", sessionId: "x", plannedEntryPrice: 4999.5, mistakes: ["my-own"], tags: ["a"], notes: "multi\nline" });
    const built = buildSessionFile({ sessions: [session], trades: [trade], attachments: [], customInstruments: [], exportedAt: "x" });
    const bundle = await readImportFile(buildSessionArchive({ sessions: [session], trades: [trade], attachments: [], customInstruments: [], exportedAt: "x" }), deps);
    expect(bundle.sessions).toEqual(built.data.sessions);
    expect(bundle.trades).toEqual([trade]);
  });
});
