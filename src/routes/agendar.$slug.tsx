import { useState } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { queryOptions, useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { CalendarCheck, Check, Clock, Loader2, Video } from "lucide-react";
import { es } from "date-fns/locale";

import { BrandMark } from "@/components/BrandMark";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { bookAdmonInterview, getPublicAdmonAgenda } from "@/lib/admon-agenda.functions";
import { formatAgendaHour, PHONE_PREFIXES } from "@/lib/admon-agenda";
import { ADMON_TEST_URL } from "@/lib/admon";

const agendaOptions = (slug: string) => queryOptions({
  queryKey: ["public-admon-agenda", slug],
  queryFn: async () => { const data = await getPublicAdmonAgenda({ data: { slug } }); if (!data) throw notFound(); return data; },
});
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const Route = createFileRoute("/agendar/$slug")({
  head: () => ({ meta: [
    { title: "Agenda tu entrevista — E4CC" },
    { name: "description", content: "Elige el día y la hora de tu entrevista con el equipo de Reclutamiento de E4CC." },
    { property: "og:title", content: "Agenda tu entrevista — E4CC" },
    { property: "og:description", content: "Elige el día y la hora que mejor te quede para conectarte con E4CC." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex, nofollow" },
  ] }),
  loader: ({ context, params }) => context.queryClient.ensureQueryData(agendaOptions(params.slug)),
  component: AgendarPage,
  errorComponent: ({ reset }) => <Shell><h1 className="text-2xl font-bold">No pudimos cargar la agenda</h1><p className="mt-3 text-muted-foreground">Revisa tu conexión e inténtalo de nuevo.</p><Button className="mt-6" onClick={reset}>Reintentar</Button></Shell>,
  notFoundComponent: () => <Shell><h1 className="text-2xl font-bold">Este enlace no está disponible</h1><p className="mt-3 text-muted-foreground">Pide a tu reclutador el enlace correcto para agendar.</p><Button asChild variant="outline" className="mt-6"><Link to="/">Ir al inicio</Link></Button></Shell>,
});

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="min-h-screen bg-background px-4 py-10"><div className="mx-auto w-full max-w-3xl"><BrandMark className="mx-auto" /><section className="mt-8 rounded-3xl border border-border bg-card p-6 text-center shadow-sm sm:p-8">{children}</section></div></main>;
}

function AgendarPage() {
  const { slug } = Route.useParams();
  const qc = useQueryClient();
  useSuspenseQuery(agendaOptions(slug));
  const load = useServerFn(getPublicAdmonAgenda), book = useServerFn(bookAdmonInterview);
  const { data } = useQuery({ ...agendaOptions(slug), queryFn: async () => { const r = await load({ data: { slug } }); if (!r) throw notFound(); return r; }, refetchInterval: 60000 });
  const [day, setDay] = useState<Date>();
  const [selected, setSelected] = useState("");
  const [form, setForm] = useState({ fullName: "", email: "", prefix: "503", phone: "" });
  const booking = useMutation({
    mutationFn: () => book({ data: { slug, startIso: selected, ...form } }),
    onError: () => { setSelected(""); void qc.invalidateQueries({ queryKey: ["public-admon-agenda", slug] }); },
  });
  if (!data) return null;
  const tz = data.timezone;
  const keyOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));
  const days = new Set(data.slots.map((s) => keyOf(s.startIso)));
  const times = day ? data.slots.filter((s) => keyOf(s.startIso) === dayKey(day)) : [];

  if (booking.data) return <Shell>
    <CalendarCheck className="mx-auto h-12 w-12 text-primary" />
    <h1 className="mt-4 text-2xl font-bold">¡Tu entrevista está agendada!</h1>
    <p className="mt-3 text-lg font-medium first-letter:uppercase">{booking.data.when}</p>
    <p className="mt-1 text-muted-foreground">{booking.data.title}</p>
    {booking.data.meetingLink
      ? <p className="mt-5"><a className="inline-flex items-center gap-2 font-medium text-primary underline" href={booking.data.meetingLink} target="_blank" rel="noreferrer"><Video className="h-4 w-4" /> Enlace de Zoom</a></p>
      : <p className="mt-5 text-sm text-muted-foreground">Te enviaremos el enlace de la reunión antes de tu entrevista.</p>}
    <div className="mt-6 rounded-2xl border border-primary/30 bg-primary/5 p-5">
      <h2 className="font-semibold">Un paso más: completa tu prueba</h2>
      <p className="mt-1 text-sm text-muted-foreground">Es un requisito para tu entrevista. Hazla antes de conectarte.</p>
      <Button asChild className="mt-4"><a href={ADMON_TEST_URL} target="_blank" rel="noreferrer">Hacer la prueba ahora</a></Button>
    </div>
    <p className="mt-5 text-sm text-muted-foreground">Te enviamos un correo de confirmación con el enlace de la prueba. Si no lo ves, revisa tu carpeta de spam.</p>
  </Shell>;

  return <main className="min-h-screen bg-background px-4 py-10"><div className="mx-auto w-full max-w-3xl">
    <BrandMark className="mx-auto" />
    <section className="mt-8 rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8">
      <p className="text-sm font-medium text-primary">{data.title}</p>
      <h1 className="mt-1 text-2xl font-bold sm:text-3xl">Agenda tu entrevista</h1>
      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground"><span className="inline-flex items-center gap-1"><Clock className="h-4 w-4" /> {data.durationMinutes} minutos</span><span className="inline-flex items-center gap-1"><Video className="h-4 w-4" /> Por Zoom</span><span>Hora de Centroamérica</span></p>
      {!data.active ? <p className="mt-8 text-muted-foreground">Por el momento no estamos agendando entrevistas en este enlace. Tu reclutador te avisará cuando se abran nuevas fechas.</p>
        : !days.size ? <p className="mt-8 text-muted-foreground">No hay horarios disponibles en este momento. Vuelve a revisar más tarde.</p>
        : <div className="mt-6 grid gap-6 sm:grid-cols-[auto_minmax(0,1fr)]">
          <Calendar mode="single" locale={es} selected={day} onSelect={(v) => { setDay(v); setSelected(""); }} disabled={(d) => !days.has(dayKey(d))}
            defaultMonth={data.slots[0] ? new Date(data.slots[0].startIso) : new Date()} className="mx-auto rounded-md border border-border" />
          <div className="min-w-0">
            <p className="mb-3 text-sm font-medium first-letter:uppercase">{day ? day.toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" }) : "1. Elige un día disponible"}</p>
            <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto">
              {times.map((s) => <Button key={s.startIso} variant={selected === s.startIso ? "default" : "outline"} disabled={booking.isPending} onClick={() => setSelected(s.startIso)}>{formatAgendaHour(s.startIso, tz)}</Button>)}
            </div>
            {day && !times.length && <p className="text-sm text-muted-foreground">Ese día ya no tiene horas libres.</p>}
          </div>
        </div>}
      {selected && <form className="mt-8 space-y-4 border-t border-border pt-6" onSubmit={(e) => { e.preventDefault(); booking.mutate(); }}>
        <h2 className="font-semibold">2. Tus datos</h2>
        <div><Label htmlFor="ag-name">Nombre completo</Label><Input id="ag-name" required minLength={5} maxLength={160} autoComplete="name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></div>
        <div><Label htmlFor="ag-email">Correo electrónico</Label><Input id="ag-email" type="email" required maxLength={255} autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
          <div><Label htmlFor="ag-prefix">País</Label><select id="ag-prefix" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={form.prefix} onChange={(e) => setForm({ ...form, prefix: e.target.value })}>{PHONE_PREFIXES.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}</select></div>
          <div><Label htmlFor="ag-phone">Número de WhatsApp</Label><Input id="ag-phone" type="tel" inputMode="tel" required maxLength={20} autoComplete="tel-national" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
        </div>
        <Button type="submit" className="w-full" disabled={booking.isPending}>{booking.isPending ? <Loader2 className="animate-spin" /> : <Check />} Confirmar entrevista</Button>
      </form>}
      {booking.error && <p role="alert" className="mt-4 text-sm text-destructive">{booking.error.message.startsWith("[") ? "Revisa tus datos: nombre completo, correo y número de WhatsApp." : booking.error.message}</p>}
    </section>
  </div></main>;
}
