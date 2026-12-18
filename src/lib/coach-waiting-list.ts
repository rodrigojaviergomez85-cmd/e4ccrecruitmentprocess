import { z } from "zod";
import { segmentSeconds } from "./aht-rules";
import { branchesFor, officialBranchName } from "./branches";

export const WAITING_AVAILABILITY = ["AM", "PM", "Weekends only"] as const;
export const waitingDetailsSchema = z.object({
  availability: z.array(z.enum(WAITING_AVAILABILITY)).min(1, "Select availability").max(3).transform((v) => [...new Set(v)]),
  countryCode: z.string().regex(/^[A-Z]{2}$/, "Select a country"),
  lob: z.enum(["online", "onsite"]),
  branch: z.string().trim().min(1, "Select a branch").max(120),
  reason: z.string().trim().min(1, "Enter the reason for waiting").max(300),
  notes: z.string().trim().max(2000).default(""),
}).superRefine((d, ctx) => {
  if (d.lob === "online" ? d.branch !== "Online" : !branchesFor(d.countryCode).includes(d.branch))
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["branch"], message: "Select a branch in the selected country" });
});
export type WaitingDetails = z.infer<typeof waitingDetailsSchema>;
export const waitingSaveSchema = z.object({ applicationId: z.string().uuid(), details: waitingDetailsSchema });
export function readWaitingDetails(value: unknown): (WaitingDetails & { enteredAt: string; previousStatus: string }) | null {
  const result = waitingDetailsSchema.and(z.object({ enteredAt: z.string().datetime(), previousStatus: z.string().max(80) })).safeParse(value);
  return result.success ? result.data : null;
}
export function latestWaitingEvaluation<T extends { attempt_number: number | null }>(rows: T | T[] | null | undefined): T | null {
  if (!Array.isArray(rows)) return rows ?? null;
  return rows.reduce<T | null>((latest, row) => !latest || (row.attempt_number ?? 0) > (latest.attempt_number ?? 0) ? row : latest, null);
}
export function waitingAssessment(evaluation?: { status: string | null; final_result: string | null } | null) {
  return evaluation?.status === "Submitted" && evaluation.final_result === "Approved for last step" ? "Approved" : "Pending evaluation";
}
export function canEnterWaitingList(app: { status: string; archived_at?: string | null; withdrawn_at?: string | null }) {
  const status = app.status.trim().toLowerCase();
  return !app.archived_at && !app.withdrawn_at && !["rejected", "approved for training", "hired", "withdrawn", "canceled", "not eligible", "not approved"].some((closed) => status.startsWith(closed));
}
export function suggestedAvailability(schedule: string) {
  if (/^weekends only$/i.test(schedule.trim())) return ["Weekends only"] as WaitingDetails["availability"];
  if (/full time/i.test(schedule)) return ["AM", "PM"] as WaitingDetails["availability"];
  if (/\bAM\b/i.test(schedule) && !/\bPM\b/i.test(schedule)) return ["AM"] as WaitingDetails["availability"];
  if (/\bPM\b/i.test(schedule) && !/\bAM\b/i.test(schedule)) return ["PM"] as WaitingDetails["availability"];
  return [];
}
export function waitingDefaults(candidate: Record<string, unknown>, countryCode: string | null, modality: string | null) {
  const code = String(candidate["country"] || countryCode || "");
  const lob = String(candidate["lob"] || modality || "").toLowerCase();
  return { countryCode: code, lob, branch: lob === "online" ? "Online" : officialBranchName(String(candidate["branch"] || ""), code), availability: suggestedAvailability(String(candidate["schedule"] || "")), reason: "", notes: "" };
}

export function waitingTimerPause(row: { status: string; timer_started_at: string | null; timer_ended_at: string | null; timer_last_seen_at: string | null; handle_seconds: number | null }, now: number) {
  if (!row.timer_started_at || row.timer_ended_at || ["Submitted", "Retake pending"].includes(row.status)) return null;
  return { timer_started_at: null, timer_active_user_id: null, handle_seconds: (row.handle_seconds ?? 0) + segmentSeconds(row.timer_started_at, row.timer_last_seen_at, now) };
}
