import { describe, expect, it } from "vitest";
import { makeSession } from "@/test/fixtures";
import { resolveStartingBalance } from "./starting-balance";

const settings = { aggregateStartingBalance: 100000 } as Parameters<typeof resolveStartingBalance>[1];
const bt = makeSession({ id: "bt", startingBalance: 25000 });
const fw = makeSession({ id: "fw", kind: "forward", forward: { accountType: "sim" }, startingBalance: 150000 });

describe("resolveStartingBalance", () => {
  it("uses the session's own balance when exactly one session is shown", () => {
    expect(resolveStartingBalance([bt], settings)).toBe(25000);
    expect(resolveStartingBalance([fw], settings)).toBe(150000);
  });

  it("uses the aggregate balance from settings for several sessions", () => {
    expect(resolveStartingBalance([bt, fw], settings)).toBe(100000);
  });

  it("falls back to the aggregate when no session is shown, and to 50000 without settings", () => {
    expect(resolveStartingBalance([], settings)).toBe(100000);
    expect(resolveStartingBalance([bt, fw], undefined)).toBe(50000);
  });
});
