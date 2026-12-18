import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Loader2, Mail, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AdmonCandidate } from "@/lib/admon.functions";
import { scheduleAdmonSecondFilter, sendAdmonThanks } from "@/lib/admon-stage-emails.functions";
import { ZOOM_LINK_RE, centralAmericaIso, centralAmericaParts, formatSecondFilterWhen, stageEmailBlocked, stageEmailKey, secondFilterMeetingLink, secondFilterLinkOverride, secondFilterSlot, type AdmonStageEmailRow } from "@/lib/admon-stage-emails";
import { AppointmentZoomField } from "./AppointmentZoomField";
import { NoShowButton } from "./SecondFilterActions";

const STATUS: Record<string, string> = { accepted: "Correo solicitado", sent: "Correo enviado", requesting: "Correo en revisión", failed: "El correo falló", scheduled: "Correo programado", cancelled: "Envío cancelado (se reabrió la entrevista)" };
const when = (iso: string) => new Date(iso).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" });
const notify = (r: { status: string; detail: string } | null) => { if (!r) return; (r.status === "accepted" ? toast.success : toast.error)(r.detail); };

/** Date and time of the Operations Manager interview, plus the approval email with that date and the manager's Zoom. */
export function AdmonSecondFilter({ candidate: c, interviewer, zoom, canSetZoom, emails, editable }: { candidate: AdmonCandidate; interviewer: string; zoom: string; canSetZoom: boolean; emails: AdmonStageEmailRow[]; editable: boolean }) {
  const saved = centralAmericaParts(c.operations_scheduled_at);
  const [date, setDate] = useState(saved.date);
  const [time, setTime] = useState(saved.time);
  const [busy, setBusy] = useState<"save" | "send" | null>(null);
  const [typedZoom, setTypedZoom] = useState(secondFilterMeetingLink(c.operations_zoom_link, zoom));
  const newZoom = canSetZoom && ZOOM_LINK_RE.test(typedZoom.trim()) ? typedZoom.trim() : "";
  const schedule = useServerFn(scheduleAdmonSecondFilter);
  const qc = useQueryClient();
  let typed: string | null = null;
  try { typed = date && time ? centralAmericaIso(date, time) : null; } catch { typed = null; }
  // The candidate may have been told this time by the approval or by a reschedule notice.
  const mail = typed ? emails.find((e) => e.dedupe_key === stageEmailKey("second_filter", c.id, secondFilterSlot(typed, canSetZoom ? secondFilterLinkOverride(newZoom, zoom) : c.operations_zoom_link)) || e.dedupe_key === stageEmailKey("rescheduled", c.id, secondFilterSlot(typed, canSetZoom ? secondFilterLinkOverride(newZoom, zoom) : c.operations_zoom_link))) : undefined;
  const blocked = stageEmailBlocked(mail?.status);

  async function run(send: boolean) {
    if (!typed) { toast.error("Indica la fecha y la hora del segundo filtro."); return; }
    if (send && !(canSetZoom ? newZoom : secondFilterMeetingLink(c.operations_zoom_link, zoom))) { toast.error(canSetZoom ? `Falta el enlace de Zoom de ${interviewer || "el Gerente de Operaciones"}: pégalo aquí (debe empezar con https://) antes de enviar el correo.` : `Falta el enlace de Zoom de ${interviewer || "el Gerente de Operaciones"}; pídele a Reclutamiento que lo agregue.`); return; }
    if (send && !confirm(`¿Enviar a ${c.email || "este candidato"} el correo de aprobado para segundo filtro con ${interviewer || "el Gerente de Operaciones"}, el ${formatSecondFilterWhen(typed)}?`)) return;
    setBusy(send ? "send" : "save");
    try {
      const r = await schedule({ data: { id: c.id, date, time, send, ...(newZoom ? { zoomLink: newZoom } : {}) } });
      await qc.invalidateQueries({ queryKey: ["admon"] });
      if (send) notify(r.email); else toast.success(newZoom ? "Fecha y enlace de Zoom guardados" : "Fecha guardada");
    } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar"); } finally { setBusy(null); }
  }

  return (
    <section aria-label="Segundo filtro" className="rounded-lg border border-primary/30 bg-primary/5 p-4">
      <h2 className="flex items-center gap-2 font-semibold"><CalendarClock className="h-4 w-4" /> Segundo filtro{interviewer ? ` con ${interviewer}` : ""}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {c.operations_scheduled_at ? `Agendado: ${formatSecondFilterWhen(c.operations_scheduled_at)} (hora de Centroamérica).` : "Falta la fecha y la hora del segundo filtro."}
        {mail ? ` ${STATUS[mail.status] ?? mail.status} el ${when(mail.requested_at)}.` : c.operations_scheduled_at ? " Aún no se ha enviado el correo de aprobado." : ""}
        {c.operations_no_show_at ? " No show registrado: se le pidió responder o agendar de nuevo; guarda la nueva fecha cuando la tengas." : ""}
      </p>
      {c.operations_interviewer && (editable || !zoom) && <div className="mt-3 max-w-xl"><AppointmentZoomField id="sf-zoom" name={interviewer} defaultZoom={zoom} editable={editable && canSetZoom} value={typedZoom} onChange={setTypedZoom} /></div>}
      {editable && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div><Label htmlFor="sf-date" className="text-xs">Fecha</Label><Input id="sf-date" type="date" className="w-40 bg-background" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div><Label htmlFor="sf-time" className="text-xs">Hora (Centroamérica)</Label><Input id="sf-time" type="time" step={300} className="w-32 bg-background" value={time} onChange={(e) => setTime(e.target.value)} /></div>
          <Button variant="outline" onClick={() => void run(false)} disabled={!!busy}>{busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Guardar fecha</Button>
          <Button onClick={() => void run(true)} disabled={!!busy || blocked}>{busy === "send" ? <Loader2 className="animate-spin" /> : <Mail />} {blocked ? "Correo ya solicitado" : "Enviar correo de aprobado"}</Button>
          {c.operations_scheduled_at && <NoShowButton candidate={c} stage="operations" />}
        </div>
      )}
    </section>
  );
}

/** Thank-you email for candidates who did not continue; one per candidate. */
export function AdmonThanksEmail({ candidate: c, emails }: { candidate: AdmonCandidate; emails: AdmonStageEmailRow[] }) {
  const [busy, setBusy] = useState(false);
  const send = useServerFn(sendAdmonThanks);
  const qc = useQueryClient();
  const mail = emails.find((e) => e.dedupe_key === stageEmailKey("thanks", c.id));
  const blocked = stageEmailBlocked(mail?.status);
  async function run() {
    if (!confirm(`¿Enviar el correo de agradecimiento a ${c.email || "este candidato"}?`)) return;
    setBusy(true);
    try { notify(await send({ data: { id: c.id } })); await qc.invalidateQueries({ queryKey: ["admon"] }); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo enviar"); } finally { setBusy(false); }
  }
  return (
    <section aria-label="Correo de agradecimiento" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-4 text-sm">
      <span><b>Correo de agradecimiento:</b> {!mail ? "aún no se ha enviado." : mail.status === "scheduled" && mail.send_after ? `programado; sale el ${when(mail.send_after)} (30 minutos después de «No pasa»).` : `${STATUS[mail.status] ?? mail.status} el ${when(mail.requested_at)}.`}</span>
      <Button size="sm" variant="outline" onClick={() => void run()} disabled={busy || blocked}>{busy ? <Loader2 className="animate-spin" /> : <Mail />} {mail?.status === "scheduled" ? "Programado" : blocked ? "Ya solicitado" : "Enviar agradecimiento"}</Button>
    </section>
  );
}
