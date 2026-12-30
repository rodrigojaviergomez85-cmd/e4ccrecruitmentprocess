import { ffStartIso } from "./evaluations";

export type ManagerBusyInterval = { starts_at: string; ends_at: string };
export const MANAGER_BUSY_MESSAGE = "This Manager already has an interview at that time. Choose an available time or another Manager.";
export const MANAGER_TIME_OPTIONS = Array.from({ length: 288 }, (_, n) => `${String(Math.floor(n / 12)).padStart(2, "0")}:${String((n % 12) * 5).padStart(2, "0")}`);

export function managerTimeBusy(startIso: string | null, durationMinutes: number, busy: ManagerBusyInterval[]) {
  if (!startIso) return false;
  const start = Date.parse(startIso);
  const end = start + durationMinutes * 60000;
  return busy.some((b) => Date.parse(b.starts_at) < end && Date.parse(b.ends_at) > start);
}

export function managerTimeAvailable(date: string, time: string, timezone: string, durationMinutes: number, busy: ManagerBusyInterval[], nowMs: number) {
  const at = ffStartIso(date, time, timezone);
  return Boolean(at && Date.parse(at) > nowMs && !managerTimeBusy(at, durationMinutes, busy));
}