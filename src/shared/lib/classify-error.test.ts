import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { ImageRejectedError, InvalidBackupError, RecordNotFoundError } from "./app-errors";
import { classifyError, formatTechnicalDetails, technicalDetailsOf } from "./classify-error";

const QUOTA = "Browser storage is full. Delete old screenshots or export a backup and remove old sessions.";
const BUSY = "The database is busy or open in another tab with a different version. Close other tabs of the app and reload.";

describe("classifyError", () => {
  it("recognises a full browser storage", () => {
    const dom = classifyError(new DOMException("The quota has been exceeded.", "QuotaExceededError"));
    expect(dom).toMatchObject({ kind: "quota", message: QUOTA });
    const dexie = classifyError(new Dexie.QuotaExceededError("Quota exceeded"));
    expect(dexie.kind).toBe("quota");
    const wrapped = classifyError(new Dexie.AbortError("aborted", new DOMException("full", "QuotaExceededError")));
    expect(wrapped.kind).toBe("quota");
  });

  it("finds a quota error inside a Dexie bulk failure", () => {
    const bulk = Object.assign(new Error("Error bulkAdd"), { name: "BulkError", failures: [new DOMException("full", "QuotaExceededError")] });
    expect(classifyError(bulk).kind).toBe("quota");
  });

  it("recognises a busy or version-mismatched database", () => {
    expect(classifyError(new Dexie.DatabaseClosedError())).toMatchObject({ kind: "database", message: BUSY });
    expect(classifyError(new Dexie.VersionError("The requested version is lower")).kind).toBe("database");
    expect(classifyError(new Dexie.OpenFailedError("open failed")).kind).toBe("database");
    expect(classifyError(new Error("Version change transaction was blocked")).kind).toBe("database");
  });

  it("matches Dexie / IndexedDB error names, even on a plain object", () => {
    for (const name of ["BlockedError", "VersionChangeError", "UpgradeError", "NoSuchDatabaseError"]) {
      expect(classifyError(Object.assign(new Error("x"), { name })).kind).toBe("database");
    }
    expect(classifyError(new Dexie.DatabaseClosedError()).kind).toBe("database");
    expect(classifyError(new Error("The database connection is blocked by another tab")).kind).toBe("database");
    expect(classifyError(new DOMException("The database connection is closing.", "InvalidStateError")).kind).toBe("database");
    expect(classifyError(new Error("The database connection is closing.")).kind).toBe("database");
  });

  it("does not call a 'pop-up blocked' error a busy database", () => {
    expect(classifyError(new Error("The download was blocked: allow pop-ups for this site")).kind).toBe("unknown");
    expect(classifyError(new DOMException("A pop-up was blocked by the browser", "NotAllowedError"), { action: "exporting the backup" })).toMatchObject({
      kind: "unknown",
      message: "Something went wrong while exporting the backup.",
    });
    expect(classifyError("Request blocked by an extension").kind).toBe("unknown");
  });

  it("explains a record that no longer exists", () => {
    expect(classifyError(new RecordNotFoundError("trade"))).toMatchObject({
      kind: "not-found",
      message: "This trade no longer exists. It may have been deleted in another tab.",
    });
    expect(classifyError(new RecordNotFoundError("session")).message).toBe("This session no longer exists. It may have been deleted in another tab.");
  });

  it("explains an invalid backup file and keeps the first schema problem", () => {
    const c = classifyError(new InvalidBackupError("Invalid backup: trades.0.direction - Pick an option", "Trade 1 · Direction: Pick an option"));
    expect(c).toMatchObject({
      kind: "invalid-backup",
      message: "This file is not a valid Trading Journal backup.",
      detail: "Trade 1 · Direction: Pick an option",
    });
  });

  it("explains rejected screenshots", () => {
    expect(classifyError(new ImageRejectedError("not-image", "notes.txt"))).toMatchObject({ kind: "not-image", message: "Only images can be attached", detail: "File: notes.txt" });
    expect(classifyError(new ImageRejectedError("too-large"))).toMatchObject({ kind: "image-too-large", message: "This image is larger than 15 MB." });
  });

  it("falls back to 'Something went wrong' with technical details", () => {
    const c = classifyError(new TypeError("boom"), { action: "saving the trade" });
    expect(c).toMatchObject({ kind: "unknown", title: "Something went wrong", message: "Something went wrong while saving the trade." });
    expect(c.technical).toMatchObject({ name: "TypeError", message: "boom" });
    expect(classifyError("plain string").technical).toEqual({ name: "Error", message: "plain string" });
    expect(classifyError({ weird: true }).technical.message).toBe('{"weird":true}');
    expect(classifyError(undefined).kind).toBe("unknown");
  });

  it("always gives advice for what to try next", () => {
    for (const e of [new RecordNotFoundError("trade"), new Dexie.DatabaseClosedError(), new Error("x"), new ImageRejectedError("not-image")]) {
      expect(classifyError(e).advice.length).toBeGreaterThan(10);
    }
  });
});

describe("technical details", () => {
  it("formats the copied text", () => {
    const c = classifyError(new RangeError("out of range"), { action: "importing the CSV" });
    const text = formatTechnicalDetails(c, { action: "importing the CSV", url: "http://localhost:3000/settings", at: "2025-01-15T22:30:00.000Z" });
    expect(text).toContain("Something went wrong: Something went wrong while importing the CSV.");
    expect(text).toContain("Error: RangeError: out of range");
    expect(text).toContain("Page: http://localhost:3000/settings");
  });
  it("reads name and message from an Error", () => {
    expect(technicalDetailsOf(new Error("x"))).toMatchObject({ name: "Error", message: "x" });
  });
});
