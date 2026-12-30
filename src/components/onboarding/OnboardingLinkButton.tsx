import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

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
import { sendOnboardingLink } from "@/lib/onboarding.functions";

/** «Enviar link de ingreso»: shows email and country before confirming; the server applies every rule. */
export function OnboardingLinkButton({ scope, id, fullName, email, country, className }: { scope: "coach" | "admon"; id: string; fullName: string; email: string; country: string; className?: string }) {
  const send = useServerFn(sendOnboardingLink);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button type="button" variant="default" size="sm" className={cn("whitespace-nowrap", className)} onClick={() => setOpen(true)}>
        <Send aria-hidden="true" />
        Enviar link de ingreso
      </Button>
      <AlertDialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Enviar link de ingreso?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>Se creará la pre-ficha de <strong>{fullName}</strong> en Nóminas y recibirá un correo con su enlace personal.</p>
                <p>Correo: <strong>{email || "Sin correo"}</strong></p>
                <p>País: <strong>{country || "Sin país"}</strong></p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy || !email}
              onClick={async (event) => {
                event.preventDefault();
                setBusy(true);
                try {
                  const result = await send({ data: { scope, id } });
                  if (result.ok) toast.success(result.detail);
                  else toast.error(result.detail);
                  setOpen(false);
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "No se pudo enviar el link.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}Enviar link
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
