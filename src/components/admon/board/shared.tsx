import type { ReactNode } from "react";
import type { listAdmon, AdmonCandidate } from "@/lib/admon.functions";
import { FILTER_NUMBER, PLAYER_TIER_TONE, dropoutLabel, failedStage, playerTier } from "@/lib/admon";
import { AGE_LABELS, ageLevel, type Activity, type ActivityStatus, type AdmonSearch, type AgeLevel, type SearchPatch, type Viewer } from "@/lib/admon-board";
import { cn } from "@/lib/utils";

export type AdmonData = Awaited<ReturnType<typeof listAdmon>>;
export type BoardCtx = {
  data: AdmonData; candidates: AdmonCandidate[]; names: Map<string, string>; viewer: Viewer; now: number; activities: Activity[];
  search: AdmonSearch; set: (patch: SearchPatch) => void; openCandidate: (id: string) => void;
  schedule: (c: AdmonCandidate, kind: "operations" | "technical") => void; canAct: (c: AdmonCandidate, kind: "operations" | "technical") => boolean;
};

/** One colour per meaning across the module; the text label always carries the state too. */
export type Tone = "blue" | "orange" | "yellow" | "green" | "red" | "gray";
const TONES: Record<Tone, string> = {
  blue: "bg-secondary text-navy", orange: "bg-accent text-accent-foreground", yellow: "bg-warning/20 text-warning-foreground",
  green: "bg-success/10 text-success", red: "bg-destructive/10 text-destructive", gray: "bg-muted text-muted-foreground",
};
export function Chip({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium", TONES[tone], className)}>{children}</span>;
}
/** Third-filter classification: A green, B yellow, C red. Nothing is shown until the Sales Manager chooses one. */
export function PlayerBadge({ technical, className }: { technical: unknown; className?: string }) {
  const tier = playerTier(technical);
  if (!tier) return null;
  const tone = PLAYER_TIER_TONE[tier];
  return <span title="Clasificación del tercer filtro" className={cn("inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-bold", tone === "green" ? "bg-success text-success-foreground" : tone === "yellow" ? "bg-warning text-warning-foreground" : "bg-destructive text-destructive-foreground", className)}>{tier}</span>;
}
export const ACTIVITY_TONE: Record<ActivityStatus, Tone> = { scheduled: "blue", overdue: "red", review: "yellow", unscheduled: "orange", done: "green", no_show: "gray" };
const AGE_TONE: Record<AgeLevel, Tone> = { ok: "gray", follow: "yellow", high: "orange", critical: "red" };
export function AgeChip({ days }: { days: number | null }) {
  if (days === null) return <span className="text-muted-foreground">—</span>;
  const level = ageLevel(days);
  return <Chip tone={AGE_TONE[level]}><span title={AGE_LABELS[level]}>{days} {days === 1 ? "día" : "días"}{level === "ok" ? "" : ` · ${AGE_LABELS[level]}`}</span></Chip>;
}

/** Where the person stands, worded so a filter approval is never confused with Training. */
export function candidateState(c: AdmonCandidate): { label: string; tone: Tone } {
  const dropout = dropoutLabel(c);
  if (dropout) return { label: `Dropout · ${dropout}`, tone: "gray" };
  const failed = failedStage(c);
  if (failed) return { label: `No aprobado en Filtro ${FILTER_NUMBER[failed]}`, tone: "gray" };
  if (c.stage === "rejected") return { label: "No aprobado", tone: "gray" };
  if (c.stage === "hired") {
    if (c.training_status === "in_training") return { label: "Inició Training", tone: "green" };
    if (c.training_status === "completed") return { label: "Training completado", tone: "green" };
    if (c.training_status === "dropout") return { label: "Desistió (Dropout)", tone: "gray" };
    return { label: "Aprobó 3 filtros · por iniciar Training", tone: "orange" };
  }
  if (c.stage === "operations") return c.operations_no_show_at ? { label: "Filtro 2 · No show, por reagendar", tone: "gray" } : { label: "Filtro 2 · Operaciones", tone: "blue" };
  if (c.stage === "technical" && c.technical_no_show_at) return { label: "Filtro 3 · No show, por reagendar", tone: "gray" };
  return c.stage === "technical" ? { label: "Filtro 3 · Técnica", tone: "blue" } : { label: "Filtro 1 · Screening", tone: "blue" };
}

const DAY = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Guatemala" });
const TIME = new Intl.DateTimeFormat("es", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "America/Guatemala" });
export const fmtDay = (iso: string | null | undefined) => (iso ? DAY.format(new Date(iso)) : "—");
export const fmtTime = (iso: string | null | undefined) => (iso ? TIME.format(new Date(iso)) : "");
export const selectSm = "h-8 min-w-0 rounded-md border border-input bg-background px-2 text-sm";
export const thCls = "sticky top-0 z-10 bg-muted px-2.5 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground";
/** Last column: stays in view while the table scrolls sideways. */
export const actionCls = "sticky right-0 max-w-none bg-card text-right shadow-[-8px_0_8px_-8px_color-mix(in_oklab,var(--foreground)_15%,transparent)]";
export const tdCls = "max-w-44 truncate whitespace-nowrap px-2.5 py-1.5 align-middle text-sm";
export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">{children}</p>;
}
