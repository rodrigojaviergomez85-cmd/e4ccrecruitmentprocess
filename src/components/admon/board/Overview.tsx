import { Fragment, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight } from "lucide-react";
import { AGE_THRESHOLDS, activityMatchesFilters, daysInStage, funnel, isMine, referenceState, trainingReady, trainingStarted, type AgendaView } from "@/lib/admon-board";
import type { AdmonCandidate } from "@/lib/admon.functions";
import { cn } from "@/lib/utils";
import { AgeChip, Chip, candidateState, type BoardCtx } from "./shared";

const COLS: { label: string; short: string; has: (c: AdmonCandidate) => boolean; f: string }[] = [
  { label: "Expedientes", short: "Exped.", has: () => true, f: "all" },
  { label: "Entrevistados", short: "Entrev.", has: (c) => c.screening_decision != null, f: "interviewed" },
  { label: "Aprobados Filtro 1", short: "F1", has: (c) => c.screening_decision === "Pasa", f: "f1" },
  { label: "Aprobados Filtro 2", short: "F2", has: (c) => c.operations_decision === "Pasa", f: "f2" },
  { label: "Aprobados Filtro 3", short: "F3", has: (c) => c.technical_decision === "Pasa", f: "f3" },
  { label: "Por iniciar Training", short: "Por iniciar", has: trainingReady, f: "ready" },
  { label: "Iniciaron Training", short: "Iniciaron", has: trainingStarted, f: "started" },
];

/** Regional picture in one screen: indicators, funnel, alerts, countries and what waits on the signed-in person. */
export function Overview({ ctx, cohort }: { ctx: BoardCtx; cohort: AdmonCandidate[] }) {
  const { set, now, viewer, candidates, activities } = ctx;
  const [openCountry, setOpenCountry] = useState<string | null>(null);
  const toList = (f: string) => set({ tab: "candidatos", f, page: undefined, q: undefined });
  // Alerts describe today's work, whatever period the indicators show: their lists open without the period.
  const toAlertList = (f: string) => set({ tab: "candidatos", f, page: undefined, q: undefined, period: undefined, from: undefined, to: undefined });
  const toAgenda = (view: AgendaView) => set({ tab: "agenda", view, mode: "list", mine: "0", kind: undefined });
  const { country, branch, position, owner } = ctx.search;
  const scoped = activities.filter((a) => activityMatchesFilters(a, { ...(country ? { country } : {}), ...(branch ? { branch } : {}), ...(position ? { position } : {}), ...(owner ? { owner } : {}) }));
  const steps = funnel(cohort);
  const top = Math.max(1, steps[0]?.count ?? 1);
  const act = (status: string) => scoped.filter((a) => a.status === status).length;
  const refsPending = candidates.filter((c) => trainingReady(c) && referenceState(c).state !== "review").length;
  const critical = candidates.filter((c) => (daysInStage(c, now) ?? 0) >= AGE_THRESHOLDS.critical).length;
  const alerts: { label: string; count: number; go: () => void; red?: boolean }[] = [
    { label: "Entrevistas atrasadas", count: act("overdue"), go: () => toAgenda("atrasadas"), red: true },
    { label: "Sin agendar", count: act("unscheduled"), go: () => toAgenda("sin_agendar") },
    { label: "Resultados pendientes", count: act("review"), go: () => toAgenda("resultado") },
    { label: "No show por reagendar", count: act("no_show"), go: () => toAgenda("no_show") },
    { label: "Referencias pendientes", count: refsPending, go: () => toAlertList("refs") },
    { label: "Aprobados sin iniciar Training", count: candidates.filter(trainingReady).length, go: () => toAlertList("ready") },
    { label: "7 días o más esperando", count: critical, go: () => toAlertList("critical"), red: true },
  ];
  const mine = candidates.filter((c) => isMine(c, viewer)).map((c) => ({ c, days: daysInStage(c, now) ?? 0 })).sort((a, b) => b.days - a.days);
  const countries = [...new Set(cohort.map((c) => c.country || "Sin país"))].sort();
  const inCountry = (name: string) => cohort.filter((c) => (c.country || "Sin país") === name);

  return (
    <div className="space-y-4">
      <section aria-label="Indicadores" className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {COLS.map((k) => (
          <button key={k.label} type="button" onClick={() => toList(k.f)} className="rounded-lg border bg-card px-3 py-2.5 text-left shadow-xs transition-colors hover:border-navy/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            <span className="block text-2xl font-semibold tabular-nums text-navy">{cohort.filter(k.has).length}</span>
            <span className="block text-xs text-muted-foreground">{k.label}</span>
          </button>
        ))}
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-label="Funnel de contratación" className="rounded-lg border bg-card p-4 shadow-xs">
          <h2 className="text-sm font-semibold text-navy">Funnel de contratación</h2>
          <p className="mb-3 text-xs text-muted-foreground">Mismo grupo de expedientes en todos los pasos; el porcentaje compara con el paso anterior.</p>
          <ul className="space-y-2">
            {steps.map((s) => (
              <li key={s.key} className="grid grid-cols-[minmax(0,17rem)_minmax(0,1fr)_2.5rem] items-center gap-3 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{s.label}</span>
                  {s.rate !== null && <span className="block text-xs text-muted-foreground">{s.rate}% del paso anterior · {s.stopped} no avanzaron · {s.open} en proceso</span>}
                </span>
                <span className="h-5 overflow-hidden rounded bg-muted"><span className="block h-full rounded bg-navy" style={{ width: `${Math.max(s.count > 0 ? 2 : 0, (s.count / top) * 100)}%` }} /></span>
                <b className="text-right tabular-nums">{s.count}</b>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Alertas operativas" className="rounded-lg border bg-card p-4 shadow-xs">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy"><AlertTriangle className="h-4 w-4" /> Alertas operativas</h2>
          <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {alerts.map((a) => (
              <li key={a.label}>
                <button type="button" onClick={a.go} className="flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-sm hover:border-navy/50">
                  <span>{a.label}</span>
                  <span className={cn("rounded px-1.5 text-sm font-semibold tabular-nums", a.count === 0 ? "text-muted-foreground" : a.red ? "bg-destructive/10 text-destructive" : "bg-accent text-accent-foreground")}>{a.count}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-label="Distribución regional" className="overflow-x-auto rounded-lg border bg-card shadow-xs">
          <table className="w-full min-w-[36rem] border-collapse text-sm">
            <thead><tr className="bg-muted text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-3 py-2 text-left font-semibold">País</th>{COLS.map((k) => <th key={k.label} className="whitespace-nowrap px-2 py-2 text-right font-semibold">{k.short}</th>)}
            </tr></thead>
            <tbody className="divide-y">
              {countries.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-muted-foreground">No hay expedientes en este período.</td></tr>}
              {countries.map((name) => {
                const list = inCountry(name);
                const open = openCountry === name;
                const branches = [...new Set(list.map((c) => c.branch || "Sin sucursal"))].sort();
                return (
                  <Fragment key={name}>
                    <tr className="hover:bg-muted/40">
                      <td className="px-3 py-2"><button type="button" aria-expanded={open} className="flex items-center gap-1 whitespace-nowrap text-left font-semibold text-navy" onClick={() => setOpenCountry(open ? null : name)}>{open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}{name}</button></td>
                      {COLS.map((k) => <td key={k.label} className="px-2 py-2 text-right tabular-nums">{list.filter(k.has).length}</td>)}
                    </tr>
                    {open && branches.map((b) => (
                      <tr key={b} className="bg-muted/30 text-muted-foreground">
                        <td className="py-1.5 pl-9 pr-3">{b}</td>
                        {COLS.map((k) => <td key={k.label} className="px-2 py-1.5 text-right tabular-nums">{list.filter((c) => (c.branch || "Sin sucursal") === b && k.has(c)).length}</td>)}
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </section>

        <section aria-label="Mis pendientes" className="rounded-lg border bg-card p-4 shadow-xs">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-navy">Mis pendientes <span className="tabular-nums text-muted-foreground">({mine.length})</span></h2>
            {mine.length > 6 && <button type="button" className="text-sm font-medium text-navy underline" onClick={() => toList("mine")}>Ver todos</button>}
          </div>
          {mine.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No tienes candidatos esperando tu acción.</p> : (
            <ul className="divide-y">
              {mine.slice(0, 6).map(({ c }) => (
                <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-1.5">
                  <button type="button" className="min-w-0 text-left" onClick={() => ctx.openCandidate(c.id)}>
                    <span className="block truncate text-sm font-semibold text-navy">{c.full_name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{c.position}</span>
                  </button>
                  <span className="flex shrink-0 flex-wrap justify-end gap-1"><Chip tone={candidateState(c).tone}>{candidateState(c).label}</Chip><AgeChip days={daysInStage(c, now)} /></span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
