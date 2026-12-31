import { Fragment, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronUp, ExternalLink, Mail, MessageSquare, Phone, Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AdmonReferenceCalls } from "@/components/admon/ReferenceCalls";
import { EditAdmonBasics } from "@/components/admon/EditBasics";
import { AdmonCvFiles } from "@/components/admon/CvFiles";
import { OnboardingStatus } from "@/components/onboarding/OnboardingStatus";
import { ONBOARDING_LABELS, onboardingMatchesFilter, type OnboardingSummary } from "@/lib/onboarding-followup";
import { admonOnboardingEligible } from "@/lib/onboarding";
import { listAdmonTraining, saveAdmonPolygraph, saveAdmonTraining, sendAdmonPreparation } from "@/lib/admon-training.functions";
import { ADMON_DOCUMENTS, POLYGRAPH_STATES, TRAINING_STATES, buildAdmonPreparationEmail, polygraphSummary, preparationBlocked, referenceSummary, type AdmonPolygraphStatus, type AdmonTrainingStatus } from "@/lib/admon-training";
import type { AdmonCandidate } from "@/lib/admon.functions";
import type { AdmonSearch, SearchPatch } from "@/lib/admon-board";
import { cn } from "@/lib/utils";
import { Chip, tdCls, thCls, type Tone } from "./shared";

const selectCls = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";
const TRAINING_TONES: Record<AdmonTrainingStatus, Tone> = { pending: "orange", in_training: "blue", dropout: "gray", completed: "green" };
const POLYGRAPH_TONES: Record<AdmonPolygraphStatus, Tone> = { pending: "orange", approved: "green", failed: "red" };
const REFERENCE_TONES = { pending: "orange", recommended: "green", not_recommended: "red" } as const;

/** Compact Training list; contact, documents and actions stay collapsed until the row is opened. */
export function TrainingPanel({ search, set }: { search: AdmonSearch; set: (patch: SearchPatch) => void }) {
  const load = useServerFn(listAdmonTraining);
  const { data, isPending, error } = useQuery({ queryKey: ["admon-training"], queryFn: () => load() });
  const q = search.q ?? ""; const state = search.f ?? "all"; const country = search.country ?? "all";
  const setQ = (v: string) => set({ q: v || undefined }); const setState = (v: string) => set({ f: v === "all" ? undefined : v }); const setCountry = (v: string) => set({ country: v === "all" ? undefined : v });
  const rows = (data?.candidates ?? []).filter((c) => (state === "all" || c.training_status === state) && (country === "all" || c.country === country) && (search.ingreso === undefined || (data?.onboardingVisibleIds.includes(c.id) && onboardingMatchesFilter(data.onboarding[c.id], search.ingreso))) && `${c.full_name} ${c.phone} ${c.email} ${c.position}`.toLowerCase().includes(q.toLowerCase()));
  if (isPending) return <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>;
  if (error || !data) return <p role="alert" className="rounded-lg border p-6 text-sm text-destructive">No se pudo cargar Training. Actualiza la página para reintentar.</p>;
  return <div className="space-y-3">
    {!data.canManageOnboarding && <p className="text-sm text-muted-foreground">Vista de consulta: Training y referencias los actualizan Reclutamiento y Generalistas.</p>}
    <div className="grid gap-3 sm:grid-cols-3"><Input aria-label="Buscar en Aprobados ADMON" placeholder="Nombre, teléfono, correo o puesto" value={q} onChange={(e) => setQ(e.target.value)} />
      <select aria-label="Estado de Training" className={selectCls} value={state} onChange={(e) => setState(e.target.value)}><option value="all">Todos los estados</option>{Object.entries(TRAINING_STATES).map(([k, label]) => <option value={k} key={k}>{label} ({data.candidates.filter((c) => c.training_status === k).length})</option>)}</select>
      <select aria-label="País" className={selectCls} value={country} onChange={(e) => setCountry(e.target.value)}><option value="all">Todos los países</option>{[...new Set(data.candidates.map((c) => c.country))].map((v) => <option key={v}>{v}</option>)}</select>
    </div>
    <select aria-label="Estado de ingreso" className={selectCls} value={search.ingreso ?? "all"} onChange={e => set({ ingreso: e.target.value === "all" ? undefined : e.target.value })}><option value="all">Todos los ingresos</option>{Object.entries(ONBOARDING_LABELS).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select>
    <p className="text-sm text-muted-foreground">{rows.length === data.candidates.length ? `${rows.length} candidatos aprobaron el tercer filtro` : `${rows.length} de ${data.candidates.length} candidatos que aprobaron el tercer filtro`} · Haz clic en una fila para ver sus datos y acciones.</p>
    <section aria-label="Candidatos de Aprobados ADMON" className="overflow-x-auto rounded-lg border bg-card shadow-sm">
      <table className="w-full min-w-[60rem] table-fixed border-collapse">
        <colgroup><col className="w-[21%]" /><col className="w-[11%]" /><col className="w-[19%]" /><col className="w-[16%]" /><col className="w-[19%]" /><col className="w-[14%]" /></colgroup>
        <thead><tr>{["Nombre completo", "País", "Sucursal", "Estado de Training", "Polígrafo", "Referencias"].map((h) => <th key={h} className={thCls}>{h}</th>)}</tr></thead>
        <tbody className="divide-y">
          {rows.map((c) => <TrainingRow key={`${c.id}-${c.training_status}-${c.training_comment}-${c.polygraph_status}`} c={c} onboarding={data.onboarding[c.id] ?? null} canViewOnboarding={data.onboardingVisibleIds.includes(c.id)} canManageIngreso={data.canManageIngreso} emailStatus={data.emails.find((e) => e.candidate_id === c.id)?.status ?? null} canEditPolygraph={data.canEditPolygraph} canManage={data.canManageOnboarding} />)}
          {rows.length === 0 && <tr><td colSpan={6} className="py-12 text-center text-sm text-muted-foreground">No hay candidatos aprobados para Training con estos filtros.</td></tr>}
        </tbody>
      </table>
    </section>
  </div>;
}

function TrainingRow({ c, onboarding, canViewOnboarding, canManageIngreso, emailStatus, canEditPolygraph, canManage }: { c: AdmonCandidate; onboarding: OnboardingSummary | null; canViewOnboarding: boolean; canManageIngreso: boolean; emailStatus: string | null; canEditPolygraph: boolean; canManage: boolean }) {
  const save = useServerFn(saveAdmonTraining); const send = useServerFn(sendAdmonPreparation); const qc = useQueryClient();
  const [open, setOpen] = useState(false); const [status, setStatus] = useState<AdmonTrainingStatus>(c.training_status); const [comment, setComment] = useState(c.training_comment); const [busy, setBusy] = useState(false); const [preview, setPreview] = useState(false); const [referencesOpen, setReferencesOpen] = useState(false); const [editTraining, setEditTraining] = useState(false);
  const refs = Array.isArray(c.screening["references"]) ? c.screening["references"] as unknown[] : [];
  const reference = referenceSummary(c); const polygraph = polygraphSummary(c);
  const closedByPolygraph = c.stage === "rejected" && polygraph.state === "failed";
  const docs = ADMON_DOCUMENTS[c.country];
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["admon-training"] }), qc.invalidateQueries({ queryKey: ["admon"] })]);
  const submit = async () => { setBusy(true); try { await save({ data: { id: c.id, status, comment } }); await refresh(); setEditTraining(false); toast.success("Training guardado"); } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar"); } finally { setBusy(false); } };
  const sendMail = async () => { setBusy(true); try { const result = await send({ data: { id: c.id, expectedEmail: c.email, expectedCountry: c.country, expectedName: c.full_name } }); await refresh(); setPreview(false); toast.info(result.detail); } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo solicitar el correo"); } finally { setBusy(false); } };
  const detailsId = `training-details-${c.id}`;
  return <Fragment>
    <tr className="cursor-pointer hover:bg-muted/40" onClick={() => setOpen((value) => !value)}>
      <td className={cn(tdCls, "max-w-none whitespace-normal")}><button type="button" aria-expanded={open} aria-controls={detailsId} aria-label={`${open ? "Ocultar" : "Ver"} detalles de ${c.full_name}`} onClick={(event) => { event.stopPropagation(); setOpen((value) => !value); }} className="flex w-full items-start gap-1.5 text-left font-semibold text-navy hover:underline">{open ? <ChevronUp className="size-4 shrink-0" /> : <ChevronDown className="size-4 shrink-0" />}<span className="min-w-0 break-words">{c.full_name}</span></button>{canViewOnboarding && <OnboardingStatus scope="admon" id={c.id} fullName={c.full_name} email={c.email} country={c.country} phone={c.phone} summary={onboarding} canManage={canManageIngreso && admonOnboardingEligible(c)} />}</td>
      <td className={tdCls}>{c.country || "—"}</td>
      <td className={cn(tdCls, "max-w-none whitespace-normal break-words")}>{c.branch || "Sucursal pendiente"}</td>
      <td className={cn(tdCls, "max-w-none whitespace-normal")}><Chip tone={closedByPolygraph ? "red" : TRAINING_TONES[c.training_status]} className="whitespace-normal">{closedByPolygraph ? "Dropout · proceso cerrado" : TRAINING_STATES[c.training_status]}</Chip></td>
      <td className={cn(tdCls, "max-w-none whitespace-normal")}><Chip tone={POLYGRAPH_TONES[polygraph.state]} className="whitespace-normal">{polygraph.label}</Chip></td>
      <td className={cn(tdCls, "max-w-none whitespace-normal")}><Chip tone={REFERENCE_TONES[reference.state]} className="whitespace-normal">{reference.label}{reference.total > 0 ? ` · ${reference.done}/${reference.total}` : ""}</Chip></td>
    </tr>
    {open && <tr id={detailsId}><td colSpan={6} className="bg-muted/20 px-4 py-4">
      <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-4">
        <section className="min-w-0 space-y-2"><h3 className="text-sm font-semibold text-navy">Contacto y expediente</h3><Link to="/admon/$id" params={{ id: c.id }} className="inline-flex items-center gap-1 text-sm font-semibold text-primary underline">Abrir expediente <ExternalLink className="size-3" /></Link><p className="text-sm">{c.position}</p><p className="text-sm">{c.phone || "Sin teléfono"}</p><p className="break-words text-sm text-muted-foreground">{c.email || "Sin correo"}</p><div className="flex flex-wrap gap-2">{canManage && <EditAdmonBasics candidate={c} />}{c.cv_link.startsWith("https://") && <Button size="sm" variant="outline" asChild><a href={c.cv_link} target="_blank" rel="noreferrer"><ExternalLink /> CV</a></Button>}</div><AdmonCvFiles candidate={c} editable={canManage} /></section>
        <section className="space-y-3"><h3 className="text-sm font-semibold text-navy">Validaciones</h3><PolygraphEditor candidate={c} canEdit={canEditPolygraph} closed={closedByPolygraph} /><div><Button variant="outline" size="sm" onClick={() => setReferencesOpen(true)}><Phone /> Referencias {reference.done}/{reference.total}</Button></div><Dialog open={referencesOpen} onOpenChange={setReferencesOpen}><DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>Referencias — {c.full_name}</DialogTitle></DialogHeader><AdmonReferenceCalls candidate={c} editable={canManage} onSaved={() => setReferencesOpen(false)} /></DialogContent></Dialog></section>
        <section className="space-y-2"><h3 className="text-sm font-semibold text-navy">Training</h3><p className="text-sm">{TRAINING_STATES[c.training_status]}</p>{c.training_comment && <p className="whitespace-pre-wrap rounded-md bg-card p-2 text-xs text-muted-foreground">{c.training_comment}</p>}{canManage && !closedByPolygraph && <Button size="sm" variant="outline" onClick={() => setEditTraining(true)}><MessageSquare /> Actualizar Training</Button>}{c.technical_at && <p className="text-xs text-muted-foreground">Aprobó Filtro 3: {new Date(c.technical_at).toLocaleDateString("es")}</p>}<Dialog open={editTraining} onOpenChange={setEditTraining}><DialogContent><DialogHeader><DialogTitle>Training — {c.full_name}</DialogTitle></DialogHeader><select aria-label={`Training de ${c.full_name}`} className={selectCls} value={status} disabled={busy} onChange={(e) => setStatus(e.target.value as AdmonTrainingStatus)}>{Object.entries(TRAINING_STATES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select><Textarea aria-label={`Comentarios de ${c.full_name}`} placeholder={status === "dropout" ? "Motivo del Dropout (obligatorio)" : "Comentarios"} value={comment} onChange={(e) => setComment(e.target.value)} rows={3} /><Button disabled={busy} onClick={() => void submit()}><Save /> Guardar</Button></DialogContent></Dialog></section>
        <section className="space-y-2"><h3 className="text-sm font-semibold text-navy">Preparación</h3><div><Button title={preparationBlocked(emailStatus) ? "Solicitud de correo ya registrada" : "Revisar correo de preparación"} variant="outline" size="sm" disabled={!canManage || busy || closedByPolygraph || preparationBlocked(emailStatus) || !docs || !c.email} onClick={() => setPreview(true)}>{preparationBlocked(emailStatus) ? <Check /> : <Mail />}{preparationBlocked(emailStatus) ? "Correo solicitado" : "Preparación"}</Button></div>{emailStatus && <p className="text-xs text-muted-foreground" title={emailStatus === "accepted" ? "Solicitud recibida por Make; envío pendiente de confirmación" : undefined}>{emailStatus === "accepted" ? "Recibido por Make · pendiente de confirmación" : emailStatus === "requesting" ? "Solicitud pendiente de revisión" : emailStatus === "sent" ? "Envío confirmado" : "Solicitud fallida; puedes reintentar"}</p>}{!docs && <p className="text-xs text-destructive">Confirma el país para preparar los documentos.</p>}<p className="text-xs text-muted-foreground">{refs.length} referencias registradas en el expediente.</p><Dialog open={preview} onOpenChange={setPreview}><DialogContent className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>Revisar correo de preparación</DialogTitle></DialogHeader><p className="break-words text-sm">Para: {c.email}</p>{docs && <div className="space-y-3 text-sm"><h2 className="font-semibold">{buildAdmonPreparationEmail(c.full_name, c.country).subject}</h2><p>Hola, {c.full_name}</p><p>¡Gracias por culminar tu proceso de entrevistas con E4CC!</p><p>Has finalizado exitosamente las tres entrevistas. El equipo de Reclutamiento se encuentra hoy realizando las llamadas de referencias laborales. Por favor, avisa a tus referencias que les estaremos llamando.</p><p>Prepara la siguiente documentación a presentar para {c.country}:</p><ul className="list-disc pl-5">{docs.map((d) => <li key={d}>{d}</li>)}</ul><p>El equipo de Reclutamiento te confirmará los detalles de presentación y el inicio de Training.</p><p>Saludos,<br />Equipo de Reclutamiento E4CC</p></div>}<Button disabled={busy || preparationBlocked(emailStatus)} onClick={() => void sendMail()}><Mail /> Confirmar y enviar</Button></DialogContent></Dialog></section>
      </div>
    </td></tr>}
  </Fragment>;
}

function PolygraphEditor({ candidate, canEdit, closed }: { candidate: AdmonCandidate; canEdit: boolean; closed: boolean }) {
  const save = useServerFn(saveAdmonPolygraph); const qc = useQueryClient();
  const summary = polygraphSummary(candidate); const [status, setStatus] = useState<AdmonPolygraphStatus>(summary.state); const [busy, setBusy] = useState(false);
  const submit = async () => { setBusy(true); try { await save({ data: { id: candidate.id, status } }); await Promise.all([qc.invalidateQueries({ queryKey: ["admon-training"] }), qc.invalidateQueries({ queryKey: ["admon"] })]); toast.success("Polígrafo guardado"); } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar el polígrafo"); } finally { setBusy(false); } };
  if (closed) return <p className="text-xs text-muted-foreground">Proceso cerrado por polígrafo no aprobado.</p>;
  if (!canEdit) return <p className="text-xs text-muted-foreground">El resultado del polígrafo lo registra Generalistas.</p>;
  return <div className="space-y-2"><label className="block space-y-1 text-xs font-medium">Resultado del polígrafo<select aria-label={`Polígrafo de ${candidate.full_name}`} className={selectCls} value={status} disabled={busy} onChange={(e) => setStatus(e.target.value as AdmonPolygraphStatus)}>{Object.entries(POLYGRAPH_STATES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><Button size="sm" variant="outline" disabled={busy || status === summary.state} onClick={() => void submit()}><ShieldCheck /> Guardar polígrafo</Button></div>;
}
