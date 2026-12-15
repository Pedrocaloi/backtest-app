/**
 * Brings a form field into view for the "Fix" buttons: opens every collapsed <details> around it, scrolls it to the
 * middle of the screen and focuses it. Tries each id in order (the field, then its section) and returns whether one
 * was found. Client-side only.
 */
export function focusField(anchors: readonly string[]): boolean {
  for (const id of anchors) {
    const el = document.getElementById(id);
    if (!el) continue;
    for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    const target = el instanceof HTMLDetailsElement ? el.querySelector<HTMLElement>("summary") : el;
    target?.focus({ preventScroll: true });
    return true;
  }
  return false;
}

export interface LatestScheduler {
  /** Runs `task` after `frames` animation frames. A newer call (or `cancel`) drops the task that has not run yet. */
  schedule: (task: () => void) => void;
  cancel: () => void;
}

/**
 * "Latest wins" scheduler on animation frames. Pure: the frame functions are arguments, so tests drive it by hand.
 * Waiting for frames instead of a fixed delay does not depend on effect ordering: the dialog's own effect (close +
 * hand focus back to its opener) always runs before the next frame, so the field takes focus last.
 */
export function createLatestScheduler(raf: (cb: () => void) => number, caf: (handle: number) => void, frames = 2): LatestScheduler {
  let handle: number | null = null;
  let generation = 0;
  const cancel = () => {
    generation += 1;
    if (handle !== null) caf(handle);
    handle = null;
  };
  const schedule = (task: () => void) => {
    cancel();
    const mine = generation;
    let left = frames;
    const tick = () => {
      handle = null;
      if (mine !== generation) return;
      left -= 1;
      if (left > 0) {
        handle = raf(tick);
        return;
      }
      task();
    };
    handle = raf(tick);
  };
  return { schedule, cancel };
}

let scheduler: LatestScheduler | null = null;
const browserScheduler = (): LatestScheduler =>
  (scheduler ??= createLatestScheduler((cb) => window.requestAnimationFrame(cb), (h) => window.cancelAnimationFrame(h)));

/**
 * Focuses the field once the closing dialog has handed focus back. Calling it again before it fires replaces the
 * pending jump, so two quick Fix clicks never leave a stale one behind.
 */
export function focusFieldAfterDialog(anchors: readonly string[]): void {
  browserScheduler().schedule(() => {
    focusField(anchors);
  });
}

/** Drops a pending jump (a component that scheduled it is unmounting). */
export function cancelFocusFieldAfterDialog(): void {
  scheduler?.cancel();
}
