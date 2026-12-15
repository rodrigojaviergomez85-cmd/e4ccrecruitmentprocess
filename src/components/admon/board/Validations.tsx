import { useState } from "react";
import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AdmonReferenceCalls } from "@/components/admon/ReferenceCalls";
import { REFERENCE_STATE_LABELS, daysInStage, referenceState, trainingReady, type ReferenceState } from "@/lib/admon-board";
import type { AdmonCandidate } from "@/lib/admon.functions";
import { cn } from "@/lib/utils";
import { AgeChip, Chip, Empty, fmtDay, actionCls, tdCls, thCls, type BoardCtx, type Tone } from "./shared";

const TONE: Record<ReferenceState, Tone> = { none: "orange", pending: "orange", progress: "yellow", review: "blue" };
const QUICK = [
  { key: "all", label: "Todas", has: (_: ReferenceState) => true },
  { key: "pending", label: "Referencias pendientes", has: (s: ReferenceState) => s === "none" || s === "pending" },
  { key: "progress", label: "En proceso", has: (s: ReferenceState) => s === "progress" },
  { key: "review", label: "Llamadas completas", has: (s: ReferenceState) => s === "review" },
] as const;

/** People who passed the three filters and have not started Training, with the state of their reference calls. */
export function Validations({ ctx }: { ctx: BoardCtx }) {
  const [quick, setQuick] = useState<(typeof QUICK)[number]["key"]>("all");
  const [open, setOpen] = useState<AdmonCandidate | null>(null);
  const all = ctx.candidates.filter(trainingReady).map((c) => ({ c, ref: referenceState(c) }));
  const filter = QUICK.find((x) => x.key === quick) ?? QUICK[0];
  const rows = all.filter((x) => filter.has(x.ref.state));
  return (
    <div className="space-y-3">
      {!ctx.data.canManageOnboarding && <p className="text-sm text-muted-foreground">Vista de consulta: las validaciones las actualizan Reclutamiento y Generalistas.</p>}
      <div className="flex flex-wrap gap-1">
        {QUICK.map((x) => (
          <button key={x.key} type="button" aria-pressed={quick === x.key} onClick={() => setQuick(x.key)}
            className={cn("h-8 rounded-md border px-2.5 text-sm font-medium", quick === x.key ? "border-navy bg-navy text-navy-foreground" : "bg-card text-muted-foreground hover:text-foreground")}>
            {x.label} <span className="tabular-nums opacity-80">{all.filter((r) => x.has(r.ref.state)).length}</span>
          </button>
        ))}
      </div>
      {rows.length === 0 ? <Empty>{all.length === 0 ? "No hay candidatos en validaciones con los filtros seleccionados." : "Nadie en este estado."}</Empty> : (
        <div className="max-h-[calc(100dvh-15rem)] overflow-auto rounded-lg border bg-card shadow-sm">
          <table className="w-full border-collapse">
            <thead><tr>{["Candidato", "Posición", "País · Sucursal", "Aprobó Filtro 3", "Referencias laborales", "Esperando", ""].map((h) => <th key={h} className={thCls}>{h}</th>)}</tr></thead>
            <tbody className="divide-y">
              {rows.map(({ c, ref }) => (
                <tr key={c.id} className="hover:bg-muted/40">
                  <td className={tdCls}><button type="button" className="text-left font-semibold text-navy hover:underline" onClick={() => ctx.openCandidate(c.id)}>{c.full_name}</button></td>
                  <td className={tdCls}>{c.position}</td>
                  <td className={tdCls}>{[c.country, c.branch].filter(Boolean).join(" · ") || "—"}</td>
                  <td className={cn(tdCls, "whitespace-nowrap")}>{fmtDay(c.technical_at)}</td>
                  <td className={tdCls}><Chip tone={TONE[ref.state]}>{REFERENCE_STATE_LABELS[ref.state]}{ref.total > 0 ? ` · ${ref.done}/${ref.total}` : ""}</Chip></td>
                  <td className={tdCls}><AgeChip days={daysInStage(c, ctx.now)} /></td>
                  <td className={cn(tdCls, actionCls)}><Button size="sm" variant="outline" onClick={() => setOpen(c)}><Phone /> Referencias</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={Boolean(open)} onOpenChange={(v) => { if (!v) setOpen(null); }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader><DialogTitle>Referencias — {open?.full_name}</DialogTitle></DialogHeader>
          {open && <AdmonReferenceCalls candidate={open} editable={ctx.data.canManageOnboarding} onSaved={() => setOpen(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
