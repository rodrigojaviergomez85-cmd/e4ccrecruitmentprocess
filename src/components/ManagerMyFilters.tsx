import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { markSecondFilterNoShow } from "@/lib/manager.functions";
import { RescheduleSecondFilter } from "@/components/RescheduleSecondFilter";
import { trainingGroup } from "@/lib/training";

type Row = {
  id: string;
  fullName: string;
  country: string;
  countryCode?: string | null;
  modality: string | null;
  managerId: string | null;
  managerName?: string | null;
  agendaAt: string | null;
};
type Me = { id: string; name: string; isManager: boolean; isAdmin: boolean };

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 19 ? "Good afternoon" : "Good evening";
}

export function ManagerMyFilters({ rows, me, canDecide }: { rows: Row[]; me: Me; canDecide: boolean }) {
  if (!me.isManager && !me.isAdmin) return null;
  const mine = rows.filter((r) => r.agendaAt && (me.isManager ? r.managerId === me.id : true));
  const now = Date.now();
  const todayKey = new Date().toDateString();
  const sorted = [...mine].sort((a, b) => a.agendaAt!.localeCompare(b.agendaAt!));
  const isToday = (r: Row) => new Date(r.agendaAt!).toDateString() === todayKey;
  const today = sorted.filter(isToday);
  const upcoming = sorted.filter((r) => !isToday(r) && new Date(r.agendaAt!).getTime() > now);
  const missed = sorted.filter((r) => !isToday(r) && new Date(r.agendaAt!).getTime() <= now);
  const first = (me.name || "").split(" ")[0];
  return (
    <section className="space-y-4 rounded-2xl border border-primary/30 bg-card p-5">
      <div>
        <h2 className="text-xl font-bold">{greeting()}{first ? `, ${first}` : ""}</h2>
        <p className="text-sm text-muted-foreground">
          {me.isManager ? "These are your pending second filters for today." : "These are today's pending second filters."}
        </p>
      </div>
      <MyList title="Today" rows={today} canDecide={canDecide} timeOnly />
      <MyList title="Upcoming" rows={upcoming} canDecide={false} />
      <MyList title="No-shows / pending close" rows={missed} canDecide={canDecide} danger />
    </section>
  );
}

function MyList({ title, rows, canDecide, timeOnly, danger }: { title: string; rows: Row[]; canDecide: boolean; timeOnly?: boolean; danger?: boolean }) {
  const qc = useQueryClient();
  const noShow = useServerFn(markSecondFilterNoShow);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const when = (iso: string) =>
    timeOnly
      ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
      : new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  async function send(r: Row) {
    if (choice[r.id] !== "noshow") return;
    if (!window.confirm(`Mark ${r.fullName} as No Show and send the email?`)) return;
    setBusy(r.id);
    try {
      await noShow({ data: { applicationId: r.id, appointmentAt: r.agendaAt! } });
      toast.success(`${r.fullName} marked as No Show`);
      await qc.invalidateQueries({ queryKey: ["second-filter"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <p className={`text-xs font-bold uppercase ${danger ? "text-destructive" : "text-primary"}`}>{title} ({rows.length})</p>
      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">—</p>
      ) : (
        <div className="mt-1 divide-y divide-border rounded-xl border border-border">
          {rows.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <span className="font-medium tabular-nums">{when(r.agendaAt!)}</span>{" "}
                <span className="font-semibold">{r.fullName}</span>{" "}
                <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold uppercase text-secondary-foreground">
                  {trainingGroup(r.modality, r.countryCode ?? null)}
                </span>{" "}
                {r.modality === "online" && r.country ? (
                  <span className="text-xs text-muted-foreground">· {r.country}</span>
                ) : null}{" "}
                <span className="text-xs text-muted-foreground">· Manager: {r.managerName || "unassigned"}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <RescheduleSecondFilter row={r} />
                {canDecide && (
                  <>
                    <Select value={choice[r.id] ?? ""} onValueChange={(v) => setChoice({ ...choice, [r.id]: v })}>
                      <SelectTrigger className="h-8 w-32"><SelectValue placeholder="Action…" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="noshow">No Show</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button size="sm" variant="destructive" disabled={choice[r.id] !== "noshow" || busy === r.id} onClick={() => void send(r)}>
                      Send
                    </Button>
                  </>
                )}
                <Button asChild size="sm" variant="outline">
                  <Link to="/second-filter/$applicationId" params={{ applicationId: r.id }}>Open evaluation</Link>
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
