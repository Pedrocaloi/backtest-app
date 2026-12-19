import { describe, expect, it } from "vitest";
import { DEFAULT_DATA_SCOPE } from "./scope";
import { parseDataScope, sameDataScope, serializeDataScope } from "./scope-value";

describe("parseDataScope", () => {
  it("reads a valid value", () => {
    expect(parseDataScope('{"type":"forward","sessionIds":["a","b"],"showMock":true}')).toEqual({ type: "forward", sessionIds: ["a", "b"], showMock: true });
  });

  it("round-trips through serializeDataScope", () => {
    const scope = { type: "backtest" as const, sessionIds: ["x"], showMock: true };
    expect(parseDataScope(serializeDataScope(scope))).toEqual(scope);
  });

  it("falls back to the default for a missing value", () => {
    expect(parseDataScope(null)).toEqual(DEFAULT_DATA_SCOPE);
    expect(parseDataScope(undefined)).toEqual(DEFAULT_DATA_SCOPE);
    expect(parseDataScope("")).toEqual(DEFAULT_DATA_SCOPE);
  });

  it("falls back to the default for broken JSON or a value that is not an object", () => {
    for (const raw of ["{nope", "[]", "null", "42", '"text"', "true"]) expect(parseDataScope(raw), raw).toEqual(DEFAULT_DATA_SCOPE);
  });

  it("falls back field by field for wrong types", () => {
    expect(parseDataScope('{"type":"sideways","sessionIds":"a","showMock":"yes"}')).toEqual(DEFAULT_DATA_SCOPE);
    expect(parseDataScope('{"type":"forward","sessionIds":[1,null,"ok",""],"showMock":1}')).toEqual({ type: "forward", sessionIds: ["ok"], showMock: false });
  });

  it("drops duplicate ids", () => {
    expect(parseDataScope('{"sessionIds":["a","a","b"]}').sessionIds).toEqual(["a", "b"]);
  });
});

describe("sameDataScope", () => {
  it("compares every field", () => {
    expect(sameDataScope(DEFAULT_DATA_SCOPE, { type: "all", sessionIds: [], showMock: false })).toBe(true);
    expect(sameDataScope(DEFAULT_DATA_SCOPE, { ...DEFAULT_DATA_SCOPE, showMock: true })).toBe(false);
    expect(sameDataScope(DEFAULT_DATA_SCOPE, { ...DEFAULT_DATA_SCOPE, type: "forward" })).toBe(false);
    expect(sameDataScope({ ...DEFAULT_DATA_SCOPE, sessionIds: ["a"] }, { ...DEFAULT_DATA_SCOPE, sessionIds: ["b"] })).toBe(false);
  });
});
