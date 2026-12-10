import { describe, expect, it } from "vitest";
import { makeSession } from "@/test/fixtures";
import { resolveStartingBalance } from "./starting-balance";

const settings = { aggregateStartingBalance: 100000 } as Parameters<typeof resolveStartingBalance>[2];
const bt = makeSession({ id: "bt", startingBalance: 25000 });
const fw = makeSession({ id: "fw", kind: "forward", forward: { accountType: "sim" }, startingBalance: 150000 });

describe("resolveStartingBalance", () => {
  it("is unchanged without a type filter", () => {
    expect(resolveStartingBalance({ sessionIds: [] }, [bt, fw], settings)).toBe(100000);
    expect(resolveStartingBalance({ sessionIds: [], sessionType: "all" }, [bt, fw], settings)).toBe(100000);
    expect(resolveStartingBalance({ sessionIds: ["bt"] }, [bt, fw], settings)).toBe(25000);
  });

  it("follows the session type filter", () => {
    expect(resolveStartingBalance({ sessionIds: [], sessionType: "backtest" }, [bt, fw], settings)).toBe(25000);
    expect(resolveStartingBalance({ sessionIds: [], sessionType: "forward" }, [bt, fw], settings)).toBe(150000);
  });

  it("falls back to the aggregate when the filtered set is not a single session", () => {
    expect(resolveStartingBalance({ sessionIds: [], sessionType: "forward" }, [bt], settings)).toBe(100000);
    expect(resolveStartingBalance({ sessionIds: ["bt"], sessionType: "forward" }, [bt, fw], settings)).toBe(100000);
  });
});
