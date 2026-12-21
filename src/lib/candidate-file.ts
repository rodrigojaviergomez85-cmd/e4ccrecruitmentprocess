/** Read-only candidate file: turns the saved interview answers into labelled rows for display. */

const LABELS: Record<string, string> = {
  lob: "LOB",
  why_e4cc: "Why E4CC",
  mistakes_wh: "Mistakes and WH questions roleplay",
  past_question: "Question in past",
  ff_date: "Final interview date",
  ff_time: "Final interview time",
  ff_mode: "Final interview mode",
  ff_known: "Final interview date known",
  ff_branch: "Final interview branch",
  ff_address: "Final interview address",
  ff_map_link: "Final interview map link",
  ff_timezone: "Final interview time zone",
  ff_interviewer: "Final interview Manager",
  "stage:reconfirmation": "Reconfirmation notes",
  "stage:grammar": "Grammar and English notes",
  "stage:demo": "Teaching demo notes",
  "stage:feedback": "Private feedback notes",
  "stage:retake": "Demo retake notes",
  "training:start_date": "Training start date",
  "training:schedule": "Training schedule",
  "training:timezone": "Training time zone",
  "training:trainer": "Trainer",
  "training:trainer_contact": "Trainer contact",
  "training:branch": "Training branch",
  "training:address": "Training address",
  "training:zoom": "Training Zoom",
  "agreement:lob": "Agreement LOB",
  "agreement:class_same_branch": "Classes in the same branch",
  "agreement:class_branch": "Class branch",
  "agreement:class_schedule": "Class schedule",
  "agreement:modality": "Position modality",
};

/** Keys that hold internal ids or machine-readable copies of a value already shown as text. */
const hidden = (key: string) => /(_id|_struct)$/.test(key);

export function fileLabel(key: string): string {
  const known = LABELS[key];
  if (known) return known;
  const note = key.startsWith("v:");
  const words = key.replace(/^v:/, "").replace(/^[a-z]+:/, "").replace(/_/g, " ").trim();
  const text = words ? words.charAt(0).toUpperCase() + words.slice(1) : key;
  return note ? `Verification note · ${text}` : text;
}

function fileValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(fileValue).filter(Boolean).join(", ");
  return "";
}

export type FileRow = { key: string; label: string; value: string };

/** Answered fields only; internal ids and structured duplicates never show. */
export function fileRows(record: unknown): FileRow[] {
  if (!record || typeof record !== "object" || Array.isArray(record)) return [];
  return Object.entries(record as Record<string, unknown>)
    .filter(([key]) => !hidden(key))
    .map(([key, raw]) => ({ key, label: fileLabel(key), value: fileValue(raw) }))
    .filter((row) => row.value !== "");
}

/** The file opens once the candidate passed Recruitment or reached the Manager interview or an agreement. */
export function candidateFileVisible(file: {
  interviews: { final_result: string | null }[];
  managerEvaluations: unknown[];
  agreements: unknown[];
}): boolean {
  return (
    file.interviews.some((i) => i.final_result === "Approved for last step") ||
    file.managerEvaluations.length > 0 ||
    file.agreements.length > 0
  );
}

export function fileDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return "";
  const m = Math.floor(seconds / 60);
  return `${m}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

const AGREEMENT_EMAIL: Record<string, string> = {
  sent: "Sent to the candidate",
  uncertain: "Sent — delivery not confirmed",
  failed: "Email failed",
  pending: "Not sent yet",
  pending_agreement: "Not sent — agreement could not be generated",
};

export function agreementStatusLabel(a: { document_status: string; email_status: string }): string {
  const email = AGREEMENT_EMAIL[a.email_status] ?? a.email_status;
  return a.document_status === "superseded" ? `${email} · replaced by a newer version` : email;
}
