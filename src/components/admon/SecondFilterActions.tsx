import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarSync, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AdmonCandidate } from "@/lib/admon.functions";
import { markAdmonNoShow, scheduleAdmonSecondFilter } from "@/lib/admon-stage-emails.functions";
import { centralAmericaIso, centralAmericaParts, formatSecondFilterWhen } from "@/lib/admon-stage-emails";

/** Sets or moves the second-filter appointment and emails the candidate once per new time. */
export function SecondFilterDialog({ candidate: moving, onClose }: { candidate: AdmonCandidate; onClose: () => void }) {
  const qc = useQueryClient();
  const schedule = useServerFn(scheduleAdmonSecondFilter);
  const saved = centralAmericaParts(moving.operations_scheduled_at);
  const [date, setDate] = useState(saved.date);
  const [time, setTime] = useState(saved.time);
  const [busy, setBusy] = useState(false);
  let typed: string | null = null;
  try { typed = date && time ? centralAmericaIso(date, time) : null; } catch { typed = null; }
  const movingFrom = moving.operations_scheduled_at ? new Date(moving.operations_scheduled_at).toISOString() : null;
  const canSave = Boolean(typed) && typed !== movingFrom && new Date(typed as string).getTime() > Date.now();

  async function saveMove() {
    if (!typed || !canSave) return;
    setBusy(true);
    try {
      const r = await schedule({ data: { id: moving.id, date, time, send: true } });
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
        <p className="text-sm text-muted-foreground">
          {typed && typed === movingFrom ? "Elige una fecha u hora distinta a la actual."
            : typed && !canSave ? "La nueva fecha debe ser futura."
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

/** Records that the candidate missed the second filter; the server sends the follow-up email once per appointment. */
export function useSecondFilterNoShow() {
  const mark = useServerFn(markAdmonNoShow);
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  async function noShow(c: AdmonCandidate) {
    if (busy) return;
    if (!confirm(`¿Marcar que ${c.full_name} NO se presentó?${c.email ? ` Se le enviará un correo de seguimiento a ${c.email} para reagendar.` : " No tiene correo guardado, así que no se enviará el seguimiento."}`)) return;
    setBusy(c.id);
    try {
      const r = await mark({ data: { id: c.id } });
      await qc.invalidateQueries({ queryKey: ["admon"] });
      toast.success("Marcado como No show");
      if (r.email) (r.email.status === "accepted" ? toast.success : toast.error)(r.email.detail);
    } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar"); } finally { setBusy(null); }
  }
  return { busy, noShow };
}
