import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import { PRESET_BY_SYMBOL } from "@/modules/instruments/domain/instruments";
import { makeSession, makeTrade, NOW } from "@/test/fixtures";
import { buildBackup, describeBackupPath, parseBackup, serializeBackup } from "./backup";
import { csvReportSummary, parseTradesCsv, readCsvRecords, rejectedRowsToCsv, REJECTED_ROWS_SHOWN, type CsvImportContext } from "./csv";

function ctx(): CsvImportContext {
  let n = 0;
  return {
    session: makeSession({ timeframes: ["5m"] }),
    getInstrument: (s) => PRESET_BY_SYMBOL.get(s),
    startTradeNumber: 1,
    newId: () => `new-${++n}`,
    nowIso: NOW,
  };
}

const HEADER = "symbol,direction,entryTime,exitTime,entryPrice,exitPrice,contracts,stopLoss,takeProfit,setup";

describe("CSV rejected rows", () => {
  const text = [
    HEADER,
    "ES,long,2025-03-10T09:45,2025-03-10T10:10,5000,5010,1,4995,5010,ORB", // valid
    "ES,long,2025-03-10T09:45,,5000,5010,1,5001,,ORB", // stop above entry
    "XX,long,2025-03-10T09:45,,5000,5010,1,4995,,ORB", // unknown symbol
    "ES,short,2025-03-10T09:45,2025-03-10T09:00,5000,4990,1,5005,,ORB", // exit before entry
  ].join("\n");
  const r = parseTradesCsv(text, ctx());

  it("keeps the original cells and the header of every rejected row", () => {
    expect(r.fields).toEqual(HEADER.split(","));
    expect(r.rejected.map((x) => x.row)).toEqual([3, 4, 5]);
    expect(r.rejected[1].record.symbol).toBe("XX");
    expect(r.rejected.map((x) => x.row)).toEqual(r.errors.map((e) => e.row));
  });

  it("describes validation failures with the form labels, not raw paths", () => {
    expect(r.rejected[0].messages).toEqual(["Stop loss: Stop must be below entry for a long"]);
    expect(r.rejected[2].messages).toEqual([
      "Overall exit time: Exit time must not be before entry time",
      "Exit leg 1 · Time: Leg time is before entry time",
    ]);
  });

  it("exports the rejected rows with an added row (file line) and error column", () => {
    const csv = rejectedRowsToCsv(r.fields, r.rejected);
    const parsed = Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: true });
    expect(parsed.meta.fields).toEqual([...HEADER.split(","), "row", "error"]);
    expect(parsed.data).toHaveLength(3);
    expect(parsed.data[0]).toMatchObject({ symbol: "ES", stopLoss: "5001", row: "3", error: "Stop loss: Stop must be below entry for a long" });
    expect(parsed.data.map((d) => d.row)).toEqual(["3", "4", "5"]);
    expect(parsed.data[1].error).toMatch(/unknown instrument "XX"/);
  });

  it("joins several reasons with a semicolon, escapes commas and replaces existing row and error columns", () => {
    const csv = rejectedRowsToCsv(["a", "error", "row", "b"], [{ row: 7, messages: ["first, with comma", "second"], record: { a: "x,y", error: "old", row: "99", b: "z" } }]);
    const parsed = Papa.parse<Record<string, string>>(csv, { header: true });
    expect(parsed.meta.fields).toEqual(["a", "b", "row", "error"]);
    expect(parsed.data[0]).toEqual({ a: "x,y", b: "z", row: "7", error: "first, with comma; second" });
  });

  it("lists at most 50 rows in the report", () => {
    expect(REJECTED_ROWS_SHOWN).toBe(50);
  });

  it("returns no rejected rows when the columns are missing", () => {
    const missing = parseTradesCsv("symbol,direction\nES,long", ctx());
    expect(missing.rejected).toEqual([]);
    expect(missing.missingColumns.length).toBeGreaterThan(0);
  });
});

describe("CSV row numbers are file lines", () => {
  const OK = "ES,long,2025-03-10T09:45,2025-03-10T10:10,5000,5010,1,4995,5010,ORB";
  const BAD = "XX,long,2025-03-10T09:45,,5000,5010,1,4995,,ORB"; // unknown symbol

  it("numbers the header as line 1 and the first data row as line 2", () => {
    expect(parseTradesCsv([HEADER, BAD].join("\n"), ctx()).errors.map((e) => e.row)).toEqual([2]);
  });

  it("counts skipped blank lines (including comma-only lines) so numbers match a text editor", () => {
    const text = [HEADER, OK, "", BAD, ",,,,,,,,,", "   ", BAD, ""].join("\n");
    const r = parseTradesCsv(text, ctx());
    expect(r.totalRows).toBe(3);
    expect(r.errors.map((e) => e.row)).toEqual([4, 7]);
  });

  it("handles CRLF line endings and a trailing newline", () => {
    const r = parseTradesCsv([HEADER, OK, "", BAD, BAD, ""].join("\r\n"), ctx());
    expect(r.errors.map((e) => e.row)).toEqual([4, 5]);
  });

  it("moves later rows down when a quoted cell spans several lines", () => {
    const multiline = `ES,long,2025-03-10T09:45,2025-03-10T10:10,5000,5010,1,4995,5010,"ORB\nsecond line"`;
    const r = parseTradesCsv([HEADER, multiline, BAD].join("\n"), ctx());
    expect(r.totalRows).toBe(2);
    expect(r.errors.map((e) => e.row)).toEqual([4]);
  });

  it("starts counting at the real header line when the file begins with blank lines", () => {
    const r = parseTradesCsv(["", "", HEADER, BAD].join("\n"), ctx());
    expect(r.fields).toEqual(HEADER.split(","));
    expect(r.errors.map((e) => e.row)).toEqual([4]);
  });

  it("ignores a byte-order mark", () => {
    const r = parseTradesCsv(`﻿${[HEADER, BAD].join("\n")}`, ctx());
    expect(r.fields[0]).toBe("symbol");
    expect(r.errors.map((e) => e.row)).toEqual([2]);
  });

  it("keeps the rejected line numbers in the exported file", () => {
    const r = parseTradesCsv([HEADER, OK, "", BAD].join("\n"), ctx());
    const parsed = Papa.parse<Record<string, string>>(rejectedRowsToCsv(r.fields, r.rejected), { header: true, skipEmptyLines: true });
    expect(parsed.data.map((d) => d.row)).toEqual(["4"]);
  });
});

describe("parseBackup plain-English problem", () => {
  const backup = buildBackup({
    exportedAt: NOW,
    sessions: [makeSession()],
    trades: [makeTrade()],
    customInstruments: [],
    settings: null,
    attachments: [],
  });

  it("describes where the first schema problem is and what is wrong", () => {
    const broken = JSON.parse(serializeBackup(backup));
    broken.trades[0].direction = "sideways";
    const r = parseBackup(JSON.stringify(broken));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.problem).toBe("Trade 1 · Direction: Pick an option");
      expect(r.error).toBe("Invalid backup: trades.0.direction - Pick an option");
    }
  });

  it("explains non-JSON and foreign files", () => {
    const notJson = parseBackup("{nope");
    expect(!notJson.ok && notJson.problem).toBe("The file is not valid JSON.");
    const foreign = parseBackup('{"app":"other"}');
    expect(!foreign.ok && foreign.problem).toBe("The file does not come from this app.");
  });

  it("describes backup paths", () => {
    expect(describeBackupPath(["sessions", 1, "name"])).toBe("Session 2 · Session name");
    expect(describeBackupPath(["trades", 0, "exits", 2, "time"])).toBe("Trade 1 · Exit leg 3 · Time");
    expect(describeBackupPath(["customInstruments", 0, "tickSize"])).toBe("Custom instrument 1 · tickSize");
    expect(describeBackupPath(["attachments"])).toBe("Screenshots");
    expect(describeBackupPath([])).toBe("The file");
  });
});

describe("csvReportSummary", () => {
  const rej = (n: number) => Array.from({ length: n }, (_, i) => ({ row: i + 1, messages: ["bad"], record: {} }));
  it("titles the report with the imported and rejected counts", () => {
    expect(csvReportSummary(12, rej(3)).title).toBe("12 rows imported, 3 rejected");
    expect(csvReportSummary(1, rej(0)).title).toBe("1 row imported, 0 rejected");
  });
  it("lists at most 50 rows and counts the rest", () => {
    const s = csvReportSummary(0, rej(53));
    expect(s.shown).toHaveLength(50);
    expect(s.more).toBe(3);
    expect(csvReportSummary(0, rej(50)).more).toBe(0);
  });
});

describe("readCsvRecords line numbers", () => {
  const lines = (text: string) => readCsvRecords(text).records.map((r) => r.line);

  it("numbers a quote-free LF file from the real file lines", () => {
    expect(lines("a,b\n1,2\n3,4\n5,6\n")).toEqual([2, 3, 4]);
  });

  it("numbers a quote-free CRLF file from the real file lines", () => {
    expect(lines("a,b\r\n1,2\r\n3,4\r\n5,6\r\n")).toEqual([2, 3, 4]);
  });

  it("ignores a BOM", () => {
    expect(lines("\uFEFFa,b\n1,2\n3,4\n")).toEqual([2, 3]);
  });

  it("moves rows down after a quoted multi-line cell", () => {
    expect(lines('a,b\n"x\ny",2\n3,4\n')).toEqual([2, 4]);
  });

  it("skips leading rows made only of commas before the header", () => {
    const out = readCsvRecords(",,,\na,b\n1,2\n");
    expect(out.fields).toEqual(["a", "b"]);
    expect(out.records.map((r) => r.line)).toEqual([3]);
  });
});
