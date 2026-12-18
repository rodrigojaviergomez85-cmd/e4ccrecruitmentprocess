import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarSync, Loader2, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AdmonCandidate } from "@/lib/admon.functions";
import { markAdmonNoShow, scheduleAdmonSecondFilter } from "@/lib/admon-stage-emails.functions";
import { ZOOM_LINK_RE, secondFilterMeetingLink, canMarkStageNoShow, centralAmericaIso, centralAmericaParts, formatSecondFilterWhen, stageNoShow, type NoShowStage } from "@/lib/admon-stage-emails";
import { AppointmentZoomField } from "./AppointmentZoomField";

/** Sets or moves the second-filter appointment and emails the candidate once per new time. */
export function SecondFilterDialog({ candidate: moving, onClose, interviewer, zoom, canSetZoom }: { candidate: AdmonCandidate; onClose: () => void; interviewer: string; zoom: string; canSetZoom: boolean }) {
  const qc = useQueryClient();
  const schedule = useServerFn(scheduleAdmonSecondFilter);
  const saved = centralAmericaParts(moving.operations_scheduled_at);
  const [date, setDate] = useState(saved.date);
  const [time, setTime] = useState(saved.time);
  const [busy, setBusy] = useState(false);
  let typed: string | null = null;
  try { typed = date && time ? centralAmericaIso(date, time) : null; } catch { typed = null; }
  const movingFrom = moving.operations_scheduled_at ? new Date(moving.operations_scheduled_at).toISOString() : null;
  const [typedZoom, setTypedZoom] = useState(secondFilterMeetingLink(moving.operations_zoom_link, zoom));
  const newZoom = canSetZoom && ZOOM_LINK_RE.test(typedZoom.trim()) ? typedZoom.trim() : "";
  // The email needs the interviewer's Zoom: when it is missing and can be typed here, ask for it first.
  const needsZoom = Boolean(moving.operations_interviewer) && Boolean(moving.email) && !(canSetZoom ? newZoom : secondFilterMeetingLink(moving.operations_zoom_link, zoom));
  const canSave = Boolean(typed) && (typed !== movingFrom || (canSetZoom && newZoom !== secondFilterMeetingLink(moving.operations_zoom_link, zoom))) && new Date(typed as string).getTime() > Date.now() && !needsZoom;

  async function saveMove() {
    if (!typed || !canSave) return;
    setBusy(true);
    try {
      const r = await schedule({ data: { id: moving.id, date, time, send: true, ...(newZoom ? { zoomLink: newZoom } : {}) } });
      await qc.invalidateQueries({ queryKey: ["admon"] });
      toast.success(`${movingFrom ? "Reagendado" : "Agendado"}: ${formatSecondFilterWhen(typed)}`);
      if (r.email) (r.email.status === "accepted" ? toast.success : toast.error)(r.email.detail);
      onClose();
    } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar"); } finally { setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{movingFrom ? "Reagendar segundo filtro" : "Agendar segundo filtro"}</DialogTitle>
          <DialogDescription>{moving.full_name}. {movingFrom ? `Fecha actual: ${formatSecondFilterWhen(movingFrom)}.` : "Aún no tiene fecha."}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-end gap-3">
          <div><Label htmlFor="move-date" className="text-xs">Nueva fecha</Label><Input id="move-date" type="date" className="w-44" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div><Label htmlFor="move-time" className="text-xs">Nueva hora (Centroamérica)</Label><Input id="move-time" type="time" step={300} className="w-36" value={time} onChange={(e) => setTime(e.target.value)} /></div>
        </div>
        {moving.operations_interviewer && <AppointmentZoomField id="move-zoom" name={interviewer} defaultZoom={zoom} editable={canSetZoom} value={typedZoom} onChange={setTypedZoom} />}
        <p className="text-sm text-muted-foreground">
          {needsZoom ? `Pega el enlace de Zoom de ${interviewer || "el Gerente de Operaciones"} (debe empezar con https://) para poder enviar el correo.`
            : typed && typed === movingFrom && !canSave ? "Elige otra fecha, hora o enlace de Zoom."
            : typed && new Date(typed).getTime() <= Date.now() ? "La nueva fecha debe ser futura."
            : moving.email ? `Al guardar se enviará a ${moving.email} un correo con ${movingFrom ? "la nueva fecha" : "la fecha"}${typed && canSave ? ` (${formatSecondFilterWhen(typed)})` : ""} y el enlace de Zoom.`
            : "No tiene correo guardado: se guardará la fecha, pero no se enviará el aviso."}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button disabled={!canSave || busy} onClick={() => void saveMove()}>
            {busy ? <Loader2 className="animate-spin" /> : <CalendarSync />} {movingFrom ? "Reagendar y avisar" : "Agendar y avisar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Records that the candidate missed the second or third filter; the server sends the follow-up email once per appointment. */
export function useAdmonNoShow() {
  const mark = useServerFn(markAdmonNoShow);
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  async function noShow(c: AdmonCandidate, stage: NoShowStage) {
    if (busy) return;
    const already = Boolean(stageNoShow(c, stage).noShowAt);
    const filter = stage === "technical" ? "tercer filtro" : "segundo filtro";
    if (!confirm(already
      ? `¿Enviar a ${c.email} el correo de seguimiento del No show en el ${filter}?`
      : `¿Marcar que ${c.full_name} NO se presentó al ${filter}?${c.email ? ` Se le enviará un correo a ${c.email} para que responda o agende una nueva entrevista.` : " No tiene correo guardado, así que no se enviará el seguimiento."} Reclutamiento verá el aviso para reagendar y su proceso sigue abierto.`)) return;
    setBusy(c.id);
    try {
      const r = await mark({ data: { id: c.id, stage } });
      await qc.invalidateQueries({ queryKey: ["admon"] });
      if (!already) toast.success("Marcado: no se conectó. Reclutamiento ya ve el aviso para reagendar.");
      if (r.email) (r.email.status === "accepted" ? toast.success : r.email.status === "blocked" || r.email.status === "skipped" ? toast.warning : toast.error)(r.email.detail);
    } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar"); } finally { setBusy(null); }
  }
  return { busy, noShow };
}

/** Visible "No show" button for the candidate file: available once the appointment time has arrived. */
export function NoShowButton({ candidate: c, stage }: { candidate: AdmonCandidate; stage: NoShowStage }) {
  const { busy, noShow } = useAdmonNoShow();
  const s = stageNoShow(c, stage);
  if (s.noShowAt) return c.email ? <Button variant="outline" disabled={busy === c.id} onClick={() => void noShow(c, stage)}>{busy === c.id ? <Loader2 className="animate-spin" /> : <UserX />} Reenviar correo de No show</Button> : null;
  const ready = canMarkStageNoShow(c, stage, Date.now());
  return (
    <Button variant="outline" disabled={!ready || busy === c.id} title={ready ? "Registra que no se presentó y le envía el correo para reagendar" : s.scheduledAt ? "Disponible cuando llegue la hora de la entrevista" : "Primero agenda la entrevista"} onClick={() => void noShow(c, stage)}>
      {busy === c.id ? <Loader2 className="animate-spin" /> : <UserX />} No show
    </Button>
  );
}
