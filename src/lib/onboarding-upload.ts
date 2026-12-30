/** Browser-only: shrinks photos before they leave the phone. Call from event handlers only. */
const MAX_SIDE = 2000;

export async function shrinkOnboardingPhoto(file: File): Promise<Blob> {
  if (file.type !== "image/jpeg" && file.type !== "image/png") return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) { bitmap.close(); throw new Error("No pudimos preparar la foto. Intenta con otra o con un PDF."); }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) throw new Error("No pudimos preparar la foto. Intenta con otra o con un PDF.");
    return blob;
  } catch {
    throw new Error("No pudimos preparar la foto. Intenta con otra o con un PDF.");
  }
}
