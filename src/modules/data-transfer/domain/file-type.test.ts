import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { crc32, detectFileType, readZipDirectory, zipHasEncryptedEntries } from "./file-type";

const bytes = (...values: number[]) => new Uint8Array(values);
const text = (s: string) => new TextEncoder().encode(s);

describe("detectFileType", () => {
  it("reads the type from the first bytes", () => {
    expect(detectFileType(zipSync({ "a.txt": text("hi") }))).toBe("zip");
    expect(detectFileType(zipSync({}))).toBe("zip"); // empty archive
    expect(detectFileType(bytes(0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00, 0x00))).toBe("rar"); // RAR 4
    expect(detectFileType(bytes(0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00))).toBe("rar"); // RAR 5
    expect(detectFileType(text('{"app":"backtest-journal"}'))).toBe("json");
    expect(detectFileType(text('\ufeff \n {"app":"x"}'))).toBe("json");
  });

  it("does not trust anything else", () => {
    expect(detectFileType(new Uint8Array())).toBe("unknown");
    expect(detectFileType(text("hello"))).toBe("unknown");
    expect(detectFileType(text("[1,2,3]"))).toBe("unknown");
    expect(detectFileType(bytes(0x50, 0x4b))).toBe("unknown");
    expect(detectFileType(bytes(0x89, 0x50, 0x4e, 0x47))).toBe("unknown"); // a PNG
  });
});

describe("zipHasEncryptedEntries", () => {
  it("is false for a normal archive and true when an entry has the encryption flag", () => {
    const zip = zipSync({ "data.json": text("{}"), "images/a.png": [text("png"), { level: 0 }] });
    expect(zipHasEncryptedEntries(zip)).toBe(false);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    // Flip bit 0 of the general purpose flags of the second central directory entry.
    let offset = view.getUint32(zip.length - 22 + 16, true);
    offset += 46 + view.getUint16(offset + 28, true) + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    expect(view.getUint32(offset, true)).toBe(0x02014b50);
    view.setUint16(offset + 8, view.getUint16(offset + 8, true) | 1, true);
    expect(zipHasEncryptedEntries(zip)).toBe(true);
  });

  it("is false when there is nothing to read", () => {
    expect(zipHasEncryptedEntries(new Uint8Array(10))).toBe(false);
    expect(zipHasEncryptedEntries(text("not a zip file at all, just some text of enough length"))).toBe(false);
  });
});

describe("crc32 and the ZIP directory", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(text("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("reads names and the CRC recorded by the archiver", () => {
    const zip = zipSync({ "data.json": text("{}"), "images/a.png": [text("png bytes"), { level: 0 }] });
    expect(readZipDirectory(zip)).toEqual([
      { name: "data.json", encrypted: false, crc: crc32(text("{}")) },
      { name: "images/a.png", encrypted: false, crc: crc32(text("png bytes")) },
    ]);
    expect(readZipDirectory(text("nothing to see here, just text that is long enough"))).toBeNull();
  });
});
