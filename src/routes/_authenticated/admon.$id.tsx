import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, ExternalLink, Loader2, Plus, RotateCcw, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { listAdmon, reopenAdmonStage, saveAdmonStage, type AdmonCandidate } from "@/lib/admon.functions";
import {
  ADMON_EVALUATORS, JOB_FIELDS, MAX_JOBS, MAX_REFERENCES, OPERATIONS_CLOSE, OPERATIONS_SECTIONS, REFERENCE_FIELDS,
  SCREENING_CLOSE, SCREENING_SECTIONS, STAGE_LABELS, TECHNICAL_SECTIONS, admonDropoutStage, canEditAdmonStage, operationsHiringDetails, dropoutLabel, isSalesPosition, technicalCloseBlock, type Field, type Section,
} from "@/lib/admon";
import { cn } from "@/lib/utils";
import { AdmonReferenceCalls } from "@/components/admon/ReferenceCalls";
import { EditAdmonBasics } from "@/components/admon/EditBasics";
import { AdmonCvFiles } from "@/components/admon/CvFiles";
import { canAttachAdmonCv } from "@/lib/admon-cv";
import { AdmonSecondFilter, AdmonThanksEmail } from "@/components/admon/StageEmails";
import { AdmonThirdFilter } from "@/components/admon/ThirdFilter";
import { THANKS_DELAY_MINUTES, ZOOM_LINK_RE, canSetAdmonZoom, centralAmericaIso, formatSecondFilterWhen } from "@/lib/admon-stage-emails";
import { PlayerBadge } from "@/components/admon/board/shared";
import { admonQuery, selectCls, stageTone } from "./admon.index";
import { AppointmentZoomField } from "@/components/admon/AppointmentZoomField";
import { BackToAdmon } from "@/components/admon/BackToAdmon";
import { InterviewTimer } from "@/components/InterviewTimer";

export const Route = createFileRoute("/_authenticated/admon/$id")({
  head: () => ({
    meta: [
      { title: "E4CC — Candidato ADMON" },
      { name: "description", content: "Screening, entrevista del Gerente de Operaciones y entrevista técnica del candidato." },
      { property: "og:title", content: "E4CC — Candidato ADMON" },
      { property: "og:description", content: "Ficha del candidato ADMON con sus tres entrevistas." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdmonDetail,
});

type Stage = "screening" | "operations" | "technical";
type Answers = Record<string, unknown>;
const STEPS: Stage[] = ["screening", "operations", "technical"];
const ORDER = { screening: 0, operations: 1, technical: 2, hired: 3, rejected: 3 } as const;

function AdmonDetail() {
  const { id } = Route.useParams();
  const list = useServerFn(listAdmon);
  const { data, isPending } = useQuery({ ...admonQuery, queryFn: () => list() });
  const c = data?.candidates.find((x) => x.id === id);
  const names = useMemo(() => new Map((data?.staff ?? []).map((s) => [s.id, s.name])), [data]);
  const current: Stage | null = c && (c.stage === "screening" || c.stage === "operations" || c.stage === "technical") ? c.stage : null;
  const closedAtStage = c ? admonDropoutStage(c) : null;
  const [view, setView] = useState<Stage>("screening");
  useEffect(() => { if (c) setView(current ?? closedAtStage ?? (c.technical_at ? "technical" : c.operations_at ? "operations" : "screening")); }, [c?.id, c?.stage]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isPending) return <div className="flex justify-center p-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (!c || !data) return <main className="p-10 text-center">Candidato no encontrado. <Link to="/admon" className="underline">Volver</Link></main>;

  const reached = (s: Stage) => ORDER[s] <= ORDER[c.stage] && !(c.stage === "rejected" && !c[`${s}_at`] && s !== "screening" && closedAtStage !== s);

  return (
    <main className="mx-auto max-w-4xl space-y-5 px-5 py-8">
      <BackToAdmon />
      <header className="rounded-lg border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">{c.full_name}</h1>
            <p className="text-sm text-muted-foreground">{c.position} · {c.country || "Sin país"}{c.branch ? ` · ${c.branch}` : ""}</p>
            <p className="mt-1 text-sm">{[c.email, c.phone].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="flex flex-col items-end gap-2">
            <div className="flex flex-wrap items-center justify-end gap-2">
              {(current === "screening" || c.timer_ended_at != null || (c.handle_seconds ?? 0) > 0) && (
                <InterviewTimer
                  kind="admon"
                  evaluationId={c.id}
                  startedAt={c.timer_started_at}
                  endedAt={c.timer_ended_at}
                  handleSeconds={c.handle_seconds}
                  canStart={current === "screening" && canEditAdmonStage(data, data.me, "screening", c)}
                />
              )}
              <span className={cn("rounded-full px-3 py-1 text-xs font-medium", stageTone[c.stage])}>{c.dropout_at ? "Dropout" : STAGE_LABELS[c.stage]}</span>
            </div>
            <PlayerBadge technical={c.technical} className="px-3 py-1" />
            {c.cv_link && <a href={c.cv_link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary underline">Ver CV <ExternalLink className="h-3.5 w-3.5" /></a>}
            {(!data.operationsOnly || (data.canScreen && c.stage === "screening")) && <EditAdmonBasics candidate={c} />}
          </div>
        </div>
        <div className="mt-4"><AdmonCvFiles candidate={c} editable={canAttachAdmonCv(data, c.stage)} /></div>
        {data.canScreen && (!data.operationsOnly || c.stage === "screening") && <div className="mt-2"><EditAdmonBasics candidate={c} cvOnly /></div>}
        <nav className="mt-5 grid grid-cols-3 gap-2" aria-label="Etapas">
          {STEPS.map((s, i) => {
            const decision = c[`${s}_decision`];
            const who = s === "operations" ? names.get(c.operations_interviewer ?? "") : s === "technical" ? names.get(c.technical_interviewer ?? "") : names.get(c.screening_by ?? "");
            return (
              <button key={s} disabled={!reached(s)} onClick={() => setView(s)}
                className={cn("rounded-md border p-3 text-left text-sm transition disabled:opacity-40", view === s ? "border-navy ring-2 ring-navy/20" : "hover:bg-secondary")}>
                <span className="flex items-center gap-2 font-medium">
                  <span className={cn("flex h-5 w-5 items-center justify-center rounded-full text-xs", decision === "Pasa" ? "bg-emerald-600 text-primary-foreground" : decision ? "bg-destructive text-destructive-foreground" : "bg-secondary")}>
                    {decision === "Pasa" ? <Check className="h-3 w-3" /> : decision ? <X className="h-3 w-3" /> : i + 1}
                  </span>
                  {STAGE_LABELS[s].slice(3)}
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">{decision ?? (current === s ? "En curso" : "Pendiente")}{who ? ` · ${who}` : ""}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {c.stage === "operations" && <AdmonSecondFilter key={`${c.id}-${c.operations_scheduled_at ?? ""}`} candidate={c} interviewer={names.get(c.operations_interviewer ?? "") ?? ""} zoom={data.operationsInterviewers.find((i) => i.id === c.operations_interviewer)?.zoom ?? ""}
        canSetZoom={canSetAdmonZoom(data, data.me, c.operations_interviewer)} emails={data.stageEmails} editable={data.canScreen} />}
      {c.stage === "technical" && <AdmonThirdFilter candidate={c} emails={data.stageEmails} names={names} interviewers={data.technicalInterviewers}
        canSetZoom={!data.operationsOnly} editable={!data.operationsOnly || canEditAdmonStage(data, data.me, "technical", c)} />}
      {c.dropout_at && (
        <section aria-label="Cierre por Dropout" className="rounded-lg border bg-muted/40 p-4 text-sm">
          <h2 className="font-semibold">Dropout · {dropoutLabel(c)}</h2>
          <p className="mt-1 text-muted-foreground">Proceso cerrado el {new Date(c.dropout_at).toLocaleString("es", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Guatemala" })} (Centroamérica){names.get(c.dropout_by ?? "") ? ` por ${names.get(c.dropout_by ?? "")}` : ""}. {c.dropout_reason === "no_show" ? "El cierre por No show incluye un correo de agradecimiento; revisa su estado abajo." : "No se envió un correo automático."}</p>
          {c.dropout_note && <p className="mt-2 whitespace-pre-wrap"><b>Nota interna:</b> {c.dropout_note}</p>}
        </section>
      )}
      {c.stage === "rejected" && (!c.dropout_at || c.dropout_reason === "no_show") && <AdmonThanksEmail candidate={c} emails={data.stageEmails} />}
      {view !== "screening" && reached(view) && <PreviousNotes c={c} upTo={view} />}
      {!data.operationsOnly && c.screening_decision === "Pasa" && <details className="border-b py-3"><summary className="cursor-pointer font-medium">Llamadas de referencias</summary><div className="pt-4"><AdmonReferenceCalls key={c.id} candidate={c} /></div></details>}
      <StageForm key={`${c.id}-${view}-${c.stage}`} c={c} stage={view} editable={current === view && canEditAdmonStage(data, data.me, view, c)} evaluator={data.operationsOnly ? names.get(data.me) ?? "" : ""} staff={view === "screening" ? data.operationsInterviewers : data.technicalInterviewers} me={data.me} operationsOnly={data.operationsOnly} />
    </main>
  );
}

/** Quick summary of earlier stages so the next interviewer never has to ask. */
function PreviousNotes({ c, upTo }: { c: AdmonCandidate; upTo: Stage }) {
  const s = c.screening as Answers;
  const refs = (s["references"] as Answers[] | undefined) ?? [];
  const o = c.operations as Answers;
  return (
    <details className="rounded-lg border border-primary/30 bg-primary/5 p-4 text-sm" open>
      <summary className="cursor-pointer font-medium">Resumen de entrevistas anteriores</summary>
      <div className="mt-3 space-y-2">
        <p><b>Screening ({c.screening_decision ?? "—"}):</b> {String(s["flags"] ?? "") || String(s["comments"] ?? "") || "Sin comentarios."}</p>
        {refs.length > 0 && <p><b>Referencias:</b> {refs.map((r) => `${r["company"] || "Empresa"} (${r["score"] ?? "–"}/10)`).join(" · ")}</p>}
        {upTo === "technical" && <p><b>Gerente de Operaciones ({c.operations_decision ?? "—"}):</b> {String(o["expectations"] ?? "") || String(o["fail_reason"] ?? "") || "Sin comentarios."}</p>}
      </div>
    </details>
  );
}

function StageForm({ c, stage, editable, staff, evaluator, me, operationsOnly }: { c: AdmonCandidate; stage: Stage; editable: boolean; staff: { id: string; name: string; zoom: string }[]; evaluator: string; me: string; operationsOnly: boolean }) {
  const save = useServerFn(saveAdmonStage);
  const reopen = useServerFn(reopenAdmonStage);
  const qc = useQueryClient();
  const [a, setA] = useState<Answers>(() => ({ ...(c[stage] as Answers) }));
  const [next, setNext] = useState("");
  const [sfDate, setSfDate] = useState("");
  const [sfTime, setSfTime] = useState("");
  const [sfZoom, setSfZoom] = useState("");
  // The chosen manager supplies the default; a typed link applies to this interview.
  const picked = stage === "screening" ? staff.find((s) => s.id === next) : undefined;
  const askZoom = Boolean(picked) && canSetAdmonZoom({ operationsOnly }, me, next);
  const newZoom = askZoom && ZOOM_LINK_RE.test(sfZoom.trim()) ? sfZoom.trim() : "";
  const [busy, setBusy] = useState<string | null>(null);
  const set = (k: string, v: unknown) => setA((p) => ({ ...p, [k]: v }));
  const sales = isSalesPosition(c.position);

  async function run(kind: "draft" | "pass" | "fail") {
    if (kind === "pass" && stage === "operations" && !operationsHiringDetails(a).contractType) { toast.error("Elige si la plaza es TEMPORAL o PLAZA FIJA (sección «Plaza y Training»)."); return; }
    const tierBlock = kind !== "draft" && stage === "technical" ? technicalCloseBlock(a, kind) : null;
    if (tierBlock) { toast.error(tierBlock); return; }
    if (kind === "pass" && stage !== "technical" && !next) { toast.error("Elige quién hará la siguiente entrevista."); return; }
    // Screening "Pasa": the second-filter date and time go into the approval email.
    let secondFilter: { date: string; time: string } | null = null;
    let question = kind === "pass" ? (stage === "technical" ? "¿Aprobar para contratación?" : "¿Pasa a la siguiente entrevista?") : `¿Confirmas que NO continúa?${c.email ? ` Se enviará el correo de agradecimiento a ${c.email}${stage === "screening" ? "" : ` dentro de ${THANKS_DELAY_MINUTES} minutos`}.` : ""}`;
    if (kind === "pass" && stage === "screening") {
      if (sfDate || sfTime) {
        if (askZoom && !newZoom) { toast.error(`Falta el enlace de Zoom de ${picked?.name ?? "el Gerente de Operaciones"}: pégalo (debe empezar con https://) para enviar el correo, o deja la fecha y la hora vacías.`); return; }
        try { question = `¿Pasa al segundo filtro? Se enviará a ${c.email || "el candidato"} el correo de aprobado con la cita del ${formatSecondFilterWhen(centralAmericaIso(sfDate, sfTime))}.`; }
        catch (e) { toast.error((e as Error).message); return; }
        secondFilter = { date: sfDate, time: sfTime };
      } else question = "¿Pasa al segundo filtro? No pusiste fecha y hora: el correo de aprobado no se enviará todavía.";
    }
    if (kind !== "draft" && !confirm(question)) return;
    setBusy(kind);
    try {
      const r = await save({ data: { id: c.id, stage, answers: a, ...(kind !== "draft" ? { finish: kind } : {}), ...(kind === "pass" && next ? { nextInterviewer: next } : {}), ...(secondFilter ? { secondFilter } : {}), ...(kind === "pass" && newZoom ? { zoomLink: newZoom } : {}) } });
      await qc.invalidateQueries({ queryKey: admonQuery.queryKey });
      toast.success(kind === "draft" ? "Guardado" : kind === "pass" ? "Listo, avanzó de etapa" : "Proceso cerrado");
      if (r.email) (r.email.status === "accepted" || r.email.status === "scheduled" ? toast.success : toast.error)(r.email.detail);
      if (r.notice && r.notice.status !== "blocked" && r.notice.status !== "skipped") (r.notice.status === "accepted" ? toast.success : toast.error)(r.notice.detail);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }
  async function doReopen() {
    if (!confirm("¿Reabrir esta entrevista para corregirla?")) return;
    try { await reopen({ data: { id: c.id, stage } }); await qc.invalidateQueries({ queryKey: admonQuery.queryKey }); }
    catch (e) { toast.error((e as Error).message); }
  }

  const closedHere = Boolean(c[`${stage}_decision`]);
  const canReopen = closedHere && c.polygraph_status !== "failed" && (ORDER[c.stage] === ORDER[stage] + 1);

  return (
    <div className="space-y-4">
      <fieldset disabled={!editable} className="space-y-4">
        {stage === "screening" && (
          <Card title="Evaluador(a)">
            <select className={cn(selectCls, "max-w-xs")} value={String(a["evaluator"] ?? "")} onChange={(e) => set("evaluator", e.target.value)}>
              <option value="">Elegir…</option>{[...new Set([...ADMON_EVALUATORS, evaluator, String(a["evaluator"] ?? "")])].filter(Boolean).map((x) => <option key={x}>{x}</option>)}
            </select>
          </Card>
        )}
        {stage === "screening" && SCREENING_SECTIONS.filter((s) => !s.salesOnly || sales).map((s) => <SectionCard key={s.title} s={s} a={a} set={set} />)}
        {stage === "screening" && <Repeat title="Referencias laborales" item="Referencia" max={MAX_REFERENCES} k="references" fields={REFERENCE_FIELDS} a={a} set={set} editable={editable} />}
        {stage === "screening" && <SectionCard s={{ title: "Cierre", fields: SCREENING_CLOSE }} a={a} set={set} />}

        {stage === "operations" && OPERATIONS_SECTIONS.map((s) => <SectionCard key={s.title} s={s} a={a} set={set} />)}
        {stage === "operations" && <Repeat title="Parte 3 — Recorrido cronológico" item="Empleo" max={MAX_JOBS} k="jobs" fields={JOB_FIELDS} a={a} set={set} editable={editable}
          intro="Del primer trabajo al más reciente. Agrega un empleo a la vez." />}
        {stage === "operations" && OPERATIONS_CLOSE.map((s) => <SectionCard key={s.title} s={s} a={a} set={set} />)}

        {stage === "technical" && TECHNICAL_SECTIONS.map((s) => <SectionCard key={s.title} s={s} a={a} set={set} />)}
      </fieldset>

      {editable ? (
        <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3 shadow-lg">
          <Button variant="outline" onClick={() => void run("draft")} disabled={!!busy}>{busy === "draft" ? <Loader2 className="animate-spin" /> : <Save />} Guardar</Button>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {stage !== "technical" && (
              <select className={cn(selectCls, "w-56")} value={next} onChange={(e) => { setNext(e.target.value); setSfZoom(staff.find((s) => s.id === e.target.value)?.zoom ?? ""); }} aria-label="Siguiente entrevistador">
                <option value="">{stage === "screening" ? "Gerente de Operaciones…" : "Entrevistador técnico…"}</option>
                {staff.length === 0 && <option value="" disabled>{stage === "screening" ? "No hay Gerentes de Operaciones creados" : "No hay Entrevistadores Técnicos creados"}</option>}
                {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}
            {stage === "screening" && <>
              <Input type="date" className="w-40" value={sfDate} onChange={(e) => setSfDate(e.target.value)} aria-label="Fecha del segundo filtro" title="Fecha del segundo filtro" />
              <Input type="time" step={300} className="w-32" value={sfTime} onChange={(e) => setSfTime(e.target.value)} aria-label="Hora del segundo filtro (Centroamérica)" title="Hora del segundo filtro (hora de Centroamérica)" />
              {picked && <div className="w-full max-w-md"><AppointmentZoomField id="screening-next-zoom" name={picked.name} defaultZoom={picked.zoom} value={sfZoom || (!askZoom ? picked.zoom : "")} onChange={setSfZoom} editable={askZoom} /></div>}
            </>}
            <Button variant="outline" className="border-destructive text-destructive" onClick={() => void run("fail")} disabled={!!busy}><X /> No pasa</Button>
            <Button onClick={() => void run("pass")} disabled={!!busy}><Check /> {stage === "technical" ? "Aprobar contratación" : "Pasa"}</Button>
          </div>
        </div>
      ) : closedHere ? (
        <div className="flex items-center justify-between rounded-lg border bg-secondary/40 p-3 text-sm">
          <span>Decisión: <b>{String(c[`${stage}_decision`])}</b>{c[`${stage}_at`] ? ` · ${new Date(String(c[`${stage}_at`])).toLocaleString("es")}` : ""}</span>
          {canReopen && <Button size="sm" variant="ghost" onClick={() => void doReopen()}><RotateCcw /> Reabrir</Button>}
        </div>
      ) : null}
    </div>
  );
}

function Card({ title, intro, children }: { title: string; intro?: string | undefined; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border bg-card p-5">
      <h2 className="font-semibold">{title}</h2>
      {intro && <p className="mt-1 rounded-md bg-secondary/60 p-3 text-sm text-muted-foreground">{intro}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

function SectionCard({ s, a, set }: { s: Section; a: Answers; set: (k: string, v: unknown) => void }) {
  return <Card title={s.title} intro={s.intro}>{s.fields.map((f) => <FieldInput key={f.key} f={f} value={a[f.key]} onChange={(v) => set(f.key, v)} />)}</Card>;
}

function FieldInput({ f, value, onChange }: { f: Field; value: unknown; onChange: (v: unknown) => void }) {
  const v = value == null ? "" : String(value);
  return (
    <div>
      {f.type !== "done" && <Label className="text-sm font-medium">{f.label}</Label>}
      {f.hint && <p className="text-xs text-muted-foreground">{f.hint}</p>}
      <div className="mt-1.5">
        {f.type === "long" && <Textarea rows={3} value={v} onChange={(e) => onChange(e.target.value)} />}
        {f.type === "text" && <Input value={v} onChange={(e) => onChange(e.target.value)} />}
        {f.type === "date" && <Input type="date" className="max-w-48" value={v} onChange={(e) => onChange(e.target.value)} aria-label={f.label} />}
        {f.type === "choice" && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={f.label}>{(f.options ?? []).map((o) => {
            const tone = f.tones?.[o];
            const on = tone === "green" ? "border-success bg-success text-success-foreground" : tone === "yellow" ? "border-warning bg-warning text-warning-foreground" : tone === "red" ? "border-destructive bg-destructive text-destructive-foreground" : "border-navy bg-navy text-navy-foreground";
            const off = tone === "green" ? "border-success bg-success/10 text-success hover:bg-success/20" : tone === "yellow" ? "border-warning bg-warning/20 text-warning-foreground hover:bg-warning/40" : tone === "red" ? "border-destructive bg-destructive/10 text-destructive hover:bg-destructive/20" : "hover:bg-secondary";
            return <button type="button" key={o} aria-pressed={v === o} onClick={() => onChange(v === o ? "" : o)} className={cn("rounded-md border px-4 py-1.5 text-sm", tone && "font-semibold", v === o ? on : off)}>{o}</button>;
          })}</div>
        )}
        {f.type === "done" && (
          <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={value === true} onChange={(e) => onChange(e.target.checked)} /> {f.label}</label>
        )}
        {f.type === "yesno" && (
          <div className="flex gap-2">{["SI", "NO"].map((o) => (
            <button type="button" key={o} onClick={() => onChange(v === o ? "" : o)}
              className={cn("rounded-md border px-4 py-1.5 text-sm", v === o ? (o === "SI" ? "border-emerald-600 bg-emerald-600 text-primary-foreground" : "border-destructive bg-destructive text-destructive-foreground") : "hover:bg-secondary")}>{o}</button>
          ))}</div>
        )}
        {f.type === "score" && (
          <div className="flex flex-wrap gap-1">{Array.from({ length: 10 }, (_, i) => String(i + 1)).map((o) => (
            <button type="button" key={o} onClick={() => onChange(v === o ? "" : o)}
              className={cn("h-8 w-8 rounded-md border text-sm", v === o ? "border-navy bg-navy text-navy-foreground" : "hover:bg-secondary")}>{o}</button>
          ))}</div>
        )}
      </div>
    </div>
  );
}

function Repeat({ title, intro, item, max, k, fields, a, set, editable }: {
  title: string; intro?: string | undefined; item: string; max: number; k: string; fields: Field[]; a: Answers; set: (k: string, v: unknown) => void; editable: boolean;
}) {
  const rows = (a[k] as Answers[] | undefined) ?? [];
  const list = rows.length ? rows : editable ? [{}] : [];
  const update = (i: number, key: string, v: unknown) => set(k, list.map((r, j) => (j === i ? { ...r, [key]: v } : r)));
  return (
    <Card title={title} intro={intro}>
      {list.length === 0 && <p className="text-sm text-muted-foreground">Sin registros.</p>}
      {list.map((r, i) => (
        <div key={i} className="rounded-md border p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-semibold">{item} {i + 1}</span>
            {editable && list.length > 1 && <Button type="button" size="sm" variant="ghost" onClick={() => set(k, list.filter((_, j) => j !== i))}><Trash2 /> Quitar</Button>}
          </div>
          <div className="space-y-4">{fields.map((f) => <FieldInput key={f.key} f={f} value={r[f.key]} onChange={(v) => update(i, f.key, v)} />)}</div>
        </div>
      ))}
      {editable && list.length < max && (
        <Button type="button" variant="outline" size="sm" onClick={() => set(k, [...list, {}])}><Plus /> Tiene más experiencia — agregar {item.toLowerCase()}</Button>
      )}
    </Card>
  );
}

