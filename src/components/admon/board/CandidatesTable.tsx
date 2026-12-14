import { Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, Download, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ACTIVITY_STATUS_LABELS, CANDIDATE_FILTERS, EXTRA_FILTER_LABELS, KIND_LABELS, daysInStage, matchesCandidateFilter, nextActivity, ownerLabel } from "@/lib/admon-board";
import type { AdmonCandidate } from "@/lib/admon.functions";
import { cn } from "@/lib/utils";
import { AgeChip, Chip, Empty, PlayerBadge, candidateState, fmtDay, fmtTime, selectSm, actionCls, tdCls, thCls, type BoardCtx } from "./shared";

const SIZES = [25, 50, 100];
const lastMove = (c: AdmonCandidate) => c.technical_at ?? c.operations_at ?? c.screening_at ?? c.created_at;

/** The whole ADMON base: search, filters, sorting, pages and export of what is listed. */
export function CandidatesTable({ ctx, cohort }: { ctx: BoardCtx; cohort: AdmonCandidate[] }) {
  const { search, set, viewer, now, names } = ctx;
  const filter = search.f ?? "active";
  const term = (search.q ?? "").trim().toLowerCase();
  const digits = term.replace(/\D/g, "");
  const rows = cohort.filter((c) => matchesCandidateFilter(c, filter, viewer, now)
    && (!term || `${c.full_name} ${c.email} ${c.position} ${c.country} ${c.branch}`.toLowerCase().includes(term) || (digits.length >= 4 && c.phone.replace(/\D/g, "").includes(digits))));
  const sort = search.sort ?? "-created";
  const desc = sort.startsWith("-");
  const key = desc ? sort.slice(1) : sort;
  const value = (c: AdmonCandidate): string | number => key === "name" ? c.full_name.toLowerCase() : key === "position" ? c.position : key === "country" ? `${c.country} ${c.branch}`
    : key === "state" ? candidateState(c).label : key === "owner" ? ownerLabel(c, names) : key === "days" ? daysInStage(c, now) ?? -1 : key === "move" ? lastMove(c) : c.created_at;
  const sorted = [...rows].sort((a, b) => { const x = value(a); const y = value(b); return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1); });
  const size = SIZES.includes(search.size ?? 0) ? (search.size as number) : 25;
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const page = Math.min(search.page ?? 1, pages);
  const shown = sorted.slice((page - 1) * size, page * size);
  const extra = EXTRA_FILTER_LABELS[filter];

  function exportCsv() {
    const head = ["Nombre", "Posición", "País", "Sucursal", "Fecha de aplicación", "Estado", "Responsable", "Días en etapa", "Próxima actividad", ...(viewer.operationsOnly ? [] : ["Correo", "Teléfono"])];
    const lines = sorted.map((c) => {
      const next = nextActivity(c, ctx.activities);
      return [c.full_name, c.position, c.country, c.branch, fmtDay(c.created_at), candidateState(c).label, ownerLabel(c, names), daysInStage(c, now) ?? "",
        next ? `${KIND_LABELS[next.kind]} ${next.at ? `${fmtDay(next.at)} ${fmtTime(next.at)}` : "sin fecha"}` : "", ...(viewer.operationsOnly ? [] : [c.email, c.phone])];
    });
    const csv = [head, ...lines].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `candidatos-admon-${new Date(now).toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const Th = ({ k, children }: { k: string; children: string }) => (
    <th className={thCls} aria-sort={key === k ? (desc ? "descending" : "ascending") : "none"}>
      <button type="button" className="flex items-center gap-1 uppercase" onClick={() => set({ sort: key === k && !desc ? `-${k}` : k, page: undefined })}>
        {children}{key === k && (desc ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
      </button>
    </th>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {[...CANDIDATE_FILTERS, ...(extra ? [{ key: filter, label: extra }] : [])].map((f) => (
            <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => set({ f: f.key === "active" ? undefined : f.key, page: undefined })}
              className={cn("h-8 rounded-md border px-2.5 text-sm font-medium", filter === f.key ? "border-navy bg-navy text-navy-foreground" : "bg-card text-muted-foreground hover:text-foreground")}>
              {f.label} <span className="tabular-nums opacity-80">{cohort.filter((c) => matchesCandidateFilter(c, f.key, viewer, now)).length}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-1 items-center justify-end gap-2">
          <div className="relative w-full max-w-xs">
            <Search className="absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
            <Input aria-label="Buscar candidatos" placeholder="Nombre, correo, teléfono, puesto, país…" className="h-8 pl-8" value={search.q ?? ""} onChange={(e) => set({ q: e.target.value || undefined, page: undefined })} />
          </div>
          <Button variant="outline" size="sm" disabled={sorted.length === 0} onClick={exportCsv}><Download /> Exportar</Button>
        </div>
      </div>
      {sorted.length === 0 ? <Empty>No hay candidatos con los filtros seleccionados.</Empty> : (
        <div className="max-h-[calc(100dvh-18rem)] min-h-64 overflow-auto rounded-lg border bg-card shadow-sm">
          <table className="w-full border-collapse">
            <thead><tr>
              <Th k="name">Candidato</Th><Th k="position">Posición</Th><Th k="country">País · Sucursal</Th><Th k="created">Aplicó</Th><Th k="state">Etapa y estado</Th>
              <Th k="owner">Responsable</Th><Th k="move">Último movimiento</Th><th className={thCls}>Próxima actividad</th><Th k="days">Esperando</Th><th className={thCls} />
            </tr></thead>
            <tbody className="divide-y">
              {shown.map((c) => {
                const state = candidateState(c);
                const next = nextActivity(c, ctx.activities);
                return (
                  <tr key={c.id} className="hover:bg-muted/40">
                    <td className={tdCls}><button type="button" className="text-left font-semibold text-navy hover:underline" onClick={() => ctx.openCandidate(c.id)}>{c.full_name}</button></td>
                    <td className={tdCls}>{c.position}</td>
                    <td className={tdCls}>{[c.country, c.branch].filter(Boolean).join(" · ") || "—"}</td>
                    <td className={cn(tdCls, "whitespace-nowrap")}>{fmtDay(c.created_at)}</td>
                    <td className={cn(tdCls, "max-w-none")}><Chip tone={state.tone}>{state.label}</Chip><PlayerBadge technical={c.technical} className="ml-1" /></td>
                    <td className={tdCls}>{ownerLabel(c, names)}</td>
                    <td className={cn(tdCls, "whitespace-nowrap")}>{fmtDay(lastMove(c))}</td>
                    <td className={tdCls}>{next ? <span className="whitespace-nowrap">{next.at && next.status !== "unscheduled" ? `${fmtDay(next.at)}, ${fmtTime(next.at)}` : ACTIVITY_STATUS_LABELS[next.status]}</span> : "—"}</td>
                    <td className={tdCls}><AgeChip days={daysInStage(c, now)} /></td>
                    <td className={cn(tdCls, actionCls)}><Button size="sm" variant="outline" asChild><Link to="/admon/$id" params={{ id: c.id }}>Expediente</Link></Button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground" aria-live="polite">{sorted.length} {sorted.length === 1 ? "candidato" : "candidatos"}</span>
        <div className="flex items-center gap-2">
          <select aria-label="Registros por página" className={selectSm} value={size} onChange={(e) => set({ size: Number(e.target.value) === 25 ? undefined : Number(e.target.value), page: undefined })}>
            {SIZES.map((s) => <option key={s} value={s}>{s} por página</option>)}
          </select>
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => set({ page: page - 1 })}>Anterior</Button>
          <span className="tabular-nums">Página {page} de {pages}</span>
          <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => set({ page: page + 1 })}>Siguiente</Button>
        </div>
      </div>
    </div>
  );
}
