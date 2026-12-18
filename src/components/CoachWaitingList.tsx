import { useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CoachWaitingForm } from "./CoachWaitingForm";
import { listInterviewWaitingList, resumeInterviewWaitingList } from "@/lib/evaluations.functions";
import { branchesFor, ONSITE_BRANCHES, onsiteLobFor } from "@/lib/branches";
import { WAITING_AVAILABILITY } from "@/lib/coach-waiting-list";
import { useCountries } from "@/hooks/useLocations";

export function CoachWaitingList() {
  const search = useSearch({ from: "/_authenticated/evaluations/" });
  const navigate = useNavigate({ from: "/evaluations/" });
  const page = search.wPage ?? 1;
  const country = search.wCountry ?? "";
  const branch = search.wBranch ?? "";
  const availability = search.wAvailability ?? "";
  const q = search.wQ ?? "";
  const [editing, setEditing] = useState<string | null>(null);
  const load = useServerFn(listInterviewWaitingList);
  const resume = useServerFn(resumeInterviewWaitingList);
  const qc = useQueryClient();
  const { data: countries = [] } = useCountries();
  const { data, isPending, error } = useQuery({ queryKey: ["interview-waiting-list", page, q, country, branch, availability], queryFn: () => load({ data: { page, search: q, country, branch, availability } }) });
  const mutation = useMutation({ mutationFn: (applicationId: string) => resume({ data: { applicationId } }), onSuccess: async () => { await Promise.all(["interview-waiting-list", "interview-agenda", "candidates", "candidate", "second-filter-queue"].map((key) => qc.invalidateQueries({ queryKey: [key] }))); toast.success("Candidate returned to the previous stage. No email sent."); }, onError: (e: Error) => toast.error(e.message) });
  const change = (patch: Partial<typeof search>) => void navigate({ to: ".", search: (prev) => ({ ...prev, wPage: 1, ...patch }), replace: true });
  const options = country ? branchesFor(country) : [...new Set(Object.values(ONSITE_BRANCHES).flat())];
  return <section className="space-y-4" aria-label="Coach Waiting List">
    <div className="flex flex-wrap items-end justify-between gap-2"><div><h2 className="text-lg font-semibold">Waiting List</h2><p className="text-sm text-muted-foreground">Approved and pending candidates · No Training spots reserved</p></div><Badge variant="secondary">{data?.total ?? "…"} candidates</Badge></div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Input aria-label="Search Waiting List" placeholder="Search name or email" maxLength={120} value={q} onChange={(e) => change({ wQ: e.target.value || undefined })} />
      <Select value={country || "all"} onValueChange={(v) => change({ wCountry: v === "all" ? undefined : v, wBranch: undefined })}><SelectTrigger aria-label="Filter waiting country"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All countries</SelectItem>{countries.map((c) => <SelectItem key={c.code} value={c.code}>{c.name}</SelectItem>)}</SelectContent></Select>
      <Select value={branch || "all"} onValueChange={(v) => change({ wBranch: v === "all" ? undefined : v })}><SelectTrigger aria-label="Filter waiting branch"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All branches</SelectItem><SelectItem value="Online">Online</SelectItem>{options.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent></Select>
      <Select value={availability || "all"} onValueChange={(v) => change({ wAvailability: v === "all" ? undefined : v })}><SelectTrigger aria-label="Filter waiting availability"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All availability</SelectItem>{WAITING_AVAILABILITY.map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select>
    </div>
    {isPending ? <p>Loading Waiting List…</p> : error ? <p className="text-destructive">{error.message}</p> : !data?.rows.length ? <p className="rounded-xl border border-dashed bg-card p-8 text-center text-muted-foreground">No candidates match the Waiting List filters.</p> : <div className="overflow-x-auto rounded-xl border bg-card"><table className="w-full text-left text-sm"><thead className="bg-secondary"><tr>{["Full name", "LOB / Country", "Branch", "Availability", "Evaluation", "Entered", "Actions"].map((h) => <th key={h} className="px-3 py-3 font-semibold">{h}</th>)}</tr></thead><tbody>{data.rows.map((r) => <tr key={r.id} className="border-t align-top">
      <td className="min-w-44 px-3 py-3"><Link to="/candidates/$id" params={{ id: r.id }} className="font-semibold hover:underline">{r.fullName}</Link><div className="break-all text-xs text-muted-foreground">{r.email}</div>{r.details?.reason && <p className="mt-1 text-xs">{r.details.reason}</p>}</td>
      <td className="px-3 py-3">{r.details?.lob === "online" ? "ONLINE" : onsiteLobFor(r.details?.countryCode ?? r.countryCode)}<div className="text-xs text-muted-foreground">{countries.find((c) => c.code === (r.details?.countryCode ?? r.countryCode))?.name ?? r.country}</div></td>
      <td className="px-3 py-3">{r.details?.branch ?? "Confirm details"}</td><td className="px-3 py-3">{r.details?.availability.join(" + ") ?? "Not recorded"}</td>
      <td className="px-3 py-3"><Badge variant="secondary" className={r.assessment === "Approved" ? "bg-success/10 text-success" : "bg-warning/15 text-warning-foreground"}>{r.assessment}</Badge></td>
      <td className="whitespace-nowrap px-3 py-3">{r.details ? new Intl.DateTimeFormat("en-GB", { timeZone: "America/El_Salvador" }).format(new Date(r.details.enteredAt)) : "Not recorded"}</td>
      <td className="px-3 py-3"><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => setEditing(r.id)}>Edit details</Button><Button size="sm" variant="outline" asChild><Link to="/evaluations/$applicationId" params={{ applicationId: r.id }}>Open evaluation</Link></Button><Button size="sm" disabled={mutation.isPending} onClick={() => { if (window.confirm(`Return ${r.fullName} to the previous stage?`)) mutation.mutate(r.id); }}>Resume process</Button></div></td>
    </tr>)}</tbody></table></div>}
    <div className="flex items-center justify-end gap-3"><Button variant="outline" size="sm" disabled={page <= 1} onClick={() => change({ wPage: page - 1 })}>Previous</Button><span className="text-sm">Page {page} of {Math.max(1, Math.ceil((data?.total ?? 0) / 25))}</span><Button variant="outline" size="sm" disabled={page * 25 >= (data?.total ?? 0)} onClick={() => change({ wPage: page + 1 })}>Next</Button></div>
    <Dialog open={!!editing} onOpenChange={(v) => { if (!v) setEditing(null); }}><DialogContent className="max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>Waiting List details</DialogTitle></DialogHeader>{editing && <CoachWaitingForm applicationId={editing} onSaved={() => setEditing(null)} />}</DialogContent></Dialog>
  </section>;
}
