import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CalendarClock, Loader2, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { AdmonCandidate } from "@/lib/admon.functions";
import { markAdmonNoShow } from "@/lib/admon-stage-emails.functions";
import { canMarkNoShow, formatSecondFilterTime, formatSecondFilterWhen, groupOperationsAgenda, stageEmailBlocked, stageEmailKey, type AdmonStageEmailRow } from "@/lib/admon-stage-emails";
import { cn } from "@/lib/utils";

type Props = {
  title: string;
  candidates: AdmonCandidate[];
  emails: AdmonStageEmailRow[];
  names: Map<string, string>;
  showInterviewer: boolean;
  canAct: (c: AdmonCandidate) => boolean;
};

/** Pending second-filter interviews by day and time, with the interview and no-show actions. */
export function OperationsAgenda({ title, candidates, emails, names, showInterviewer, canAct }: Props) {
  const mark = useServerFn(markAdmonNoShow);
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const now = Date.now();
  const agenda = groupOperationsAgenda(candidates, now);

  async function noShow(c: AdmonCandidate) {
    if (!confirm(`¿Marcar que ${c.full_name} NO se presentó?${c.email ? ` Se le enviará un correo de seguimiento a ${c.email} para reagendar.` : " No tiene correo guardado, así que no se enviará el seguimiento."}`)) return;
    setBusy(c.id);
    try {
      const r = await mark({ data: { id: c.id } });
      await qc.invalidateQueries({ queryKey: ["admon"] });
      toast.success("Marcado como No show");
      if (r.email) (r.email.status === "accepted" ? toast.success : toast.error)(r.email.detail);
    } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar"); } finally { setBusy(null); }
  }

  const row = (c: AdmonCandidate, kind: "pending" | "noshow" | "undated") => {
    const iso = c.operations_scheduled_at ?? null;
    const mail = iso ? emails.find((e) => e.dedupe_key === stageEmailKey("no_show", c.id, new Date(iso).toISOString())) : undefined;
    const started = canMarkNoShow(c, now);
    return (
      <li key={c.id} className="grid gap-3 px-4 py-3 sm:grid-cols-[6.5rem_minmax(0,1fr)_auto] sm:items-center">
        <div className="sm:text-right">
          {kind === "undated" ? <span className="text-sm text-muted-foreground">Sin hora</span> : (
            <span className={cn("text-lg font-semibold tabular-nums", kind === "noshow" ? "text-muted-foreground line-through" : "text-navy")}>{iso ? formatSecondFilterTime(iso) : ""}</span>
          )}
        </div>
        <div className="min-w-0">
          <p className="break-words font-semibold text-navy">{c.full_name}</p>
          <p className="break-words text-sm text-muted-foreground">{[c.position, c.country, c.branch].filter(Boolean).join(" · ")}</p>
          <p className="break-words text-sm">{[c.phone, c.email].filter(Boolean).join(" · ") || "Sin contacto guardado"}</p>
          {showInterviewer && <p className="text-xs text-muted-foreground">Entrevista: {names.get(c.operations_interviewer ?? "") ?? "Sin asignar"}</p>}
          {kind === "noshow" && iso && (
            <p className="mt-1 text-xs text-destructive">
              No se presentó el {formatSecondFilterWhen(iso)}. {mail ? (stageEmailBlocked(mail.status) ? "Correo de seguimiento solicitado." : "El correo de seguimiento falló.") : "Sin correo de seguimiento."} Pendiente de nueva fecha.
            </p>
          )}
          {kind === "undated" && <p className="mt-1 text-xs text-muted-foreground">Reclutamiento aún no ha puesto fecha y hora.</p>}
        </div>
        <div className="flex flex-wrap gap-2 sm:justify-end">
          <Button size="sm" asChild>
            <Link to="/admon/$id" params={{ id: c.id }}>Segunda entrevista <ArrowRight /></Link>
          </Button>
          {canAct(c) && kind === "pending" && (
            <Button size="sm" variant="outline" className="border-destructive text-destructive" disabled={!started || busy === c.id}
              title={started ? "No se presentó: enviar correo de seguimiento" : "Disponible cuando llegue la hora de la entrevista"} onClick={() => void noShow(c)}>
              {busy === c.id ? <Loader2 className="animate-spin" /> : <UserX />} No show
            </Button>
          )}
          {canAct(c) && kind === "noshow" && c.email && !stageEmailBlocked(mail?.status) && (
            <Button size="sm" variant="outline" disabled={busy === c.id} onClick={() => void noShow(c)}>
              {busy === c.id ? <Loader2 className="animate-spin" /> : <UserX />} Enviar seguimiento
            </Button>
          )}
        </div>
      </li>
    );
  };

  const total = candidates.length;
  return (
    <section aria-label={title} className="overflow-hidden rounded-lg border bg-card shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="flex items-center gap-2 font-semibold text-navy"><CalendarClock className="h-4 w-4" /> {title}</h2>
        <span className="text-sm text-muted-foreground">{total} {total === 1 ? "pendiente" : "pendientes"} · hora de Centroamérica</span>
      </header>
      {total === 0 && <p className="p-6 text-center text-sm text-muted-foreground">No hay entrevistas pendientes.</p>}
      {agenda.days.map((day) => (
        <div key={day.date}>
          <h3 className={cn("flex items-center justify-between gap-2 border-b bg-muted/50 px-4 py-2 text-sm font-semibold first-letter:uppercase", day.overdue && "text-destructive")}>
            <span>{day.label}{day.overdue ? " · atrasadas" : ""}</span>
            <span className="font-normal normal-case text-muted-foreground">{day.items.length} {day.items.length === 1 ? "entrevista" : "entrevistas"}</span>
          </h3>
          <ul className="divide-y border-b">{day.items.map((c) => row(c, "pending"))}</ul>
        </div>
      ))}
      {agenda.noShows.length > 0 && (
        <div>
          <h3 className="border-b bg-destructive/10 px-4 py-2 text-sm font-semibold text-destructive">No se presentaron · por reagendar ({agenda.noShows.length})</h3>
          <ul className="divide-y border-b">{agenda.noShows.map((c) => row(c, "noshow"))}</ul>
        </div>
      )}
      {agenda.unscheduled.length > 0 && (
        <div>
          <h3 className="border-b bg-muted/50 px-4 py-2 text-sm font-semibold">Sin fecha todavía ({agenda.unscheduled.length})</h3>
          <ul className="divide-y">{agenda.unscheduled.map((c) => row(c, "undated"))}</ul>
        </div>
      )}
    </section>
  );
}
