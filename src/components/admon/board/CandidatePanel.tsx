import { Link } from "@tanstack/react-router";
import { ArrowRight, CalendarSync, Mail, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { AdmonProcessActions } from "@/components/admon/ProcessActions";
import { ACTIVITY_STATUS_LABELS, KIND_LABELS, daysInStage, nextActivity, ownerLabel } from "@/lib/admon-board";
import { dropoutLabel } from "@/lib/admon";
import { ACTIVITY_TONE, AgeChip, Chip, PlayerBadge, candidateState, fmtDay, fmtTime, type BoardCtx } from "./shared";

/** Side panel with the essentials of a candidate, so nobody leaves the board for basic information. */
export function CandidatePanel({ id, ctx, onClose }: { id: string | null; ctx: BoardCtx; onClose: () => void }) {
  const c = ctx.data.candidates.find((x) => x.id === id);
  if (!c) return null;
  const state = candidateState(c);
  const next = nextActivity(c, ctx.activities);
  const who = (uid: string | null) => ctx.names.get(uid ?? "") ?? null;
  const steps: { at: string | null | undefined; text: string }[] = [
    { at: c.created_at, text: "Expediente creado" },
    { at: c.screening_at, text: `Filtro 1: ${c.screening_decision ?? "sin resultado"}${who(c.screening_by) ? ` · ${who(c.screening_by)}` : ""}` },
    { at: c.operations_scheduled_at, text: `Filtro 2 agendado${who(c.operations_interviewer) ? ` con ${who(c.operations_interviewer)}` : ""}` },
    { at: c.operations_no_show_at, text: "Filtro 2: No show" },
    { at: c.operations_at, text: `Filtro 2: ${c.operations_decision ?? "sin resultado"}${who(c.operations_interviewer) ? ` · ${who(c.operations_interviewer)}` : ""}` },
    { at: c.technical_scheduled_at, text: `Filtro 3 agendado${who(c.technical_interviewer) ? ` con ${who(c.technical_interviewer)}` : ""}` },
    { at: c.technical_no_show_at, text: "Filtro 3: No show" },
    { at: c.technical_at, text: `Filtro 3: ${c.technical_decision ?? "sin resultado"}${who(c.technical_interviewer) ? ` · ${who(c.technical_interviewer)}` : ""}` },
    { at: c.dropout_at, text: `Dropout: ${dropoutLabel(c) ?? "No continuará"}${c.dropout_note ? ` · ${c.dropout_note}` : ""}${who(c.dropout_by ?? null) ? ` · ${who(c.dropout_by ?? null)}` : ""}` },
  ].filter((s) => s.at).sort((a, b) => new Date(a.at as string).getTime() - new Date(b.at as string).getTime());
  const kind = c.stage === "operations" || c.stage === "technical" ? c.stage : null;
  const canAct = c.stage === "screening" ? ctx.viewer.canScreen : kind ? ctx.canAct(c, kind) : false;
  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-navy">{c.full_name}</SheetTitle>
          <SheetDescription>{[c.position, c.country || "País pendiente", c.branch].filter(Boolean).join(" · ")}</SheetDescription>
        </SheetHeader>
        <div className="space-y-5 px-4 pb-6">
          <div className="flex flex-wrap items-center gap-2"><Chip tone={state.tone}>{state.label}</Chip><PlayerBadge technical={c.technical} /><AgeChip days={daysInStage(c, ctx.now)} /></div>
          <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Responsable</dt><dd>{ownerLabel(c, ctx.names)}</dd>
            <dt className="text-muted-foreground">Próxima actividad</dt>
            <dd>{next ? <>{KIND_LABELS[next.kind]} · {next.at ? `${fmtDay(next.at)}, ${fmtTime(next.at)}` : "sin fecha"} <Chip tone={ACTIVITY_TONE[next.status]} className="ml-1">{ACTIVITY_STATUS_LABELS[next.status]}</Chip></> : "Ninguna pendiente"}</dd>
            <dt className="text-muted-foreground">Teléfono</dt><dd className="flex items-center gap-1 break-all">{c.phone ? <><Phone className="h-3.5 w-3.5 shrink-0" /> {c.phone}</> : "Sin teléfono"}</dd>
            <dt className="text-muted-foreground">Correo</dt><dd className="flex items-center gap-1 break-all">{c.email ? <><Mail className="h-3.5 w-3.5 shrink-0" /> {c.email}</> : "Sin correo"}</dd>
          </dl>
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Historial</h3>
            <ol className="space-y-2 border-l pl-4 text-sm">
              {steps.map((s) => <li key={`${s.at}-${s.text}`}><span className="block text-xs text-muted-foreground">{fmtDay(s.at)}, {fmtTime(s.at)}</span>{s.text}</li>)}
            </ol>
          </section>
          <div className="flex flex-wrap gap-2">
            <Button asChild><Link to="/admon/$id" params={{ id: c.id }}>Abrir expediente <ArrowRight /></Link></Button>
            {kind && ctx.canAct(c, kind) && (
              <Button variant="outline" onClick={() => { onClose(); ctx.schedule(c, kind); }}><CalendarSync /> {(kind === "operations" ? c.operations_scheduled_at : c.technical_scheduled_at) ? "Reagendar" : "Agendar"}</Button>
            )}
            <AdmonProcessActions candidate={c} activity={next} canAct={canAct} />
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
