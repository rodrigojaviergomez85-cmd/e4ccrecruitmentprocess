import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { assignManager, listManagerDecisions, listSecondFilterQueue } from "@/lib/manager.functions";
import { ManagerMyFilters } from "@/components/ManagerMyFilters";
import { RescheduleSecondFilter } from "@/components/RescheduleSecondFilter";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/second-filter/")({
  head: () => ({
    meta: [
      { title: "Pending Second Filter — E4CC" },
      { name: "description", content: "Candidates approved by Recruitment waiting for the Manager final filter." },
      { property: "og:title", content: "Pending Second Filter — E4CC" },
      { property: "og:description", content: "Manager final filter queue for E4CC recruitment." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: QueuePage,
});

const ALL = "all";
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : "—");

function QueuePage() {
  const list = useServerFn(listSecondFilterQueue);
  const decisions = useServerFn(listManagerDecisions);
  const assign = useServerFn(assignManager);
  const qc = useQueryClient();
  const [tab, setTab] = useState<"pending" | "done">("pending");
  const { data, isLoading, error } = useQuery({ queryKey: ["second-filter"], queryFn: () => list() });
  const { data: doneData, isLoading: doneLoading, error: doneError } = useQuery({
    queryKey: ["second-filter-done"],
    queryFn: () => decisions(),
    enabled: tab === "done",
  });
  const [country, setCountry] = useState(ALL);
  const [lob, setLob] = useState(ALL);
  const [modality, setModality] = useState(ALL);
  const [manager, setManager] = useState(ALL);
  const [type, setType] = useState(ALL);
  const [sched, setSched] = useState(ALL);
  const [from, setFrom] = useState("");
  const [doneSearch, setDoneSearch] = useState("");
  const [doneDecision, setDoneDecision] = useState(ALL);

  const lobOf = (r: { modality: string | null; countryCode: string | null }) =>
    r.modality === "online" ? "online" : r.modality === "onsite" ? `onsite-${r.countryCode ?? ""}` : "";

  const rows = useMemo(
    () =>
      (data?.rows ?? []).filter(
        (r) =>
          (country === ALL || r.countryCode === country) &&
          (lob === ALL || lobOf(r) === lob) &&
          (modality === ALL || r.modality === modality) &&
          (manager === ALL || (manager === "none" ? !r.managerId : r.managerId === manager)) &&
          (type === ALL || (type === "retake") === r.isRetake) &&
          (sched === ALL || (sched === "scheduled") === Boolean(r.agendaAt)) &&
          (!from || (r.approvedAt ?? "") >= from),
      ),
    [data, country, lob, modality, manager, type, sched, from],
  );
  const countries = [...new Map((data?.rows ?? []).map((r) => [r.countryCode ?? "", r.country])).entries()];

  async function onAssign(applicationId: string, managerId: string) {
    try {
      await assign({ data: { applicationId, managerId: managerId === "none" ? null : managerId } });
      toast.success("Manager assigned");
      await qc.invalidateQueries({ queryKey: ["second-filter"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not assign");
    }
  }

  return (
    <main className="min-h-screen bg-secondary/30">
      <div className="mx-auto max-w-6xl space-y-5 px-5 py-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold">Pending Second Filter</h1>
          <div className="flex overflow-hidden rounded-lg border border-border">
            <button
              type="button"
              onClick={() => setTab("pending")}
              className={cn("px-4 py-1.5 text-sm font-medium", tab === "pending" ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground")}
            >
              Pending
            </button>
            <button
              type="button"
              onClick={() => setTab("done")}
              className={cn("px-4 py-1.5 text-sm font-medium", tab === "done" ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground")}
            >
              Completed
            </button>
          </div>
        </div>
        {tab === "pending" && (
          <p className="text-sm text-muted-foreground">Approved by Recruitment and waiting for the Manager's final decision.</p>
        )}
        {tab === "done" && (
          <p className="text-sm text-muted-foreground">Every Manager Final Interview already finished, with its final decision. Open one to read it (locked).</p>
        )}
        {tab === "pending" && (
        <>
        <div className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-3 lg:grid-cols-7">
          <F label="LOB" value={lob} onChange={setLob} options={[["online", "Online"], ["onsite-SV", "El Salvador Onsite"], ["onsite-NI", "Nicaragua Onsite"], ["onsite-GT", "Guatemala Onsite"]]} />
          <F label="Country" value={country} onChange={setCountry} options={countries.map(([c, n]) => [c, n])} />
          <F label="Modality" value={modality} onChange={setModality} options={[["online", "Online"], ["onsite", "Onsite"]]} />
          <F label="Manager" value={manager} onChange={setManager} options={[["none", "Unassigned"], ...(data?.managers ?? []).map((m) => [m.id, m.name] as [string, string])]} />
          <F label="Type" value={type} onChange={setType} options={[["first", "First-Time"], ["retake", "Retake"]]} />
          <F label="Appointment" value={sched} onChange={setSched} options={[["scheduled", "Scheduled"], ["not", "Not scheduled"]]} />
          <div className="space-y-1.5">
            <Label className="text-xs">Approved since</Label>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
        </div>

        {data && <ManagerMyFilters rows={data.rows} me={data.me} canDecide={data.canDecide} />}
        {data && <Agenda rows={data.rows} managers={data.managers} />}

        {error && <p className="rounded-xl bg-destructive/10 p-4 text-sm text-destructive">{error instanceof Error ? error.message : "Could not load"}</p>}
        {isLoading && <Skeleton className="h-40 w-full rounded-2xl" />}
        {data && rows.length === 0 && (
          <p className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">No candidates pending the second filter.</p>
        )}
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
              <div className="min-w-0 space-y-1">
                <p className="flex items-center gap-2 font-semibold">
                  {r.fullName}
                  {r.isRetake && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold uppercase text-accent-foreground">Retake</span>}
                </p>
                <p className="text-sm text-muted-foreground">
                  {r.country} · <span className="capitalize">{r.modality ?? "—"}</span> · {r.branch || "—"}
                </p>
                <p className="text-xs text-muted-foreground">
                  Approved {fmt(r.approvedAt)} · {r.daysWaiting ?? "—"} days waiting · Last contact {fmt(r.lastContactAt)}
                </p>
                <p className="text-xs font-medium text-primary">
                  {r.rescheduled && r.agendaAt
                    ? `Rescheduled to ${new Date(r.agendaAt).toLocaleString()}`
                    : r.agendaAt ? `Scheduled ${new Date(r.agendaAt).toLocaleString()}${r.appointmentAt ? ` · ${r.appointmentStatus}` : ""}` : "Not scheduled"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {data?.canAssign ? (
                  <Select value={r.managerId ?? "none"} onValueChange={(v) => void onAssign(r.id, v)}>
                    <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Unassigned</SelectItem>
                      {data.managers.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="text-xs text-muted-foreground">Manager: {r.managerName ?? "Unassigned"}</span>
                )}
                <RescheduleSecondFilter row={r} />
                <Button asChild size="sm">
                  <Link to="/second-filter/$applicationId" params={{ applicationId: r.id }}>Review Candidate</Link>
                </Button>
              </div>
            </div>
          ))}
        </div>
        </>
        )}
        {tab === "done" && (
          <CompletedList
            data={doneData ?? null}
            isLoading={doneLoading}
            error={doneError instanceof Error ? doneError.message : doneError ? "Could not load" : null}
            search={doneSearch}
            onSearch={setDoneSearch}
            decision={doneDecision}
            onDecision={setDoneDecision}
          />
        )}
      </div>
    </main>
  );
}

function decisionTone(decision: string | null) {
  switch (decision) {
    case "Approved for Training":
      return "bg-success/15 text-success";
    case "Retake":
      return "bg-accent text-accent-foreground";
    case "Not Approved":
      return "bg-destructive/10 text-destructive";
    default:
      return "bg-muted text-muted-foreground";
  }
}

type DoneData = {
  rows: {
    applicationId: string;
    attemptNumber: number;
    fullName: string;
    country: string;
    modality: string | null;
    decision: string | null;
    decidedAt: string | null;
    managerName: string | null;
    isRetake: boolean;
  }[];
} | null;

function CompletedList({
  data,
  isLoading,
  error,
  search,
  onSearch,
  decision,
  onDecision,
}: {
  data: DoneData;
  isLoading: boolean;
  error: string | null;
  search: string;
  onSearch: (v: string) => void;
  decision: string;
  onDecision: (v: string) => void;
}) {
  const rows = (data?.rows ?? []).filter(
    (r) =>
      (decision === ALL || r.decision === decision) &&
      (!search || r.fullName.toLowerCase().includes(search.toLowerCase())),
  );
  const dt = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
  return (
    <div className="space-y-3">
      <div className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label className="text-xs">Search candidate</Label>
          <Input type="search" placeholder="Name…" value={search} onChange={(e) => onSearch(e.target.value)} />
        </div>
        <F
          label="Final decision"
          value={decision}
          onChange={onDecision}
          options={[
            ["Approved for Training", "Approved for Training"],
            ["Retake", "Retake"],
            ["Not Approved", "Not Approved"],
            ["No Show", "No Show"],
          ]}
        />
        <div className="flex items-end">
          <p className="text-xs text-muted-foreground">
            {rows.length} of {data?.rows.length ?? 0} interviews · most recent 300 shown
          </p>
        </div>
      </div>
      {error && <p className="rounded-xl bg-destructive/10 p-4 text-sm text-destructive">{error}</p>}
      {isLoading && <Skeleton className="h-40 w-full rounded-2xl" />}
      {data && rows.length === 0 && (
        <p className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          No completed Manager interviews match these filters.
        </p>
      )}
      <div className="divide-y divide-border rounded-2xl border border-border bg-card">
        {rows.map((r) => (
          <div key={`${r.applicationId}-${r.attemptNumber}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0 space-y-0.5">
              <p className="flex flex-wrap items-center gap-2 font-semibold">
                {r.fullName}
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${decisionTone(r.decision)}`}>{r.decision ?? "—"}</span>
                {r.isRetake && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold uppercase text-accent-foreground">Retake</span>}
              </p>
              <p className="text-sm text-muted-foreground">
                {r.country} · <span className="capitalize">{r.modality ?? "—"}</span> · Manager: {r.managerName ?? "—"}
              </p>
              <p className="text-xs text-muted-foreground">Finished {dt(r.decidedAt)} · Attempt {r.attemptNumber}</p>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link to="/second-filter/$applicationId" params={{ applicationId: r.applicationId }}>View interview</Link>
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

function F({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>All</SelectItem>
          {options.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

type AgendaRow = { id: string; fullName: string; country: string; modality: string | null; managerId: string | null; agendaAt: string | null };

function Agenda({ rows, managers }: { rows: AgendaRow[]; managers: { id: string; name: string }[] }) {
  const now = new Date();
  const todayKey = now.toDateString();
  const items = rows
    .filter((r) => r.agendaAt && new Date(r.agendaAt).getTime() >= now.getTime() - 2 * 3600_000)
    .sort((a, b) => a.agendaAt!.localeCompare(b.agendaAt!));
  const groups = [
    ...managers.map((m) => ({ id: m.id, name: m.name })),
    { id: "none", name: "Unassigned" },
  ]
    .map((g) => ({ ...g, list: items.filter((r) => (r.managerId ?? "none") === g.id) }))
    .filter((g) => g.list.length);
  const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const dateTime = (iso: string) =>
    new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <div>
        <h2 className="text-lg font-semibold">Agenda — Second Filters</h2>
        <p className="text-xs text-muted-foreground">Today with time, upcoming with date and time, by Manager.</p>
      </div>
      {groups.length === 0 && <p className="text-sm text-muted-foreground">No second filters scheduled.</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {groups.map((g) => {
          const today = g.list.filter((r) => new Date(r.agendaAt!).toDateString() === todayKey);
          const next = g.list.filter((r) => new Date(r.agendaAt!).toDateString() !== todayKey);
          return (
            <div key={g.id} className="space-y-2 rounded-xl border border-border p-3">
              <p className="font-semibold">{g.name}</p>
              <div>
                <p className="text-xs font-bold uppercase text-primary">Today</p>
                {today.length === 0 ? <p className="text-xs text-muted-foreground">—</p> : today.map((r) => (
                  <AgendaItem key={r.id} r={r} when={time(r.agendaAt!)} />
                ))}
              </div>
              <div>
                <p className="text-xs font-bold uppercase text-muted-foreground">Upcoming</p>
                {next.length === 0 ? <p className="text-xs text-muted-foreground">—</p> : next.map((r) => (
                  <AgendaItem key={r.id} r={r} when={dateTime(r.agendaAt!)} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function AgendaItem({ r, when }: { r: AgendaRow; when: string }) {
  return (
    <Link to="/second-filter/$applicationId" params={{ applicationId: r.id }} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-sm hover:bg-secondary">
      <span className="font-medium tabular-nums">{when}</span>
      <span className="truncate text-right">{r.fullName} <span className="text-xs capitalize text-muted-foreground">· {r.modality ?? r.country}</span></span>
    </Link>
  );
}
