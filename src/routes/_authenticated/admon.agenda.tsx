import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { queryOptions, useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft, Copy, Loader2, MessageCircle, Plus, RefreshCw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { getAdmonAgendaAdmin, markAdmonWhatsappSent, saveAdmonAgenda, setAdmonBookingStatus, type AdmonBookingRow } from "@/lib/admon-agenda.functions";
import { BOOKING_STATUS_LABELS, MESSAGE_LABELS, WEEKDAYS_ES, validAgendaHours, whatsappLink, type AdmonAgenda, type AdmonBookingStatus } from "@/lib/admon-agenda";
import { emailStatusLabel } from "@/lib/email-status";

const agendaOptions = queryOptions({ queryKey: ["admon-agenda"], queryFn: () => getAdmonAgendaAdmin() });
const selectClass = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm";
const PUBLIC_ORIGIN = "https://e4ccrecruitmentprocess.lovable.app";

export const Route = createFileRoute("/_authenticated/admon/agenda")({
  head: () => ({ meta: [
    { title: "E4CC — Agenda ADMON" },
    { name: "description", content: "Link de agenda para entrevistas ADMON: días y horas disponibles, entrevistas agendadas y recordatorios." },
    { property: "og:title", content: "E4CC — Agenda ADMON" },
    { property: "og:description", content: "Disponibilidad y entrevistas agendadas de candidatos ADMON." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(agendaOptions),
  component: AdmonAgendaPage,
  errorComponent: ({ error, reset }) => <main className="space-y-4 p-8"><h1 className="text-2xl font-semibold">Agenda ADMON</h1><p role="alert">{error instanceof Error ? error.message : "No se pudo cargar la agenda."}</p><Button onClick={reset}><RefreshCw /> Reintentar</Button><Link to="/admon" className="ml-4 underline">Volver a ADMON</Link></main>,
  notFoundComponent: () => <main className="p-8">Agenda no encontrada. <Link to="/admon" className="underline">Volver a ADMON</Link></main>,
});

function AdmonAgendaPage() {
  useSuspenseQuery(agendaOptions);
  const load = useServerFn(getAdmonAgendaAdmin);
  const { data } = useQuery({ ...agendaOptions, queryFn: () => load(), refetchInterval: 60000 });
  if (!data) return null;
  const link = `${PUBLIC_ORIGIN}/agendar/${data.agenda.slug}`;
  return <main className="mx-auto max-w-5xl space-y-8 px-4 py-6 sm:px-6 sm:py-8">
    <header className="space-y-3">
      <Link to="/admon" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="h-4 w-4" /> Contratación ADMON</Link>
      <h1 className="text-2xl font-semibold text-navy sm:text-3xl">Agenda ADMON</h1>
      <p className="text-sm text-muted-foreground">{data.agenda.title}</p>
    </header>
    <section className="space-y-2 rounded-xl border border-border p-4">
      <h2 className="font-semibold">Link para enviar a las leads aprobadas</h2>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <Input readOnly value={link} aria-label="Link de agenda" onFocus={(e) => e.currentTarget.select()} />
        <Button variant="outline" onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success("Link copiado"))}><Copy /> Copiar</Button>
      </div>
      <p className="text-xs text-muted-foreground">Funciona en el sitio publicado. El candidato elige día y hora, y recibe su correo de confirmación y dos correos de seguimiento.</p>
    </section>
    <Availability key={JSON.stringify(data.agenda)} agenda={data.agenda} />
    <Bookings bookings={data.bookings} whatsappAuto={data.whatsappAuto} />
  </main>;
}

function Availability({ agenda }: { agenda: AdmonAgenda }) {
  const qc = useQueryClient();
  const save = useServerFn(saveAdmonAgenda);
  const [f, setF] = useState(agenda);
  const [off, setOff] = useState("");
  const mutation = useMutation({
    mutationFn: () => save({ data: { id: f.id, active: f.active, duration_minutes: f.duration_minutes, capacity: f.capacity, min_notice_hours: f.min_notice_hours, max_days_ahead: f.max_days_ahead, weekly_hours: f.weekly_hours, off_dates: f.off_dates, meeting_link: f.meeting_link.trim() } }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["admon-agenda"] }); toast.success("Agenda guardada"); },
    onError: (e: Error) => toast.error(e.message.startsWith("[") ? "Revisa las horas y el enlace de Zoom." : e.message),
  });
  const dirty = JSON.stringify(f) !== JSON.stringify(agenda);
  const setDay = (day: number, ranges: Array<[string, string]>) => setF((c) => ({ ...c, weekly_hours: { ...c.weekly_hours, [String(day)]: ranges } }));
  const num = (key: "capacity" | "min_notice_hours" | "max_days_ahead", min: number, max: number) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((c) => ({ ...c, [key]: Math.min(max, Math.max(min, Math.round(Number(e.target.value) || min))) }));
  return <section className="space-y-5 rounded-xl border border-border p-4">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
      <div className="min-w-0"><h2 className="font-semibold">Disponibilidad</h2><p className="text-sm text-muted-foreground">Enciende o apaga los días, cambia las horas y marca fechas OFF. Las entrevistas ya agendadas no se cancelan.</p></div>
      <label className="flex shrink-0 items-center gap-2 text-sm"><Switch checked={f.active} onCheckedChange={(v) => setF({ ...f, active: v })} aria-label="Link activo" /> {f.active ? "Link activo" : "Link pausado"}</label>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div><Label htmlFor="ag-duration">Duración</Label><select id="ag-duration" className={selectClass} value={f.duration_minutes} onChange={(e) => setF({ ...f, duration_minutes: Number(e.target.value) })}>{[15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutos</option>)}</select></div>
      <div><Label htmlFor="ag-capacity">Candidatos por hora</Label><Input id="ag-capacity" type="number" min={1} max={20} value={f.capacity} onChange={num("capacity", 1, 20)} /></div>
      <div><Label htmlFor="ag-notice">Aviso mínimo (horas)</Label><Input id="ag-notice" type="number" min={0} max={72} value={f.min_notice_hours} onChange={num("min_notice_hours", 0, 72)} /></div>
      <div><Label htmlFor="ag-days">Días hacia adelante</Label><Input id="ag-days" type="number" min={1} max={30} value={f.max_days_ahead} onChange={num("max_days_ahead", 1, 30)} /></div>
    </div>
    <div><Label htmlFor="ag-zoom">Enlace de Zoom</Label><Input id="ag-zoom" placeholder="https://zoom.us/j/…" value={f.meeting_link} onChange={(e) => setF({ ...f, meeting_link: e.target.value })} />{!f.meeting_link && <p className="mt-1 text-xs text-destructive">Sin enlace: los correos dirán que se enviará después.</p>}</div>
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">Días y horas (hora de Centroamérica)</h3>
      <ul className="divide-y divide-border rounded-md border border-border">
        {[1, 2, 3, 4, 5, 6, 0].map((day) => {
          const ranges = f.weekly_hours[String(day)] ?? [];
          const name = WEEKDAYS_ES[day] ?? "";
          return <li key={day} className="grid gap-2 p-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:items-start">
            <label className="flex items-center gap-2 text-sm font-medium"><Switch checked={ranges.length > 0} onCheckedChange={(v) => setDay(day, v ? [["09:00", "12:00"]] : [])} aria-label={name} /> {name}</label>
            <div className="min-w-0 space-y-2">
              {!ranges.length && <p className="text-sm text-muted-foreground">Sin entrevistas</p>}
              {ranges.map(([from, to], i) => <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                <Input type="time" className="w-32" aria-label={`${name} desde`} value={from} onChange={(e) => setDay(day, ranges.map((r, j) => (j === i ? [e.target.value, r[1]] : r)))} />
                <span>a</span>
                <Input type="time" className="w-32" aria-label={`${name} hasta`} value={to} onChange={(e) => setDay(day, ranges.map((r, j) => (j === i ? [r[0], e.target.value] : r)))} />
                <Button variant="ghost" size="icon" title="Quitar bloque" aria-label={`Quitar bloque de ${name}`} onClick={() => setDay(day, ranges.filter((_, j) => j !== i))}><Trash2 /></Button>
              </div>)}
              {ranges.length > 0 && ranges.length < 4 && <Button variant="ghost" size="sm" onClick={() => setDay(day, [...ranges, ["14:00", "17:00"]])}><Plus /> Agregar bloque</Button>}
            </div>
          </li>;
        })}
      </ul>
    </div>
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">Fechas OFF</h3>
      <div className="flex flex-wrap items-end gap-2">
        <div><Label htmlFor="ag-off">Fecha</Label><Input id="ag-off" type="date" className="w-44" value={off} onChange={(e) => setOff(e.target.value)} /></div>
        <Button variant="outline" disabled={!off || f.off_dates.includes(off)} onClick={() => { setF({ ...f, off_dates: [...f.off_dates, off].sort() }); setOff(""); }}><Plus /> Quitar este día</Button>
      </div>
      {!f.off_dates.length ? <p className="text-sm text-muted-foreground">No hay fechas OFF.</p> : <ul className="flex flex-wrap gap-2">
        {f.off_dates.map((d) => <li key={d} className="inline-flex items-center gap-1 rounded-full border border-border py-1 pl-3 pr-1 text-sm">
          {new Date(`${d}T12:00:00`).toLocaleDateString("es", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
          <Button variant="ghost" size="icon" className="h-6 w-6" title="Volver a abrir este día" aria-label={`Volver a abrir ${d}`} onClick={() => setF({ ...f, off_dates: f.off_dates.filter((x) => x !== d) })}><Trash2 /></Button>
        </li>)}
      </ul>}
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <Button disabled={!dirty || mutation.isPending || !validAgendaHours(f.weekly_hours)} onClick={() => mutation.mutate()}>{mutation.isPending ? <Loader2 className="animate-spin" /> : <Save />} Guardar agenda</Button>
      {!validAgendaHours(f.weekly_hours) && <p role="alert" className="text-sm text-destructive">Cada bloque debe terminar después de empezar.</p>}
      {dirty && validAgendaHours(f.weekly_hours) && <p className="text-sm text-muted-foreground">Tienes cambios sin guardar.</p>}
    </div>
  </section>;
}

function Bookings({ bookings, whatsappAuto }: { bookings: AdmonBookingRow[]; whatsappAuto: boolean }) {
  const qc = useQueryClient();
  const setStatus = useServerFn(setAdmonBookingStatus), markSent = useServerFn(markAdmonWhatsappSent);
  const [view, setView] = useState<"upcoming" | "past">("upcoming");
  const [now, setNow] = useState(0);
  useEffect(() => setNow(Date.now()), [bookings]);
  const status = useMutation({
    mutationFn: (v: { id: string; status: AdmonBookingStatus }) => setStatus({ data: v }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["admon-agenda"] }); toast.success("Entrevista actualizada"); },
    onError: (e: Error) => toast.error(e.message),
  });
  const whatsapp = useMutation({
    mutationFn: (id: string) => markSent({ data: { id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admon-agenda"] }),
    onError: (e: Error) => toast.error(e.message),
  });
  const isUpcoming = (b: AdmonBookingRow) => b.status === "scheduled" && new Date(b.starts_at).getTime() >= now - 3600000;
  const rows = bookings.filter((b) => (view === "upcoming" ? isUpcoming(b) : !isUpcoming(b)));
  const shown = view === "past" ? [...rows].reverse() : rows;
  return <section className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-semibold">Entrevistas agendadas</h2>
      <div className="flex gap-2">
        <Button size="sm" variant={view === "upcoming" ? "default" : "outline"} onClick={() => setView("upcoming")}>Próximas ({bookings.filter(isUpcoming).length})</Button>
        <Button size="sm" variant={view === "past" ? "default" : "outline"} onClick={() => setView("past")}>Anteriores y canceladas</Button>
      </div>
    </div>
    {!shown.length ? <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">{view === "upcoming" ? "Todavía no hay entrevistas agendadas." : "No hay entrevistas anteriores en los últimos 30 días."}</p> : <ul className="divide-y divide-border border-y border-border">
      {shown.map((b) => {
        const wa = b.messages.find((m) => m.kind === "whatsapp_reminder");
        const waSent = wa?.status === "sent";
        return <li key={b.id} className="grid gap-3 py-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.3fr)_auto]">
          <div className="min-w-0">
            <p className="break-words font-semibold">{b.full_name}</p>
            <p className="text-sm font-medium first-letter:uppercase">{b.when}</p>
            <p className="break-words text-sm text-muted-foreground">{b.email} · {b.phone}</p>
            <p className="mt-1 text-xs text-muted-foreground">{b.lead_id ? "Está en Leads ADMON" : "No aparece en Leads ADMON con ese correo"}</p>
          </div>
          <ul className="min-w-0 space-y-1 text-xs text-muted-foreground">
            {["confirmation", "followup_1", "followup_2", "whatsapp_reminder"].map((kind) => {
              const m = b.messages.find((x) => x.kind === kind);
              const text = !m ? "No aplica (agendó con poco tiempo)" : m.status === "pending" ? (kind === "whatsapp_reminder" && !whatsappAuto ? "Pendiente: falta conectar Make a Respond" : `Programado: ${new Date(m.scheduled_for).toLocaleString("es", { timeZone: "America/El_Salvador", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`) : m.status === "skipped" ? "No enviado" : kind === "whatsapp_reminder" && m.status === "accepted" ? "Recibido por Make · entrega no confirmada" : emailStatusLabel(m.status);
              return <li key={kind} className="break-words"><span className="font-medium text-foreground">{MESSAGE_LABELS[kind]}:</span> {text}</li>;
            })}
          </ul>
          <div className="flex flex-wrap items-start gap-2 lg:flex-col lg:items-stretch">
            <Button size="sm" variant={waSent ? "outline" : "default"} asChild>
              <a href={whatsappLink(b.phone, b.whatsappText)} target="_blank" rel="noreferrer" onClick={() => whatsapp.mutate(b.id)}><MessageCircle /> {waSent ? "Reenviar WhatsApp" : "Enviar WhatsApp"}</a>
            </Button>
            <select className={selectClass} aria-label={`Estado de ${b.full_name}`} value={b.status} disabled={status.isPending} onChange={(e) => status.mutate({ id: b.id, status: e.target.value as AdmonBookingStatus })}>
              {(Object.keys(BOOKING_STATUS_LABELS) as AdmonBookingStatus[]).map((s) => <option key={s} value={s}>{BOOKING_STATUS_LABELS[s]}</option>)}
            </select>
          </div>
        </li>;
      })}
    </ul>}
  </section>;
}
