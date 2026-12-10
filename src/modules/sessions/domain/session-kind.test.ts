import { describe, expect, it } from "vitest";
import { makeSession } from "@/test/fixtures";
import { sessionForSave, validateSession } from "./schema";
import { isForwardSession, sessionKind, sessionKindLabel } from "./types";

describe("sessionKind", () => {
  it("defaults to backtest when kind is absent", () => {
    expect(sessionKind(makeSession())).toBe("backtest");
    expect(sessionKind({})).toBe("backtest");
    expect(sessionKind(undefined)).toBe("backtest");
    expect(sessionKind(null)).toBe("backtest");
    expect(isForwardSession(makeSession())).toBe(false);
  });

  it("returns forward only for forward sessions", () => {
    expect(sessionKind(makeSession({ kind: "forward" }))).toBe("forward");
    expect(sessionKind(makeSession({ kind: "backtest" }))).toBe("backtest");
  });

  it("labels sessions with the account type for forward tests", () => {
    expect(sessionKindLabel(makeSession())).toBe("Backtest");
    expect(sessionKindLabel(makeSession({ kind: "forward", forward: { accountType: "funded" } }))).toBe("Forward test · Funded (prop)");
  });

  it("validates legacy sessions and forward info", () => {
    expect(validateSession(makeSession()).ok).toBe(true);
    expect(validateSession(makeSession({ kind: "forward", forward: { accountType: "live", startedOn: "2025-02-01", endedOn: "2025-03-01" } })).ok).toBe(true);
    const bad = validateSession(makeSession({ kind: "forward", forward: { accountType: "live", startedOn: "2025-03-01", endedOn: "2025-02-01" } }));
    expect(bad.ok).toBe(false);
    expect(bad.errors["forward.endedOn"]).toBeDefined();
  });
});

describe("sessionForSave", () => {
  it("keeps the data range and forward info across a backtest -> forward -> backtest round trip", () => {
    const original = makeSession({ dataFrom: "2024-01-01", dataTo: "2024-06-30", forward: { accountType: "funded", broker: "Rithmic", startedOn: "2025-01-02" } });
    const asForward = sessionForSave({ ...original, kind: "forward" });
    expect(asForward.kind).toBe("forward");
    expect(asForward.dataFrom).toBe("2024-01-01");
    expect(asForward.dataTo).toBe("2024-06-30");
    const back = sessionForSave({ ...asForward, kind: "backtest" });
    expect(back.kind).toBe("backtest");
    expect(back.dataFrom).toBe("2024-01-01");
    expect(back.dataTo).toBe("2024-06-30");
    expect(back.forward).toEqual({ accountType: "funded", broker: "Rithmic", startedOn: "2025-01-02" });
  });

  it("gives a forward session default account info", () => {
    expect(sessionForSave(makeSession({ kind: "forward" })).forward).toEqual({ accountType: "sim" });
  });

  it("does not let a hidden, inverted data range block a forward session", () => {
    const s = makeSession({ kind: "forward", forward: { accountType: "sim" }, dataFrom: "2024-06-30", dataTo: "2024-01-01" });
    expect(validateSession(sessionForSave(s)).ok).toBe(true);
    expect(validateSession(sessionForSave({ ...s, kind: "backtest" })).ok).toBe(false);
  });
});
