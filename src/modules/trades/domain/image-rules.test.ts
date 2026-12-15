import { describe, expect, it } from "vitest";
import { assertAttachable, imageRejection, MAX_IMAGE_BYTES, partitionImages } from "./image-rules";

describe("image rules", () => {
  it("accepts images up to 15 MB", () => {
    expect(imageRejection({ type: "image/png", size: 1000 })).toBeNull();
    expect(imageRejection({ type: "image/jpeg", size: MAX_IMAGE_BYTES })).toBeNull();
  });
  it("rejects anything that is not an image", () => {
    expect(imageRejection({ type: "application/pdf", size: 10 })).toBe("not-image");
    expect(imageRejection({ type: "", size: 10 })).toBe("not-image");
  });
  it("rejects images over 15 MB", () => {
    expect(imageRejection({ type: "image/png", size: MAX_IMAGE_BYTES + 1 })).toBe("too-large");
  });
  it("splits a batch and keeps the file names of the rejected ones", () => {
    const files = [
      { name: "a.png", type: "image/png", size: 10 },
      { name: "b.txt", type: "text/plain", size: 10 },
      { name: "c.png", type: "image/png", size: MAX_IMAGE_BYTES + 5 },
    ];
    const { accepted, rejected } = partitionImages(files);
    expect(accepted.map((f) => f.name)).toEqual(["a.png"]);
    expect(rejected.map((e) => [e.reason, e.fileName])).toEqual([
      ["not-image", "b.txt"],
      ["too-large", "c.png"],
    ]);
  });
  it("assertAttachable throws for a rejected blob", () => {
    expect(() => assertAttachable({ type: "text/plain", size: 1 })).toThrow("Only images can be attached");
    expect(() => assertAttachable({ type: "image/png", size: 1 })).not.toThrow();
  });
});
