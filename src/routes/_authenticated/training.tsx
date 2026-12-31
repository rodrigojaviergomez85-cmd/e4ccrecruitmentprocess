import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Clock, Download, Loader2, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { OnboardingStatus } from "@/components/onboarding/OnboardingStatus";
import { ONBOARDING_LABELS, onboardingMatchesFilter } from "@/lib/onboarding-followup";
import { resendAgreement, createRequisition, listRequisitions, listTrainingRoster, listPendingSecondFilter, saveTrainingReferences, updateRequisition, updateTrainingRow } from "@/lib/training.functions";
import { TrainingProfileDialog } from "@/components/TrainingProfileDialog";
import { RecruitmentGoal } from "@/components/RecruitmentGoal";
import { publishTrainingLob } from "@/lib/training-lob";
import { useNavCollapsed } from "@/lib/nav-collapsed";
import { PENDING_SPOT, SPOT_TYPES, openSpots, shiftOf, trainingShift, requisitionShifts, requisitionOptions, TRAINING_GROUPS, TRAINING_STATUSES, approvalBlocked, byNewestApproval, documentsPercent, trainingGroup, trainingSearchMatches, DOC_COLUMNS, DOC_PAYMENT, docColumn, paymentComplete, type PaymentData } from "@/lib/training";
import { canonicalBranchName, ONSITE_BRANCHES } from "@/lib/branches";
import { DAY_PATTERNS, TIME_OPTIONS, fmt12, type DayPattern } from "@/lib/schedule";
import { toCsv } from "@/lib/interview-export";
import { TRAINING_EXPORT_COLUMNS, trainingExportRows } from "@/lib/training-export";

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const GROUP_CODE: Record<string, string> = { "EL SALVADOR": "SV", NICARAGUA: "NI", GUATEMALA: "GT" };
function branchOptions(group: string) {
  return group === "ONLINE" ? ["Online"] : ONSITE_BRANCHES[GROUP_CODE[group] ?? ""] ?? [];
}

/** Days + start/end dropdowns; stored as readable text like "Lunes a viernes: 5:00 PM–9:00 PM". */
function SchedulePicker({ value, onChange, disabled = false }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const parsed = DAY_PATTERNS.find((d) => value.startsWith(`${d.label}: `));
  const times = parsed ? value.slice(parsed.label.length + 2).split("–") : [];
  const toHhmm = (t: string | undefined) => TIME_OPTIONS.find((o) => fmt12(o) === t?.trim()) ?? "";
  const [p, setP] = useState<DayPattern | "">(parsed?.value ?? "");
  const [s, setS] = useState(toHhmm(times[0]));
  const [e, setE] = useState(toHhmm(times[1]));
  const emit = (np: DayPattern | "", ns: string, ne: string) => {
    setP(np); setS(ns); setE(ne);
    const label = DAY_PATTERNS.find((d) => d.value === np)?.label;
    if (label && ns && ne && ne > ns) onChange(`${label}: ${fmt12(ns)}–${fmt12(ne)}`);
  };
  return <div className="flex items-center gap-0.5" title={value}>
    <Select value={p} disabled={disabled} onValueChange={(v) => emit(v as DayPattern, s, e)}><SelectTrigger className="h-7 w-24 px-2 text-xs"><SelectValue placeholder={!parsed && value ? value : "Días"} /></SelectTrigger><SelectContent>{DAY_PATTERNS.map((d) => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}</SelectContent></Select>
    <Select value={s} disabled={disabled} onValueChange={(v) => emit(p, v, e && e > v ? e : "")}><SelectTrigger className="h-7 w-[88px] px-2 text-xs"><SelectValue placeholder="Inicio" /></SelectTrigger><SelectContent>{TIME_OPTIONS.map((t) => <SelectItem key={t} value={t}>{fmt12(t)}</SelectItem>)}</SelectContent></Select>
    <Select value={e} disabled={disabled} onValueChange={(v) => emit(p, s, v)}><SelectTrigger className="h-7 w-[88px] px-2 text-xs"><SelectValue placeholder="Fin" /></SelectTrigger><SelectContent>{TIME_OPTIONS.filter((t) => !s || t > s).map((t) => <SelectItem key={t} value={t}>{fmt12(t)}</SelectItem>)}</SelectContent></Select>
  </div>;
}

export const Route = createFileRoute("/_authenticated/training")({
  validateSearch: (raw: Record<string, unknown>): { ingreso?: string } => typeof raw["ingreso"] === "string" ? { ingreso: raw["ingreso"] } : {},
  head: () => ({ meta: [
    { title: "Training Tracker — E4CC" },
    { name: "description", content: "E4CC training roster by Online and country, documentation verified by Generalistas and reference calls by Recruitment." },
    { property: "og:title", content: "Training Tracker — E4CC" },
    { property: "og:description", content: "Training waves, candidate documentation and reference calls for E4CC." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: TrainingPage,
});

type Data = Awaited<ReturnType<typeof listTrainingRoster>>;
type Row = Data["rows"][number];
type Permissions = Omit<Data, "rows">;
const NARROW: Record<string, string> = { "Reclutador": "min-w-24", "Sucursal": "min-w-20", "Año / Mes": "min-w-16", "Días restantes": "min-w-14", "Aprobado por Reclutamiento": "min-w-24", "Trainer": "min-w-24", "Turno (convenio)": "min-w-28", "Inicio de wave": "min-w-28", "Requisición": "min-w-64" };
const daysUntil = (d: string | null) => d ? Math.ceil((new Date(`${d}T00:00:00`).getTime() - Date.now()) / 86400000) : null;
const documentLabel = (d: string) => {
  if (d.length <= 30) return d;
  if (d.includes("both sides")) return d.split(",")[0] + " · ambos lados";
  if (d.includes("diploma")) return "Título académico";
  if (d.startsWith("Agreement:")) return "Convenio firmado";
  const match = d.match(/\(([^)]+)\)/);
  return match?.[1] ?? d;
};

function TrainingPage() {
  const list = useServerFn(listTrainingRoster);
  const { data, isLoading, error } = useQuery({ queryKey: ["training-roster"], queryFn: () => list() });
  const listReq = useServerFn(listRequisitions);
  const { data: req } = useQuery({ queryKey: ["requisitions"], queryFn: () => listReq() });
  const listPending = useServerFn(listPendingSecondFilter);
  const { data: pendingSF } = useQuery({ queryKey: ["pending-second-filter"], queryFn: () => listPending() });
  const ingreso = Route.useSearch().ingreso ?? "all";
  const navigate = Route.useNavigate();
  const [lob, setLob] = useState("ONLINE");
  const navCollapsed = useNavCollapsed();
  // The goal summary now lives in the sidebar: keep it on the tab being viewed.
  useEffect(() => { publishTrainingLob(lob); }, [lob]);
  const [periodMode, setPeriodMode] = useState<"wave" | "month">("wave");
  const [period, setPeriod] = useState("active");
  const periodOf = (w: string | null) => (w ? (periodMode === "wave" ? w : w.slice(0, 7)) : "Sin fecha");
  const rows = data?.rows ?? [];
  const today = new Date().toISOString().slice(0, 10);
  const allOpen = openSpots(req?.spots ?? [], rows);
  const inLob = (g: string) => lob === "all" || g === lob;
  // Active requisition: the nearest upcoming wave that still has open spots (or the nearest upcoming wave).
  const waveDates = [...new Set([...(req?.spots ?? []).filter((x) => inLob(x.group)).map((x) => x.waveStart), ...rows.filter((r) => inLob(r.group)).map((r) => r.waveStart)].filter((w): w is string => Boolean(w)))].sort();
  const openWaveDates = [...new Set(allOpen.filter((o) => inLob(o.group)).map((o) => o.waveStart).filter((w): w is string => Boolean(w)))].sort();
  const activeWave = openWaveDates.find((w) => w >= today) ?? waveDates.find((w) => w >= today) ?? waveDates[waveDates.length - 1] ?? null;
  const inPeriod = (w: string | null) => period === "all" || periodOf(w) === (period === "active" ? (activeWave ? periodOf(activeWave) : "__none__") : period);
  const periods = [...new Set([...rows.map((r) => r.waveStart), ...(req?.spots ?? []).map((x) => x.waveStart)].map(periodOf))].sort();
  const open = allOpen.filter((o) => inPeriod(o.waveStart));
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const periodRows = rows.filter((r) => inPeriod(r.waveStart));
  const filtered = periodRows.filter((r) => (lob === "all" || trainingGroup(r.modality, r.countryCode) === lob) && (status === "all" || r.status === status) && trainingSearchMatches(search, r) && onboardingMatchesFilter(r.onboarding, ingreso));
  const groupNames = [...TRAINING_GROUPS, ...(rows.some((r) => trainingGroup(r.modality, r.countryCode) === "OTROS") ? ["OTROS"] : [])];
  return (
    <div className="min-h-screen bg-background">
      <main className="space-y-3 px-4 py-3 sm:px-5">
        <h1 className="text-xl font-semibold">Training Tracker</h1>
        <Tabs value={lob} onValueChange={setLob}>
          <div className="overflow-x-auto">
            <TabsList className="h-auto justify-start rounded-none border-b bg-transparent p-0">
              {[...groupNames, "all"].map((g) => <TabsTrigger key={g} value={g} className="gap-2 rounded-none border-b-2 border-transparent px-2 py-1 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">
                {g === "all" ? "TODOS" : g}<span className="text-xs text-muted-foreground">{periodRows.filter((r) => g === "all" || trainingGroup(r.modality, r.countryCode) === g).length}</span>
              </TabsTrigger>)}
            </TabsList>
          </div>
        </Tabs>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={periodMode} onValueChange={(v) => { setPeriodMode(v as "wave" | "month"); setPeriod("active"); }}><SelectTrigger aria-label="Agrupar por" className="h-8 w-32 text-xs"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="wave">Por wave</SelectItem><SelectItem value="month">Por mes</SelectItem></SelectContent></Select>
          <Select value={period} onValueChange={setPeriod}><SelectTrigger aria-label="Periodo" className="h-8 w-52 text-xs"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="active">Requisición activa{activeWave ? ` (${activeWave})` : ""}</SelectItem><SelectItem value="all">Todas las waves</SelectItem>{periods.map((x) => <SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent></Select>
        </div>
        {data && <BranchSummary groups={lob === "all" ? groupNames : [lob]} rows={periodRows} spots={(req?.spots ?? []).filter((x) => inPeriod(x.waveStart))} open={open} secondFilter={pendingSF?.rows ?? []} />}
        {/* On phones/tablets the sidebar is hidden; on desktop the goal moves into the page only when the sidebar is collapsed. */}
        <div className={navCollapsed ? undefined : "lg:hidden"}><RecruitmentGoal group={lob === "all" ? undefined : lob} /></div>
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label="Buscar candidato" placeholder="Buscar nombre, correo o sucursal" value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 w-full text-xs sm:w-64" />
          <Select value={status} onValueChange={setStatus}><SelectTrigger aria-label="Filtrar estado" className="h-8 w-52 text-xs"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos los estados</SelectItem><SelectItem value={PENDING_SPOT}>{PENDING_SPOT}</SelectItem>{TRAINING_STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select>
          {data?.canViewOnboarding && <Select value={ingreso} onValueChange={v => void navigate({ search: prev => { const { ingreso: _removed, ...rest } = prev; return v === "all" ? rest : { ...rest, ingreso: v }; } })}><SelectTrigger aria-label="Estado de ingreso" className="h-8 w-48 text-xs"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos los ingresos</SelectItem>{Object.entries(ONBOARDING_LABELS).map(([key,label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select>}
          <span className="text-sm text-muted-foreground">{filtered.length} candidatos</span>
          {data && !data.trainingOnly && <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" aria-label="Descargar lista de training en Excel" disabled={!filtered.length} onClick={() => {
            const csv = toCsv(trainingExportRows(filtered), TRAINING_EXPORT_COLUMNS);
            downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `training-${lob === "all" ? "todos" : lob.toLowerCase().replace(/\s+/g, "-")}-${new Date().toISOString().slice(0, 10)}.csv`);
            toast.success(`${filtered.length} candidatos descargados`);
          }}><Download className="h-3.5 w-3.5" />Descargar Excel</Button>}
          {req?.canManage && <div className="ml-auto"><AddRequisition /></div>}
        </div>
        {isLoading && <Skeleton className="h-40 w-full" />}
        {error && <p className="text-destructive">{(error as Error).message}</p>}
        {data && !filtered.length && <p className="py-8 text-muted-foreground">No hay candidatos en esta lista.</p>}
        {data && groupNames.map((group) => {
          const groupRows = filtered.filter((r) => trainingGroup(r.modality, r.countryCode) === group).sort(byNewestApproval);
          const pending = (status === "all" || status === PENDING_SPOT) && !search && (lob === "all" || lob === group) ? open.filter((o) => o.group === group) : [];
          const sf = (status === "all") && (lob === "all" || lob === group) ? (pendingSF?.rows ?? []).filter((x) => x.group === group && trainingSearchMatches(search, x)) : [];
          if (!groupRows.length && !pending.length && !sf.length) return null;
          const usedCols = new Set(groupRows.flatMap((r) => r.documentList.map(docColumn)));
          const docs: string[] = DOC_COLUMNS.filter((c) => usedCols.has(c));
          return <section key={group} className="space-y-2">
            <div className="flex items-center gap-3"><h2 className="text-base font-semibold">{group}</h2><span className="text-sm text-muted-foreground">{groupRows.length}</span>{pending.length > 0 && <span className="text-sm font-semibold text-destructive">{pending.length} cupos pendientes de reclutar</span>}</div>
            <div className="max-h-[78vh] overflow-auto border border-border">
              <table className="w-full border-separate border-spacing-0 text-xs">
                <thead className="sticky top-0 z-20 bg-muted text-foreground">
                  <tr>{["Candidato", "Reclutador", "Estado en training", "Sucursal", "Año / Mes", "Inicio de wave", "Días restantes", "Requisición", "Aprobado por Reclutamiento", "Turno (convenio)", "Trainer", "Comments", "Llamada de referencia", "Detalles de referencias", "Documentación", ...docs.map(documentLabel), "Teléfono", "Email"].map((h, i) => <th key={`${i}-${h}`} scope="col" className={`border-b border-r border-border px-2 py-1.5 text-left font-semibold leading-tight ${i === 0 ? "sticky left-0 z-30 min-w-52 bg-muted" : i >= 15 && i < 15 + docs.length ? "min-w-24 max-w-36 text-center" : (NARROW[h] ?? "min-w-24")}`} title={i >= 15 && i < 15 + docs.length ? docs[i - 15] : undefined}>{h}</th>)}</tr>
                </thead>
                <tbody>{groupRows.map((row) => <RosterRow key={row.id} row={row} docs={docs} permissions={data} spots={req?.spots ?? []} open={allOpen} />)}{pending.map((o) => <tr key={o.id} className="bg-destructive/5">
                  <td className="sticky left-0 z-10 min-w-52 border-b border-r border-border bg-card px-2 py-1.5 font-semibold text-destructive">Cupo {o.spotType}</td><td className="border-b border-r border-border px-2 py-1.5">—</td>
                  <td className="border-b border-r border-border px-2 py-1.5"><span className="rounded-full border border-destructive/30 bg-destructive/10 px-2 py-1 text-xs font-semibold text-destructive">{PENDING_SPOT}</span></td>
                  <td className="border-b border-r border-border px-2 py-1.5">{canonicalBranchName(o.branch) || "—"}</td><td className="border-b border-r border-border px-2 py-1.5">{o.waveStart ? `${o.waveStart.slice(0, 4)} / ${o.waveStart.slice(5, 7)}` : "—"}</td><td className="border-b border-r border-border px-2 py-1.5">{o.waveStart ?? "—"}</td><td className="border-b border-r border-border px-2 py-1.5">{daysUntil(o.waveStart) ?? "—"}</td><td className="border-b border-r border-border px-2 py-1.5">{o.requestDate ?? "—"}</td><td className="border-b border-r border-border px-2 py-1.5">—</td><td className="border-b border-r border-border px-2 py-1.5">{o.agreedSchedule ? <ScheduleSummary schedule={o.agreedSchedule} /> : "—"}</td><td className="border-b border-r border-border px-2 py-1.5">—</td><td className="border-b border-r border-border px-2 py-1.5" colSpan={5 + docs.length}>{o.comments || ""}</td><td className="border-b border-r border-border px-2 py-1.5">{req?.canManage && <DeleteSpot id={o.id} />}</td>
                </tr>)}</tbody>
              </table>
            </div>
            {sf.length > 0 && <div className="border border-border">
              <p className="bg-warning/10 px-2 py-1 text-xs font-semibold">Pendientes de segundo filtro ({sf.length}) — aprobados por Reclutamiento, esperando al Manager</p>
              <table className="w-full text-xs"><thead><tr className="bg-muted/50">{["Candidato", "Turno", "Horario", "Sucursal", "País", "Email"].map((h) => <th key={h} className="px-2 py-1 text-left font-semibold">{h}</th>)}</tr></thead>
                <tbody>{[...sf].sort((a, b) => shiftOf(a.schedule).localeCompare(shiftOf(b.schedule)) || a.fullName.localeCompare(b.fullName)).map((x) => <tr key={x.id} className="border-t border-border"><td className="px-2 py-1 font-medium">{x.fullName}</td><td className="px-2 py-1"><ShiftBadge schedule={x.schedule} /></td><td className="px-2 py-1">{x.schedule || "—"}</td><td className="px-2 py-1">{canonicalBranchName(x.branch, x.countryCode) || "—"}</td><td className="px-2 py-1">{x.country}</td><td className="px-2 py-1">{x.email}</td></tr>)}</tbody></table>
            </div>}
          </section>;
        })}
      </main>
    </div>
  );
}

function DeleteSpot({ id }: { id: string }) {
  const update = useServerFn(updateRequisition);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  return <Button size="sm" variant="ghost" className="text-destructive" aria-label="Eliminar cupo" disabled={busy} onClick={async () => {
    if (!confirm("¿Eliminar este cupo de la requisición?")) return;
    setBusy(true);
    try { await update({ data: { id, action: "delete" } }); await qc.invalidateQueries({ queryKey: ["requisitions"] }); toast.success("Cupo eliminado"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo eliminar"); }
    finally { setBusy(false); }
  }}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}</Button>;
}

type Spot = NonNullable<Awaited<ReturnType<typeof listRequisitions>>>["spots"][number];
function RosterRow({ row, docs, permissions: p, spots, open }: { row: Row; docs: string[]; permissions: Permissions; spots: Spot[]; open: Spot[] }) {
  const update = useServerFn(updateTrainingRow);
  const qc = useQueryClient();
  const [f, setF] = useState(row);
  const [baseline, setBaseline] = useState(row);
  const [saving, setSaving] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const dirty = JSON.stringify(f) !== JSON.stringify(baseline);
  const pct = documentsPercent(f.documentList, f.documents);
  const blocked = approvalBlocked(f.referenceCall);
  async function save() {
    setSaving(true);
    try {
      const changed = <K extends keyof Row>(key: K) => f[key] !== baseline[key] ? f[key] : undefined;
      await update({ data: {
        applicationId: row.id,
        ...(p.canEditTraining ? { waveStart: changed("waveStart"), requestDate: changed("requestDate"), hiringDate: changed("hiringDate"), status: changed("status") as (typeof TRAINING_STATUSES)[number] | undefined, agreedSchedule: changed("agreedSchedule"), branch: changed("branch") || undefined, comments: changed("comments") } : {}),
        ...(p.canEditDocuments && JSON.stringify(f.documents) !== JSON.stringify(baseline.documents) ? { documents: Object.fromEntries(Object.entries(f.documents).filter(([k]) => k !== DOC_PAYMENT && f.documentList.includes(k))) } : {}),
        ...(p.canEditDocuments && JSON.stringify(f.payment) !== JSON.stringify(baseline.payment) ? { payment: f.payment } : {}),
        ...(p.canEditReferences ? { referenceCall: changed("referenceCall") as "pending" | "done" | "not_recommended" | undefined, referenceDetails: changed("referenceDetails") } : {}),
      } });
      setBaseline(f);
      toast.success("Guardado");
      await qc.invalidateQueries({ queryKey: ["training-roster"] });
    } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
  }
  const cell = "border-b border-r border-border px-2 py-1.5 align-top";
  const reqOptions = requisitionOptions(spots, open, row.group, f.waveStart, f.branch);
  const reqValue = !f.requestDate ? "none" : (reqOptions.find((o) => o.requestDate === f.requestDate && o.waveStart === f.waveStart)?.key ?? "manual");
  const dateInput = (key: "waveStart" | "requestDate" | "hiringDate", label: string) => <Input type="date" aria-label={`${label} — ${row.fullName}`} value={f[key] ?? ""} disabled={!p.canEditTraining} onChange={(e) => setF({ ...f, [key]: e.target.value || null })} className="h-7 w-[118px] px-1.5 text-xs" />;
  const textInput = (key: "agreedSchedule" | "comments" | "referenceDetails", label: string, enabled: boolean) => <Input aria-label={`${label} — ${row.fullName}`} title={f[key]} value={f[key]} disabled={!enabled} onChange={(e) => setF({ ...f, [key]: e.target.value })} className="w-64" />;
  return <tr className="bg-card">
    <td className={`${cell} sticky left-0 z-10 min-w-52 bg-card`}><div className="flex items-start justify-between gap-2"><div className="min-w-0">{p.trainingOnly ? <p className="max-w-44 font-semibold">{row.fullName}</p> : <><button type="button" className="max-w-44 text-left font-semibold text-primary underline-offset-2 hover:underline" onClick={() => setProfileOpen(true)}>{row.fullName}</button><TrainingProfileDialog applicationId={row.id} open={profileOpen} onOpenChange={setProfileOpen} /></>}<p className="flex items-center gap-1 text-[11px] text-muted-foreground"><span>{requisitionShifts(f.agreedSchedule, f.coversBothShifts).length === 2 ? <span className="font-semibold">AM + PM</span> : <ShiftBadge schedule={f.agreedSchedule} />}</span>{row.country}</p>{p.canEditTraining && <ResendAgreementButton row={row} />}{p.canViewOnboarding && <OnboardingStatus summary={row.onboarding} canManage={p.canManageOnboarding && !/drop|no show|not certified/i.test(row.status)} scope="coach" id={row.id} fullName={row.fullName} email={row.email} country={row.country} phone={row.onboardingPhone} className="mt-1 h-7 max-w-44 gap-1 px-1.5 text-[10px] [&_svg]:size-3" />}</div><Button variant={dirty ? "default" : "outline"} size="sm" className="h-7 shrink-0 px-2 text-xs" aria-label={`Guardar — ${row.fullName}`} title={dirty ? "Hay cambios sin guardar" : "Sin cambios"} onClick={() => void save()} disabled={!dirty || saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{dirty ? "Guardar" : ""}</Button></div></td>
    <td className={cell}>{row.recruiter}</td>
    <td className={cell}><Select value={f.status} disabled={!p.canEditTraining} onValueChange={(status) => setF({ ...f, status })}><SelectTrigger aria-label={`Estado — ${row.fullName}`} className={`h-7 w-40 px-2 text-xs ${f.status === "CERTIFIED" ? "bg-success/10" : f.status === "NOT CERTIFIED" || f.status.startsWith("DROP OUT") ? "bg-destructive/10" : ""}`}><SelectValue /></SelectTrigger><SelectContent>{TRAINING_STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></td>
    <td className={cell}>{(() => { const opts = row.modality === "online" ? ["Online"] : branchOptions(trainingGroup(row.modality, row.countryCode)); const normalized = canonicalBranchName(f.branch, row.countryCode); const canon = opts.find((o) => o.toLowerCase() === normalized.toLowerCase()) ?? normalized; const list = canon && !opts.includes(canon) ? [canon, ...opts] : opts; return <Select value={canon ?? ""} disabled={!p.canEditTraining} onValueChange={(branch) => setF({ ...f, branch })}><SelectTrigger aria-label={`Sucursal — ${row.fullName}`} className="h-7 w-36 px-2 text-xs"><SelectValue placeholder="Elegir" /></SelectTrigger><SelectContent>{list.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent></Select>; })()}</td>
    <td className={cell}>{f.waveStart ? `${f.waveStart.slice(0, 4)} / ${f.waveStart.slice(5, 7)}` : "—"}</td>
    <td className={cell}>{dateInput("waveStart", "Inicio de wave")}</td>
    <td className={`${cell} text-center`}>{daysUntil(f.waveStart) ?? "—"}</td>
    <td className={cell}>{reqOptions.length || !p.canEditTraining ? <Select value={reqValue} disabled={!p.canEditTraining} onValueChange={(v) => { if (v === "none") { setF({ ...f, requestDate: null }); return; } const o = reqOptions.find((x) => x.key === v); if (o) setF({ ...f, requestDate: o.requestDate, waveStart: o.waveStart }); }}><SelectTrigger aria-label={`Requisición — ${row.fullName}`} className="h-7 w-64 px-2 text-xs"><SelectValue placeholder="Elegir requisición" /></SelectTrigger><SelectContent><SelectItem value="none">Sin requisición</SelectItem>{f.requestDate && reqValue === "manual" && <SelectItem value="manual">Pedida {fmtDate(f.requestDate)} · sin cupo elegido</SelectItem>}{reqOptions.map((o) => <SelectItem key={o.key} value={o.key}>Wave {fmtDate(o.waveStart)} · pedida {fmtDate(o.requestDate)} · {o.open} de {o.total} libres</SelectItem>)}</SelectContent></Select> : dateInput("requestDate", "Fecha de requisición")}</td>
    <td className={cell}>{row.recruitmentApprovedAt ?? "—"}</td>
    <td className={cell}>{row.agreedSchedule ? <ScheduleSummary schedule={row.agreedSchedule} /> : <span className="text-xs text-muted-foreground">Sin horario de clases en convenio</span>}{requisitionShifts(row.agreedSchedule, row.coversBothShifts).length === 2 && <p className="mt-1 text-xs font-semibold">AM + PM · 2 puestos</p>}</td>
    <td className={cell}>{row.trainer || "—"}</td>
    <td className={cell}><Input aria-label={`Comments — ${row.fullName}`} title={f.comments} placeholder={f.status.startsWith("DROP OUT") ? "Motivo del drop out" : ""} value={f.comments} disabled={!p.canEditTraining} onChange={(e) => setF({ ...f, comments: e.target.value })} className={`h-7 w-44 px-2 text-xs ${f.status.startsWith("DROP OUT") && !f.comments ? "border-destructive" : ""}`} /></td>
    <td className={`${cell} ${blocked ? "bg-destructive/10 text-destructive" : "bg-card text-foreground"}`}><Select value={f.referenceCall} disabled={!p.canEditReferences} onValueChange={(referenceCall) => setF({ ...f, referenceCall })}><SelectTrigger aria-label={`Llamada de referencia — ${row.fullName}`} className="h-7 w-40 px-2 text-xs"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="pending">Pendiente · Recruitment</SelectItem><SelectItem value="done">Realizada · recomendado</SelectItem><SelectItem value="not_recommended">Realizada · no recomendado</SelectItem></SelectContent></Select><p className="mt-0.5 text-[10px]">{blocked ? "Aprobación pendiente" : "Referencias aprobadas"} · {row.referencesVerified}/{row.referencesOnFile}</p></td>
    <td className={cell}>{!p.canEditReferences && row.referenceContacts.length > 0 && <details className="group relative mb-1 text-xs"><summary className="cursor-pointer list-none rounded border border-border bg-card px-2 py-1 font-medium hover:bg-muted">Contactos ({row.referenceContacts.length}) ▾</summary><ul className="absolute left-0 z-40 mt-1 max-h-72 w-72 space-y-1 overflow-auto rounded border border-border bg-popover p-1.5 text-popover-foreground shadow-lg">{row.referenceContacts.map((c, i) => <li key={i} className="rounded border border-border p-1.5"><p className="font-semibold">{c.supervisor || "Sin nombre"} <span className="font-normal text-muted-foreground">· {c.source}</span></p><p>{c.company}{c.position ? ` · ${c.position}` : ""}</p>{c.contact ? <p className="select-all font-medium">{c.contact}</p> : <p className="text-muted-foreground">Sin contacto</p>}{c.comment && <p className="mt-1 italic text-muted-foreground">{c.comment}</p>}</li>)}</ul></details>}{p.canEditReferences && <ReferencesEditor applicationId={row.id} name={row.fullName} initial={row.applicantRefs} />}</td>
    <td className={`${cell} ${pct < 100 && f.documentList.length ? "bg-destructive/10 text-destructive" : "bg-card text-foreground"}`}><span className="flex items-center gap-1 font-medium">{pct === 100 && <Check className="h-4 w-4" />}{!f.documentList.length ? "Sin lista" : pct === 100 ? "Completa" : `${f.documentList.filter((d) => f.documents[d]).length}/${f.documentList.length} entregados`}</span></td>
    {docs.map((col) => {
      const items = f.documentList.filter((d) => docColumn(d) === col);
      const missing = items.some((d) => f.documents[d] !== true);
      const box = (d: string) => <Checkbox aria-label={`${d} — ${row.fullName}`} title={`${d}: ${f.documents[d] ? "Entregado" : "Pendiente"}`} checked={f.documents[d] === true} disabled={!p.canEditDocuments} onCheckedChange={(v) => setF({ ...f, documents: { ...f.documents, [d]: v === true } })} className="rounded-sm border-foreground/50 data-[state=checked]:border-foreground data-[state=checked]:bg-foreground data-[state=checked]:text-background disabled:opacity-100" />;
      let content: React.ReactNode = <span className="text-muted-foreground">—</span>;
      if (col === DOC_PAYMENT && items.length) content = <PaymentCell row={row} value={f.payment} complete={f.documents[DOC_PAYMENT] === true} canEdit={p.canEditDocuments} canView={p.canEditDocuments || p.canEditTraining} onChange={(payment) => setF({ ...f, payment, documents: { ...f.documents, [DOC_PAYMENT]: paymentComplete(payment) } })} />;
      else if (items.length > 1 || col === "Antecedentes/Solvencias") content = <ul className="space-y-1 text-left text-xs">{items.map((d) => <li key={d}><label className={`flex items-center gap-2 ${f.documents[d] ? "" : "text-destructive"}`}>{box(d)}<span>{d}</span></label></li>)}</ul>;
      else if (items.length === 1) content = box(items[0]!);
      return <td key={col} className={`${cell} text-center ${items.length && missing ? "bg-destructive/10" : "bg-card text-foreground"}`}>{content}</td>;
    })}
    <td className={`${cell} whitespace-nowrap`}>{row.phone}</td><td className={cell}><span className="whitespace-nowrap">{row.email}</span></td>
  </tr>;
}


type Ref = { source: "app" | "rec"; id: string | null; slot: number; company: string; position: string; supervisor: string; phone: string; email: string; comment: string };
function ReferencesEditor({ applicationId, name, initial }: { applicationId: string; name: string; initial: Ref[] }) {
  const saveRefs = useServerFn(saveTrainingReferences);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [refs, setRefs] = useState<Ref[]>(initial);
  const [busy, setBusy] = useState(false);
  const recSlots = refs.filter((r) => r.source === "rec").map((r) => r.slot);
  const nextSlot = recSlots.length < 10 ? Math.max(0, ...recSlots) + 1 : null;
  const blank = (slot: number): Ref => ({ source: "rec", id: null, slot, company: "", position: "", supervisor: "", phone: "", email: "", comment: "" });
  const set = (i: number, k: keyof Ref, v: string) => setRefs(refs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return <>
    <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => { setRefs(initial.length ? initial : [blank(1)]); setOpen(true); }}><Pencil className="h-3 w-3" />Referencias ({initial.length})</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>Referencias — {name}</DialogTitle></DialogHeader>
        <div className="space-y-3">{refs.map((r, i) => <div key={`${r.source}-${r.slot}`} className="grid grid-cols-2 gap-2 rounded-md border border-border p-3">
          <p className="col-span-2 text-xs font-semibold text-muted-foreground">Referencia {i + 1} · {r.source === "app" ? "Aplicante" : "Reclutador"}{r.id === null && r.source === "rec" ? " (nueva)" : ""}</p>
          <Input placeholder="Nombre del jefe / referencia" aria-label={`Nombre referencia ${i + 1}`} value={r.supervisor} onChange={(e) => set(i, "supervisor", e.target.value)} />
          <Input placeholder="Empresa" aria-label={`Empresa referencia ${r.slot}`} value={r.company} onChange={(e) => set(i, "company", e.target.value)} />
          <Input placeholder="Puesto" aria-label={`Puesto referencia ${r.slot}`} value={r.position} onChange={(e) => set(i, "position", e.target.value)} />
          <Input placeholder={r.source === "rec" ? "Teléfono / contacto" : "Teléfono"} aria-label={`Teléfono referencia ${i + 1}`} value={r.phone} onChange={(e) => set(i, "phone", e.target.value)} />
          {r.source === "app" && <Input className="col-span-2" placeholder="Correo" aria-label={`Correo referencia ${i + 1}`} value={r.email} onChange={(e) => set(i, "email", e.target.value)} />}
          <Textarea className="col-span-2" rows={2} placeholder="Comments de esta referencia" aria-label={`Comments referencia ${i + 1}`} value={r.comment} onChange={(e) => set(i, "comment", e.target.value)} />
        </div>)}</div>
        {nextSlot !== null && <Button type="button" variant="outline" size="sm" onClick={() => setRefs([...refs, blank(nextSlot)])}><Plus className="h-4 w-4" />Agregar referencia</Button>}
        <DialogFooter><Button disabled={busy} onClick={async () => {
          setBusy(true);
          try { await saveRefs({ data: { applicationId, references: refs } }); toast.success("Referencias guardadas"); setOpen(false); await qc.invalidateQueries({ queryKey: ["training-roster"] }); }
          catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
        }}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Guardar referencias</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

function AddRequisition() {
  const create = useServerFn(createRequisition);
  const qc = useQueryClient();
  const [show, setShow] = useState(false);
  const [f, setF] = useState({ group: "ONLINE" as (typeof TRAINING_GROUPS)[number], branch: "Online", waveStart: "", requestDate: new Date().toISOString().slice(0, 10), spotType: "NEEDED" as (typeof SPOT_TYPES)[number], agreedSchedule: "", comments: "", quantity: 1 });
  const [saving, setSaving] = useState(false);
  if (!show) return <Button onClick={() => setShow(true)}>Agregar requisición</Button>;
  async function save() {
    if (!f.waveStart) { toast.error("Elige el inicio de wave."); return; }
    setSaving(true);
    try {
      await create({ data: { ...f, waveStart: f.waveStart, requestDate: f.requestDate || null } });
      toast.success(`${f.quantity} cupos agregados`);
      setShow(false);
      await qc.invalidateQueries({ queryKey: ["requisitions"] });
    } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
  }
  return <div className="flex w-full flex-wrap items-end gap-3 border border-border bg-card p-3">
    <label className="text-xs">LOB<Select value={f.group} onValueChange={(group) => setF({ ...f, group: group as typeof f.group, branch: branchOptions(group)[0] ?? "" })}><SelectTrigger className="mt-1 w-40"><SelectValue /></SelectTrigger><SelectContent>{TRAINING_GROUPS.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}</SelectContent></Select></label>
    <label className="text-xs">Sucursal<Select value={f.branch} onValueChange={(branch) => setF({ ...f, branch })}><SelectTrigger className="mt-1 w-48"><SelectValue placeholder="Elige sucursal" /></SelectTrigger><SelectContent>{branchOptions(f.group).map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent></Select></label>
    <label className="text-xs">Inicio de wave<Input type="date" className="mt-1 w-40" value={f.waveStart} onChange={(e) => setF({ ...f, waveStart: e.target.value })} /></label>
    <label className="text-xs">Request date<Input type="date" className="mt-1 w-40" value={f.requestDate} onChange={(e) => setF({ ...f, requestDate: e.target.value })} /></label>
    <label className="text-xs">Tipo<Select value={f.spotType} onValueChange={(spotType) => setF({ ...f, spotType: spotType as typeof f.spotType })}><SelectTrigger className="mt-1 w-32"><SelectValue /></SelectTrigger><SelectContent>{SPOT_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent></Select></label>
    <label className="text-xs">Cupos<Input type="number" min={1} max={50} className="mt-1 w-20" value={f.quantity} onChange={(e) => setF({ ...f, quantity: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })} /></label>
    <div className="text-xs">Horario acordado<SchedulePicker value={f.agreedSchedule} onChange={(agreedSchedule) => setF({ ...f, agreedSchedule })} /></div>
    <label className="text-xs">Comments<Input className="mt-1 w-48" value={f.comments} onChange={(e) => setF({ ...f, comments: e.target.value })} /></label>
    <Button onClick={() => void save()} disabled={saving}>{saving && <Loader2 className="h-4 w-4 animate-spin" />}Guardar</Button>
    <Button variant="ghost" onClick={() => setShow(false)}>Cancelar</Button>
  </div>;
}

const fmtDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

function ShiftBadge({ schedule }: { schedule: string | null | undefined }) {
  const s = trainingShift(schedule);
  if (!s) return null;
  return <span className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold ${s === "AM" ? "bg-primary/15 text-primary" : s === "PM" ? "bg-accent text-accent-foreground" : "bg-foreground text-background"}`}>{s}</span>;
}

/** Keep the table compact; the full, read-only schedule opens on click. */
function ScheduleSummary({ schedule }: { schedule: string }) {
  return <Popover>
    <PopoverTrigger asChild><Button variant="ghost" size="sm" aria-label="Ver horario de clases" title="Ver horario de clases" className="h-7 gap-1.5 px-1.5"><ShiftBadge schedule={schedule} /><Clock className="h-3.5 w-3.5" />{!trainingShift(schedule) && <span className="text-xs">Horario</span>}</Button></PopoverTrigger>
    <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] space-y-2 p-3"><p className="text-sm font-semibold">Horario de clases del convenio</p><p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{schedule}</p></PopoverContent>
  </Popover>;
}

function BranchSummary({ groups, rows, spots, open, secondFilter }: { groups: string[]; rows: { status: string; branch: string | null; modality: string | null; countryCode: string | null; agreedSchedule: string; coversBothShifts?: boolean }[]; spots: { group: string; branch: string; agreedSchedule: string }[]; open: { group: string; branch: string; agreedSchedule: string }[]; secondFilter: { group: string; branch: string; schedule: string }[] }) {
  const norm = (b: string | null | undefined) => canonicalBranchName(b).toLowerCase();
  const th = "px-2 py-1 text-left font-semibold";
  return <div className="grid gap-2 lg:grid-cols-2">{groups.map((g) => {
    const gRows = rows.filter((r) => trainingGroup(r.modality, r.countryCode) === g);
    const gSpots = spots.filter((s) => s.group === g);
    const gOpen = open.filter((o) => o.group === g);
    const gSf = secondFilter.filter((x) => x.group === g);
    const names = new Map<string, string>();
    for (const b of branchOptions(g)) names.set(norm(b), b);
    for (const x of [...gSpots, ...gRows]) if (x.branch && !names.has(norm(x.branch))) names.set(norm(x.branch), x.branch);
    const calc = (key: string | null) => {
      const m = <T extends { branch: string | null }>(l: T[]) => key === null ? l : l.filter((x) => norm(x.branch) === key);
      const sp = m(gSpots);
      const rec = m(gRows).filter((r) => r.status === "RECLUTADO");
      const op = m(gOpen);
      return { req: sp.length, am: sp.filter((s) => shiftOf(s.agreedSchedule) === "AM").length, pm: sp.filter((s) => shiftOf(s.agreedSchedule) === "PM").length, recAm: rec.filter((r) => requisitionShifts(r.agreedSchedule, r.coversBothShifts).includes("AM")).length, recPm: rec.filter((r) => requisitionShifts(r.agreedSchedule, r.coversBothShifts).includes("PM")).length, rec: rec.length, tr: m(gRows).filter((r) => r.status === "IN TRAINING").length, sf: key === null ? gSf.length : gSf.filter((x) => norm(x.branch) === key).length, pendAm: op.filter((o) => shiftOf(o.agreedSchedule) === "AM").length, pendPm: op.filter((o) => shiftOf(o.agreedSchedule) === "PM").length, pend: op.length };
    };
    const lines = [...names].map(([k, label]) => ({ label, v: calc(k) })).filter((l) => l.v.req || l.v.rec || l.v.tr || l.v.pend || l.v.sf);
    lines.push({ label: "TOTAL", v: calc(null) });
    return <div key={g} className="overflow-x-auto border border-border bg-card">
      <p className="bg-muted px-2 py-1 text-xs font-bold">{g}</p>
      <table className="w-full text-xs"><thead><tr className="bg-muted/50">{["SUCURSAL", "REQUISICIÓN", "REQ AM", "REQ PM", "RECLUTADOS AM", "RECLUTADOS PM", "IN TRAINING", "EN 2º FILTRO", "FALTAN AM", "FALTAN PM", "FALTAN TOTAL"].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
        <tbody>{lines.map(({ label, v }) => <tr key={label} className={`border-t border-border ${label === "TOTAL" ? "font-semibold" : ""}`}><td className="px-2 py-1">{label}</td><td className="px-2 py-1">{v.req}</td><td className="px-2 py-1">{v.am}</td><td className="px-2 py-1">{v.pm}</td><td className="px-2 py-1">{v.recAm}</td><td className="px-2 py-1">{v.recPm}</td><td className="px-2 py-1">{v.tr}</td><td className="px-2 py-1 font-semibold">{v.sf}</td><td className="px-2 py-1">{v.pendAm}</td><td className="px-2 py-1">{v.pendPm}</td><td className={`px-2 py-1 ${v.pend ? "font-semibold text-destructive" : ""}`}>{v.pend}</td></tr>)}</tbody></table>
    </div>;
  })}</div>;
}

function PaymentCell({ row, value, complete, canEdit, canView, onChange }: { row: Row; value: PaymentData; complete: boolean; canEdit: boolean; canView: boolean; onChange: (p: PaymentData) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const label = value.method === "paypal" ? "PayPal" : value.method === "bank" ? "Cuenta bancaria" : "Sin método";
  return <div className="space-y-1 text-left text-xs">
    <p className="font-medium">{label}</p>
    <p className={complete ? "" : "text-destructive"}>{complete ? "Completo" : "Pendiente"}</p>
    {canView && <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => { setDraft(value); setOpen(true); }}>Ver/editar</Button>}
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Datos de pago — {row.fullName}</DialogTitle></DialogHeader>
        <fieldset disabled={!canEdit} className="space-y-3">
          <Select value={draft.method || "none"} onValueChange={(m) => setDraft({ ...draft, method: m === "none" ? "" : (m as "paypal" | "bank") })}>
            <SelectTrigger aria-label="Método de pago"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="none">Sin método</SelectItem><SelectItem value="paypal">PayPal</SelectItem><SelectItem value="bank">Cuenta bancaria</SelectItem></SelectContent>
          </Select>
          {draft.method === "paypal" && <Input type="email" aria-label="Correo de PayPal" placeholder="Correo de PayPal" value={draft.paypalEmail} onChange={(e) => setDraft({ ...draft, paypalEmail: e.target.value })} />}
          {draft.method === "bank" && <><Input aria-label="Banco" placeholder="Banco" value={draft.bankName} onChange={(e) => setDraft({ ...draft, bankName: e.target.value })} /><Input aria-label="Número de cuenta" placeholder="Número de cuenta" value={draft.bankAccount} onChange={(e) => setDraft({ ...draft, bankAccount: e.target.value })} /></>}
          <p className="text-xs text-muted-foreground">{paymentComplete(draft) ? "Requisito completo" : "Completa una de las dos opciones"}</p>
        </fieldset>
        <DialogFooter>{canEdit ? <Button onClick={() => { onChange(draft); setOpen(false); }}>Aplicar (luego Guardar en la fila)</Button> : <Button variant="outline" onClick={() => setOpen(false)}>Cerrar</Button>}</DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}

function ResendAgreementButton({ row }: { row: { id: string; fullName: string; email: string; waveStart: string | null; modality: string | null } }) {
  const resend = useServerFn(resendAgreement);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const initial = () => ({ fullName: row.fullName, email: row.email, startDate: row.waveStart ?? "", modality: (row.modality === "online" || row.modality === "onsite" ? row.modality : "") as "" | "online" | "onsite" });
  const [f, setF] = useState(initial);
  return <>
    <button type="button" className="mt-1 text-[11px] font-medium text-primary underline-offset-2 hover:underline" onClick={() => { setF(initial()); setOpen(true); }}>Reenviar convenio corregido</button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Reenviar convenio corregido</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <label className="block">Nombre completo<Input className="mt-1" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></label>
          <label className="block">Correo<Input className="mt-1" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
          <label className="block">Fecha de inicio de Training<Input className="mt-1" type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></label>
          <label className="block">Modalidad
            <Select value={f.modality} onValueChange={(modality) => setF({ ...f, modality: modality as "online" | "onsite" })}>
              <SelectTrigger aria-label="Modalidad" className="mt-1"><SelectValue placeholder="Elegir" /></SelectTrigger>
              <SelectContent><SelectItem value="online">Online</SelectItem><SelectItem value="onsite">Onsite (presencial)</SelectItem></SelectContent>
            </Select>
          </label>
          <p className="text-xs text-muted-foreground">Se actualiza el candidato, se genera un convenio nuevo y se envía el correo de bienvenida con el PDF corregido.</p>
        </div>
        <DialogFooter><Button disabled={busy || !f.fullName.trim() || !f.email.trim() || !f.startDate || !f.modality} onClick={async () => {
          setBusy(true);
          try { await resend({ data: { ...f, modality: f.modality as "online" | "onsite", applicationId: row.id } }); toast.success("Convenio corregido enviado a Make"); setOpen(false); await qc.invalidateQueries({ queryKey: ["training-roster"] }); }
          catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo reenviar"); } finally { setBusy(false); }
        }}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Reenviar convenio</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
