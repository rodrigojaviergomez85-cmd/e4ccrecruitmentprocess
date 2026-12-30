import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { nomi4AmbienteLabel, type Nomi4Ambiente } from "@/lib/nomi4";
import { getOnboardingAutoSend, setOnboardingAutoSend, testNomi4Connection } from "@/lib/nomi4.functions";
import { canEnableAutoSend } from "@/lib/onboarding";

const KEY = ["onboarding-auto-send"];

/** Admin switch for sending the onboarding link on hire. It can only be turned on against Producción. */
export function OnboardingAutoSend() {
  const queryClient = useQueryClient();
  const load = useServerFn(getOnboardingAutoSend);
  const save = useServerFn(setOnboardingAutoSend);
  const check = useServerFn(testNomi4Connection);
  const [confirm, setConfirm] = useState<{ ambiente: Nomi4Ambiente | null } | null>(null);

  const query = useQuery({ queryKey: KEY, queryFn: () => load() });
  const saveMutation = useMutation({
    mutationFn: (enabled: boolean) => save({ data: { enabled } }),
    onSuccess: (result) => {
      queryClient.setQueryData(KEY, result);
      toast.success(result.autoSend ? "Envío automático encendido." : "Envío automático apagado.");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "No se pudo guardar el cambio."),
    onSettled: () => setConfirm(null),
  });
  const checkMutation = useMutation({
    mutationFn: () => check(),
    onSuccess: (result) => setConfirm({ ambiente: result.connected ? result.ambiente : null }),
    onError: () => setConfirm({ ambiente: null }),
  });

  const enabled = query.data?.autoSend === true;
  const busy = query.isPending || saveMutation.isPending || checkMutation.isPending;
  const allowed = confirm ? canEnableAutoSend(confirm.ambiente) : false;

  return (
    <div className="rounded-xl border border-border p-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <Label htmlFor="onboarding-auto-send" className="text-sm font-medium">
            Enviar link automáticamente al contratar
          </Label>
          <p className="mt-1 text-xs text-muted-foreground">
            Al aprobar a una persona para Training se crea su pre-ficha en Nóminas y recibe el link para completar
            datos y documentos. Solo se puede encender con la conexión de Producción.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {busy && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          <Switch
            id="onboarding-auto-send"
            checked={enabled}
            disabled={busy || query.isError}
            onCheckedChange={(next) => (next ? checkMutation.mutate() : saveMutation.mutate(false))}
          />
        </div>
      </div>
      {query.isError && <p className="mt-2 text-xs text-destructive">No se pudo leer el estado del envío automático.</p>}

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{allowed ? "¿Encender el envío automático?" : "No se puede encender"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.ambiente
                ? `La conexión con Nóminas es de ${nomi4AmbienteLabel(confirm.ambiente)}. `
                : "No se pudo confirmar el ambiente de Nóminas. "}
              {allowed
                ? "Desde ahora, cada persona contratada recibirá su link de ingreso sin que nadie lo envíe a mano."
                : "El envío automático solo se puede encender cuando la conexión es de Producción."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{allowed ? "Cancelar" : "Cerrar"}</AlertDialogCancel>
            {allowed && (
              <AlertDialogAction
                disabled={saveMutation.isPending}
                onClick={(event) => {
                  event.preventDefault();
                  saveMutation.mutate(true);
                }}
              >
                Encender
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
