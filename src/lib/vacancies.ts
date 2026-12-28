import { z } from "zod";
import { ONLINE_FIXED } from "./agreements/constants";

import { canonicalBranchName } from "./branches";
import { REQUISITION_LOB_GROUPS } from "./requisitions";

/** External application links. ADMON never exposes its private scheduling link here. */
export const ADMON_APPLICATION_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLScLA7PQbFiggfw540UfbOTCVrnh6cqOVzxSpiAJFSRMGF-jSw/viewform";
export const COACHES_APPLICATION_PATH = "/apply";

export const VACANCY_AREAS = ["admon", "coaches"] as const;
export type VacancyArea = (typeof VACANCY_AREAS)[number];

export type VacancyFilters = {
  area?: VacancyArea | undefined;
  lob?: string | undefined;
  branch?: string | undefined;
};

const vacancyQuerySchema = z.object({
  area: z.enum(VACANCY_AREAS).optional(),
  lob: z.enum(REQUISITION_LOB_GROUPS).optional(),
  branch: z.string().trim().min(1).max(200).optional(),
});

/** Validate and normalize the public API query. Null means the caller sent an unsupported filter. */
export function parseVacancyQuery(params: URLSearchParams): VacancyFilters | null {
  const value = (key: string) => {
    const raw = params.get(key)?.trim();
    return raw || undefined;
  };
  const parsed = vacancyQuerySchema.safeParse({
    area: value("area")?.toLowerCase(),
    lob: value("lob")?.toUpperCase(),
    branch: value("branch"),
  });
  return parsed.success ? parsed.data : null;
}

export type ManagerRequisitionRecord = {
  id: string;
  position: string | null;
  lob_group: string;
  branch: string;
  shift: string;
  work_schedule: string;
  salary: number | string | null;
  currency: string;
  training_branch: string;
  training_schedule: string;
  contract_type: string;
  spots: number;
  priority: string;
  deadline: string | null;
  reason: string;
  status: string;
};

export type AdmonVacancy = {
  id: string;
  area: "admon";
  position: string | null;
  lob: string;
  branch: string;
  spots: number;
  shift: string;
  workSchedule: string;
  salary: { amount: number | null; currency: string };
  trainingBranch: string;
  trainingSchedule: string;
  contractType: string;
  priority: string;
  deadline: string | null;
  reason: string;
  applicationUrl: string;
};

/** Only candidate-facing conditions leave the private manager requisition. */
export function admonVacancy(row: ManagerRequisitionRecord): AdmonVacancy {
  return {
    id: row.id,
    area: "admon",
    position: row.position?.trim() || null,
    lob: row.lob_group,
    branch: row.branch,
    spots: row.spots,
    shift: row.shift,
    workSchedule: row.work_schedule,
    salary: { amount: row.salary === null ? null : Number(row.salary), currency: row.currency },
    trainingBranch: row.training_branch,
    trainingSchedule: row.training_schedule,
    contractType: row.contract_type,
    priority: row.priority,
    deadline: row.deadline,
    reason: row.reason,
    applicationUrl: ADMON_APPLICATION_URL,
  };
}

export type CoachSpotRecord = {
  id: string;
  group: string;
  branch: string;
  waveStart: string | null;
  requestDate: string | null;
  spotType: string;
  agreedSchedule: string;
};

export type CoachVacancy = {
  id: string;
  area: "coaches";
  position: "Coaches";
  trainingSchedule: string | null;
  lob: string;
  branch: string;
  spots: number;
  spotType: string;
  waveStart: string | null;
  requestDate: string | null;
  workSchedule: string;
  applicationUrl: string;
};

/** Coaches keep using the existing application flow; the origin also works in preview. */
export function coachVacancy(spot: CoachSpotRecord, requestUrl: string): CoachVacancy {
  return {
    id: spot.id,
    area: "coaches",
    position: "Coaches",
    trainingSchedule: spot.group === "ONLINE" ? ONLINE_FIXED.training : null,
    lob: spot.group,
    branch: spot.branch,
    spots: 1,
    spotType: spot.spotType,
    waveStart: spot.waveStart,
    requestDate: spot.requestDate,
    workSchedule: spot.group === "ONLINE" ? ONLINE_FIXED.classes : spot.agreedSchedule,
    applicationUrl: new URL(COACHES_APPLICATION_PATH, requestUrl).toString(),
  };
}

export type Vacancy = AdmonVacancy | CoachVacancy;

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

/** Branch filtering accepts official and historical spellings without rewriting stored records. */
export function vacancyMatches(vacancy: Vacancy, filters: VacancyFilters): boolean {
  if (filters.area && vacancy.area !== filters.area) return false;
  if (filters.lob && vacancy.lob !== filters.lob) return false;
  if (filters.branch) {
    const wanted = fold(canonicalBranchName(filters.branch));
    if (fold(canonicalBranchName(vacancy.branch)) !== wanted) return false;
  }
  return true;
}
