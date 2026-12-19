import { describe, expect, it } from "vitest";
import { makeSession, makeTrade } from "@/test/fixtures";
import { CUSTOM_USED, FIXTURE_EXPORTED_AT, fixtureInput, pseudoBytes } from "../test-fixtures/session-fixtures";
import {
  archiveFolder,
  buildSessionFile,
  exportFileName,
  extensionForMime,
  findDataFile,
  isJunkEntry,
  normalizeArchivePath,
  parseSessionFile,
  slugify,
} from "./session-file";

const SAFE_PATH = /^[a-z0-9\-./]+$/;

describe("names and paths", () => {
  it("slugifies to lowercase ASCII", () => {
    expect(slugify("Café ES breakout #1 (v2.0)")).toBe("cafe-es-breakout-1-v2-0");
    expect(slugify("Gold London/NY — forward (sim)")).toBe("gold-london-ny-forward-sim");
    expect(slugify("日本語 ✓ ***")).toBe("session");
    expect(slugify("  --a--  ")).toBe("a");
    expect(slugify("x".repeat(100))).toHaveLength(40);
  });

  it("names the file after the session, or generically for several", () => {
    expect(exportFileName([{ name: "Café ES" }], "2025-03-15")).toBe("cafe-es-2025-03-15.zip");
    expect(exportFileName([{ name: "A" }, { name: "B" }], "2025-03-15")).toBe("sessions-2025-03-15.zip");
  });

  it("maps image types to extensions", () => {
    expect(extensionForMime("image/png")).toBe("png");
    expect(extensionForMime("image/jpeg")).toBe("jpg");
    expect(extensionForMime("image/svg+xml")).toBe("svg");
    expect(extensionForMime("image/x-weird;charset=x")).toBe("xweird");
    expect(extensionForMime("")).toBe("bin");
  });

  it("accepts both separators and finds the closest data.json", () => {
    expect(normalizeArchivePath("folder\\images\\a.png")).toBe("folder/images/a.png");
    expect(normalizeArchivePath("./x//y.png")).toBe("x/y.png");
    expect(normalizeArchivePath("/abs/y.png")).toBe("abs/y.png");
    expect(archiveFolder("a/b/data.json")).toBe("a/b/");
    expect(archiveFolder("data.json")).toBe("");
    expect(findDataFile(["x/y/data.json", "z/Data.JSON", "images/a.png"])).toBe("z/Data.JSON");
    expect(findDataFile(["images/a.png", "notdata.json"])).toBeNull();
    expect(findDataFile(["__MACOSX/data.json", "._data.json", "docs/data.json/"])).toBeNull();
    expect(isJunkEntry("__MACOSX/x/._a.png")).toBe(true);
    expect(isJunkEntry("images/a.png")).toBe(false);
  });
});

describe("buildSessionFile", () => {
  const built = buildSessionFile(fixtureInput());

  it("describes the file", () => {
    expect(built.data).toMatchObject({ app: "backtest-journal", kind: "sessions", version: 1, exportedAt: FIXTURE_EXPORTED_AT });
    expect(built.data.sessions.map((s) => s.id)).toEqual(["session-1", "session-2"]);
    expect(built.data.trades).toHaveLength(3);
    expect(built.data.attachments).toHaveLength(4);
  });

  it("uses unique, safe paths named session / trade number / stage / short id", () => {
    const paths = built.images.map((i) => i.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths) expect(p).toMatch(SAFE_PATH);
    expect(paths).toEqual([
      "images/cafe-es-breakout-1-v2-0/1-entry-abc123en.png",
      "images/cafe-es-breakout-1-v2-0/1-result-abc123re.png",
      "images/cafe-es-breakout-1-v2-0/2-shot-jpgwitho.jpg",
      "images/gold-london-ny-forward-sim/1-entry-webpgold.webp",
    ]);
    expect(built.data.attachments.map((a) => a.file)).toEqual(paths);
  });

  it("keeps paths unique and safe with repeated names, odd names and ids that collide", () => {
    const sessions = [makeSession({ id: "a", name: "Same name" }), makeSession({ id: "b", name: "Same name" }), makeSession({ id: "c", name: "ÁÉÍ ✓ ¿?" })];
    const trades = sessions.map((s) => makeTrade({ id: `t-${s.id}`, sessionId: s.id, tradeNumber: 1 }));
    const attachments = trades.flatMap((t) =>
      ["ID-1", "id_1", "id 1"].map((id) => ({ id, tradeId: t.id, mimeType: "image/png", createdAt: "x", bytes: new Uint8Array([1]) })),
    );
    const out = buildSessionFile({ sessions, trades, attachments, customInstruments: [], exportedAt: "x" });
    const paths = out.images.map((i) => i.path);
    expect(paths).toHaveLength(9);
    expect(new Set(paths).size).toBe(9);
    for (const p of paths) expect(p).toMatch(SAFE_PATH);
    expect(new Set(paths.map((p) => p.split("/")[1])).size).toBe(3); // one folder per session
  });

  it("exports only the custom instruments that the sessions or trades use", () => {
    expect(built.data.customInstruments.map((i) => i.symbol)).toEqual(["XYZ"]);
    const none = buildSessionFile({ ...fixtureInput(), sessions: [fixtureInput().sessions[0]], trades: fixtureInput().trades.slice(0, 2), attachments: [] });
    expect(none.data.customInstruments).toEqual([]);
    const crossed = buildSessionFile({
      sessions: [makeSession({ crossTrading: { enabled: true, chartSymbol: "XYZ", executionSymbol: "ES" } })],
      trades: [],
      attachments: [],
      customInstruments: [CUSTOM_USED, { ...CUSTOM_USED, symbol: "NOPE", isCustom: false }],
      exportedAt: "x",
    });
    expect(crossed.data.customInstruments.map((i) => i.symbol)).toEqual(["XYZ"]);
  });

  it("leaves out screenshots whose trade is not exported and keeps the optional fields only when they exist", () => {
    const input = fixtureInput();
    const out = buildSessionFile({ ...input, attachments: [...input.attachments, { id: "x", tradeId: "ghost", mimeType: "image/png", createdAt: "x", bytes: pseudoBytes(9, 10) }] });
    expect(out.data.attachments).toHaveLength(4);
    const [entry, result, plain] = out.data.attachments;
    expect(entry).toMatchObject({ stage: "entry", caption: "Entry, 5m chart" });
    expect("updatedAt" in entry).toBe(false);
    expect(result.updatedAt).toBe("2025-03-02T08:00:00.000Z");
    expect(plain.caption).toBe("");
    expect("stage" in plain).toBe(false);
  });
});

describe("parseSessionFile", () => {
  const good = () => JSON.parse(JSON.stringify(buildSessionFile(fixtureInput()).data));

  it("accepts what buildSessionFile writes", () => {
    const r = parseSessionFile(JSON.stringify(good()));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.file.sessions).toEqual(fixtureInput().sessions);
      expect(r.file.trades).toEqual(fixtureInput().trades);
    }
  });

  it("reports each failure in plain English", () => {
    const broken = good();
    broken.trades[1].direction = "sideways";
    const invalid = parseSessionFile(JSON.stringify(broken));
    expect(invalid).toMatchObject({ ok: false, code: "invalid-data" });
    if (!invalid.ok) expect(invalid.problem).toMatch(/^Trade 2/);
    expect(parseSessionFile("{nope")).toMatchObject({ ok: false, code: "invalid-data", problem: "data.json is not valid JSON." });
    expect(parseSessionFile(JSON.stringify({ ...good(), kind: "other" }))).toMatchObject({ ok: false, code: "invalid-data" });
    expect(parseSessionFile(JSON.stringify({ ...good(), app: "other" }))).toMatchObject({ ok: false, code: "invalid-data" });
    expect(parseSessionFile("[]")).toMatchObject({ ok: false, code: "invalid-data" });
    const future = parseSessionFile(JSON.stringify({ ...good(), version: 2 }));
    expect(future).toMatchObject({ ok: false, code: "newer-version" });
  });

  it("tolerates a byte order mark added by an editor", () => {
    expect(parseSessionFile(`\ufeff${JSON.stringify(good())}`).ok).toBe(true);
  });
});
