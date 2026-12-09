import { describe, expect, it } from "vitest";
import { layoutLabels } from "./ladder-layout";

const gap = 13;

function sortedYs(m: Map<string, number>) {
  return [...m.values()].sort((a, b) => a - b);
}
function expectSpaced(m: Map<string, number>, top: number, bottom: number) {
  const ys = sortedYs(m);
  for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(gap - 1e-9);
  expect(ys[0]).toBeGreaterThanOrEqual(top);
  expect(ys[ys.length - 1]).toBeLessThanOrEqual(bottom);
}

describe("layoutLabels", () => {
  it("leaves well separated labels at their true position", () => {
    const m = layoutLabels([{ key: "a", y: 20 }, { key: "b", y: 100 }], gap, 12, 300);
    expect(m.get("a")).toBe(20);
    expect(m.get("b")).toBe(100);
  });

  it("separates two labels at the same price, in input order", () => {
    const m = layoutLabels([{ key: "stop", y: 150 }, { key: "exit", y: 150 }], gap, 12, 300);
    expect(m.get("stop")).toBe(150);
    expect(m.get("exit")).toBe(163);
    expectSpaced(m, 12, 300);
  });

  it("spreads a three-way cluster deterministically", () => {
    const anchors = [{ key: "a", y: 100 }, { key: "b", y: 101 }, { key: "c", y: 100 }];
    const m = layoutLabels(anchors, gap, 12, 300);
    expectSpaced(m, 12, 300);
    expect(layoutLabels(anchors, gap, 12, 300)).toEqual(m);
    expect(m.get("a")).toBe(100);
    expect(m.get("c")).toBe(113);
    expect(m.get("b")).toBe(126);
  });

  it("pulls a cluster at the bottom back inside the bounds", () => {
    const m = layoutLabels([{ key: "a", y: 300 }, { key: "b", y: 300 }, { key: "c", y: 300 }], gap, 12, 300);
    expectSpaced(m, 12, 300);
    expect(m.get("a")).toBe(274);
    expect(m.get("c")).toBe(300);
  });

  it("pushes a cluster at the top down to the top bound", () => {
    const m = layoutLabels([{ key: "a", y: 0 }, { key: "b", y: 2 }], gap, 12, 300);
    expect(m.get("a")).toBe(12);
    expect(m.get("b")).toBe(25);
  });

  it("keeps the minimum gap even when the range is too small", () => {
    const m = layoutLabels([{ key: "a", y: 20 }, { key: "b", y: 20 }, { key: "c", y: 20 }], gap, 12, 30);
    const ys = sortedYs(m);
    expect(ys[0]).toBe(12);
    expect(ys[1] - ys[0]).toBe(gap);
    expect(ys[2] - ys[1]).toBe(gap);
  });

  it("returns an empty map for no anchors", () => {
    expect(layoutLabels([], gap, 12, 300).size).toBe(0);
  });
});
