import { describe, expect, it } from "vitest";
import { makeSession } from "@/test/fixtures";
import { buildSessionIssues } from "./session-issues";
import { validateSession } from "./schema";

describe("buildSessionIssues", () => {
  it("turns schema errors into labelled, grouped rows in form order", () => {
    const s = makeSession({ name: "", strategyName: "", startingBalance: 0, instruments: [], defaultSymbol: "" });
    const issues = buildSessionIssues(validateSession(s).errors);
    const rows = issues.map((i) => `${i.sectionTitle} | ${i.label} | ${i.message}`);
    expect(rows).toContain("General | Session name | Name is required");
    expect(rows).toContain("General | Strategy name | Strategy name is required");
    expect(rows).toContain("Market & data | Allowed instruments | Pick at least one instrument");
    expect(rows).toContain("Risk & costs | Starting balance | Must be greater than 0");
    const titles = issues.map((i) => i.sectionTitle);
    expect(titles.indexOf("General")).toBeLessThan(titles.indexOf("Market & data"));
    expect(titles.indexOf("Market & data")).toBeLessThan(titles.indexOf("Risk & costs"));
  });

  it("labels forward-test and cross-trading errors", () => {
    const s = makeSession({
      kind: "forward",
      forward: { accountType: "sim", startedOn: "2025-02-01", endedOn: "2025-01-01" },
      crossTrading: { enabled: true, chartSymbol: "", executionSymbol: "" },
    });
    const issues = buildSessionIssues(validateSession(s).errors);
    expect(issues.find((i) => i.key === "forward.endedOn")).toMatchObject({ label: "Ended on", sectionTitle: "Forward test account", message: "End date is before start date" });
    expect(issues.find((i) => i.key === "crossTrading.chartSymbol")).toMatchObject({ label: "Analyzed contract", sectionTitle: "Cross-trading" });
  });

  it("uses the anchors the form provides", () => {
    const issues = buildSessionIssues({ name: "Name is required" }, { anchorsFor: (p, section) => [`s-${p}`, `sec-${section}`] });
    expect(issues[0].anchors).toEqual(["s-name", "sec-general"]);
  });
});
