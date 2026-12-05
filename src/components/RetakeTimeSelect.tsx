import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listRetakeAgenda } from "@/lib/evaluations.functions";
import {
  RETAKE_HOUR_CAP,
  RETAKE_TIME_OPTIONS,
  RETAKE_TZ_LABEL,
  formatRetakeTime,
  isRetakeDate,
  normalizeRetakeTime,
  retakeHourCount,
  retakeHourKey,
} from "@/lib/retake-agenda";

/** Shared retake agenda (pending retakes and how many share each hour). */
export function useRetakeAgenda(enabled = true) {
  const fn = useServerFn(listRetakeAgenda);
  return useQuery({ queryKey: ["retake-agenda"], queryFn: () => fn(), enabled, refetchInterval: 60000 });
}

/**
 * Time picker for a retake: shows how many retakes each hour already has on the
 * chosen date and blocks the hours that reached the limit.
 */
export function RetakeTimeSelect({
  date,
  value,
  onChange,
  own,
  disabled,
}: {
  date: string;
  value: string;
  onChange: (time: string) => void;
  /** The retake being moved, so it does not count against its own hour. */
  own?: { date: string | null; time: string | null } | null | undefined;
  disabled?: boolean | undefined;
}) {
  const { data } = useRetakeAgenda();
  const load = data?.load ?? {};
  const ownKey = own?.date && normalizeRetakeTime(own.time) ? retakeHourKey(own.date, own.time!) : null;
  const taken = (time: string) =>
    isRetakeDate(date) ? Math.max(0, retakeHourCount(load, date, time) - (ownKey === retakeHourKey(date, time) ? 1 : 0)) : 0;
  const current = normalizeRetakeTime(value) ?? "";
  const options = current && !RETAKE_TIME_OPTIONS.includes(current) ? [...RETAKE_TIME_OPTIONS, current].sort() : RETAKE_TIME_OPTIONS;

  return (
    <div className="space-y-1">
      <Select value={current} onValueChange={onChange} disabled={disabled || !isRetakeDate(date)}>
        <SelectTrigger aria-label="Retake time">
          <SelectValue placeholder={isRetakeDate(date) ? "Choose the time" : "Choose the date first"} />
        </SelectTrigger>
        <SelectContent>
          {options.map((t) => {
            const n = taken(t);
            const full = n >= RETAKE_HOUR_CAP;
            return (
              <SelectItem key={t} value={t} disabled={full && t !== current}>
                {formatRetakeTime(t)} · {full ? "Full" : `${n} of ${RETAKE_HOUR_CAP} booked`}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">
        {RETAKE_TZ_LABEL} · maximum {RETAKE_HOUR_CAP} retakes per hour · sent to the candidate by email
      </p>
    </div>
  );
}
