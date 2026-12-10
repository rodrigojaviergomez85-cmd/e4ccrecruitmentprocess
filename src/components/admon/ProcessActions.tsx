import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarX, Loader2, MoreHorizontal, PhoneOff, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { closeAdmonProcess, type AdmonCandidate } from "@/lib/admon.functions";
import { ADMON_DROPOUT_REASON_LABELS, type AdmonDropoutReason } from "@/lib/admon";
import type { Activity } from "@/lib/admon-board";
import { canMarkStageNoShow, stageNoShow } from "@/lib/admon-stage-emails";
import { useAdmonNoShow } from "./SecondFilterActions";

type CloseInput = { reason: AdmonDropoutReason; note: string };

/** "No show" keeps the process open and asks the candidate to rebook; "No se conectó" closes it with thanks; other Dropouts close silently. */
export function AdmonProcessActions({ candidate: c, activity, canAct }: {
  candidate: AdmonCandidate; activity: Activity | undefined; canAct: boolean;
}) {
  const qc = useQueryClient();
  const close = useServerFn(closeAdmonProcess);
  const [closeOpen, setCloseOpen] = useState(false);
  const [reason, setReason] = useState<AdmonDropoutReason>("no_response");
  const [note, setNote] = useState("");
  const active = c.stage === "screening" || c.stage === "operations" || c.stage === "technical";
  const appointmentArrived = Boolean(activity?.at && new Date(activity.at).getTime() <= Date.now());
  const firstNoShow = c.stage === "screening" && canAct && activity?.kind === "screening" && Boolean(activity.bookingId) && appointmentArrived;
  const secondNoShow = c.stage === "operations" && canAct && activity?.kind === "operations" && appointmentArrived;
  const thirdNoShow = c.stage === "technical" && canAct && activity?.kind === "technical" && appointmentArrived;
  const canNoShow = firstNoShow || secondNoShow || thirdNoShow;
  const followUp = useAdmonNoShow();
  const filterStage = c.stage === "operations" || c.stage === "technical" ? c.stage : null;
  // Second and third filter: record the no-show (or resend its follow-up) without closing the process.
  const canFollowUp = Boolean(filterStage) && canAct && (canMarkStageNoShow(c, filterStage as "operations", Date.now()) || (Boolean(stageNoShow(c, filterStage as "operations").noShowAt) && Boolean(c.email)));
  const dropout = useMutation({
    mutationFn: (input: CloseInput) => close({ data: { id: c.id, ...input } }),
    onSuccess: async (r) => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["admon"] }), qc.invalidateQueries({ queryKey: ["admon-agenda"] })]);
      if (!r.remindersStopped) toast.warning("Dropout guardado, pero no se pudieron cancelar algunos recordatorios de citas");
      if (r.email) (r.email.status === "accepted" ? toast.success : r.email.status === "skipped" || r.email.status === "blocked" ? toast.warning : toast.error)(r.email.detail);
      else toast.success("Dropout registrado; el proceso quedó cerrado");
      setCloseOpen(false); setNote("");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!active || !canAct) return null;

  function markNoShow() {
    const mail = c.email ? ` Se enviará el correo de agradecimiento a ${c.email}.` : " No tiene correo guardado, así que no se podrá enviar el agradecimiento.";
    if (confirm(`¿Marcar que ${c.full_name} NO se conectó y cerrar su proceso como Dropout?${mail}`)) {
      dropout.mutate({ reason: "no_show", note: "No se conectó a la entrevista." });
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Acciones de proceso de ${c.full_name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canFollowUp && filterStage && <DropdownMenuItem disabled={followUp.busy === c.id} onSelect={() => void followUp.noShow(c, filterStage)}><CalendarX /> {stageNoShow(c, filterStage).noShowAt ? "Reenviar correo de No show" : "No show · correo para reagendar"}</DropdownMenuItem>}
          {canNoShow && <DropdownMenuItem disabled={dropout.isPending} onSelect={markNoShow}><PhoneOff /> No se conectó · cerrar proceso</DropdownMenuItem>}
          {(canNoShow || canFollowUp) && <DropdownMenuSeparator />}
          <DropdownMenuItem className="text-destructive" onSelect={() => setCloseOpen(true)}><UserX /> No continuará</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={closeOpen} onOpenChange={setCloseOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cerrar proceso como Dropout</DialogTitle>
            <DialogDescription>{c.full_name} saldrá de los pendientes y atrasados. Sus entrevistas y comentarios se conservarán; no se enviará ningún correo.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor={`dropout-reason-${c.id}`}>Motivo</Label>
            <select id={`dropout-reason-${c.id}`} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={reason} onChange={(e) => setReason(e.target.value as AdmonDropoutReason)}>
              <option value="no_response">{ADMON_DROPOUT_REASON_LABELS.no_response}</option>
              <option value="withdrew">{ADMON_DROPOUT_REASON_LABELS.withdrew}</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`dropout-note-${c.id}`}>Nota interna (opcional)</Label>
            <Textarea id={`dropout-note-${c.id}`} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: no contestó los mensajes posteriores a la entrevista con Reclutamiento" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCloseOpen(false)}>Cancelar</Button>
            <Button variant="destructive" disabled={dropout.isPending} onClick={() => dropout.mutate({ reason, note })}>{dropout.isPending ? <Loader2 className="animate-spin" /> : <UserX />} Confirmar Dropout</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
