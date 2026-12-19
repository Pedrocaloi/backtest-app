import { describe, expect, it } from "vitest";
import { makeSession } from "@/test/fixtures";
import { DEMO_SESSION_IDS } from "@/modules/data-transfer/domain/demo";
import { isMockSession } from "./mock-session";

describe("isMockSession", () => {
  it("is true for the demo flag and for the known demo ids", () => {
    expect(isMockSession(makeSession({ id: "x", isDemo: true }))).toBe(true);
    expect(isMockSession(makeSession({ id: DEMO_SESSION_IDS[0], isDemo: false }))).toBe(true);
  });

  it.each(["mock", "mocked", "mock-data", "mocked-data"])("is true for the tag %s", (tag) => {
    expect(isMockSession(makeSession({ id: "x", tags: [tag] }))).toBe(true);
  });

  it("ignores case and surrounding spaces, and reads a space or an underscore as a hyphen", () => {
    for (const tag of ["MOCK", "  Mocked  ", "Mock Data", "mocked_data", "MOCK_DATA", " mocked  data "]) {
      expect(isMockSession(makeSession({ id: "x", tags: [tag] })), tag).toBe(true);
    }
  });

  it("is true when one of several tags matches", () => {
    expect(isMockSession(makeSession({ id: "x", tags: ["gold", "mocked-data", "intraday"] }))).toBe(true);
  });

  it("is false for the tag demo alone, for look-alike tags and for no tags", () => {
    expect(isMockSession(makeSession({ id: "x", tags: ["demo"] }))).toBe(false);
    expect(isMockSession(makeSession({ id: "x", tags: ["mockup", "not-mocked", "mocking"] }))).toBe(false);
    expect(isMockSession(makeSession({ id: "x", tags: [] }))).toBe(false);
  });

  it("is false for a plain real session", () => {
    expect(isMockSession(makeSession({ id: "real" }))).toBe(false);
  });
});
