import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarSync, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FF_TIMEZONES, defaultFfTimezone, ffStartIso } from "@/lib/evaluations";
import { rescheduleSecondFilter } from "@/lib/manager.functions";
import { rescheduleProblem } from "@/lib/second-filter-reschedule";
import { ManagerTimeSelect } from "@/components/ManagerTimeSelect";

type Row = { id: string; fullName: string; countryCode?: string | null; agendaAt: string | null; managerId?: string | null };

/** Moves a pending second filter to a new date and time and emails the candidate the update. */
export function RescheduleSecondFilter({ row, label = "Reschedule" }: { row: Row; label?: string }) {
  const save = useServerFn(rescheduleSecondFilter);
  const mutation = useMutation({ mutationFn: save });
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [timezone, setTimezone] = useState<string>(defaultFfTimezone(row.countryCode));
  const [busy, setBusy] = useState(false);
  const typed = ffStartIso(date, time, timezone);
  const problem = date && time ? rescheduleProblem(typed, row.agendaAt, Date.now()) : null;
  const current = row.agendaAt
    ? new Date(row.agendaAt).toLocaleString([], { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })
    : null;

  async function submit() {
    if (!typed || problem) return;
    setBusy(true);
    try {
      const r = await mutation.mutateAsync({ data: { applicationId: row.id, date, time, timezone: timezone as (typeof FF_TIMEZONES)[number] } });
      await qc.invalidateQueries({ queryKey: ["second-filter"] });
      await qc.invalidateQueries({ queryKey: ["manager-availability"] });
      toast.success(`${row.fullName}: second filter rescheduled`);
      (r.email.ok ? toast.success : toast.error)(r.email.ok ? "Update email requested; delivery pending confirmation." : r.email.detail);
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not reschedule");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <CalendarSync /> {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reschedule second filter</DialogTitle>
            <DialogDescription>
              {row.fullName}. {current ? `Currently scheduled: ${current} (your local time).` : "No date scheduled yet."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`rs-date-${row.id}`} className="text-xs">New date</Label>
              <Input id={`rs-date-${row.id}`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`rs-time-${row.id}`} className="text-xs">New time</Label>
              <ManagerTimeSelect applicationId={row.id} managerId={row.managerId} date={date} timezone={timezone} value={time} onChange={setTime} label="New time" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs">Time zone</Label>
              <Select value={timezone} onValueChange={setTimezone}>
                <SelectTrigger aria-label="Time zone"><SelectValue /></SelectTrigger>
                <SelectContent>{FF_TIMEZONES.map((tz) => <SelectItem key={tz} value={tz}>{tz}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <p className={problem ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
            {problem ?? "Saving sends the candidate one email with the new date and time."}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={!typed || Boolean(problem) || busy} onClick={() => void submit()}>
              {busy ? <Loader2 className="animate-spin" /> : <CalendarSync />} Reschedule and notify
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
