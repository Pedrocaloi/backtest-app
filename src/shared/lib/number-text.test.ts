import { describe, expect, it } from "vitest";
import { checkNumberText } from "./number-text";

describe("checkNumberText", () => {
  it("accepts numbers, thousands separators and (optionally) empty text", () => {
    expect(checkNumberText("4.5")).toBeNull();
    expect(checkNumberText("1,250.5", { positive: true })).toBeNull();
    expect(checkNumberText("", { allowEmpty: true })).toBeNull();
    expect(checkNumberText("0", { min: 0 })).toBeNull();
  });
  it("rejects text that is not a number", () => {
    expect(checkNumberText("abc")).toBe("Enter a number");
    expect(checkNumberText("  ")).toBe("Enter a number");
    expect(checkNumberText("1e999")).toBe("Enter a number");
  });
  it("enforces the bounds", () => {
    expect(checkNumberText("0", { positive: true })).toBe("Must be greater than 0");
    expect(checkNumberText("-1", { min: 0 })).toBe("Must be 0 or more");
    expect(checkNumberText("1", { min: 2 })).toBe("Must be at least 2");
  });
});
