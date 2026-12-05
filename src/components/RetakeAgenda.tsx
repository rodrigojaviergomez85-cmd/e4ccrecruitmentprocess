import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { RetakeTimeSelect, useRetakeAgenda } from "@/components/RetakeTimeSelect";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { listRetakeAgenda, setRetakeTime } from "@/lib/evaluations.functions";
import {
  RETAKE_HOUR_CAP,
  RETAKE_TZ_LABEL,
  formatRetakeDay,
  formatRetakeSlot,
  formatRetakeTime,
  groupRetakeAgenda,
  retakeHourCount,
} from "@/lib/retake-agenda";

type Row = Awaited<ReturnType<typeof listRetakeAgenda>>["rows"][number];

function SetRetakeTime({ row, today }: { row: Row; today: string }) {
  const save = useServerFn(setRetakeTime);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(row.date ?? "");
  const [time, setTime] = useState(row.time ?? "");
  const [busy, setBusy] = useState(false);
  const unchanged = date === (row.date ?? "") && time === (row.time ?? "");
  const past = Boolean(date) && date < today;

  async function submit() {
    setBusy(true);
    try {
      const r = await save({ data: { evaluationId: row.id, date, time } });
      toast.success(`${row.fullName}: retake on ${formatRetakeSlot(date, time)}`);
      (r.email.ok ? toast.success : toast.error)(r.email.ok ? "Email with the date and time requested; delivery pending confirmation." : r.email.detail);
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the retake time");
    } finally {
      await qc.invalidateQueries({ queryKey: ["retake-agenda"] });
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant={row.time ? "outline" : "default"}
        className="h-8"
        onClick={() => {
          setDate(row.date ?? "");
          setTime(row.time ?? "");
          setOpen(true);
        }}
      >
        <CalendarClock /> {row.time ? "Change time" : "Set time"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{row.time ? "Change retake time" : "Set retake time"}</DialogTitle>
            <DialogDescription>
              {row.fullName}. {row.date && row.time ? `Currently ${formatRetakeSlot(row.date, row.time)}.` : row.date ? `Retake date ${formatRetakeDay(row.date)}, no time yet.` : "No date yet."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`rt-date-${row.id}`} className="text-xs">Retake date</Label>
              <Input id={`rt-date-${row.id}`} type="date" min={today} value={date} onChange={(e) => { setDate(e.target.value); setTime(""); }} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Retake time</Label>
              <RetakeTimeSelect date={date} value={time} onChange={setTime} own={{ date: row.date, time: row.time }} />
            </div>
          </div>
          <p className={past ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
            {past ? "Choose today or a future date." : "Saving sends the candidate one email with the date, time and Zoom link."}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={!date || !time || unchanged || past || busy} onClick={() => void submit()}>
              {busy ? <Loader2 className="animate-spin" /> : <CalendarClock />} Save and email candidate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Entry({ row, today, canEdit, showDate }: { row: Row; today: string; canEdit: boolean; showDate?: boolean }) {
  return (
    <li className="flex flex-col gap-2 px-4 py-2.5 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="w-20 shrink-0 text-sm font-semibold tabular-nums">
          {row.time ? formatRetakeTime(row.time) : showDate && row.date ? row.date.slice(5).split("-").reverse().join("/") : "—"}
        </span>
        <div className="min-w-0">
          <Link to="/candidates/$id" params={{ id: row.applicationId }} className="block truncate text-sm font-semibold hover:underline" title={row.fullName}>
            {row.fullName}
          </Link>
          <p className="truncate text-xs text-muted-foreground">
            {[row.countryCode, row.email, row.phone].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2 pl-[5.75rem] sm:justify-end sm:pl-0">
        {canEdit && <SetRetakeTime row={row} today={today} />}
        <Button asChild size="sm" variant="ghost" className="h-8">
          <Link to="/evaluations/$applicationId" params={{ applicationId: row.applicationId }}>Open</Link>
        </Button>
      </div>
    </li>
  );
}

/** Pending Coaches retakes by day and hour, with the two-per-hour limit visible. */
export function RetakeAgenda() {
  const { data, isLoading, isError, error } = useRetakeAgenda();
  if (isLoading) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (isError || !data)
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
        Could not load the retake agenda: {error instanceof Error ? error.message : "Unknown error"}
      </div>
    );

  const { days, noTime } = groupRetakeAgenda(data.rows);
  const tomorrow = new Date(Date.parse(`${data.today}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const dayLabel = (d: string) => `${d === data.today ? "Today · " : d === tomorrow ? "Tomorrow · " : ""}${formatRetakeDay(d)}`;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Pending retakes from today on · {RETAKE_TZ_LABEL} · maximum {RETAKE_HOUR_CAP} per hour
      </p>

      {noTime.length > 0 && (
        <section className="rounded-xl border border-warning/40 bg-card shadow-sm">
          <h2 className="border-b border-border bg-warning/15 px-4 py-2.5 text-sm font-semibold">
            Time not set yet <span className="font-normal text-muted-foreground">· {noTime.length} · date shown as day/month</span>
          </h2>
          <ul className="divide-y divide-border">
            {noTime.map((r) => <Entry key={r.id} row={r} today={data.today} canEdit={data.canEdit} showDate />)}
          </ul>
        </section>
      )}

      {days.length === 0 && noTime.length === 0 && (
        <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">
          No pending retakes from today on.
        </div>
      )}

      {days.map((day) => (
        <section key={day.date} className="rounded-xl border border-border bg-card shadow-sm">
          <h2 className="border-b border-border bg-secondary px-4 py-2.5 text-sm font-semibold text-secondary-foreground">
            {dayLabel(day.date)}
          </h2>
          {day.hours.map((slot) => {
            const count = Math.max(slot.items.length, retakeHourCount(data.load, day.date, slot.hour));
            const full = count >= RETAKE_HOUR_CAP;
            return (
              <div key={slot.hour} className="border-b border-border last:border-b-0">
                <div className="flex items-center gap-2 bg-muted/40 px-4 py-1.5 text-xs">
                  <span className="font-semibold">{formatRetakeTime(slot.hour)} hour</span>
                  <span className={`rounded-full border px-2 py-0.5 tabular-nums ${full ? "border-destructive/40 bg-destructive/10 text-destructive" : "border-border bg-card text-muted-foreground"}`}>
                    {count}/{RETAKE_HOUR_CAP}{full ? " · Full" : ""}
                  </span>
                  {count > slot.items.length && (
                    <span className="text-muted-foreground">{count - slot.items.length} from another country</span>
                  )}
                </div>
                <ul className="divide-y divide-border">
                  {slot.items.map((r) => <Entry key={r.id} row={r} today={data.today} canEdit={data.canEdit} />)}
                </ul>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
