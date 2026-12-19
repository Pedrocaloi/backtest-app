import { describe, expect, it } from "vitest";
import { chooseOutput, fitWithin, isAnimatedImage, isCompressible, isFinalAsIs } from "./image-compression";

const webp = (size: number) => ({ size, type: "image/webp" });
const KB = 1024;

const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le32 = (n: number) => be32(n).reverse();
const pngChunk = (type: string, data: number[]) => [...be32(data.length), ...ascii(type), ...data, 0, 0, 0, 0];
const PNG_SIGNATURE = [0x89, ...ascii("PNG"), 0x0d, 0x0a, 0x1a, 0x0a];
const png = (...chunks: number[][]) => new Uint8Array([...PNG_SIGNATURE, ...chunks.flat()]);
const riff = (...chunks: number[][]) => {
  const body = [...ascii("WEBP"), ...chunks.flat()];
  return new Uint8Array([...ascii("RIFF"), ...le32(body.length), ...body]);
};
const webpChunk = (type: string, data: number[]) => [...ascii(type), ...le32(data.length), ...data, ...(data.length % 2 ? [0] : [])];

describe("image compression policy", () => {
  it("keeps GIF and SVG as they are", () => {
    expect(isCompressible("image/gif")).toBe(false);
    expect(isCompressible("image/svg+xml")).toBe(false);
    expect(isCompressible("image/png")).toBe(true);
    expect(isCompressible("image/jpeg")).toBe(true);
    expect(isCompressible("image/webp")).toBe(true);
  });

  it("keeps an animated PNG (acTL before IDAT) or WebP (ANIM chunk or VP8X animation flag)", () => {
    const ihdr = pngChunk("IHDR", new Array(13).fill(0));
    expect(isAnimatedImage(png(ihdr, pngChunk("acTL", [0, 0, 0, 2, 0, 0, 0, 0]), pngChunk("IDAT", [1, 2, 3])))).toBe(true);
    expect(isAnimatedImage(png(ihdr, pngChunk("IDAT", [1, 2, 3]), pngChunk("acTL", [0, 0, 0, 2, 0, 0, 0, 0])))).toBe(false); // too late: not APNG
    expect(isAnimatedImage(png(ihdr, pngChunk("IDAT", [1, 2, 3]), pngChunk("IEND", [])))).toBe(false);
    expect(isAnimatedImage(riff(webpChunk("VP8X", [0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0]), webpChunk("ANIM", [0, 0, 0, 0, 0, 0])))).toBe(true);
    expect(isAnimatedImage(riff(webpChunk("VP8X", [0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0])))).toBe(true);
    expect(isAnimatedImage(riff(webpChunk("VP8X", [0x10, 0, 0, 0, 0, 0, 0, 0, 0, 0]), webpChunk("VP8L", [1, 2, 3])))).toBe(false);
    expect(isAnimatedImage(riff(webpChunk("VP8L", [1, 2, 3])))).toBe(false);
  });

  it("is not fooled by short, truncated or unrelated data", () => {
    expect(isAnimatedImage(new Uint8Array())).toBe(false);
    expect(isAnimatedImage(new Uint8Array([1, 2, 3]))).toBe(false);
    expect(isAnimatedImage(new Uint8Array([...PNG_SIGNATURE, 0, 0, 0, 99]))).toBe(false);
    expect(isAnimatedImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(false); // JPEG
  });

  it("keeps a WebP whose longest side is 2560 px or less, so nothing is re-encoded twice", () => {
    expect(isFinalAsIs("image/webp", 1920, 1080)).toBe(true);
    expect(isFinalAsIs("image/webp", 2560, 2560)).toBe(true);
    expect(isFinalAsIs("image/webp", 2561, 100)).toBe(false);
    expect(isFinalAsIs("image/png", 800, 600)).toBe(false);
  });

  it("scales the longest side down to 2560 px and keeps the aspect ratio", () => {
    expect(fitWithin(1920, 1080)).toEqual({ width: 1920, height: 1080 });
    expect(fitWithin(2560, 1440)).toEqual({ width: 2560, height: 1440 });
    expect(fitWithin(5120, 2880)).toEqual({ width: 2560, height: 1440 });
    expect(fitWithin(1000, 5120)).toEqual({ width: 500, height: 2560 });
    expect(fitWithin(5000, 1)).toEqual({ width: 2560, height: 1 });
  });

  it("uses the lossless WebP when it is at most 25% larger than quality 0.9", () => {
    expect(chooseOutput(2000 * KB, webp(100 * KB), webp(100 * KB))).toBe("lossless");
    expect(chooseOutput(2000 * KB, webp(125 * KB), webp(100 * KB))).toBe("lossless");
    expect(chooseOutput(2000 * KB, webp(60 * KB), webp(100 * KB))).toBe("lossless");
  });

  it("otherwise uses quality 0.9, including a lossless result larger than the original", () => {
    expect(chooseOutput(2000 * KB, webp(126 * KB), webp(100 * KB))).toBe("lossy");
    expect(chooseOutput(73 * KB, webp(168 * KB), webp(27 * KB))).toBe("lossy"); // the real case: PNG 73 KB, lossless 168 KB, q0.9 27 KB
    expect(chooseOutput(3000 * KB, webp(900 * KB), webp(300 * KB))).toBe("lossy");
  });

  it("keeps the original unless the result is at least 10% smaller", () => {
    expect(chooseOutput(1000 * KB, webp(900 * KB), webp(900 * KB))).toBe("lossless" /* exactly 10% saved */);
    expect(chooseOutput(1000 * KB, webp(901 * KB), webp(901 * KB))).toBe("original");
    expect(chooseOutput(1000 * KB, webp(1200 * KB), webp(1100 * KB))).toBe("original");
    expect(chooseOutput(1000 * KB, webp(1500 * KB), webp(950 * KB))).toBe("original");
  });

  it("keeps the original when encoding failed or the browser returned something else than WebP", () => {
    expect(chooseOutput(1000 * KB, null, null)).toBe("original");
    expect(chooseOutput(1000 * KB, webp(100 * KB), null)).toBe("original");
    expect(chooseOutput(1000 * KB, null, webp(100 * KB))).toBe("original");
    expect(chooseOutput(1000 * KB, { size: 100 * KB, type: "image/png" }, webp(100 * KB))).toBe("original");
    expect(chooseOutput(1000 * KB, webp(100 * KB), { size: 100 * KB, type: "image/png" })).toBe("original");
    expect(chooseOutput(1000 * KB, webp(0), webp(0))).toBe("original");
  });
});
