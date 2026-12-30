import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FF_TIMEZONES, ffStartIso } from "@/lib/evaluations";
import { getManagerDayAvailability } from "@/lib/manager.functions";
import { MANAGER_TIME_OPTIONS, managerTimeAvailable } from "@/lib/manager-availability";

export function ManagerTimeSelect({ applicationId, managerId, date, timezone, value, onChange, label = "Manager interview time" }: {
  applicationId: string; managerId: string | null | undefined; date: string; timezone: string;
  value: string; onChange: (time: string) => void; label?: string;
}) {
  const load = useServerFn(getManagerDayAvailability);
  const enabled = Boolean(managerId && /^\d{4}-\d{2}-\d{2}$/.test(date));
  const { data, isFetching, error } = useQuery({
    queryKey: ["manager-availability", managerId, applicationId, date, timezone],
    queryFn: () => load({ data: { applicationId, managerId: managerId!, date, timezone: timezone as (typeof FF_TIMEZONES)[number] } }),
    enabled, refetchInterval: 60000,
  });
  const options = value && !MANAGER_TIME_OPTIONS.includes(value) ? [...MANAGER_TIME_OPTIONS, value].sort() : MANAGER_TIME_OPTIONS;
  const available = (time: string) => Boolean(data && managerTimeAvailable(date, time, timezone, data.durationMinutes, data.busy, Date.now()));
  const currentBusy = Boolean(value && data && !available(value));
  const format = (time: string) => {
    const at = ffStartIso(date || "2027-01-01", time, timezone);
    const [h, m] = time.split(":");
    return at ? `${Number(h) % 12 || 12}:${m} ${Number(h) < 12 ? "AM" : "PM"}` : time;
  };
  return <div className="space-y-1">
    <Select value={value} onValueChange={onChange} disabled={!enabled || !data || isFetching}>
      <SelectTrigger aria-label={label}><SelectValue placeholder={!managerId ? "Choose the Manager first" : !date ? "Choose the date first" : isFetching ? "Checking availability…" : "Choose an available time"} /></SelectTrigger>
      <SelectContent>{options.map((time) => <SelectItem key={time} value={time} disabled={!available(time)}>
        {format(time)} · {available(time) ? "Available" : "Unavailable"}
      </SelectItem>)}</SelectContent>
    </Select>
    {error ? <p role="alert" className="text-xs text-destructive">Could not check availability. Try again before saving.</p>
      : currentBusy ? <p role="alert" className="text-xs text-destructive">This time is unavailable for the selected Manager. Choose another time.</p>
      : <p className="text-xs text-muted-foreground">{data ? `${data.durationMinutes}-minute slot · occupied times are disabled for this Manager only.` : "Choose the Manager and date to see availability."}</p>}
  </div>;
}