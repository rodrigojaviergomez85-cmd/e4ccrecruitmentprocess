import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Link2, Loader2, Plus, Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createReferral, listReferrals, updateReferral, validateReferrer } from "@/lib/referrals.functions";
import { ReferralSteps } from "@/components/ReferralSteps";
import { AGENDA_INVITE_MESSAGE, BONUS_STATUSES, CALL_RESULTS, CALL_RESULT_LABEL, REFERRAL_FORM_PATH, type CallResult } from "@/lib/referrals";

export const Route = createFileRoute("/_authenticated/referrals")({
  head: () => ({
    meta: [
      { title: "Referrals — E4CC" },
      { name: "description", content: "Gestión interna de referidos E4CC: validar referidores, enlazar candidatos y estado del bono." },
      { property: "og:title", content: "Referrals — E4CC" },
      { property: "og:description", content: "Gestión interna de referidos y bonos E4CC." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ReferralsPage,
});

const when = (d: string) => new Date(d).toLocaleString("es-SV", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });

type Row = Awaited<ReturnType<typeof listReferrals>>[number];
const EMPTY = { referrerName: "", referrerEmail: "", referrerPhone: "", referredName: "", referredEmail: "", referredPhone: "", lob: "", branch: "", comments: "" };

function ReferralsPage() {
  const qc = useQueryClient();
  const list = useServerFn(listReferrals);
  const create = useServerFn(createReferral);
  const update = useServerFn(updateReferral);
  const validate = useServerFn(validateReferrer);
  const { data, isPending } = useQuery({ queryKey: ["referrals"], queryFn: () => list() });
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["referrals"] });

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    const digits = t.replace(/\D/g, "");
    return (data ?? []).filter((r) => !t || [r.referrerName, r.referrerEmail, r.referrerEmployeeId, r.referredName, r.referredEmail].some((v) => (v ?? "").toLowerCase().includes(t)) || (digits.length >= 4 && [r.referrerPhone, r.referredPhone].some((v) => (v ?? "").replace(/\D/g, "").includes(digits))));
  }, [data, q]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); await refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "Error"); }
  };

  const submit = async () => {
    setSaving(true);
    try {
      const r = await create({ data: form });
      toast.success(r.emailSent ? "Referido guardado y confirmación enviada." : "Referido guardado.");
      setForm(EMPTY); setOpen(false); await refresh();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Error"); } finally { setSaving(false); }
  };

  return (
    <main className="mx-auto max-w-7xl px-5 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Referrals</h1>
          <p className="text-sm text-muted-foreground">Cada referido sigue este orden: llamada, entrevista con Reclutamiento, entrevista con Gerente, Training y certificación; el bono va al final. El coach recibe un correo en cada avance.</p>
          <p className="text-sm text-muted-foreground">Guarda el correo del colaborador y podrá entrar a <span className="font-medium">/mis-referidos</span> con el código que le llega a ese correo.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Input placeholder="Buscar nombre, teléfono, ID o correo" value={q} onChange={(e) => setQ(e.target.value)} className="w-72" />
          <Button variant="outline" onClick={() => { void navigator.clipboard.writeText(`${window.location.origin}${REFERRAL_FORM_PATH}`); toast.success("Enlace del formulario copiado."); }}><Link2 /> Copiar enlace del formulario</Button>
          <Button onClick={() => setOpen(true)}><Plus /> Add referral</Button>
        </div>
      </div>

      <div className="mt-6 overflow-x-auto rounded-lg border bg-card">
        {isPending ? (
          <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : rows.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">No hay referidos todavía.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-3">Referidor</th><th className="p-3">Referido</th><th className="p-3">Candidatura</th><th className="p-3">Proceso</th><th className="p-3">Bono</th><th className="p-3">Disputa</th></tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => <ReferralRow key={r.id} r={r} run={run} update={update} validate={validate} />)}
            </tbody>
          </table>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Nuevo referido</DialogTitle></DialogHeader>
          <div className="grid gap-2 sm:grid-cols-2">
            {([
              ["referrerName", "Nombre completo del referidor *"], ["referrerEmail", "Correo del referidor"], ["referrerPhone", "Teléfono del referidor"],
              ["referredName", "Nombre completo del referido *"], ["referredEmail", "Correo del referido"], ["referredPhone", "Teléfono del referido"],
              ["lob", "Quiere trabajar (LOB)"], ["branch", "Sucursal de interés"], ["comments", "Comentarios"],
            ] as const).map(([k, label]) => (
              <Input key={k} placeholder={label} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
            ))}
          </div>
          <Button onClick={submit} disabled={saving || form.referrerName.trim().length < 2 || form.referredName.trim().length < 2}>
            {saving && <Loader2 className="animate-spin" />} Guardar
          </Button>
        </DialogContent>
      </Dialog>
    </main>
  );
}

function ReferralRow({ r, run, update, validate }: {
  r: Row;
  run: (fn: () => Promise<unknown>, ok: string) => Promise<void>;
  update: ReturnType<typeof useServerFn<typeof updateReferral>>;
  validate: ReturnType<typeof useServerFn<typeof validateReferrer>>;
}) {
  const [refEmail, setRefEmail] = useState(r.referrerEmail ?? r.referrerPendingEmail ?? "");
  const [appEmail, setAppEmail] = useState(r.referredEmail ?? "");
  return (
    <tr className="align-top">
      <td className="p-3">
        <p className="font-medium">{r.referrerName}</p>
        <p className="text-xs text-muted-foreground">{[r.referrerPhone, r.referrerEmployeeId ? `ID ${r.referrerEmployeeId}` : ""].filter(Boolean).join(" · ")}</p>
        <div className="mt-1 flex items-center gap-1">
          <Input className="h-8 w-52" value={refEmail} onChange={(e) => setRefEmail(e.target.value)} placeholder="correo" />
          {r.referrerId && (refEmail.trim() && refEmail !== (r.referrerEmail ?? "") ? (
            <Button size="sm" onClick={() => run(() => validate({ data: { id: r.referrerId!, email: refEmail, validated: true } }), "Correo guardado")}>Guardar</Button>
          ) : r.referrerEmail ? <Check className="h-4 w-4 text-muted-foreground" aria-label="Correo guardado" /> : null)}
        </div>
        {!r.referrerEmail && r.referrerPendingEmail && <p className="mt-1 text-xs text-warning-foreground">Correo escrito en el formulario. Guárdalo para darle acceso a «Mis referidos».</p>}
      </td>
      <td className="p-3"><p className="font-medium">{r.referredName}</p><p className="text-xs text-muted-foreground">{[r.referredPhone, r.lob, r.branch].filter(Boolean).join(" · ")}</p>{r.source === "form" && <span className="mt-1 inline-block rounded-full bg-secondary px-2 py-0.5 text-xs font-medium">Formulario</span>}</td>
      <td className="p-3">
        {r.applicationId ? (
          <div>
            <p>{r.applicationName}</p>
            <p className="text-xs text-muted-foreground">{r.internalStatus}</p>
            {r.agendaInviteAt && <p className="text-xs text-muted-foreground">Agenda enviada: {when(r.agendaInviteAt)}</p>}
            <button className="text-xs text-primary underline" onClick={() => run(() => update({ data: { id: r.id, unlink: true } }), "Desvinculado")}>Desvincular</button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1">
            {r.matchedName && <p className="w-full text-xs text-muted-foreground">{r.matchedName} · mismo teléfono</p>}
            <Input className="h-8 w-48" type="email" value={appEmail} onChange={(e) => setAppEmail(e.target.value)} placeholder="correo del referido" aria-label={`Correo de ${r.referredName}`} />
            <Button size="sm" variant="outline" disabled={!appEmail.trim()} onClick={() => run(async () => {
              const res = await update({ data: { id: r.id, applicationEmail: appEmail } });
              if (res.invite) (res.invite === "send" ? toast.success : toast.message)(AGENDA_INVITE_MESSAGE[res.invite]);
            }, "Correo guardado")}><Send /> Enviar agenda</Button>
            <p className="w-full text-xs text-muted-foreground">{r.agendaInviteAt ? `Agenda enviada a ${r.agendaInviteEmail}: ${when(r.agendaInviteAt)}` : "Al guardar su correo le llega el enlace para agendar su entrevista."}</p>
          </div>
        )}
      </td>
      <td className="min-w-64 p-3">
        <Select
          value={r.callResult || "pending"}
          onValueChange={(v) => {
            const callResult = (v === "pending" ? "" : v) as CallResult;
            void run(async () => {
              const res = await update({ data: { id: r.id, callResult } });
              if (res.coachEmailed) toast.message("Se le avisó al coach por correo.");
            }, "Llamada guardada");
          }}
        >
          <SelectTrigger className="h-8 w-60" aria-label={`Resultado de la llamada a ${r.referredName}`}><SelectValue /></SelectTrigger>
          <SelectContent>{CALL_RESULTS.map((c) => <SelectItem key={c || "pending"} value={c || "pending"}>{CALL_RESULT_LABEL[c]}</SelectItem>)}</SelectContent>
        </Select>
        {r.callAt && <p className="mt-1 text-xs text-muted-foreground">Llamada: {when(r.callAt)}</p>}
        <ReferralSteps steps={r.steps} className="mt-2" />
        {r.notifiedAt && <p className="mt-1 text-xs text-muted-foreground">Coach avisado: {when(r.notifiedAt)}</p>}
      </td>
      <td className="p-3">
        <Select value={r.bonusStatus} onValueChange={(v) => run(() => update({ data: { id: r.id, bonusStatus: v as (typeof BONUS_STATUSES)[number] } }), "Bono actualizado")}>
          <SelectTrigger className="h-8 w-36"><SelectValue /></SelectTrigger>
          <SelectContent>{BONUS_STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
        </Select>
      </td>
      <td className="p-3">
        <Button size="sm" variant={r.disputed ? "destructive" : "outline"} onClick={() => run(() => update({ data: { id: r.id, disputed: !r.disputed } }), "Actualizado")}>
          {r.disputed ? "En disputa" : "Marcar"}
        </Button>
      </td>
    </tr>
  );
}
