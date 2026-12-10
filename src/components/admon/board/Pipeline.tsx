import { ACTIVITY_STATUS_LABELS, daysInStage, nextActivity, ownerLabel, trainingReady } from "@/lib/admon-board";
import type { AdmonCandidate } from "@/lib/admon.functions";
import { cn } from "@/lib/utils";
import { AdmonProcessActions } from "@/components/admon/ProcessActions";
import { ACTIVITY_TONE, AgeChip, Chip, fmtDay, fmtTime, type BoardCtx } from "./shared";

const COLUMNS: { key: string; title: string; hint: string; has: (c: AdmonCandidate) => boolean }[] = [
  { key: "screening", title: "Filtro 1 · Screening", hint: "Reclutamiento", has: (c) => c.stage === "screening" },
  { key: "operations", title: "Filtro 2 · Operaciones", hint: "Gerente de Operaciones", has: (c) => c.stage === "operations" },
  { key: "technical", title: "Filtro 3 · Técnica", hint: "Gerente de Ventas", has: (c) => c.stage === "technical" },
  { key: "ready", title: "Aprobaron 3 filtros", hint: "Por iniciar Training", has: trainingReady },
];

/** Where every active candidate stands. Cards move only through the evaluations in the file, never by dragging. */
export function Pipeline({ ctx }: { ctx: BoardCtx }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <p>Las tarjetas avanzan solas al registrar el resultado de cada filtro.</p>
        <button type="button" className="font-medium text-navy underline" onClick={() => ctx.set({ tab: "candidatos", f: "rejected", page: undefined })}>Ver no aprobados</button>
      </div>
      <div className="overflow-x-auto pb-2">
        <div className="grid min-w-[52rem] grid-cols-4 gap-3">
          {COLUMNS.map((col) => {
            const list = ctx.candidates.filter(col.has).map((c) => ({ c, next: nextActivity(c, ctx.activities), days: daysInStage(c, ctx.now) ?? 0 })).sort((a, b) => b.days - a.days);
            const count = (status: string) => list.filter((x) => x.next?.status === status).length;
            return (
              <section key={col.key} aria-label={col.title} className="flex max-h-[calc(100dvh-15rem)] min-h-72 flex-col rounded-lg border bg-muted/40">
                <header className="border-b bg-card px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-navy">{col.title}</h2>
                    <span className="rounded-md bg-navy px-2 py-0.5 text-xs font-semibold tabular-nums text-navy-foreground">{list.length}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{col.hint}</p>
                  {col.key !== "ready" && (
                    <p className="mt-1 flex flex-wrap gap-x-3 text-xs">
                      <span>{count("scheduled")} agendados</span><span>{count("unscheduled")} sin fecha</span>
                      <span className={cn(count("overdue") > 0 && "font-semibold text-destructive")}>{count("overdue")} atrasados</span>
                    </p>
                  )}
                </header>
                <ul className="flex-1 space-y-2 overflow-y-auto p-2">
                  {list.length === 0 && <li className="p-4 text-center text-xs text-muted-foreground">Nadie en esta etapa.</li>}
                  {list.map(({ c, next }) => {
                    const canAct = c.stage === "screening" ? ctx.viewer.canScreen : c.stage === "operations" || c.stage === "technical" ? ctx.canAct(c, c.stage) : false;
                    return (
                      <li key={c.id} className="relative">
                        <button type="button" onClick={() => ctx.openCandidate(c.id)} className="w-full rounded-md border bg-card p-2.5 pr-10 text-left shadow-xs transition-colors hover:border-navy/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                          <span className="block truncate text-sm font-semibold text-navy">{c.full_name}</span>
                          <span className="block truncate text-xs text-muted-foreground">{[c.position, c.country, c.branch].filter(Boolean).join(" · ")}</span>
                          <span className="mt-1.5 block truncate text-xs">Responsable: {ownerLabel(c, ctx.names)}</span>
                          <span className="mt-1.5 flex flex-wrap items-center gap-1">
                            {next ? <Chip tone={ACTIVITY_TONE[next.status]} className="max-w-full truncate">{next.at && next.status !== "unscheduled" ? `${fmtDay(next.at)}, ${fmtTime(next.at)} · ` : ""}{ACTIVITY_STATUS_LABELS[next.status]}</Chip> : null}
                            <AgeChip days={daysInStage(c, ctx.now)} />
                          </span>
                        </button>
                        <div className="absolute right-1.5 top-1.5 rounded-md bg-card/90">
                          <AdmonProcessActions candidate={c} activity={next} canAct={canAct} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
