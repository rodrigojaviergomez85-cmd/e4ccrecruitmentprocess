import { test, expect } from "bun:test";
import { shrinkOnboardingPhoto } from "./onboarding-upload.ts";

test("small JPG photos are always redrawn using their EXIF orientation", async () => {
  const originalBitmap = globalThis.createImageBitmap;
  const originalDocument = globalThis.document;
  let draws = 0; let closed = 0; let options; let canvas;
  globalThis.createImageBitmap = async (_file, passed) => {
    options = passed;
    return { width: 600, height: 800, close: () => closed++ };
  };
  globalThis.document = { createElement: () => {
    canvas = { width: 0, height: 0, getContext: () => ({ drawImage: () => draws++ }), toBlob: (callback) => callback(new Blob(["redrawn"], { type: "image/jpeg" })) };
    return canvas;
  } };
  try {
    const input = new File(["original"], "phone.jpg", { type: "image/jpeg" });
    const result = await shrinkOnboardingPhoto(input);
    expect(result).not.toBe(input);
    expect(options).toEqual({ imageOrientation: "from-image" });
    expect(draws).toBe(1);
    expect(closed).toBe(1);
    expect([canvas.width, canvas.height]).toEqual([600, 800]);
    expect(await result.text()).toBe("redrawn");
  } finally { globalThis.createImageBitmap = originalBitmap; globalThis.document = originalDocument; }
});

test("photo processing failure never forwards an unprocessed sideways photo", async () => {
  const original = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async () => { throw new Error("decode"); };
  try {
    await expect(shrinkOnboardingPhoto(new File(["invalid"], "phone.jpg", { type: "image/jpeg" }))).rejects.toThrow("No pudimos preparar la foto");
  } finally { globalThis.createImageBitmap = original; }
});
