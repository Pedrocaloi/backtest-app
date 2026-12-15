import { describe, expect, it } from "vitest";
import type { AttachmentStage } from "./types";
import { coverOf, groupScreenshots, stageChoiceOf, stageFromChoice } from "./screenshots";

const shot = (id: string, createdAt: string, stage?: AttachmentStage) => ({ id, createdAt, ...(stage ? { stage } : {}) });

describe("screenshot stages", () => {
  it("treats a missing stage as untagged and maps choices back to stored values", () => {
    expect(stageChoiceOf({})).toBe("untagged");
    expect(stageChoiceOf({ stage: undefined })).toBe("untagged");
    expect(stageChoiceOf({ stage: "entry" })).toBe("entry");
    expect(stageChoiceOf({ stage: "result" })).toBe("result");
    expect(stageFromChoice("untagged")).toBeUndefined();
    expect(stageFromChoice("result")).toBe("result");
  });

  it("uses the result screenshot as the card image when one exists, otherwise the oldest", () => {
    expect(coverOf([])).toBeUndefined();
    expect(coverOf([shot("b", "2025-01-02"), shot("a", "2025-01-01")])?.id).toBe("a");
    expect(coverOf([shot("a", "2025-01-01", "entry"), shot("r", "2025-01-03", "result"), shot("u", "2025-01-02")])?.id).toBe("r");
  });

  it("pairs entry and result as before / after only when both exist, with the rest below", () => {
    const only = groupScreenshots([shot("a", "1", "entry"), shot("u", "2")]);
    expect(only.beforeAfter).toBe(false);
    expect(only.others.map((s) => s.id)).toEqual(["a", "u"]);

    const both = groupScreenshots([shot("e1", "1", "entry"), shot("u", "2"), shot("r1", "3", "result"), shot("e2", "4", "entry"), shot("r2", "5", "result")]);
    expect(both.beforeAfter).toBe(true);
    expect(both.entry?.id).toBe("e1");
    expect(both.result?.id).toBe("r2");
    expect(both.others.map((s) => s.id)).toEqual(["u", "r1", "e2"]);
  });

  it("treats legacy screenshots without a stage as ordinary ones", () => {
    const g = groupScreenshots([shot("x", "1"), shot("y", "2")]);
    expect(g.beforeAfter).toBe(false);
    expect(g.entry).toBeUndefined();
    expect(g.others).toHaveLength(2);
  });
});
