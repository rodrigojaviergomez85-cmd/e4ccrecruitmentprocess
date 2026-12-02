/** CV photos/files attached to an ADMON candidate (physical CVs photographed at on-site screenings). */
import type { AdmonAccess, AdmonStage } from "./admon";

export const CV_BUCKET = "admon-cvs";
export const CV_MAX_FILES = 10;
export const CV_MAX_BYTES = 10 * 1024 * 1024;
export const CV_TYPES: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "application/pdf": "pdf",
};
export const CV_ACCEPT = Object.keys(CV_TYPES).join(",");
export type AdmonCvFile = { path: string; name: string; type: string; size: number; by: string | null; at: string };

/** Returns why a file cannot be attached, or null when it can. */
export function cvFileProblem(file: { type: string; size: number }, alreadyAttached: number): string | null {
  if (alreadyAttached >= CV_MAX_FILES) return `Máximo ${CV_MAX_FILES} archivos por candidato.`;
  if (!CV_TYPES[file.type]) return "Usa una foto (JPG, PNG, WEBP, HEIC) o un PDF.";
  if (file.size <= 0 || file.size > CV_MAX_BYTES) return "Cada archivo debe pesar 10 MB o menos.";
  return null;
}

/** Same people who may correct the candidate's basic data: full staff always, Operations Managers while screening. */
export const canAttachAdmonCv = (a: Pick<AdmonAccess, "operationsOnly" | "canScreen">, stage: AdmonStage) =>
  !a.operationsOnly || (a.canScreen && stage === "screening");
