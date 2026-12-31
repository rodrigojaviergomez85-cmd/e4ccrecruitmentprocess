import { test, expect } from "bun:test";
import { appendOnboardingPhotos, onboardingPendingPhotosMessage } from "./onboarding.ts";
const photo = (name) => ({ name, type: "image/jpeg" });
const pdf = { name: "doc.pdf", type: "application/pdf" };

test("camera photos append one at a time through four without mutating the previous draft", () => {
  let current = [];
  for (const name of ["front", "back", "third", "fourth"]) {
    const previous = current;
    const result = appendOnboardingPhotos(current, [photo(name)]);
    expect(result.ok).toBe(true);
    expect(result.photos.map((f) => f.name)).toEqual([...previous.map((f) => f.name), name]);
    expect(previous.length).toBe(current.length);
    current = result.photos;
  }
  expect(current.length).toBe(4);
  expect(appendOnboardingPhotos(current, [photo("fifth")])).toEqual({ ok: false, message: "Puedes agregar hasta 4 fotos por documento." });
  expect(current.map((f) => f.name)).toEqual(["front", "back", "third", "fourth"]);
});
test("removing a page preserves order and frees a place for the next selection", () => {
  const current = [photo("front"), photo("remove"), photo("back"), photo("third")];
  const remaining = current.filter((_, index) => index !== 1);
  expect(appendOnboardingPhotos(remaining, [photo("new")]).photos.map((f) => f.name)).toEqual(["front", "back", "third", "new"]);
});
test("gallery accepts four at once but rejects five atomically", () => {
  const files = [1,2,3,4].map(photo);
  expect(appendOnboardingPhotos([], files).photos).toEqual(files);
  expect(appendOnboardingPhotos([], [...files, photo(5)]).ok).toBe(false);
});
test("PDF is immediate only when selected alone, never mixed with pending or selected photos", () => {
  expect(appendOnboardingPhotos([], [pdf])).toEqual({ ok: true, photos: [], pdf });
  for (const [current, picked] of [[[], [pdf, photo("front")]], [[photo("front")], [pdf]], [[], [pdf, pdf]]]) {
    expect(appendOnboardingPhotos(current, picked)).toEqual({ ok: false, message: "Sube un solo PDF o varias fotos, no ambos." });
  }
});
test("unsupported selections do not replace the draft", () => {
  expect(appendOnboardingPhotos([photo("front")], [{ type: "text/plain" }]).ok).toBe(false);
});
test("pending photos block navigation including documents not currently displayed", () => {
  const documents = [{code: "identidad", name: "Identidad"}, {code: "cuenta", name: "Cuenta"}];
  expect(onboardingPendingPhotosMessage(documents, { identidad: [photo("front")], cuenta: [photo("bank")] })).toBe("Tienes fotos sin subir en: Identidad, Cuenta.");
  expect(onboardingPendingPhotosMessage(documents, { identidad: [], cuenta: [] })).toBeNull();
});
