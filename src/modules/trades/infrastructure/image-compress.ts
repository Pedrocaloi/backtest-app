"use client";

import {
  LOSSY_QUALITY,
  OUTPUT_TYPE,
  SNIFF_BYTES,
  chooseOutput,
  fitWithin,
  isAnimatedImage,
  isCompressible,
  isFinalAsIs,
} from "../domain/image-compression";

function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), OUTPUT_TYPE, quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Re-encodes a screenshot as a smaller WebP when that saves at least 10% (see image-compression.ts for the policy).
 * Never throws and never blocks saving: any failure resolves the original blob. Returns the same object when nothing changed.
 * Browser only (canvas); keep it out of Dexie transactions, which end when an await leaves IndexedDB.
 */
export async function compressImage(original: Blob): Promise<Blob> {
  if (!isCompressible(original.type)) return original;
  let bitmap: ImageBitmap | null = null;
  try {
    const head = new Uint8Array(await original.slice(0, SNIFF_BYTES).arrayBuffer());
    if (isAnimatedImage(head)) return original;
    bitmap = await createImageBitmap(original);
    if (isFinalAsIs(original.type, bitmap.width, bitmap.height)) return original;
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return original;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);
    // Both are always tried: for many charts the lossless WebP is larger than the PNG while quality 0.9 is a fraction of it.
    const lossless = await encode(canvas, 1);
    const lossy = await encode(canvas, LOSSY_QUALITY);
    const choice = chooseOutput(original.size, lossless, lossy);
    if (choice === "lossless" && lossless) return lossless;
    if (choice === "lossy" && lossy) return lossy;
    return original;
  } catch {
    return original;
  } finally {
    bitmap?.close();
  }
}
