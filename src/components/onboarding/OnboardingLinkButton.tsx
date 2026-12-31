import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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
import { copyOnboardingLink, sendOnboardingLink } from "@/lib/onboarding.functions";
import { correctionWhatsapp } from "@/lib/onboarding-followup";
import { buildOnboardingWhatsappMessage, onboardingWhatsappUrl } from "@/lib/onboarding";

type OnboardingShare = { url: string; expiresAt: string; status?: string };

/** «Enviar link de ingreso»: shows email and country before confirming; the server applies every rule. */
export function OnboardingLinkButton({ scope, id, fullName, email, country, phone, className, showTrigger = true }: { scope: "coach" | "admon"; id: string; fullName: string; email: string; country: string; phone: string; className?: string; showTrigger?: boolean }) {
  const qc = useQueryClient();
  const send = useServerFn(sendOnboardingLink);
  const createLink = useServerFn(copyOnboardingLink);
  const sendMutation = useMutation({ mutationFn: send });
  const copyMutation = useMutation({ mutationFn: createLink });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [share, setShare] = useState<OnboardingShare | null>(null);
  const setDialogOpen = (next: boolean) => {
    if (busy) return;
    setOpen(next);
    if (!next) {
      setShare(null); setNotice(null);
      void qc.invalidateQueries({ queryKey: ['training-roster'] });
      void qc.invalidateQueries({ queryKey: ['admon-training'] });
    }
  };
  return (
    <>
      {showTrigger && <Button type="button" variant="default" size="sm" className={cn("whitespace-nowrap", className)} onClick={() => setOpen(true)}>
        <Send aria-hidden="true" />
        Enviar link de ingreso
      </Button>}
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
                    <p>Vence el {new Intl.DateTimeFormat("es", { day: "numeric", month: "long", year: "numeric", timeZone: "America/El_Salvador" }).format(new Date(share.expiresAt))}.</p>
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
                    const message = (share.status === "correccion" ? correctionWhatsapp : buildOnboardingWhatsappMessage)({ fullName, url: share.url, expiresAt: share.expiresAt });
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
                    {notice && <p role="status" className="font-medium">{notice}</p>}
                  </div>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setNotice(null);
                    try {
                      const result = await copyMutation.mutateAsync({ data: { scope, id } });
                      setShare(result);
                    } catch (error) {
                      setNotice(error instanceof Error ? error.message : "No se pudo crear el link.");
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <Copy aria-hidden="true" /> Copiar link
                </Button>
                <AlertDialogAction
                  disabled={busy || !email}
                  onClick={async (event) => {
                    event.preventDefault();
                    setBusy(true);
                    setNotice(null);
                    try {
                      const result = await sendMutation.mutateAsync({ data: { scope, id } });
                      if (result.ok) toast.success(result.detail);
                      else toast.error(result.detail);
                      if (result.ok && result.share) setShare(result.share);
                      else setNotice(result.status === "already_sent" ? "El link ya se había enviado. Si no llegó, usa Copiar link." : result.detail);
                    } catch (error) {
                      const detail = error instanceof Error ? error.message : "No se pudo enviar el link.";
                      toast.error(detail);
                      setNotice(detail);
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
