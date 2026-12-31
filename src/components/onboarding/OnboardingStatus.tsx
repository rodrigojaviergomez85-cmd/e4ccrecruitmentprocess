import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, MessageCircle, RefreshCw, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { copyOnboardingLink, getOnboardingStaffDetail, resendOnboardingLink } from '@/lib/onboarding.functions';
import { buildOnboardingWhatsappMessage, onboardingWhatsappUrl } from '@/lib/onboarding';
import { canShareOnboarding, correctionWhatsapp, onboardingLabel, showInitialOnboarding, type OnboardingSummary } from '@/lib/onboarding-followup';
import { OnboardingLinkButton } from './OnboardingLinkButton';

type Props = { scope: 'coach' | 'admon'; id: string; fullName: string; email: string; country: string; phone: string; summary: OnboardingSummary | null; canManage: boolean; className?: string };
const when = (date: string | null) => date ? new Intl.DateTimeFormat('es', {dateStyle:'medium',timeStyle:'short',timeZone:'America/El_Salvador'}).format(new Date(date)) : 'Sin registro';
const docLabel: Record<string,string> = { pendiente:'Pendiente', recibido:'Recibido', aprobado:'Aprobado', rechazado:'Rechazado' };
export function OnboardingStatus(props: Props) {
  const { scope, id, fullName, summary, canManage } = props;
  const [open,setOpen] = useState(false);
  const [share,setShare] = useState<{url:string;expiresAt:string;status?:string} | null>(null);
  const detail = useServerFn(getOnboardingStaffDetail);
  const copy = useServerFn(copyOnboardingLink);
  const resend = useServerFn(resendOnboardingLink);
  const qc = useQueryClient();
  const key = ['onboarding-detail',scope,id];
  const {data,error,isPending} = useQuery({queryKey:key,queryFn:() => detail({data:{scope,id,refresh:false}}),enabled:open});
  const invalidate = async () => { await Promise.all([qc.invalidateQueries({queryKey:key}),qc.invalidateQueries({queryKey:['training-roster']}),qc.invalidateQueries({queryKey:['admon-training']})]); };
  const update = useMutation({mutationFn:() => detail({data:{scope,id,refresh:true}}),onSuccess: invalidate});
  const create = useMutation({mutationFn:() => copy({data:{scope,id}}),onSuccess:async result => {setShare(result); await invalidate();}});
  const send = useMutation({mutationFn:() => resend({data:{scope,id}}),onSuccess:async result => {toast.info(result.detail);if(result.ok && 'share' in result && result.share) setShare(result.share);await invalidate();}});
  const current = data?.summary ?? summary;
  const busy = update.isPending || create.isPending || send.isPending;
  const actionError = update.error || create.error || send.error;
  return <div className="space-y-1" onClick={event => event.stopPropagation()}>
    <Button type="button" variant="outline" size="sm" disabled={summary?.status === 'unavailable'} className="h-auto max-w-full whitespace-normal px-2 py-1 text-xs" onClick={() => setOpen(true)} aria-label={`Ingreso — ${fullName}`}><span className="font-semibold">Ingreso:</span> {onboardingLabel(summary?.status)}</Button>
    {canManage && <OnboardingLinkButton {...props} showTrigger={showInitialOnboarding(summary)} className={props.className ?? 'h-7 max-w-44 gap-1 px-1.5 text-[10px] [&_svg]:size-3'} />}
    <Dialog open={open} onOpenChange={next => {setOpen(next); if(!next)setShare(null);}}><DialogContent className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>Ingreso — {fullName}</DialogTitle></DialogHeader>
      {isPending ? <p role="status">Consultando ingreso…</p> : error ? <p role="alert">No se pudo consultar el ingreso.</p> : <>
        <p className="font-semibold">{onboardingLabel(current?.status)}</p>
        {current?.status === "ficha_creada" && data?.eligible === false && <p role="status">Ya tiene ficha en Nóminas. La baja se hace allá.</p>}
        <p className="text-sm text-muted-foreground">La revisión se hace en Nóminas. Aquí solo puedes consultar el avance.</p>
        {current && <><p className="text-sm">Datos personales: {docLabel[current.dataStatus] ?? current.dataStatus}{current.dataStatus === 'rechazado' && current.dataReason ? ` · ${current.dataReason}` : ''}</p><ul className="space-y-2">{current.documents.map(doc => <li key={doc.code} className="rounded-md border p-2 text-sm"><strong>{doc.name}</strong> · {docLabel[doc.status] ?? doc.status}{doc.reason && <p className="whitespace-pre-wrap text-muted-foreground">{doc.reason}</p>}</li>)}</ul><p className="text-xs">Última actualización: {when(current.lastSyncedAt)}</p>{current.lastError && <p role="status" className="text-sm text-destructive">No se pudo actualizar ({current.lastError}). Se conserva el último estado.</p>}</>}
        <p className="text-xs">Último envío: {when(data?.lastEmail?.created_at ?? null)} · {data?.lastEmail?.status === 'accepted' || data?.lastEmail?.status === 'sent' ? 'Recibido por Make · entrega no confirmada' : data?.lastEmail?.status === 'failed' ? 'Solicitud fallida' : data?.lastEmail ? 'Solicitud en proceso' : 'Sin envío'}</p>
        {data?.lastEmail?.detail && <p className="text-xs text-muted-foreground">{data.lastEmail.detail}</p>}
        {actionError && <p role="alert" className="text-sm text-destructive">{actionError instanceof Error ? actionError.message : 'No se pudo completar la acción.'}</p>}
        {canManage && summary?.status !== 'unavailable' && <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={busy} onClick={() => update.mutate()}><RefreshCw/> Actualizar</Button>{canShareOnboarding(current) && <><Button variant="outline" size="sm" disabled={busy} onClick={() => create.mutate()}><Copy/> Copiar link</Button><Button size="sm" disabled={busy} onClick={() => send.mutate()}><Send/> Reenviar link</Button></>}</div>}
        {share && <div className="space-y-2 rounded-md bg-muted p-3"><p className="break-all text-xs">{share.url}</p><p className="text-xs">Vence el {when(share.expiresAt)}</p><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={async () => {try {await navigator.clipboard.writeText(share.url);toast.success('Link copiado.');}catch{toast.error('No se pudo copiar el link.');}}}><Copy/> Copiar</Button><Button size="sm" variant="outline" onClick={() => {const input={fullName,url:share.url,expiresAt:share.expiresAt};const message=(share.status ?? current?.status)==='correccion' ? correctionWhatsapp(input) : buildOnboardingWhatsappMessage(input);window.open(onboardingWhatsappUrl(props.phone,message),'_blank','noopener,noreferrer');}}><MessageCircle/> Compartir por WhatsApp</Button></div></div>}
      </>}
    </DialogContent></Dialog>
  </div>;
}
