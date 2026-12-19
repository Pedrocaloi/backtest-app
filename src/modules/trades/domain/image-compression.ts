/**
 * Screenshot compression policy (SPEC-v6 section 1). Pure: the canvas work lives in infrastructure and only asks
 * these functions what to do. Compression never blocks saving, so every doubtful case keeps the original.
 */

/** Longest side, in pixels, a stored screenshot may have. */
export const MAX_SIDE = 2560;
/** Quality of the lossy WebP (canvas quality scale 0-1). */
export const LOSSY_QUALITY = 0.9;
/** The lossless WebP is used when it is at most this much larger than the lossy one (25%). */
export const LOSSLESS_TOLERANCE = 1.25;
/** The result must be at least this much smaller than the original to replace it. */
export const MIN_SAVING = 0.1;
export const OUTPUT_TYPE = "image/webp";
/** Enough bytes to see the PNG and WebP headers that tell an animation apart. */
export const SNIFF_BYTES = 64 * 1024;

/** Vector images and GIFs (animated) are never re-encoded. */
const KEEP_TYPES = new Set(["image/gif", "image/svg+xml"]);

export function isCompressible(mimeType: string): boolean {
  const type = mimeType.toLowerCase();
  return type.startsWith("image/") && !KEEP_TYPES.has(type);
}

const ascii = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));

/** APNG: an `acTL` chunk before the first `IDAT`. */
function isAnimatedPng(bytes: Uint8Array): boolean {
  if (bytes.length < 8 || ascii(bytes, 1, 3) !== "PNG") return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  while (at + 8 <= bytes.length) {
    const type = ascii(bytes, at + 4, 4);
    if (type === "acTL") return true;
    if (type === "IDAT" || type === "IEND") return false;
    at += 12 + view.getUint32(at, false);
  }
  return false;
}

/** Animated WebP: an `ANIM` chunk, or the animation flag of the `VP8X` header. */
function isAnimatedWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 12 || ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WEBP") return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 12;
  while (at + 8 <= bytes.length) {
    const type = ascii(bytes, at, 4);
    const size = view.getUint32(at + 4, true);
    if (type === "ANIM") return true;
    if (type === "VP8X" && at + 8 < bytes.length && (bytes[at + 8] & 0x02) !== 0) return true;
    at += 8 + size + (size % 2);
  }
  return false;
}

/** True for an animated PNG or WebP, judged from the first bytes of the file. */
export function isAnimatedImage(head: Uint8Array): boolean {
  return isAnimatedPng(head) || isAnimatedWebp(head);
}

/** The size to draw at: unchanged when the longest side fits, otherwise scaled to MAX_SIDE keeping the aspect ratio. */
export function fitWithin(width: number, height: number, maxSide = MAX_SIDE): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height };
  const scale = maxSide / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** A WebP that already fits is kept as is, so an image is never re-encoded twice. Call it once the size is known. */
export function isFinalAsIs(mimeType: string, width: number, height: number): boolean {
  return mimeType.toLowerCase() === OUTPUT_TYPE && Math.max(width, height) <= MAX_SIDE;
}

/** An encoded candidate: `canvas.toBlob` silently returns PNG for a type it cannot encode, so the type is checked. */
export interface Candidate {
  size: number;
  type: string;
}

function isWebp(c: Candidate | null | undefined): c is Candidate {
  return !!c && c.type === OUTPUT_TYPE && c.size > 0;
}

export type CompressionChoice = "original" | "lossless" | "lossy";

/**
 * Which stored version wins. Both encodings are always tried. If either is missing or not a WebP (encoding failed, or the
 * browser fell back to PNG) the original is kept. The lossless one is used when it is at most 25% larger than the lossy
 * one, otherwise the lossy one. Whatever wins must be at least 10% smaller than the original.
 */
export function chooseOutput(originalSize: number, lossless: Candidate | null | undefined, lossy: Candidate | null | undefined): CompressionChoice {
  if (!isWebp(lossless) || !isWebp(lossy)) return "original";
  const choice: CompressionChoice = lossless.size <= lossy.size * LOSSLESS_TOLERANCE ? "lossless" : "lossy";
  const size = choice === "lossless" ? lossless.size : lossy.size;
  return size <= originalSize * (1 - MIN_SAVING) ? choice : "original";
}
