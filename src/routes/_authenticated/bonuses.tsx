import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Download, Loader2, RotateCcw, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listBonuses, setBonusRemoved, setCertificationDate, setInstallmentState, type BonusRow } from "@/lib/bonuses.functions";
import { BONUS_EDITABLE_STATUSES, BONUS_LOST_STATUSES, INSTALLMENT_STATES, INSTALLMENT_STATE_LABELS, bonusStatusLabel, formatPayrollName, isDueAtCutoff, nextCutoff, payrollRowsForCutoff, type InstallmentState } from "@/lib/bonuses";
import { updateTrainingRow } from "@/lib/training.functions";

export const Route = createFileRoute("/_authenticated/bonuses")({
  head: () => ({
    meta: [
      { title: "E4CC — Bonos por pagar" },
      { name: "description", content: "Hiring bonus y bonos de referidos con cuotas y fechas de pago por corte." },
      { property: "og:title", content: "E4CC — Bonos por pagar" },
      { property: "og:description", content: "Cuotas de bonos y fechas de corte 14 y 28." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BonusesPage,
});

const todaySv = () => new Date(Date.now() - 6 * 3600_000).toISOString().slice(0, 10);
const fmt = (d: string) => { const [y, m, day] = d.split("-"); return `${day}/${m}/${y}`; };
const fmtIso = (iso: string) => fmt(iso.slice(0, 10));
const cell = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

function BonusesPage() {
  const qc = useQueryClient();
  const list = useServerFn(listBonuses);
  const saveDate = useServerFn(setCertificationDate);
  const saveTraining = useServerFn(updateTrainingRow);
  const saveInstallment = useServerFn(setInstallmentState);
  const saveRemoved = useServerFn(setBonusRemoved);
  const { data, isPending } = useQuery({ queryKey: ["bonuses"], queryFn: () => list() });
  const [q, setQ] = useState("");
  const [view, setView] = useState<"active" | "removed" | "all">("active");
  const today = todaySv();
  const cutoff = nextCutoff(today);

  const activeCount = (data ?? []).filter((r) => !r.removed).length;
  const removedCount = (data ?? []).filter((r) => r.removed).length;
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data ?? []).filter((r) => {
      if (view === "active" && r.removed) return false;
      if (view === "removed" && !r.removed) return false;
      return !t || `${r.beneficiary} ${r.candidate}`.toLowerCase().includes(t);
    });
  }, [data, q, view]);
  const due = (data ?? []).flatMap((r) => r.installments.filter((i) => isDueAtCutoff(i, cutoff, r.removed)).map((i) => ({ r, i })));
  const missing = (data ?? []).filter((r) => !r.removed && r.trainingStatus === "CERTIFIED" && !r.certifiedOn);
  const payrollRows = useMemo(() => payrollRowsForCutoff(data ?? [], cutoff), [data, cutoff]);

  function exportCsv() {
    const head = ["Tipo", "Empleado (Apellidos, Nombres)", "Beneficiario", "Candidato", "País", "Modalidad", "Inicio de Training", "Estado en Training", "Certificó", "Activo", "Total", "Cuota", "Mes", "Monto", "Fecha de pago", "Estado de la cuota", "Reportado el", "Pagado el", "Estado"];
    const lines = rows.flatMap((r) => (r.installments.length ? r.installments : [null]).map((i) =>
      [r.kind, formatPayrollName(r.beneficiary), r.beneficiary, r.candidate, r.country, r.modality, r.trainingStart ?? "", bonusStatusLabel(r.trainingStatus), r.trainingStatus === "CERTIFIED" ? (r.certifiedOn ?? "Falta fecha") : "", r.removed ? "Removido (inactivo)" : "Activo", r.total, i?.number ?? "", i?.month ?? "", i?.amount ?? "", i?.payOn ?? "", i ? INSTALLMENT_STATE_LABELS[i.state] : "", i?.reportedAt ? fmtIso(i.reportedAt) : "", i?.paidAt ? fmtIso(i.paidAt) : "", r.status].map(cell).join(",")));
    const blob = new Blob(["\ufeff" + [head.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `bonos_${today}.csv`; a.click();
  }

  function exportPayrollCsv() {
    const head = ["Empleado (Apellidos, Nombres)", "Nombre completo", "Tipo", "Candidato", "País", "Modalidad", "Cuota", "Mes", "Monto", "Fecha de pago", "Corte", "Estado"];
    const lines = payrollRows.map((p) =>
      [p.payrollName, p.fullName, p.kind, p.candidate, p.country, p.modality, `Bono ${p.installment}`, p.month, p.amount, p.payOn, p.cutoff, p.state].map(cell).join(","),
    );
    const blob = new Blob(["\ufeff" + [head.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `planilla_bonos_${cutoff}.csv`; a.click();
  }

  async function setDate(r: BonusRow, date: string) {
    try { await saveDate({ data: { applicationId: r.applicationId, date } }); toast.success("Fecha de certificación guardada"); await qc.invalidateQueries({ queryKey: ["bonuses"] }); }
    catch (e) { toast.error((e as Error).message); }
  }

  async function setStatus(r: BonusRow, status: (typeof BONUS_EDITABLE_STATUSES)[number]) {
    try {
      await saveTraining({ data: { applicationId: r.applicationId, status } });
      toast.success("Estado guardado; también se actualizó en Training");
      await Promise.all([qc.invalidateQueries({ queryKey: ["bonuses"] }), qc.invalidateQueries({ queryKey: ["training-roster"] })]);
    } catch (e) { toast.error((e as Error).message); }
  }

  async function setInstallment(r: BonusRow, installment: number, state: InstallmentState) {
    try {
      await saveInstallment({ data: { bonusKey: r.key, applicationId: r.applicationId, installment, state } });
      toast.success(`Bono ${installment}: ${INSTALLMENT_STATE_LABELS[state]}`);
      await qc.invalidateQueries({ queryKey: ["bonuses"] });
    } catch (e) { toast.error((e as Error).message); }
  }

  async function toggleRemoved(r: BonusRow, removed: boolean) {
    try {
      await saveRemoved({ data: { bonusKey: r.key, applicationId: r.applicationId, removed } });
      toast.success(removed ? "Bono marcado como removido (ya no está activo)" : "Bono reactivado");
      await qc.invalidateQueries({ queryKey: ["bonuses"] });
    } catch (e) { toast.error((e as Error).message); }
  }

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-5 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Bonos por pagar</h1>
          <p className="text-sm text-muted-foreground">Aprobados para Training con bono. Certificó del 1 al 15 → corte del 14; del 16 al 31 → corte del 28. Marca cada cuota como Reportado a planilla o Pagado, o remueve el bono si ya no está activo.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Input placeholder="Buscar nombre" value={q} onChange={(e) => setQ(e.target.value)} className="w-56" />
          <Button variant="outline" onClick={exportPayrollCsv} disabled={!payrollRows.length}><Download /> Planilla corte {fmt(cutoff)}</Button>
          <Button variant="outline" onClick={exportCsv} disabled={!rows.length}><Download /> Descargar Excel (CSV)</Button>
        </div>
      </div>

      <div className="rounded-lg border border-primary/30 bg-primary/5 p-4">
        <p className="flex items-center gap-2 font-medium"><BellRing className="h-4 w-4 text-primary" /> Próximo corte: {fmt(cutoff)} — {due.length} bono(s) por reportar, ${due.reduce((s, d) => s + d.i.amount, 0)}</p>
        {due.length > 0 && <ul className="mt-2 text-sm">{due.map(({ r, i }) => <li key={r.key + i.number}>{r.kind}: <b>{r.beneficiary}</b>{r.kind === "Referido" ? ` (referido ${r.candidate})` : ""} — Bono {i.number} (mes {i.month}), ${i.amount}{i.payOn < cutoff ? <span className="text-destructive"> · atrasado desde el corte del {fmt(i.payOn)}</span> : ""}</li>)}</ul>}
        {missing.length > 0 && <p className="mt-2 text-sm text-destructive">{missing.length} certificado(s) sin fecha de certificación: ponla abajo para calcular sus pagos.</p>}
      </div>

      <div className="flex flex-wrap gap-2">
        {([
          ["active", `Activos (${activeCount})`],
          ["removed", `Removidos (${removedCount})`],
          ["all", `Todos (${activeCount + removedCount})`],
        ] as const).map(([key, label]) => (
          <Button key={key} size="sm" variant={view === key ? "default" : "outline"} onClick={() => setView(key)}>
            {label}
          </Button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-lg border bg-card">
        {isPending ? <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          : rows.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">No hay candidatos con bono.</p>
          : (
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-3">Tipo</th><th className="p-3">Beneficiario</th><th className="p-3">Candidato</th><th className="p-3">Inicio de Training</th><th className="p-3">Estado</th><th className="p-3">Certificó</th><th className="p-3">Total</th><th className="p-3">Cuotas</th></tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.key} className={`align-top ${r.removed ? "bg-muted/30 text-muted-foreground" : ""}`}>
                  <td className="p-3">{r.kind}</td>
                  <td className="p-3 font-medium">
                    {r.beneficiary}
                    <p className="text-xs font-normal text-muted-foreground">{formatPayrollName(r.beneficiary)}</p>
                  </td>
                  <td className="p-3">{r.candidate}<p className="text-xs text-muted-foreground">{r.country} · {r.modality || "—"}</p></td>
                  <td className="p-3 whitespace-nowrap">{r.trainingStart ? fmt(r.trainingStart) : "—"}</td>
                  <td className="p-3 space-y-1.5">
                    {r.removed ? (
                      <span className="inline-block rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">Removido — inactivo</span>
                    ) : (BONUS_EDITABLE_STATUSES as readonly string[]).includes(r.trainingStatus) ? (
                      <select aria-label={`Estado de ${r.candidate}`} className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={r.trainingStatus} onChange={(e) => void setStatus(r, e.target.value as (typeof BONUS_EDITABLE_STATUSES)[number])}>
                        {BONUS_EDITABLE_STATUSES.map((s) => <option key={s} value={s}>{bonusStatusLabel(s)}</option>)}
                      </select>
                    ) : <span className={r.trainingStatus === "CERTIFIED" ? "inline-block rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground" : "inline-block text-xs font-medium"}>{bonusStatusLabel(r.trainingStatus)}</span>}
                    <div>
                      {r.removed ? (
                        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => void toggleRemoved(r, false)}>
                          <RotateCcw className="mr-1 h-3 w-3" /> Reactivar
                        </Button>
                      ) : (
                        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive" onClick={() => void toggleRemoved(r, true)}>
                          <UserX className="mr-1 h-3 w-3" /> Removido (inactivo)
                        </Button>
                      )}
                    </div>
                  </td>
                  <td className="p-3">{!r.removed && r.trainingStatus === "CERTIFIED" ? <Input type="date" aria-label={`Fecha de certificación de ${r.candidate}`} className="h-8 w-40" defaultValue={r.certifiedOn ?? ""} onBlur={(e) => e.target.value && e.target.value !== r.certifiedOn && setDate(r, e.target.value)} /> : <span className="text-muted-foreground">{r.certifiedOn ? fmt(r.certifiedOn) : "—"}</span>}</td>
                  <td className="p-3 font-medium">${r.total}</td>
                  <td className="p-3">
                    {r.removed ? <span className="text-muted-foreground">No aplica (removido{r.removedAt ? ` el ${fmtIso(r.removedAt)}` : ""})</span> : BONUS_LOST_STATUSES.includes(r.trainingStatus) ? <span className="text-muted-foreground">No aplica</span> : r.trainingStatus !== "CERTIFIED" ? <span className="text-muted-foreground">Pendiente de certificar</span> : r.installments.length === 0 ? <span className="text-destructive">Falta fecha</span> : r.installments.map((i) => (
                      <div key={i.number} className="flex items-center justify-between gap-3 py-0.5">
                        <div>
                          <span className={`whitespace-nowrap ${i.state !== "pending" ? "text-muted-foreground line-through" : i.payOn < cutoff ? "font-semibold text-destructive" : i.payOn === cutoff ? "font-semibold text-primary" : ""}`}>Bono {i.number} · mes {i.month}: ${i.amount} — {fmt(i.payOn)}</span>
                          {i.state === "reported" && i.reportedAt && <p className="text-xs text-muted-foreground">Reportado el {fmtIso(i.reportedAt)}</p>}
                          {i.state === "paid" && i.paidAt && <p className="text-xs text-muted-foreground">Pagado el {fmtIso(i.paidAt)}</p>}
                        </div>
                        <select aria-label={`Bono ${i.number} de ${r.beneficiary} por ${r.candidate}`} className="h-8 w-56 rounded-md border border-input bg-background px-2 text-xs" value={i.state} onChange={(e) => void setInstallment(r, i.number, e.target.value as InstallmentState)}>
                          {INSTALLMENT_STATES.map((st) => <option key={st} value={st}>{INSTALLMENT_STATE_LABELS[st]}</option>)}
                        </select>
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </main>
  );
}
