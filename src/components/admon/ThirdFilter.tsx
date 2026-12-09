import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CalendarClock, CalendarSync, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AdmonCandidate } from "@/lib/admon.functions";
import { scheduleAdmonThirdFilter } from "@/lib/admon-stage-emails.functions";
import { centralAmericaIso, centralAmericaParts, formatSecondFilterTime, formatSecondFilterWhen, groupThirdFilterAgenda, stageEmailBlocked, stageEmailKey, thirdFilterSlot, type AdmonStageEmailRow } from "@/lib/admon-stage-emails";
import { cn } from "@/lib/utils";

type Interviewer = { id: string; name: string; zoom: string };
type Shared = { emails: AdmonStageEmailRow[]; names: Map<string, string>; interviewers: Interviewer[]; canSetZoom: boolean };
const selectCls = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

/** Was the candidate already told this exact time and interviewer? */
function toldMail(c: AdmonCandidate, emails: AdmonStageEmailRow[]) {
  if (!c.technical_scheduled_at || !c.technical_interviewer) return undefined;
  const slot = thirdFilterSlot(new Date(c.technical_scheduled_at).toISOString(), c.technical_interviewer);
  return emails.find((e) => e.dedupe_key === stageEmailKey("third_filter", c.id, slot) || e.dedupe_key === stageEmailKey("third_rescheduled", c.id, slot));
}
const mailNote = (c: AdmonCandidate, emails: AdmonStageEmailRow[]) => {
  const mail = toldMail(c, emails);
  return !c.technical_scheduled_at ? "" : !mail ? "Aún no se le ha enviado el correo con esta cita." : stageEmailBlocked(mail.status) ? "Correo con la cita solicitado." : "El correo con la cita falló; vuelve a enviarlo.";
};

/** Picks the Sales Manager, date and time of the third filter and emails the candidate that manager's Zoom. */
function ThirdFilterDialog({ candidate: c, onClose, emails, interviewers, canSetZoom }: { candidate: AdmonCandidate; onClose: () => void } & Omit<Shared, "names">) {
  const saved = centralAmericaParts(c.technical_scheduled_at);
  const [who, setWho] = useState(interviewers.some((i) => i.id === c.technical_interviewer) ? c.technical_interviewer ?? "" : "");
  const [date, setDate] = useState(saved.date);
  const [time, setTime] = useState(saved.time);
  const [zoom, setZoom] = useState("");
  const [busy, setBusy] = useState(false);
  const schedule = useServerFn(scheduleAdmonThirdFilter);
  const qc = useQueryClient();
  const picked = interviewers.find((i) => i.id === who);
  const link = picked?.zoom || zoom.trim();
  let typed: string | null = null;
  try { typed = date && time ? centralAmericaIso(date, time) : null; } catch { typed = null; }
  const savedIso = c.technical_scheduled_at ? new Date(c.technical_scheduled_at).toISOString() : null;
  const future = Boolean(typed) && new Date(typed as string).getTime() > Date.now();
  const same = typed === savedIso && who === c.technical_interviewer && stageEmailBlocked(toldMail(c, emails)?.status);
  const linkOk = /^https:\/\/\S+$/.test(link);
  const ready = Boolean(picked) && future && linkOk && !same;

  async function save() {
    if (!ready || !typed) return;
    setBusy(true);
    try {
      const r = await schedule({ data: { id: c.id, date, time, interviewer: who, send: true, ...(!picked?.zoom && zoom.trim() ? { zoomLink: zoom.trim() } : {}) } });
      await qc.invalidateQueries({ queryKey: ["admon"] });
      toast.success(`Tercer filtro: ${formatSecondFilterWhen(typed)}`);
      if (r.email) (r.email.status === "accepted" ? toast.success : toast.error)(r.email.detail);
      onClose();
    } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar"); } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{savedIso ? "Reagendar tercer filtro" : "Agendar tercer filtro"}</DialogTitle>
          <DialogDescription>{c.full_name}. {savedIso ? `Cita actual: ${formatSecondFilterWhen(savedIso)}.` : "Aún no tiene fecha."}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="tf-who" className="text-xs">Gerente de Ventas</Label>
            <select id="tf-who" className={selectCls} value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Elegir…</option>
              {interviewers.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div><Label htmlFor="tf-date" className="text-xs">Fecha</Label><Input id="tf-date" type="date" className="w-44" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div><Label htmlFor="tf-time" className="text-xs">Hora (Centroamérica)</Label><Input id="tf-time" type="time" step={300} className="w-36" value={time} onChange={(e) => setTime(e.target.value)} /></div>
          </div>
          {picked && (picked.zoom ? <p className="break-all text-sm"><b>Zoom de {picked.name}:</b> {picked.zoom}</p> : canSetZoom ? (
            <div><Label htmlFor="tf-zoom" className="text-xs">Enlace de Zoom de {picked.name} (se guarda para las próximas citas)</Label><Input id="tf-zoom" type="url" placeholder="https://zoom.us/j/…" value={zoom} onChange={(e) => setZoom(e.target.value)} /></div>
          ) : <p className="text-sm text-destructive">{picked.name} aún no tiene enlace de Zoom guardado; pídele a Reclutamiento que lo agregue.</p>)}
        </div>
        <p className="text-sm text-muted-foreground">
          {!picked ? "Elige quién hará la entrevista."
            : !typed ? "Indica la fecha y la hora."
            : !future ? "La fecha debe ser futura."
            : !linkOk ? "Falta el enlace de Zoom."
            : same ? "Esta cita ya se le envió al candidato; cambia la fecha, la hora o el Gerente de Ventas."
            : c.email ? `Al guardar se enviará a ${c.email} un correo con la cita (${formatSecondFilterWhen(typed)}) y el Zoom de ${picked.name}.`
            : "No tiene correo guardado: se guardará la cita, pero no se enviará el aviso."}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button disabled={!ready || busy} onClick={() => void save()}>{busy ? <Loader2 className="animate-spin" /> : <CalendarSync />} {savedIso ? "Guardar y avisar" : "Agendar y avisar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Pending third-filter interviews by day and time, each with who interviews and the button to schedule. */
export function ThirdFilterAgenda({ candidates, canAct, ...shared }: { candidates: AdmonCandidate[]; canAct: (c: AdmonCandidate) => boolean } & Shared) {
  const [moving, setMoving] = useState<AdmonCandidate | null>(null);
  const agenda = groupThirdFilterAgenda(candidates, Date.now());
  const total = candidates.length;
  const row = (c: AdmonCandidate) => {
    const iso = c.technical_scheduled_at ?? null;
    return (
      <li key={c.id} className="grid gap-3 px-4 py-3 sm:grid-cols-[6.5rem_minmax(0,1fr)_auto] sm:items-center">
        <div className="sm:text-right">
          {iso ? <span className="text-lg font-semibold tabular-nums text-navy">{formatSecondFilterTime(iso)}</span> : <span className="text-sm text-muted-foreground">Sin hora</span>}
        </div>
        <div className="min-w-0">
          <p className="break-words font-semibold text-navy">{c.full_name}</p>
          <p className="break-words text-sm text-muted-foreground">{[c.position, c.country, c.branch].filter(Boolean).join(" · ")}</p>
          <p className="break-words text-sm">{[c.phone, c.email].filter(Boolean).join(" · ") || "Sin contacto guardado"}</p>
          <p className="text-xs text-muted-foreground">Entrevista: {shared.names.get(c.technical_interviewer ?? "") ?? "Sin asignar"}{iso ? ` · ${mailNote(c, shared.emails)}` : ""}</p>
        </div>
        <div className="flex flex-wrap gap-2 sm:justify-end">
          <Button size="sm" asChild><Link to="/admon/$id" params={{ id: c.id }}>Tercera entrevista <ArrowRight /></Link></Button>
          {canAct(c) && <Button size="sm" variant="outline" onClick={() => setMoving(c)}><CalendarSync /> {iso ? "Reagendar" : "Agendar"}</Button>}
        </div>
      </li>
    );
  };
  return (
    <section aria-label="Tercer filtro: entrevistas pendientes" className="overflow-hidden rounded-lg border bg-card shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="flex items-center gap-2 font-semibold text-navy"><CalendarClock className="h-4 w-4" /> Tercer filtro: entrevistas pendientes</h2>
        <span className="text-sm text-muted-foreground">{total} {total === 1 ? "pendiente" : "pendientes"} · hora de Centroamérica</span>
      </header>
      {total === 0 && <p className="p-6 text-center text-sm text-muted-foreground">No hay entrevistas pendientes.</p>}
      {agenda.days.map((day) => (
        <div key={day.date}>
          <h3 className={cn("flex items-center justify-between gap-2 border-b bg-muted/50 px-4 py-2 text-sm font-semibold first-letter:uppercase", day.overdue && "text-destructive")}>
            <span>{day.label}{day.overdue ? " · atrasadas" : ""}</span>
            <span className="font-normal normal-case text-muted-foreground">{day.items.length} {day.items.length === 1 ? "entrevista" : "entrevistas"}</span>
          </h3>
          <ul className="divide-y border-b">{day.items.map(row)}</ul>
        </div>
      ))}
      {agenda.unscheduled.length > 0 && (
        <div>
          <h3 className="border-b bg-muted/50 px-4 py-2 text-sm font-semibold">Sin fecha todavía ({agenda.unscheduled.length})</h3>
          <ul className="divide-y">{agenda.unscheduled.map(row)}</ul>
        </div>
      )}
      {moving && <ThirdFilterDialog key={moving.id} candidate={moving} onClose={() => setMoving(null)} emails={shared.emails} interviewers={shared.interviewers} canSetZoom={shared.canSetZoom} />}
    </section>
  );
}

/** Third-filter appointment shown inside the candidate file. */
export function AdmonThirdFilter({ candidate: c, editable, ...shared }: { candidate: AdmonCandidate; editable: boolean } & Shared) {
  const [open, setOpen] = useState(false);
  const who = shared.names.get(c.technical_interviewer ?? "") ?? "";
  return (
    <section aria-label="Tercer filtro" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 font-semibold"><CalendarClock className="h-4 w-4" /> Tercer filtro{who ? ` con ${who}` : ""}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {c.technical_scheduled_at ? `Agendado: ${formatSecondFilterWhen(c.technical_scheduled_at)} (hora de Centroamérica). ${mailNote(c, shared.emails)}` : "Falta la fecha y la hora del tercer filtro."}
        </p>
      </div>
      {editable && <Button onClick={() => setOpen(true)}><CalendarSync /> {c.technical_scheduled_at ? "Reagendar" : "Agendar y enviar correo"}</Button>}
      {open && <ThirdFilterDialog candidate={c} onClose={() => setOpen(false)} emails={shared.emails} interviewers={shared.interviewers} canSetZoom={shared.canSetZoom} />}
    </section>
  );
}
