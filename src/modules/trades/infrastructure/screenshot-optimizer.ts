"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/shared/db/db";
import { compressImage } from "./image-compress";

export interface ScreenshotStats {
  count: number;
  bytes: number;
}

/** Count and total size of every stored screenshot. undefined while loading. */
export function useScreenshotStats(): ScreenshotStats | undefined {
  return useLiveQuery(async () => {
    const stats: ScreenshotStats = { count: 0, bytes: 0 };
    await db.attachments.each((a) => {
      stats.count += 1;
      stats.bytes += a.blob.size;
    });
    return stats;
  }, []);
}

export interface OptimizeProgress {
  done: number;
  total: number;
}

export interface OptimizeReport {
  total: number;
  /** Screenshots whose image was replaced by a smaller one. */
  replaced: number;
  bytesBefore: number;
  bytesAfter: number;
}

/**
 * Compresses the stored screenshots one at a time (the same policy as new ones) and replaces only the blob and the MIME type:
 * `updatedAt` is never touched, so an optimized screenshot is not "newer" when files are merged between computers.
 * Each write is its own short transaction that first checks the record is still the one that was compressed.
 */
export async function optimizeScreenshots(onProgress?: (p: OptimizeProgress) => void): Promise<OptimizeReport> {
  const ids = (await db.attachments.toCollection().primaryKeys()) as string[];
  const report: OptimizeReport = { total: ids.length, replaced: 0, bytesBefore: 0, bytesAfter: 0 };
  onProgress?.({ done: 0, total: ids.length });
  for (const [index, id] of ids.entries()) {
    const att = await db.attachments.get(id);
    if (att) {
      report.bytesBefore += att.blob.size;
      let finalSize = att.blob.size;
      const compressed = await compressImage(att.blob);
      if (compressed !== att.blob && compressed.size < att.blob.size) {
        const replaced = await db.transaction("rw", db.attachments, async () => {
          const current = await db.attachments.get(id);
          if (!current || current.blob.size !== att.blob.size || current.mimeType !== att.mimeType) return false;
          await db.attachments.update(id, { blob: compressed, mimeType: compressed.type });
          return true;
        });
        if (replaced) {
          report.replaced += 1;
          finalSize = compressed.size;
        }
      }
      report.bytesAfter += finalSize;
    }
    onProgress?.({ done: index + 1, total: ids.length });
  }
  return report;
}
