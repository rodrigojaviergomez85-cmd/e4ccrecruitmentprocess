import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Loader2, MessageCircle, Send } from "lucide-react";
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
import { buildOnboardingWhatsappMessage, onboardingWhatsappUrl } from "@/lib/onboarding";

type OnboardingShare = { url: string; expiresAt: string };

/** «Enviar link de ingreso»: shows email and country before confirming; the server applies every rule. */
export function OnboardingLinkButton({ scope, id, fullName, email, country, phone, className }: { scope: "coach" | "admon"; id: string; fullName: string; email: string; country: string; phone: string; className?: string }) {
  const send = useServerFn(sendOnboardingLink);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<OnboardingShare | null>(null);
  const setDialogOpen = (next: boolean) => {
    if (busy) return;
    setOpen(next);
    if (!next) setShare(null);
  };
  return (
    <>
      <Button type="button" variant="default" size="sm" className={cn("whitespace-nowrap", className)} onClick={() => setOpen(true)}>
        <Send aria-hidden="true" />
        Enviar link de ingreso
      </Button>
      <AlertDialog open={open} onOpenChange={setDialogOpen}>
        <AlertDialogContent>
          {share ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Link de ingreso listo</AlertDialogTitle>
                <AlertDialogDescription asChild>
                  <div className="space-y-2 text-sm">
                    <p>Comparte este enlace personal con <strong>{fullName}</strong>. No lo publiques ni lo envíes a otra persona.</p>
                    <p className="break-all rounded-md bg-muted p-2 text-xs">{share.url}</p>
                  </div>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="flex-col gap-2 sm:flex-row sm:flex-wrap">
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(share.url);
                      toast.success("Link copiado.");
                    } catch {
                      toast.error("No se pudo copiar el link.");
                    }
                  }}
                >
                  <Copy aria-hidden="true" /> Copiar link
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const message = buildOnboardingWhatsappMessage({ fullName, url: share.url, expiresAt: share.expiresAt });
                    window.open(onboardingWhatsappUrl(phone, message), "_blank", "noopener,noreferrer");
                  }}
                >
                  <MessageCircle aria-hidden="true" /> Compartir por WhatsApp
                </Button>
                <AlertDialogCancel>Cerrar</AlertDialogCancel>
              </AlertDialogFooter>
            </>
          ) : (
            <>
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
                      if (result.ok && result.share) setShare(result.share);
                      else setOpen(false);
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
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
