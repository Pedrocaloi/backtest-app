import { describe, expect, it } from "vitest";
import { createLatestScheduler } from "./focus-field";

/** A manual frame loop: `flush()` runs the callbacks queued so far, like one animation frame. */
function fakeFrames() {
  let next = 1;
  const queue = new Map<number, () => void>();
  return {
    raf: (cb: () => void) => {
      const id = next++;
      queue.set(id, cb);
      return id;
    },
    caf: (id: number) => void queue.delete(id),
    flush: () => {
      const batch = [...queue.entries()];
      queue.clear();
      for (const [, cb] of batch) cb();
    },
    pending: () => queue.size,
  };
}

describe("createLatestScheduler", () => {
  it("runs the task after the configured number of frames", () => {
    const f = fakeFrames();
    const s = createLatestScheduler(f.raf, f.caf, 2);
    const ran: string[] = [];
    s.schedule(() => ran.push("a"));
    f.flush();
    expect(ran).toEqual([]);
    f.flush();
    expect(ran).toEqual(["a"]);
    expect(f.pending()).toBe(0);
  });

  it("drops a superseded task: only the latest runs", () => {
    const f = fakeFrames();
    const s = createLatestScheduler(f.raf, f.caf, 2);
    const ran: string[] = [];
    s.schedule(() => ran.push("first"));
    f.flush();
    s.schedule(() => ran.push("second"));
    f.flush();
    f.flush();
    f.flush();
    expect(ran).toEqual(["second"]);
  });

  it("cancel clears the pending frame and nothing runs", () => {
    const f = fakeFrames();
    const s = createLatestScheduler(f.raf, f.caf);
    const ran: string[] = [];
    s.schedule(() => ran.push("x"));
    s.cancel();
    expect(f.pending()).toBe(0);
    f.flush();
    f.flush();
    expect(ran).toEqual([]);
  });

  it("can be reused after running", () => {
    const f = fakeFrames();
    const s = createLatestScheduler(f.raf, f.caf, 1);
    const ran: number[] = [];
    s.schedule(() => ran.push(1));
    f.flush();
    s.schedule(() => ran.push(2));
    f.flush();
    expect(ran).toEqual([1, 2]);
  });
});
