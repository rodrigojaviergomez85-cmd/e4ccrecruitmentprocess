import { UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FILTER_NUMBER } from "@/lib/admon";
import type { NoShowAlert } from "@/lib/admon-board";
import { fmtDay, fmtTime } from "./shared";

/** Shown on every ADMON tab to Recruitment and Generalistas while a second or third-filter no-show waits for a new date. */
export function NoShowBanner({ alerts, names, now, onOpen }: { alerts: NoShowAlert[]; names: Map<string, string>; now: number; onOpen: () => void }) {
  if (alerts.length === 0) return null;
  const today = fmtDay(new Date(now).toISOString());
  return (
    <section role="status" aria-label="Candidatos que no se conectaron" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5">
      <div className="flex min-w-0 items-start gap-2">
        <UserX className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
        <div className="min-w-0 text-sm">
          <p className="font-semibold text-destructive">{alerts.length === 1 ? "1 candidato no se conectó a su entrevista" : `${alerts.length} candidatos no se conectaron a su entrevista`} · por reagendar</p>
          <ul className="mt-0.5 space-y-0.5 text-foreground">
            {alerts.slice(0, 4).map((a) => (
              <li key={`${a.candidateId}-${a.stage}`} className="truncate">
                <span className="font-medium">{a.name}</span> · Filtro {FILTER_NUMBER[a.stage]} con {names.get(a.interviewerId ?? "") ?? "entrevistador sin asignar"}
                {a.scheduledAt ? ` · ${fmtDay(a.scheduledAt) === today ? "hoy" : fmtDay(a.scheduledAt)} ${fmtTime(a.scheduledAt)}` : ""}
              </li>
            ))}
            {alerts.length > 4 && <li className="text-muted-foreground">+{alerts.length - 4} más</li>}
          </ul>
        </div>
      </div>
      <Button size="sm" variant="outline" className="shrink-0" onClick={onOpen}>Ver y reagendar</Button>
    </section>
  );
}
