import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listBonuses, setCertificationDate, setInstallmentState, type BonusRow } from "@/lib/bonuses.functions";
import { BONUS_EDITABLE_STATUSES, BONUS_LOST_STATUSES, INSTALLMENT_STATES, INSTALLMENT_STATE_LABELS, bonusStatusLabel, isDueAtCutoff, nextCutoff, type InstallmentState } from "@/lib/bonuses";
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
const cell = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

function BonusesPage() {
  const qc = useQueryClient();
  const list = useServerFn(listBonuses);
  const saveDate = useServerFn(setCertificationDate);
  const saveTraining = useServerFn(updateTrainingRow);
  const saveInstallment = useServerFn(setInstallmentState);
  const { data, isPending } = useQuery({ queryKey: ["bonuses"], queryFn: () => list() });
  const [q, setQ] = useState("");
  const today = todaySv();
  const cutoff = nextCutoff(today);

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data ?? []).filter((r) => !t || `${r.beneficiary} ${r.candidate}`.toLowerCase().includes(t));
  }, [data, q]);
  const due = (data ?? []).flatMap((r) => r.installments.filter((i) => isDueAtCutoff(i, cutoff)).map((i) => ({ r, i })));
  const missing = (data ?? []).filter((r) => r.trainingStatus === "CERTIFIED" && !r.certifiedOn);

  function exportCsv() {
    const head = ["Tipo", "Beneficiario", "Candidato", "País", "Modalidad", "Inicio de Training", "Estado en Training", "Certificó", "Total", "Cuota", "Mes", "Monto", "Fecha de pago", "Estado de la cuota", "Estado"];
    const lines = rows.flatMap((r) => (r.installments.length ? r.installments : [null]).map((i) =>
      [r.kind, r.beneficiary, r.candidate, r.country, r.modality, r.trainingStart ?? "", bonusStatusLabel(r.trainingStatus), r.trainingStatus === "CERTIFIED" ? (r.certifiedOn ?? "Falta fecha") : "", r.total, i?.number ?? "", i?.month ?? "", i?.amount ?? "", i?.payOn ?? "", i ? INSTALLMENT_STATE_LABELS[i.state] : "", r.status].map(cell).join(",")));
    const blob = new Blob(["\ufeff" + [head.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `bonos_${today}.csv`; a.click();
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

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-5 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Bonos por pagar</h1>
          <p className="text-sm text-muted-foreground">Todos los aprobados para Training con bono. Los pagos se calculan cuando el Trainer lo marca certificado: certificó del 1 al 15 → corte del 14; del 16 al 31 → corte del 28. Marca cada bono como Reportado, o No aplica si el coach fue desactivado.</p>
        </div>
        <div className="flex gap-2">
          <Input placeholder="Buscar nombre" value={q} onChange={(e) => setQ(e.target.value)} className="w-56" />
          <Button variant="outline" onClick={exportCsv} disabled={!rows.length}><Download /> Descargar Excel (CSV)</Button>
        </div>
      </div>

      <div className="rounded-lg border border-primary/30 bg-primary/5 p-4">
        <p className="flex items-center gap-2 font-medium"><BellRing className="h-4 w-4 text-primary" /> Próximo corte: {fmt(cutoff)} — {due.length} bono(s) por reportar, ${due.reduce((s, d) => s + d.i.amount, 0)}</p>
        {due.length > 0 && <ul className="mt-2 text-sm">{due.map(({ r, i }) => <li key={r.key + i.number}>{r.kind}: <b>{r.beneficiary}</b>{r.kind === "Referido" ? ` (referido ${r.candidate})` : ""} — Bono {i.number} (mes {i.month}), ${i.amount}{i.payOn < cutoff ? <span className="text-destructive"> · atrasado desde el corte del {fmt(i.payOn)}</span> : ""}</li>)}</ul>}
        {missing.length > 0 && <p className="mt-2 text-sm text-destructive">{missing.length} certificado(s) sin fecha de certificación: ponla abajo para calcular sus pagos.</p>}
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
                <tr key={r.key} className="align-top">
                  <td className="p-3">{r.kind}</td>
                  <td className="p-3 font-medium">{r.beneficiary}</td>
                  <td className="p-3">{r.candidate}<p className="text-xs text-muted-foreground">{r.country} · {r.modality || "—"}</p></td>
                  <td className="p-3 whitespace-nowrap">{r.trainingStart ? fmt(r.trainingStart) : "—"}</td>
                  <td className="p-3">
                    {(BONUS_EDITABLE_STATUSES as readonly string[]).includes(r.trainingStatus) ? (
                      <select aria-label={`Estado de ${r.candidate}`} className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={r.trainingStatus} onChange={(e) => void setStatus(r, e.target.value as (typeof BONUS_EDITABLE_STATUSES)[number])}>
                        {BONUS_EDITABLE_STATUSES.map((s) => <option key={s} value={s}>{bonusStatusLabel(s)}</option>)}
                      </select>
                    ) : <span className={r.trainingStatus === "CERTIFIED" ? "rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground" : "text-xs font-medium"}>{bonusStatusLabel(r.trainingStatus)}</span>}
                  </td>
                  <td className="p-3">{r.trainingStatus === "CERTIFIED" ? <Input type="date" aria-label={`Fecha de certificación de ${r.candidate}`} className="h-8 w-40" defaultValue={r.certifiedOn ?? ""} onBlur={(e) => e.target.value && e.target.value !== r.certifiedOn && setDate(r, e.target.value)} /> : <span className="text-muted-foreground">—</span>}</td>
                  <td className="p-3 font-medium">${r.total}</td>
                  <td className="p-3">
                    {BONUS_LOST_STATUSES.includes(r.trainingStatus) ? <span className="text-muted-foreground">No aplica</span> : r.trainingStatus !== "CERTIFIED" ? <span className="text-muted-foreground">Pendiente de certificar</span> : r.installments.length === 0 ? <span className="text-destructive">Falta fecha</span> : r.installments.map((i) => (
                      <div key={i.number} className="flex items-center justify-between gap-3 py-0.5">
                        <span className={`whitespace-nowrap ${i.state !== "pending" ? "text-muted-foreground line-through" : i.payOn < cutoff ? "font-semibold text-destructive" : i.payOn === cutoff ? "font-semibold text-primary" : ""}`}>Bono {i.number} · mes {i.month}: ${i.amount} — {fmt(i.payOn)}</span>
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
