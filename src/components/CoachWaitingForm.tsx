import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCountries } from "@/hooks/useLocations";
import { branchesFor } from "@/lib/branches";
import { WAITING_AVAILABILITY, waitingDetailsSchema } from "@/lib/coach-waiting-list";
import { getInterviewWaitingDefaults, markInterviewWaitingList } from "@/lib/evaluations.functions";

type Defaults = Awaited<ReturnType<typeof getInterviewWaitingDefaults>>["details"];
export function CoachWaitingForm({ applicationId, initial, beforeSave, onSaved }: { applicationId: string; initial?: Defaults; beforeSave?: () => Promise<void>; onSaved: () => void }) {
  const load = useServerFn(getInterviewWaitingDefaults);
  const save = useServerFn(markInterviewWaitingList);
  const qc = useQueryClient();
  const { data: countries = [] } = useCountries();
  const { data, isPending, error } = useQuery({ queryKey: ["waiting-defaults", applicationId], queryFn: () => load({ data: { applicationId } }) });
  const [form, setForm] = useState<Defaults | null>(null);
  useEffect(() => { if (data) setForm(initial ?? data.details); }, [data, initial]);
  const mutation = useMutation({
    mutationFn: async () => {
      const parsed = waitingDetailsSchema.safeParse(form);
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Review the waiting details");
      await beforeSave?.();
      return save({ data: { applicationId, details: parsed.data } });
    },
    onSuccess: async () => {
      await Promise.all(["interview-waiting-list", "waiting-defaults", "interview-agenda", "candidate", "candidates", "second-filter-queue"].map((key) => qc.invalidateQueries({ queryKey: [key] })));
      toast.success("Waiting List saved. No email sent."); onSaved();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (error) return <p className="text-sm text-destructive">{error.message}</p>;
  if (isPending || !form) return <p className="text-sm text-muted-foreground">Loading waiting details…</p>;
  const update = (patch: Partial<Defaults>) => setForm({ ...form, ...patch });
  return <div className="space-y-4" aria-label="Waiting List details">
    <p className="rounded-lg bg-secondary p-3 text-sm">{data?.assessment} · Waiting does not reject the candidate or assign a Training spot. Unfinished evaluations stay pending.</p>
    <fieldset disabled={mutation.isPending} className="space-y-4">
      <div><Label>Availability (select all that apply)</Label><div className="mt-2 flex flex-wrap gap-4">{WAITING_AVAILABILITY.map((v) => <label key={v} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.availability.includes(v)} onChange={(e) => update({ availability: e.target.checked ? [...form.availability, v] : form.availability.filter((x) => x !== v) })} />{v}</label>)}</div></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label>LOB</Label><Select value={form.lob} onValueChange={(lob) => update({ lob, branch: lob === "online" ? "Online" : "" })}><SelectTrigger aria-label="Waiting LOB"><SelectValue placeholder="Select LOB" /></SelectTrigger><SelectContent><SelectItem value="online">Online</SelectItem><SelectItem value="onsite">Onsite</SelectItem></SelectContent></Select></div>
        <div className="space-y-1"><Label>Country</Label><Select value={form.countryCode} onValueChange={(countryCode) => update({ countryCode, branch: form.lob === "online" ? "Online" : "" })}><SelectTrigger aria-label="Waiting country"><SelectValue placeholder="Select country" /></SelectTrigger><SelectContent>{countries.map((c) => <SelectItem key={c.code} value={c.code}>{c.name}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1 sm:col-span-2"><Label>Branch</Label><Select value={form.branch} disabled={!form.countryCode || form.lob === "online"} onValueChange={(branch) => update({ branch })}><SelectTrigger aria-label="Waiting branch"><SelectValue placeholder="Select branch" /></SelectTrigger><SelectContent>{(form.lob === "online" ? ["Online"] : branchesFor(form.countryCode)).map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent></Select></div>
      </div>
      <div className="space-y-1"><Label htmlFor="waiting-reason">Reason for waiting</Label><Input id="waiting-reason" value={form.reason} maxLength={300} onChange={(e) => update({ reason: e.target.value })} /></div>
      <div className="space-y-1"><Label htmlFor="waiting-notes">Notes (optional)</Label><Textarea id="waiting-notes" value={form.notes} maxLength={2000} onChange={(e) => update({ notes: e.target.value })} /></div>
      <p className="text-xs text-muted-foreground">Confirm the saved location and availability. This does not change the original interview answers.</p>
      <Button type="button" disabled={mutation.isPending} onClick={() => mutation.mutate()}>{mutation.isPending ? "Saving…" : "Save to Waiting List"}</Button>
    </fieldset>
  </div>;
}
