import { supabaseAdmin } from "@/integrations/supabase/client.server";

import { AGREEMENT_KEYS, TRAINING_KEYS, normalizeModality } from "./manager-scorecard";
import { sortManagerRequisitions } from "./requisitions";
import { agreementSchedule, openSpots, trainingGroup } from "./training";
import {
  admonVacancy,
  coachVacancy,
  vacancyMatches,
  type CoachSpotRecord,
  type ManagerRequisitionRecord,
  type Vacancy,
  type VacancyFilters,
} from "./vacancies";

const PAGE_SIZE = 1000;
type Page<T> = { data: T[] | null; error: { message: string } | null };

/** Read every matching page; the Data API caps each response. */
async function readAll<T>(read: (from: number, to: number) => PromiseLike<Page<T>>): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await read(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    all.push(...page);
    if (page.length < PAGE_SIZE) return all;
  }
}

type CoachRosterRecord = {
  branch: string | null;
  wave_start: string | null;
  hiring_date: string | null;
  status: string | null;
  certification: string | null;
  covers_both_shifts: boolean | null;
};

type CoachEvaluationRecord = {
  attempt_number: number | null;
  decided_at: string | null;
  submitted_at: string | null;
  sections: unknown;
};

type CoachManagerEvaluationRecord = {
  attempt_number: number | null;
  final_decision: string | null;
  decided_at: string | null;
  evidence: unknown;
};

type CoachApplicationRecord = {
  country_code: string | null;
  city: string | null;
  training_roster: CoachRosterRecord[] | CoachRosterRecord | null;
  recruitment_progress: { work_modality: string | null }[] | { work_modality: string | null } | null;
  interview_evaluations: CoachEvaluationRecord[] | null;
  manager_evaluations: CoachManagerEvaluationRecord[] | null;
};

type CoachSpotRow = {
  id: string;
  lob_group: string;
  branch: string;
  wave_start: string | null;
  request_date: string | null;
  spot_type: string;
  agreed_schedule: string;
};

type CoachHolder = {
  group: string;
  waveStart: string | null;
  status: string;
  branch: string;
  hiringDate: string | null;
  approvedAt: string | null;
  agreedSchedule: string;
  coversBothShifts: boolean;
};

/** The same roster projection used by Training, without names, contacts, documents or comments. */
function coachHolder(a: CoachApplicationRecord): CoachHolder {
  const managerEval = [...(a.manager_evaluations ?? [])]
    .filter((e) => e.final_decision === "Approved for Training")
    .sort((x, y) => (y.attempt_number ?? 0) - (x.attempt_number ?? 0))[0];
  const evidence = (managerEval?.evidence as Record<string, string> | null) ?? {};
  const latestEval =
    [...(a.interview_evaluations ?? [])].sort((x, y) => (y.attempt_number ?? 0) - (x.attempt_number ?? 0))[0] ?? null;
  const roster = (Array.isArray(a.training_roster) ? a.training_roster[0] : a.training_roster) ?? null;
  const progress = (Array.isArray(a.recruitment_progress) ? a.recruitment_progress[0] : a.recruitment_progress) ?? null;
  const modality = normalizeModality(evidence[AGREEMENT_KEYS.modality]) ?? normalizeModality(progress?.work_modality);
  const sections = latestEval?.sections as Record<string, Record<string, unknown>> | null;
  const rosterBranch = String(roster?.branch ?? "").trim();
  const candidateBranch = String(sections?.["candidate"]?.["branch"] ?? "").trim();
  const branch =
    modality === "online"
      ? rosterBranch || "Online"
      : rosterBranch ||
        candidateBranch ||
        (evidence[AGREEMENT_KEYS.classSameBranch] !== "yes" ? String(evidence[AGREEMENT_KEYS.classBranch] ?? "").trim() : "") ||
        String(evidence[TRAINING_KEYS.branch] ?? "").trim() ||
        String(a.city ?? "");
  const certification = roster?.certification ?? "";
  return {
    group: trainingGroup(modality, a.country_code),
    waveStart: roster?.wave_start ?? (evidence[TRAINING_KEYS.startDate] || null),
    status:
      certification === "CERTIFIED" || certification === "NOT CERTIFIED"
        ? certification
        : (roster?.status ?? "RECLUTADO"),
    branch,
    hiringDate: roster?.hiring_date ?? null,
    approvedAt: managerEval?.decided_at ?? null,
    agreedSchedule: agreementSchedule({
      online: modality === "online",
      managerClassSchedule: evidence[AGREEMENT_KEYS.classSchedule],
    }),
    coversBothShifts: roster?.covers_both_shifts ?? false,
  };
}

/** Read-only vacancies for Respond.io. No candidate rows or private scheduling data are returned. */
export async function readVacancies(filters: VacancyFilters, requestUrl: string): Promise<Vacancy[]> {
  const db = supabaseAdmin as any;
  const vacancies: Vacancy[] = [];

  if (!filters.area || filters.area === "admon") {
    const rows = await readAll<ManagerRequisitionRecord>((from, to) =>
      db
        .from("manager_requisitions")
        .select("id, position, lob_group, branch, shift, work_schedule, salary, currency, training_branch, training_schedule, contract_type, spots, priority, deadline, reason, status")
        .eq("status", "ABIERTA")
        .order("created_at")
        .order("id")
        .range(from, to),
    );
    vacancies.push(...sortManagerRequisitions(rows).map(admonVacancy));
  }

  if (!filters.area || filters.area === "coaches") {
    const [spots, applications] = await Promise.all([
      readAll<CoachSpotRow>((from, to) =>
        db
          .from("training_requisitions")
          .select("id, lob_group, branch, wave_start, request_date, spot_type, agreed_schedule")
          .order("wave_start", { ascending: true, nullsFirst: false })
          .order("id")
          .range(from, to),
      ).then((rows) =>
        rows.map((r): CoachSpotRecord => ({
          id: r.id,
          group: r.lob_group,
          branch: r.branch,
          waveStart: r.wave_start,
          requestDate: r.request_date,
          spotType: r.spot_type,
          agreedSchedule: r.agreed_schedule,
        })),
      ),
      readAll<CoachApplicationRecord>((from, to) =>
        db
          .from("applications")
          .select("country_code, city, training_roster(branch, wave_start, hiring_date, status, certification, covers_both_shifts), recruitment_progress(work_modality), interview_evaluations(attempt_number, decided_at, submitted_at, sections), manager_evaluations(attempt_number, final_decision, decided_at, evidence)")
          .eq("status", "Approved for Training")
          .is("archived_at", null)
          .order("id")
          .range(from, to),
      ),
    ]);
    const open = openSpots(spots, applications.map(coachHolder));
    vacancies.push(...open.map((spot) => coachVacancy(spot, requestUrl)));
  }

  return vacancies.filter((vacancy) => vacancyMatches(vacancy, filters));
}
