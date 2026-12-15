import { describe, expect, it } from "vitest";
import { createRejectionFilter, isAppRejection, REJECTION_DEDUPE_MS } from "./rejection-filter";

const ORIGIN = "http://localhost:3000";

function appError(message = "boom", name = "Error"): Error {
  const e = new Error(message);
  e.name = name;
  e.stack = `${name}: ${message}\n    at save (${ORIGIN}/_next/static/chunks/app.js:10:5)`;
  return e;
}

describe("isAppRejection", () => {
  it("accepts an Error whose stack points at the app", () => {
    expect(isAppRejection(appError(), ORIGIN)).toBe(true);
    const bundled = new Error("x");
    bundled.stack = "Error: x\n    at f (/_next/static/chunks/a.js:1:1)";
    expect(isAppRejection(bundled, ORIGIN)).toBe(true);
  });

  it("ignores reasons that are not Errors", () => {
    for (const reason of ["Extension context invalidated.", undefined, null, 42, { message: "x", stack: ORIGIN }]) {
      expect(isAppRejection(reason, ORIGIN)).toBe(false);
    }
  });

  it("ignores errors from extensions or without an app stack", () => {
    const ext = new Error("Extension context invalidated.");
    ext.stack = "Error: Extension context invalidated.\n    at chrome-extension://abc/content.js:1:1";
    expect(isAppRejection(ext, ORIGIN)).toBe(false);
    const bare = new Error("no stack");
    bare.stack = undefined;
    expect(isAppRejection(bare, ORIGIN)).toBe(false);
  });

  it("ignores a plain AbortError but keeps one that wraps a real failure", () => {
    expect(isAppRejection(appError("The operation was aborted.", "AbortError"), ORIGIN)).toBe(false);
    const wrapped = Object.assign(appError("aborted", "AbortError"), { inner: new DOMException("full", "QuotaExceededError") });
    expect(isAppRejection(wrapped, ORIGIN)).toBe(true);
  });
});

describe("createRejectionFilter", () => {
  it("reports an identical error once per window", () => {
    let t = 1_000;
    const f = createRejectionFilter({ origin: ORIGIN, now: () => t });
    expect(f.shouldReport(appError("same"))).toBe(true);
    t += 1_000;
    expect(f.shouldReport(appError("same"))).toBe(false);
    t += REJECTION_DEDUPE_MS;
    expect(f.shouldReport(appError("same"))).toBe(true);
  });

  it("reports different errors independently", () => {
    const f = createRejectionFilter({ origin: ORIGIN, now: () => 0 });
    expect(f.shouldReport(appError("one"))).toBe(true);
    expect(f.shouldReport(appError("two"))).toBe(true);
    expect(f.shouldReport(appError("two", "TypeError"))).toBe(true);
  });

  it("does not record ignored rejections", () => {
    const f = createRejectionFilter({ origin: ORIGIN, now: () => 0 });
    expect(f.shouldReport("string")).toBe(false);
    expect(f.shouldReport(appError("later"))).toBe(true);
  });
});
