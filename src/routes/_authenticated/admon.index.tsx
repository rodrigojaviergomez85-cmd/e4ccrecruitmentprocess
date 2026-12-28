import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ADMON_SEARCH_KEY } from "@/components/admon/BackToAdmon";
import { CvFilePicker, useAdmonCvUpload } from "@/components/admon/CvFiles";
import { SecondFilterDialog } from "@/components/admon/SecondFilterActions";
import { canSetAdmonZoom } from "@/lib/admon-stage-emails";
import { ThirdFilterDialog } from "@/components/admon/ThirdFilter";
import { CandidatePanel } from "@/components/admon/board/CandidatePanel";
import { CandidatesTable } from "@/components/admon/board/CandidatesTable";
import { NoShowBanner } from "@/components/admon/board/NoShowBanner";
import { Overview } from "@/components/admon/board/Overview";
import { Pipeline } from "@/components/admon/board/Pipeline";
import { TrainingPanel } from "@/components/admon/board/TrainingPanel";
import { UnifiedAgenda } from "@/components/admon/board/UnifiedAgenda";
import { Validations } from "@/components/admon/board/Validations";
import { selectSm, type BoardCtx } from "@/components/admon/board/shared";
import { CV_MAX_FILES } from "@/lib/admon-cv";
import { getAdmonAgendaAdmin } from "@/lib/admon-agenda.functions";
import { createAdmon, listAdmon, type AdmonCandidate } from "@/lib/admon.functions";
import { ADMON_BRANCHES, ADMON_COUNTRIES, ADMON_POSITIONS, canEditAdmonStage, type AdmonStage } from "@/lib/admon";
import { PERIODS, TABS, buildActivities, defaultAdmonTab, noShowAlerts, cleanSearch, matchesFilters, periodRange, type AdmonSearch, type SearchPatch, type TabKey } from "@/lib/admon-board";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admon/")({
  validateSearch: (raw: Record<string, unknown>): AdmonSearch => cleanSearch(raw),
  head: () => ({
    meta: [
      { title: "E4CC — Contratación ADMON" },
      { name: "description", content: "Gestión regional de contratación ADMON: overview, agenda, pipeline, validaciones, Training, candidatos y requisiciones." },
      { property: "og:title", content: "E4CC — Contratación ADMON" },
      { property: "og:description", content: "Proceso de contratación ADMON en un solo lugar." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdmonBoard,
});

export const admonQuery = { queryKey: ["admon"] as const };
export const stageTone: Record<AdmonStage, string> = {
  screening: "bg-secondary text-secondary-foreground",
  operations: "bg-secondary text-navy",
  technical: "bg-accent text-accent-foreground",
  hired: "bg-success/10 text-success",
  rejected: "bg-muted text-muted-foreground",
};
export const selectCls = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

function AdmonBoard() {
  const list = useServerFn(listAdmon);
  const loadAgenda = useServerFn(getAdmonAgendaAdmin);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data, isPending, error } = useQuery({ ...admonQuery, queryFn: () => list() });
  const fullStaff = Boolean(data && !data.operationsOnly);
  const agenda = useQuery({ queryKey: ["admon-agenda"], queryFn: () => loadAgenda(), enabled: fullStaff, refetchInterval: 60000 });
  const [now, setNow] = useState(() => Date.now());
  const [panel, setPanel] = useState<string | null>(null);
  const [moving, setMoving] = useState<{ id: string; kind: "operations" | "technical" } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t); }, []);
  useEffect(() => { try { sessionStorage.setItem(ADMON_SEARCH_KEY, JSON.stringify(search)); } catch { /* storage unavailable */ } }, [search]);

  const set = (patch: SearchPatch) => void navigate({ to: ".", search: (prev) => cleanSearch({ ...prev, ...patch }), replace: true });
  const names = useMemo(() => new Map((data?.staff ?? []).map((s) => [s.id, s.name])), [data]);
  const candidates = useMemo(() => (data?.candidates ?? []).filter((c) => matchesFilters(c, search)), [data, search]);
  const activities = useMemo(
    () => buildActivities(data?.candidates ?? [], agenda.data?.bookings ?? [], now, agenda.data?.agenda.title ?? ""),
    [data, agenda.data, now],
  );
  const range = periodRange(search.period, now, search.from, search.to);
  const cohort = useMemo(() => (range ? candidates.filter((c) => { const t = new Date(c.created_at).getTime(); return t >= range[0] && t < range[1]; }) : candidates), [candidates, range?.[0], range?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  const tabs = TABS.filter((t) => data?.canViewOnboarding || (t.key !== "validaciones" && t.key !== "training"));
  const tab: TabKey = tabs.find((t) => t.key === search.tab)?.key ?? defaultAdmonTab({ generalistaOnly: Boolean(data?.generalistaOnly) });
  const usesPeriod = tab === "overview" || tab === "candidatos";
  const options = (key: "country" | "branch" | "position") => [...new Set((data?.candidates ?? []).map((c) => c[key]).filter(Boolean))].sort();
  const owners = [...new Set((data?.candidates ?? []).flatMap((c) => [c.screening_by, c.operations_interviewer, c.technical_interviewer]).filter((v): v is string => Boolean(v)))]
    .map((id) => ({ id, name: names.get(id) ?? "" })).filter((o) => o.name).sort((a, b) => a.name.localeCompare(b.name));
  const filtered = Boolean(search.country || search.branch || search.position || search.owner || (usesPeriod && search.period && search.period !== "all"));

  const ctx: BoardCtx | null = data ? {
    data, candidates, names, now, activities, search, set,
    viewer: { me: data.me, operationsOnly: data.operationsOnly, canScreen: data.canScreen, seesAll: data.seesAll },
    openCandidate: setPanel,
    schedule: (c, kind) => setMoving({ id: c.id, kind }),
    canAct: (c, kind) => (kind === "technical" && !data.operationsOnly) || canEditAdmonStage(data, data.me, kind, c),
  } : null;
  const movingCandidate = moving ? data?.candidates.find((c) => c.id === moving.id) : undefined;

  return (
    <main className="mx-auto w-full max-w-[110rem] space-y-3 px-3 py-4 sm:px-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-navy sm:text-2xl">Contratación ADMON</h1>
          <p className="text-sm text-muted-foreground">Gestión regional de contratación</p>
        </div>
        {data?.canScreen && (
          <div className="flex flex-wrap gap-2">
            {fullStaff && <Button variant="outline" size="sm" asChild><Link to="/admon/leads"><Search /> Leads ADMON</Link></Button>}
            <Button size="sm" onClick={() => setOpen(true)}><Plus /> Nuevo candidato</Button>
          </div>
        )}
      </header>

      <nav aria-label="Secciones de Contratación ADMON" className="flex flex-wrap gap-1 border-b">
        {tabs.map((t) => (
          <button key={t.key} type="button" aria-current={tab === t.key ? "page" : undefined} onClick={() => set({ tab: t.key, page: undefined, f: undefined, q: undefined, sort: undefined })}
            className={cn("-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium transition-colors", tab === t.key ? "border-primary text-navy" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {t.label}
          </button>
        ))}
        <Link to="/requisitions" className="-mb-px shrink-0 border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
          Requisiciones
        </Link>
      </nav>

      {fullStaff && data && <NoShowBanner alerts={noShowAlerts(data.candidates)} names={names} now={now}
        onOpen={() => set({ tab: "candidatos", f: "no_show", page: undefined, q: undefined, sort: undefined, period: undefined, from: undefined, to: undefined, country: undefined, branch: undefined, position: undefined, owner: undefined })} />}

      {tab !== "training" && (
        <section aria-label="Filtros" className="flex flex-wrap items-center gap-2">
          {usesPeriod && (
            <select aria-label="Período" className={selectSm} value={search.period ?? "all"} onChange={(e) => set({ period: e.target.value === "all" ? undefined : e.target.value, from: undefined, to: undefined, page: undefined })}>
              {PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          )}
          {usesPeriod && search.period === "custom" && <>
            <Input aria-label="Desde" type="date" className="h-8 w-36" value={search.from ?? ""} onChange={(e) => set({ from: e.target.value || undefined, page: undefined })} />
            <Input aria-label="Hasta" type="date" className="h-8 w-36" value={search.to ?? ""} onChange={(e) => set({ to: e.target.value || undefined, page: undefined })} />
          </>}
          {([["country", "País"], ["branch", "Sucursal"], ["position", "Posición"]] as const).map(([key, label]) => (
            <select key={key} aria-label={label} className={cn(selectSm, "max-w-48")} value={search[key] ?? ""} onChange={(e) => set({ [key]: e.target.value || undefined, page: undefined })}>
              <option value="">{label}: todos</option>{options(key).map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          ))}
          <select aria-label="Responsable" className={cn(selectSm, "max-w-48")} value={search.owner ?? ""} onChange={(e) => set({ owner: e.target.value || undefined, page: undefined })}>
            <option value="">Responsable: todos</option>{owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          {filtered && <Button variant="ghost" size="sm" onClick={() => set({ period: undefined, from: undefined, to: undefined, country: undefined, branch: undefined, position: undefined, owner: undefined, page: undefined })}><X /> Limpiar</Button>}
          {usesPeriod && range && <span className="text-xs text-muted-foreground">Período según fecha de aplicación.</span>}
        </section>
      )}

      {isPending ? <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
        : error || !ctx ? <p role="alert" className="rounded-lg border p-6 text-sm text-destructive">No se pudo cargar Contratación ADMON. Actualiza la página para reintentar.</p>
        : tab === "overview" ? <Overview ctx={ctx} cohort={cohort} />
        : tab === "agenda" ? <UnifiedAgenda ctx={ctx} meetingLink={agenda.data?.agenda.meeting_link ?? ""} bookingsLoading={fullStaff && agenda.isPending} />
        : tab === "pipeline" ? <Pipeline ctx={ctx} />
        : tab === "validaciones" ? <Validations ctx={ctx} />
        : tab === "training" ? <TrainingPanel search={search} set={set} />
        : <CandidatesTable ctx={ctx} cohort={cohort} />}

      {ctx && <CandidatePanel id={panel} ctx={ctx} onClose={() => setPanel(null)} />}
      {movingCandidate && moving?.kind === "operations" && <SecondFilterDialog key={movingCandidate.id} candidate={movingCandidate} onClose={() => setMoving(null)}
        interviewer={names.get(movingCandidate.operations_interviewer ?? "") ?? ""} zoom={data?.operationsInterviewers.find((i) => i.id === movingCandidate.operations_interviewer)?.zoom ?? ""}
        canSetZoom={Boolean(data) && canSetAdmonZoom({ operationsOnly: data?.operationsOnly ?? true }, data?.me ?? "", movingCandidate.operations_interviewer)} />}
      {movingCandidate && moving?.kind === "technical" && data && (
        <ThirdFilterDialog key={movingCandidate.id} candidate={movingCandidate} onClose={() => setMoving(null)} emails={data.stageEmails} interviewers={data.technicalInterviewers} canSetZoom={!data.operationsOnly} />
      )}
      <NewCandidate open={open} onOpenChange={setOpen} />
    </main>
  );
}

function NewCandidate({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const create = useServerFn(createAdmon);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const empty = { full_name: "", email: "", phone: "", cv_link: "", country: "", branch: "", position: "" };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const upload = useAdmonCvUpload();
  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit() {
    if (!f.full_name.trim() || !f.position) { toast.error("Nombre y puesto son obligatorios."); return; }
    setBusy(true);
    try {
      const { id } = await create({ data: f });
      if (files.length) await upload(id, files, 0);
      await qc.invalidateQueries({ queryKey: admonQuery.queryKey });
      setF(empty); setFiles([]); onOpenChange(false);
      await navigate({ to: "/admon/$id", params: { id } });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Nuevo candidato ADMON</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label>Nombre completo *</Label><Input value={f.full_name} onChange={set("full_name")} /></div>
          <div><Label>Correo</Label><Input type="email" value={f.email} onChange={set("email")} /></div>
          <div><Label>Teléfono</Label><Input value={f.phone} onChange={set("phone")} /></div>
          <div className="space-y-2 sm:col-span-2"><Label htmlFor="new-cv-link">CV: pega el link o adjunta fotos / archivo</Label><Input id="new-cv-link" value={f.cv_link} onChange={set("cv_link")} placeholder="https://" />
            <div className="flex flex-wrap items-center gap-2">
              <CvFilePicker busy={busy} onPick={(picked) => setFiles((cur) => [...cur, ...picked].slice(0, CV_MAX_FILES))} />
              <span className="text-xs text-muted-foreground">Fotos o PDF, hasta 10 MB cada uno.</span>
            </div>
            {files.length > 0 && <ul className="space-y-1 text-sm">{files.map((file, i) => <li key={`${file.name}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2"><span className="truncate">{file.name}</span><Button type="button" variant="ghost" size="sm" onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))}>Quitar</Button></li>)}</ul>}
          </div>
          <div className="sm:col-span-2"><Label>Puesto *</Label>
            <select className={selectCls} value={f.position} onChange={set("position")}><option value="">Elegir…</option>{ADMON_POSITIONS.map((p) => <option key={p}>{p}</option>)}</select></div>
          <div><Label>País</Label>
            <select className={selectCls} value={f.country} onChange={set("country")}><option value="">Elegir…</option>{ADMON_COUNTRIES.map((p) => <option key={p}>{p}</option>)}</select></div>
          <div><Label>Sucursal</Label>
            <select className={selectCls} value={f.branch} onChange={set("branch")}><option value="">Elegir…</option>{ADMON_BRANCHES.map((p) => <option key={p}>{p}</option>)}</select></div>
        </div>
        <DialogFooter><Button onClick={() => void submit()} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Crear y empezar screening</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
