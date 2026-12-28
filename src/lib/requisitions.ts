/**
 * Requisitions created by managers: the conditions a cupo must carry before
 * Recruitment fills it. Pure rules only — no database access — so the screen,
 * the server function and the tests all check the same conditions.
 */
import { z } from "zod";
import { ONSITE_BRANCHES } from "./branches";
import { TIME_OPTIONS, fmt12 } from "./schedule";

export const REQUISITION_AREAS = ["coaches", "admon"] as const;
export type RequisitionArea = (typeof REQUISITION_AREAS)[number];
export const AREA_LABELS: Record<RequisitionArea, string> = {
  coaches: "Coaches",
  admon: "ADMON",
};

export const REQUISITION_LOB_GROUPS = ["ONLINE", "EL SALVADOR", "NICARAGUA", "GUATEMALA"] as const;
export type RequisitionLobGroup = (typeof REQUISITION_LOB_GROUPS)[number];

/** Onsite LOBs already carry their country; Online needs one chosen by the manager. */
export const LOB_GROUP_COUNTRY: Record<string, string> = {
  "EL SALVADOR": "SV",
  NICARAGUA: "NI",
  GUATEMALA: "GT",
};

export const REQUISITION_COUNTRIES = ["SV", "GT", "NI", "HN", "MX", "CO"] as const;
export const COUNTRY_LABELS: Record<string, string> = {
  SV: "El Salvador",
  GT: "Guatemala",
  NI: "Nicaragua",
  HN: "Honduras",
  MX: "México",
  CO: "Colombia",
};

export const requisitionPositionSchema = z.string().trim().min(1, "Indica la posición.").max(200);

export const REQUISITION_POSITIONS = ["AGENTE DE VENTAS Y ATENCION AL CLIENTE", "Gerente", "Mantenimiento"] as const;

export const REQUISITION_SHIFTS = ["FULL TIME", "PART TIME"] as const;
export const REQUISITION_WORK_SCHEDULES = ["Jornada AM", "Jornada PM", "Horarios Rotativos"] as const;
export const REQUISITION_CONTRACT_TYPES = ["PLAZA FIJA", "TEMPORAL"] as const;
export const REQUISITION_PRIORITIES = ["ALTA", "MEDIA", "BAJA"] as const;
export const REQUISITION_REASONS = ["REEMPLAZO", "CRECIMIENTO", "NUEVA PLAZA"] as const;
export const REQUISITION_STATUSES = ["ABIERTA", "CERRADA"] as const;
export const REQUISITION_CURRENCIES = ["USD", "GTQ", "NIO", "HNL", "MXN", "COP"] as const;

/** ADMON managers create and close their requisitions; Recruitment and the rest only read them. */
export function canManageManagerRequisitions(tier: {
  isAdmin: boolean;
  isOperationsManager: boolean;
  isTechnicalInterviewer: boolean;
}) {
  return tier.isAdmin || tier.isOperationsManager || tier.isTechnicalInterviewer;
}

/** The country a requisition belongs to: the LOB's own for onsite, the chosen one for Online. */
export function requisitionCountry(lobGroup: string, countryCode: string) {
  return lobGroup === "ONLINE" ? countryCode : (LOB_GROUP_COUNTRY[lobGroup] ?? countryCode);
}

/** Branches a manager may pick for that country. Online has no physical branch. */
export function requisitionBranches(lobGroup: string, countryCode: string): string[] {
  if (lobGroup === "ONLINE") return ["Online"];
  return ONSITE_BRANCHES[requisitionCountry(lobGroup, countryCode)] ?? [];
}

/** Training hours are picked from the shared time lists; an empty pair means not specified. */
export function requisitionTrainingSchedule(start: string, end: string): string | null {
  if (!start && !end) return "";
  if (!TIME_OPTIONS.includes(start) || !TIME_OPTIONS.includes(end) || end <= start) return null;
  return `${fmt12(start)} - ${fmt12(end)}`;
}

const PRIORITY_RANK: Record<string, number> = { ALTA: 0, MEDIA: 1, BAJA: 2 };

/** Open first, then most urgent, then closest deadline; closed ones sink to the bottom. */
export function sortManagerRequisitions<T extends { status: string; priority: string; deadline: string | null }>(
  rows: readonly T[],
): T[] {
  return [...rows].sort((a, b) => {
    const open = (a.status === "ABIERTA" ? 0 : 1) - (b.status === "ABIERTA" ? 0 : 1);
    if (open) return open;
    const rank = (PRIORITY_RANK[a.priority] ?? 3) - (PRIORITY_RANK[b.priority] ?? 3);
    if (rank) return rank;
    return String(a.deadline ?? "9999-12-31").localeCompare(String(b.deadline ?? "9999-12-31"));
  });
}

/** What is still missing before a manager can save the requisition, or null when it is complete. */
export function managerRequisitionProblem(input: {
  lobGroup: string;
  countryCode: string;
  branch: string;
  shift: string;
  contractType: string;
  spots: number;
  currency: string;
}): string | null {
  if (!REQUISITION_LOB_GROUPS.includes(input.lobGroup as RequisitionLobGroup)) return "Elige la LOB.";
  const country = requisitionCountry(input.lobGroup, input.countryCode);
  if (!REQUISITION_COUNTRIES.includes(country as (typeof REQUISITION_COUNTRIES)[number])) return "Elige el país.";
  if (!input.branch.trim()) return "Elige la sucursal de trabajo.";
  if (!REQUISITION_SHIFTS.includes(input.shift as (typeof REQUISITION_SHIFTS)[number])) return "Elige si la jornada es full time o part time.";
  if (!REQUISITION_CONTRACT_TYPES.includes(input.contractType as (typeof REQUISITION_CONTRACT_TYPES)[number])) return "Elige si la plaza es fija o temporal.";
  if (!Number.isInteger(input.spots) || input.spots < 1) return "Pon al menos un cupo.";
  if (!REQUISITION_CURRENCIES.includes(input.currency as (typeof REQUISITION_CURRENCIES)[number])) return "Elige la moneda del salario.";
  return null;
}
