import { ImageRejectedError, type ImageRejection } from "@/shared/lib/app-errors";

/** Largest screenshot the journal accepts. IndexedDB quota is shared with every other record. */
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

export interface FileLike {
  name?: string;
  type: string;
  size: number;
}

/** Why a file cannot be attached as a screenshot, or null when it can. */
export function imageRejection(file: FileLike): ImageRejection | null {
  if (!file.type.startsWith("image/")) return "not-image";
  if (file.size > MAX_IMAGE_BYTES) return "too-large";
  return null;
}

/** Splits files into the ones that can be attached and an error per rejected one. */
export function partitionImages<T extends FileLike>(files: readonly T[]): { accepted: T[]; rejected: ImageRejectedError[] } {
  const accepted: T[] = [];
  const rejected: ImageRejectedError[] = [];
  for (const f of files) {
    const reason = imageRejection(f);
    if (reason) rejected.push(new ImageRejectedError(reason, f.name));
    else accepted.push(f);
  }
  return { accepted, rejected };
}

/** Throws ImageRejectedError for a blob that must not be stored. */
export function assertAttachable(blob: FileLike): void {
  const reason = imageRejection(blob);
  if (reason) throw new ImageRejectedError(reason, blob.name);
}
