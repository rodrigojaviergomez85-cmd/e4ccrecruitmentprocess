import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Lock, LockOpen, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  createManagerRequisition,
  deleteManagerRequisition,
  listManagerRequisitions,
  setManagerRequisitionStatus,
  type ManagerRequisitionRow,
} from "@/lib/requisitions.functions";
import {
  COUNTRY_LABELS,
  LOB_GROUP_COUNTRY,
  REQUISITION_CONTRACT_TYPES,
  REQUISITION_CURRENCIES,
  REQUISITION_LOB_GROUPS,
  REQUISITION_PRIORITIES,
  REQUISITION_REASONS,
  REQUISITION_SHIFTS,
  requisitionBranches,
  requisitionCountry,
  type RequisitionLobGroup,
} from "@/lib/requisitions";

export const Route = createFileRoute("/_authenticated/requisitions")({
  head: () => ({
    meta: [
      { title: "E4CC — Requisiciones de gerentes" },
      { name: "description", content: "Los gerentes registran cupos con país, sucursal, jornada, salario, plaza y Training." },
      { property: "og:title", content: "E4CC — Requisiciones de gerentes" },
      { property: "og:description", content: "Cupos abiertos por país, sucursal, jornada, salario y tipo de plaza." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RequisitionsPage,
});

const emptyForm = {
  lobGroup: "NICARAGUA" as RequisitionLobGroup,
  countryCode: "NI",
  branch: "",
  location: "",
  shift: "FULL TIME",
  workSchedule: "",
  salary: "",
  currency: "USD",
  trainingBranch: "",
  trainingSchedule: "",
  contractType: "PLAZA FIJA",
  spots: "1",
  priority: "MEDIA",
  deadline: "",
  reason: "REEMPLAZO",
  comments: "",
};

const fmtDate = (d: string | null) => {
  if (!d) return "—";
  const [y, m, day] = d.slice(0, 10).split("-");
  return `${day}/${m}/${y}`;
};

type Option = { value: string; label: string };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="space-y-1.5">
      <span className="block text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Picker({ label, value, options, onChange }: { label: string; value: string; options: readonly Option[]; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function RequisitionsPage() {
  const qc = useQueryClient();
  const list = useServerFn(listManagerRequisitions);
  const create = useServerFn(createManagerRequisition);
  const setStatus = useServerFn(setManagerRequisitionStatus);
  const remove = useServerFn(deleteManagerRequisition);
  const { data, isPending } = useQuery({ queryKey: ["manager-requisitions"], queryFn: () => list() });

  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [countryFilter, setCountryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("ABIERTA");
  const [q, setQ] = useState("");

  const rows = data?.rows ?? [];
  const canManage = data?.canManage ?? false;
  const branches = requisitionBranches(form.lobGroup, form.countryCode);
  const country = requisitionCountry(form.lobGroup, form.countryCode);

  const visible = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (countryFilter !== "all" && r.countryCode !== countryFilter) return false;
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      return !t || `${r.branch} ${r.location} ${r.trainingBranch} ${r.comments}`.toLowerCase().includes(t);
    });
  }, [rows, countryFilter, statusFilter, q]);

  const openCount = rows.filter((r) => r.status === "ABIERTA").length;
  const spotCount = rows.filter((r) => r.status === "ABIERTA").reduce((s, r) => s + r.spots, 0);

  function set<K extends keyof typeof emptyForm>(key: K, value: (typeof emptyForm)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function pickLob(group: RequisitionLobGroup) {
    setForm((f) => ({ ...f, lobGroup: group, countryCode: LOB_GROUP_COUNTRY[group] ?? f.countryCode, branch: "" }));
  }

  async function submit() {
    setSaving(true);
    try {
      await create({
        data: {
          lobGroup: form.lobGroup,
          countryCode: form.countryCode,
          branch: form.branch,
          location: form.location,
          shift: form.shift,
          workSchedule: form.workSchedule,
          salary: form.salary.trim() === "" ? null : Number(form.salary),
          currency: form.currency,
          trainingBranch: form.trainingBranch,
          trainingSchedule: form.trainingSchedule,
          contractType: form.contractType,
          spots: Number(form.spots),
          priority: form.priority,
          deadline: form.deadline || null,
          reason: form.reason,
          comments: form.comments,
        },
      });
      toast.success("Requisición guardada");
      setForm((f) => ({ ...emptyForm, lobGroup: f.lobGroup, countryCode: f.countryCode }));
      await qc.invalidateQueries({ queryKey: ["manager-requisitions"] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(r: ManagerRequisitionRow) {
    const next = r.status === "ABIERTA" ? "CERRADA" : "ABIERTA";
    try {
      await setStatus({ data: { id: r.id, status: next } });
      toast.success(next === "CERRADA" ? "Requisición cerrada" : "Requisición reabierta");
      await qc.invalidateQueries({ queryKey: ["manager-requisitions"] });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function drop(r: ManagerRequisitionRow) {
    try {
      await remove({ data: { id: r.id } });
      toast.success("Requisición eliminada");
      await qc.invalidateQueries({ queryKey: ["manager-requisitions"] });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-5 py-8">
      <div>
        <h1 className="text-2xl font-semibold">Requisiciones de gerentes</h1>
        <p className="text-sm text-muted-foreground">
          Los gerentes registran aquí los cupos que necesitan. Reclutamiento los ve con sus condiciones antes de llenarlos.
        </p>
      </div>

      <div className="rounded-lg border bg-card p-5">
        <h2 className="mb-4 flex items-center gap-2 font-medium">
          <Plus className="h-4 w-4 text-primary" /> Nueva requisición
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Picker
            label="LOB"
            value={form.lobGroup}
            options={REQUISITION_LOB_GROUPS.map((g) => ({ value: g, label: g }))}
            onChange={(v) => pickLob(v as RequisitionLobGroup)}
          />
          <Picker
            label="País"
            value={country}
            options={Object.entries(COUNTRY_LABELS).map(([value, label]) => ({ value, label }))}
            onChange={(v) => setForm((f) => ({ ...f, countryCode: v, branch: "" }))}
          />
          <Picker
            label="Sucursal de trabajo"
            value={form.branch}
            options={branches.map((b) => ({ value: b, label: b }))}
            onChange={(v) => set("branch", v)}
          />
          <Field label="Lugar o dirección">
            <Input value={form.location} onChange={(e) => set("location", e.target.value)} placeholder="Ej. Carretera a Masaya km 12" />
          </Field>
          <Picker
            label="Jornada"
            value={form.shift}
            options={REQUISITION_SHIFTS.map((s) => ({ value: s, label: s }))}
            onChange={(v) => set("shift", v)}
          />
          <Field label="Horario de trabajo">
            <Input value={form.workSchedule} onChange={(e) => set("workSchedule", e.target.value)} placeholder="Ej. 8:00 a 17:00" />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Salario">
              <Input type="number" min="0" step="0.01" value={form.salary} onChange={(e) => set("salary", e.target.value)} placeholder="0.00" />
            </Field>
            <Picker
              label="Moneda"
              value={form.currency}
              options={REQUISITION_CURRENCIES.map((c) => ({ value: c, label: c }))}
              onChange={(v) => set("currency", v)}
            />
          </div>
          <Picker
            label="Sucursal de Training"
            value={form.trainingBranch}
            options={branches.map((b) => ({ value: b, label: b }))}
            onChange={(v) => set("trainingBranch", v)}
          />
          <Field label="Horario de Training">
            <Input value={form.trainingSchedule} onChange={(e) => set("trainingSchedule", e.target.value)} placeholder="Ej. 9:00 a 13:00" />
          </Field>
          <Picker
            label="Tipo de plaza"
            value={form.contractType}
            options={REQUISITION_CONTRACT_TYPES.map((c) => ({ value: c, label: c }))}
            onChange={(v) => set("contractType", v)}
          />
          <Field label="Cupos">
            <Input type="number" min="1" max="200" value={form.spots} onChange={(e) => set("spots", e.target.value)} />
          </Field>
          <Picker
            label="Prioridad"
            value={form.priority}
            options={REQUISITION_PRIORITIES.map((p) => ({ value: p, label: p }))}
            onChange={(v) => set("priority", v)}
          />
          <Field label="Fecha límite">
            <Input type="date" value={form.deadline} onChange={(e) => set("deadline", e.target.value)} />
          </Field>
          <Picker
            label="Motivo"
            value={form.reason}
            options={REQUISITION_REASONS.map((r) => ({ value: r, label: r }))}
            onChange={(v) => set("reason", v)}
          />
          <div className="sm:col-span-2 lg:col-span-4">
            <Field label="Comentarios">
              <Textarea rows={2} value={form.comments} onChange={(e) => set("comments", e.target.value)} placeholder="Cualquier detalle que Reclutamiento deba saber" />
            </Field>
          </div>
        </div>
        <div className="mt-4 flex justify-end">
          <Button onClick={() => void submit()} disabled={saving || !canManage}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
            Guardar requisición
          </Button>
        </div>
        {!canManage && (
          <p className="mt-2 text-right text-xs text-muted-foreground">
            Puedes ver las requisiciones, pero solo los gerentes y los administradores las agregan o cierran.
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Picker
            label="País"
            value={countryFilter}
            options={[{ value: "all", label: "Todos" }, ...Object.entries(COUNTRY_LABELS).map(([value, label]) => ({ value, label }))]}
            onChange={setCountryFilter}
          />
          <Picker
            label="Estado"
            value={statusFilter}
            options={[{ value: "all", label: "Todos" }, { value: "ABIERTA", label: "Abiertas" }, { value: "CERRADA", label: "Cerradas" }]}
            onChange={setStatusFilter}
          />
          <Field label="Buscar">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sucursal, lugar, comentario" className="w-56" />
          </Field>
        </div>
        <p className="text-sm text-muted-foreground">
          {openCount} abierta(s) · {spotCount} cupo(s) por llenar
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border bg-card">
        {isPending ? (
          <div className="flex justify-center p-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : visible.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">No hay requisiciones con estos filtros.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-3">País / Sucursal</th>
                <th className="p-3">Lugar</th>
                <th className="p-3">Jornada</th>
                <th className="p-3">Salario</th>
                <th className="p-3">Plaza</th>
                <th className="p-3">Cupos</th>
                <th className="p-3">Prioridad</th>
                <th className="p-3">Límite</th>
                <th className="p-3">Training</th>
                <th className="p-3">Estado</th>
                {canManage && <th className="p-3">Acciones</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {visible.map((r) => (
                <tr key={r.id} className={r.status === "CERRADA" ? "bg-muted/30 text-muted-foreground" : "align-top"}>
                  <td className="p-3">
                    <span className="font-medium">{r.branch}</span>
                    <p className="text-xs text-muted-foreground">
                      {COUNTRY_LABELS[r.countryCode] ?? r.countryCode} · {r.lobGroup}
                    </p>
                  </td>
                  <td className="p-3">{r.location || "—"}</td>
                  <td className="p-3 whitespace-nowrap">
                    {r.shift}
                    {r.workSchedule && <p className="text-xs text-muted-foreground">{r.workSchedule}</p>}
                  </td>
                  <td className="p-3 whitespace-nowrap">{r.salary === null ? "—" : `${r.currency} ${r.salary.toFixed(2)}`}</td>
                  <td className="p-3 whitespace-nowrap">{r.contractType}</td>
                  <td className="p-3 text-center font-medium">{r.spots}</td>
                  <td className="p-3 whitespace-nowrap">{r.priority}</td>
                  <td className="p-3 whitespace-nowrap">{fmtDate(r.deadline)}</td>
                  <td className="p-3">
                    {r.trainingBranch || "—"}
                    {r.trainingSchedule && <p className="text-xs text-muted-foreground">{r.trainingSchedule}</p>}
                  </td>
                  <td className="p-3 whitespace-nowrap">
                    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium ${r.status === "ABIERTA" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                      {r.status}
                    </span>
                    <p className="mt-1 text-xs text-muted-foreground">{r.createdByName || r.reason}</p>
                  </td>
                  {canManage && (
                    <td className="p-3 whitespace-nowrap">
                      <div className="flex gap-1">
                        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => void toggleStatus(r)}>
                          {r.status === "ABIERTA" ? <><Lock className="mr-1 h-3 w-3" /> Cerrar</> : <><LockOpen className="mr-1 h-3 w-3" /> Reabrir</>}
                        </Button>
                        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive" onClick={() => void drop(r)}>
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </main>
  );
}
