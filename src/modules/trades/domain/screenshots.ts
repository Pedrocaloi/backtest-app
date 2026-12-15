import type { AttachmentStage } from "./types";

interface Staged {
  stage?: AttachmentStage;
  createdAt: string;
}

export type StageChoice = AttachmentStage | "untagged";

export const STAGE_CHOICES: { value: StageChoice; label: string }[] = [
  { value: "entry", label: "Entry" },
  { value: "result", label: "Result" },
  { value: "untagged", label: "Untagged" },
];

/** A screenshot without a stage (legacy data) is untagged. */
export function stageChoiceOf(a: Pick<Staged, "stage">): StageChoice {
  return a.stage === "entry" || a.stage === "result" ? a.stage : "untagged";
}

/** The stored value of a choice: "untagged" means no stage at all. */
export function stageFromChoice(c: StageChoice): AttachmentStage | undefined {
  return c === "untagged" ? undefined : c;
}

/** The card image of a trade: its result screenshot when one exists, otherwise the first one (oldest first). */
export function coverOf<T extends Staged>(list: readonly T[]): T | undefined {
  const sorted = [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return sorted.find((a) => stageChoiceOf(a) === "result") ?? sorted[0];
}

export interface GroupedScreenshots<T> {
  /** First entry screenshot / latest result screenshot, shown side by side when both exist. */
  entry?: T;
  result?: T;
  /** Everything else: untagged ones and extra entry or result shots. */
  others: T[];
  /** True when both stages exist, so the before / after view applies. */
  beforeAfter: boolean;
}

export function groupScreenshots<T extends Staged>(list: readonly T[]): GroupedScreenshots<T> {
  const sorted = [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const entries = sorted.filter((a) => stageChoiceOf(a) === "entry");
  const results = sorted.filter((a) => stageChoiceOf(a) === "result");
  if (entries.length === 0 || results.length === 0) return { others: sorted, beforeAfter: false };
  const entry = entries[0];
  const result = results[results.length - 1];
  return { entry, result, others: sorted.filter((a) => a !== entry && a !== result), beforeAfter: true };
}
