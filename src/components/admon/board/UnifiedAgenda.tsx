import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ChevronLeft, ChevronRight, List, MoreHorizontal, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAdmonNoShow } from "@/components/admon/SecondFilterActions";
import { setAdmonBookingStatus, startAdmonBookingScreening } from "@/lib/admon-agenda.functions";
import { canMarkStageNoShow } from "@/lib/admon-stage-emails";
import { ACTIVITY_STATUS_LABELS, AGENDA_VIEWS, KIND_LABELS, activityMatchesFilters, activityMine, caDay, inAgendaView, type Activity, type AgendaView } from "@/lib/admon-board";
import { cn } from "@/lib/utils";
import { ACTIVITY_TONE, Chip, Empty, fmtDay, fmtTime, selectSm, actionCls, tdCls, thCls, type BoardCtx } from "./shared";

const EMPTY: Record<AgendaView, string> = {
  hoy: "No hay entrevistas para hoy.", manana: "No hay entrevistas para mañana.", proximas: "No hay entrevistas próximas.",
  atrasadas: "No hay entrevistas atrasadas.", resultado: "Nadie espera resultado.", sin_agendar: "Todos tienen fecha.",
  completadas: "Aún no hay entrevistas completadas con estos filtros.", no_show: "No hay No show por reagendar.", todas: "No hay actividades con estos filtros.",
};
const DAY_MS = 86400000;

/** One agenda for every interview of the three filters, by quick view or calendar. */
export function UnifiedAgenda({ ctx, meetingLink, bookingsLoading }: { ctx: BoardCtx; meetingLink: string; bookingsLoading: boolean }) {
  const { search, set, viewer, now } = ctx;
  const view = (AGENDA_VIEWS.find((v) => v.key === search.view)?.key ?? "hoy") as AgendaView;
  const mineOnly = search.mine ? search.mine === "1" : viewer.operationsOnly;
  const [mode, setMode] = useState<"list" | "week" | "month">("list");
  const [limit, setLimit] = useState(50);
  const scoped = ctx.activities.filter((a) => activityMatchesFilters(a, search) && (!mineOnly || activityMine(a, viewer)));
  const rows = scoped.filter((a) => inAgendaView(a, view, now));
  const ordered = view === "completadas" || view === "atrasadas" ? [...rows].reverse() : rows;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Vistas de agenda">
          {AGENDA_VIEWS.map((v) => {
            const count = scoped.filter((a) => inAgendaView(a, v.key, now)).length;
            return (
              <button key={v.key} type="button" role="tab" aria-selected={view === v.key && mode === "list"} onClick={() => { setMode("list"); setLimit(50); set({ view: v.key === "hoy" ? undefined : v.key }); }}
                className={cn("h-8 rounded-md border px-2.5 text-sm font-medium transition-colors", view === v.key && mode === "list" ? "border-navy bg-navy text-navy-foreground" : "bg-card text-muted-foreground hover:text-foreground",
                  v.key === "atrasadas" && count > 0 && !(view === v.key && mode === "list") && "border-destructive/40 text-destructive")}>
                {v.label} <span className="tabular-nums opacity-80">{count}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={mineOnly} onChange={(e) => set({ mine: e.target.checked ? "1" : "0" })} /> Mis actividades</label>
          <select aria-label="Filtro" className={selectSm} value={search.kind ?? ""} onChange={(e) => set({ kind: e.target.value || undefined })}>
            <option value="">Todos los filtros</option>{Object.entries(KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <div className="flex rounded-md border bg-card p-0.5">
            {([["list", "Lista", List], ["week", "Semana", CalendarDays], ["month", "Mes", CalendarDays]] as const).map(([k, l, Icon]) => (
              <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)} className={cn("flex h-7 items-center gap-1 rounded px-2 text-xs font-medium", mode === k ? "bg-secondary text-navy" : "text-muted-foreground")}><Icon className="h-3.5 w-3.5" /> {l}</button>
            ))}
          </div>
          {!viewer.operationsOnly && <Button variant="outline" size="sm" asChild><Link to="/admon/agenda"><Settings2 /> Disponibilidad y link</Link></Button>}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Hora de Centroamérica · una cita vencida sin resultado aparece como atrasada; el No show de Filtro 2 y 3 se registra desde «⋯» y envía el correo para reagendar.{bookingsLoading ? " Cargando primeras entrevistas…" : ""}</p>

      {mode !== "list" ? <Calendar mode={mode} items={scoped.filter((a) => a.at && a.status !== "unscheduled")} now={now} onOpen={(a) => a.candidateId && ctx.openCandidate(a.candidateId)} />
        : rows.length === 0 ? <Empty>{EMPTY[view]}</Empty> : (
          <div className="max-h-[calc(100dvh-17rem)] min-h-64 overflow-auto rounded-lg border bg-card shadow-sm">
            <table className="w-full border-collapse">
              <thead><tr>{["Fecha", "Hora", "Candidato", "Posición", "País · Sucursal", "Actividad", "Responsable", "Estado", ""].map((h) => <th key={h} className={thCls}>{h}</th>)}</tr></thead>
              <tbody className="divide-y">
                {ordered.slice(0, limit).map((a) => (
                  <tr key={a.id} className="hover:bg-muted/40">
                    <td className={cn(tdCls, "whitespace-nowrap first-letter:uppercase")}>{a.at ? (caDay(new Date(a.at).getTime()) === caDay(now) ? "Hoy" : fmtDay(a.at)) : "Sin fecha"}</td>
                    <td className={cn(tdCls, "whitespace-nowrap font-semibold tabular-nums text-navy")}>{a.status === "unscheduled" ? "—" : fmtTime(a.at)}</td>
                    <td className={tdCls}>
                      {a.bookingId && ctx.viewer.canScreen ? <BookingInterview a={a} canScreen nameOnly /> : a.candidateId ? <button type="button" className="text-left font-semibold text-navy hover:underline" onClick={() => ctx.openCandidate(a.candidateId as string)}>{a.name}</button>
                        : <BookingInterview a={a} canScreen={ctx.viewer.canScreen} nameOnly />}
                    </td>
                    <td className={tdCls}>{a.position || "—"}</td>
                    <td className={tdCls}>{[a.country, a.branch].filter(Boolean).join(" · ") || "—"}</td>
                    <td className={cn(tdCls, "whitespace-nowrap")}>{a.rebooked ? "Nueva cita tras No show · agenda de Reclutamiento" : KIND_LABELS[a.kind]}</td>
                    <td className={tdCls}>{ctx.names.get(a.ownerId ?? "") ?? (a.kind === "screening" ? "Reclutamiento" : "Sin asignar")}</td>
                    <td className={tdCls}><Chip tone={ACTIVITY_TONE[a.status]}>{ACTIVITY_STATUS_LABELS[a.status]}</Chip></td>
                    <td className={cn(tdCls, actionCls)}><RowActions a={a} ctx={ctx} meetingLink={meetingLink} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {ordered.length > limit && <div className="border-t p-2 text-center"><Button variant="ghost" size="sm" onClick={() => setLimit(limit + 50)}>Mostrar 50 más ({ordered.length - limit} restantes)</Button></div>}
          </div>
        )}
    </div>
  );
}

function RowActions({ a, ctx, meetingLink }: { a: Activity; ctx: BoardCtx; meetingLink: string }) {
  const qc = useQueryClient();
  const setStatus = useServerFn(setAdmonBookingStatus);
  const { busy, noShow } = useAdmonNoShow();
  const booking = useMutation({
    mutationFn: (status: "scheduled" | "canceled" | "attended" | "no_show") => setStatus({ data: { id: a.bookingId as string, status } }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["admon-agenda"] }); toast.success("Entrevista actualizada"); },
    onError: (e: Error) => toast.error(e.message),
  });
  const c = ctx.data.candidates.find((x) => x.id === a.candidateId);
  const stageKind = a.kind === "screening" ? null : a.kind;
  const canAct = Boolean(c && stageKind && a.status !== "done" && ctx.canAct(c, stageKind));
  const zoom = a.kind === "screening" ? meetingLink
    : (a.kind === "operations" ? ctx.data.operationsInterviewers : ctx.data.technicalInterviewers).find((i) => i.id === a.ownerId)?.zoom ?? "";
  const canBook = Boolean(a.bookingId) && !ctx.viewer.operationsOnly;
  return (
    <div className="flex items-center justify-end gap-1">
      {a.bookingId && ctx.viewer.canScreen ? <BookingInterview a={a} canScreen /> : c && stageKind && canAct && a.status === "unscheduled" ? <Button size="sm" onClick={() => ctx.schedule(c, stageKind)}>Agendar</Button>
        : c ? <Button size="sm" variant={a.status === "done" ? "outline" : "default"} asChild><Link to="/admon/$id" params={{ id: c.id }}>{a.status === "done" ? "Ver expediente" : "Evaluar"}</Link></Button>
        : canBook ? <BookingInterview a={a} canScreen={ctx.viewer.canScreen} /> : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Más acciones de ${a.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {c && <DropdownMenuItem asChild><Link to="/admon/$id" params={{ id: c.id }}>Ver expediente</Link></DropdownMenuItem>}
          {c && <DropdownMenuItem onSelect={() => ctx.openCandidate(c.id)}>Ver detalles y contacto</DropdownMenuItem>}
          {c && stageKind && canAct && <DropdownMenuItem onSelect={() => ctx.schedule(c, stageKind)}>{a.at ? "Reagendar" : "Agendar"}</DropdownMenuItem>}
          {c && stageKind && !a.bookingId && canAct && (canMarkStageNoShow(c, stageKind, ctx.now) || (a.status === "no_show" && c.email)) && (
            <DropdownMenuItem disabled={busy === c.id} onSelect={() => void noShow(c, stageKind)}>{a.status === "no_show" ? "Enviar seguimiento de No show" : "Registrar No show"}</DropdownMenuItem>
          )}
          {canBook && <>
            <DropdownMenuSeparator />
            {a.bookingStatus !== "attended" && <DropdownMenuItem onSelect={() => booking.mutate("attended")}>Marcar: asistió</DropdownMenuItem>}
            {a.bookingStatus !== "no_show" && <DropdownMenuItem onSelect={() => booking.mutate("no_show")}>Marcar: No show</DropdownMenuItem>}
            {a.bookingStatus !== "scheduled" && <DropdownMenuItem onSelect={() => booking.mutate("scheduled")}>Volver a agendada</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => { if (confirm(`¿Cancelar la cita de ${a.name}?`)) booking.mutate("canceled"); }}>Cancelar cita</DropdownMenuItem>
          </>}
          {!c && a.email && <DropdownMenuItem onSelect={() => void navigator.clipboard.writeText(a.email).then(() => toast.success("Correo copiado"))}>Copiar correo</DropdownMenuItem>}
          {zoom && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => void navigator.clipboard.writeText(zoom).then(() => toast.success("Enlace de entrevista copiado"))}>Copiar enlace de entrevista</DropdownMenuItem></>}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function BookingInterview({ a, canScreen, nameOnly = false }: { a: Activity; canScreen: boolean; nameOnly?: boolean }) {
  const open = useServerFn(startAdmonBookingScreening);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => { if (!a.bookingId) throw new Error("Cita no encontrada"); return open({ data: { id: a.bookingId } }); },
    onSuccess: async ({ id }) => { await qc.invalidateQueries({ queryKey: ["admon"] }); await navigate({ to: "/admon/$id", params: { id } }); },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!canScreen || !a.bookingId) return nameOnly ? <span className="font-semibold">{a.name}</span> : null;
  return <Button size="sm" variant={nameOnly ? "link" : "default"} disabled={mutation.isPending} onClick={() => mutation.mutate()}
    className={nameOnly ? "h-auto max-w-full flex-col items-start whitespace-normal p-0 text-left text-navy" : ""}>
    {nameOnly ? <><span>{a.name}</span><span className="text-xs font-normal text-muted-foreground">{a.phone}</span></> : mutation.isPending ? "Abriendo…" : "Iniciar entrevista"}
  </Button>;
}

function Calendar({ mode, items, now, onOpen }: { mode: "week" | "month"; items: Activity[]; now: number; onOpen: (a: Activity) => void }) {
  const [offset, setOffset] = useState(0);
  const today = caDay(now);
  const noon = new Date(`${today}T12:00:00Z`);
  let first: Date; let count: number; let title: string;
  if (mode === "week") {
    first = new Date(noon.getTime() - ((noon.getUTCDay() + 6) % 7) * DAY_MS + offset * 7 * DAY_MS); count = 7;
    title = `Semana del ${first.getUTCDate()} de ${first.toLocaleDateString("es", { month: "long", timeZone: "UTC" })}`;
  } else {
    const month = new Date(Date.UTC(noon.getUTCFullYear(), noon.getUTCMonth() + offset, 1, 12));
    first = new Date(month.getTime() - ((month.getUTCDay() + 6) % 7) * DAY_MS);
    const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0, 12));
    count = Math.ceil(((last.getTime() - first.getTime()) / DAY_MS + 1) / 7) * 7;
    title = month.toLocaleDateString("es", { month: "long", year: "numeric", timeZone: "UTC" });
  }
  const days = Array.from({ length: count }, (_, i) => new Date(first.getTime() + i * DAY_MS).toISOString().slice(0, 10));
  const max = mode === "week" ? 12 : 3;
  return (
    <div className="rounded-lg border bg-card shadow-sm">
      <div className="flex items-center justify-between border-b px-3 py-2">
        <h3 className="text-sm font-semibold text-navy first-letter:uppercase">{title}</h3>
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Anterior" onClick={() => setOffset(offset - 1)}><ChevronLeft /></Button>
          <Button size="sm" variant="outline" onClick={() => setOffset(0)}>Hoy</Button>
          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Siguiente" onClick={() => setOffset(offset + 1)}><ChevronRight /></Button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[56rem] grid-cols-7">
          {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d) => <div key={d} className="border-b bg-muted px-2 py-1 text-xs font-semibold uppercase text-muted-foreground">{d}</div>)}
          {days.map((day) => {
            const list = items.filter((a) => caDay(new Date(a.at as string).getTime()) === day);
            return (
              <div key={day} className={cn("border-b border-r p-1.5", mode === "week" ? "min-h-64" : "min-h-24", day === today && "bg-secondary/50")}>
                <p className={cn("mb-1 text-xs tabular-nums", day === today ? "font-bold text-navy" : "text-muted-foreground")}>{Number(day.slice(8))}</p>
                <ul className="space-y-1">
                  {list.slice(0, max).map((a) => (
                    <li key={a.id}>
                      <button type="button" onClick={() => onOpen(a)} title={`${KIND_LABELS[a.kind]} · ${ACTIVITY_STATUS_LABELS[a.status]}`}
                        className={cn("block w-full truncate rounded px-1.5 py-0.5 text-left text-xs", a.status === "overdue" ? "bg-destructive/10 text-destructive" : a.status === "done" ? "bg-success/10 text-success" : a.status === "no_show" ? "bg-muted text-muted-foreground" : "bg-secondary text-navy")}>
                        <span className="tabular-nums">{fmtTime(a.at)}</span> · F{a.kind === "screening" ? 1 : a.kind === "operations" ? 2 : 3} {a.name}
                      </button>
                    </li>
                  ))}
                  {list.length > max && <li className="px-1 text-xs text-muted-foreground">+{list.length - max} más</li>}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
