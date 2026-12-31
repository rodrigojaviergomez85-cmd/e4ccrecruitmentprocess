import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Check, CheckCircle2, FileUp, Loader2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { appendOnboardingPhotos, onboardingPendingPhotosMessage, onboardingDataEditable, onboardingDocEditable, onboardingEditable, type OnboardingDocState } from "@/lib/onboarding";
import {
  ONBOARDING_FIELDS,
  cleanOnboardingDatos,
  isMaskedValue,
  missingOnboardingFields,
  remainingOnboardingSavedKeys,
  onboardingStepOfField,
  onboardingUploadProblem,
  type OnboardingFieldKey,
} from "@/lib/onboarding-data";
import type { OnboardingForm, OnboardingSaveResult } from "@/lib/onboarding.server";

type ReadyForm = Extract<OnboardingForm, { ready: true }>;
type Value = string | number | null;
export type OnboardingActions = {
  save: (values: Record<string, Value>, enviar: boolean) => Promise<OnboardingSaveResult>;
  upload: (code: string, files: File[]) => Promise<OnboardingSaveResult>;
};

const STEPS = ["Datos personales", "Contacto", "Pago", "Documentos", "Revisar y enviar"] as const;
const DOC_STATUS: Record<string, string> = { pendiente: "Pendiente", recibido: "Recibido", aprobado: "Aprobado", rechazado: "Rechazado: súbelo de nuevo" };
const label = (key: OnboardingFieldKey) => ONBOARDING_FIELDS[key].label;

export function OnboardingWizard({ form, actions }: { form: ReadyForm; actions: OnboardingActions }) {
  const { catalogs } = form;
  const [values, setValues] = useState<Record<string, Value>>(() => {
    const start: Record<string, Value> = { ...form.valores };
    // With no banks in the country, PayPal is the only way to be paid.
    if (!start["metodoPago"] && !catalogs.bancos.length && catalogs.aceptaPaypal) start["metodoPago"] = "paypal";
    return start;
  });
  const [dirty, setDirty] = useState<Set<string>>(() => new Set(form.valores["metodoPago"] ? [] : values["metodoPago"] ? ["metodoPago"] : []));
  const [savedKeys, setSavedKeys] = useState<string[]>(form.yaGuardados);
  const [editingSecret, setEditingSecret] = useState<Set<string>>(new Set());
  const [accountAgain, setAccountAgain] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState({ status: form.status, dataStatus: form.dataStatus, dataReason: form.dataReason });
  const [documents, setDocuments] = useState<OnboardingDocState[]>(form.documents);
  const [docErrors, setDocErrors] = useState<Record<string, string>>({});
  const [pendingPhotos, setPendingPhotos] = useState<Record<string, File[]>>({});
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [department, setDepartment] = useState<string>(() => {
    const found = catalogs.departamentos.find((d) => d.municipios.some((m) => m.id === form.valores["idMunicipio"]));
    return found ? String(found.id) : "";
  });

  const canEditData = onboardingDataEditable(status.status, status.dataStatus);
  const paypal = values["metodoPago"] === "paypal";
  const shownDocs = useMemo(() => documents.filter((doc) => !(paypal && doc.code === "cuenta_bancaria")), [documents, paypal]);
  const municipalities = catalogs.departamentos.find((d) => String(d.id) === department)?.municipios ?? [];

  const set = (key: OnboardingFieldKey, value: Value) => {
    setSavedKeys((current) => remainingOnboardingSavedKeys(current, [key]));
    setValues((current) => ({ ...current, [key]: value }));
    setDirty((current) => new Set(current).add(key));
    setErrors(({ [key]: _gone, ...rest }) => rest);
    setBanner(null);
  };
  const applyResult = (result: Extract<OnboardingSaveResult, { ok: true }>) => {
    setStatus({ status: result.status, dataStatus: result.dataStatus, dataReason: result.dataReason });
    setDocuments(result.documents);
  };
  /** Sends a 422 to the step and field (or document) it names; everything typed stays on screen. */
  const showProblems = (result: Extract<OnboardingSaveResult, { ok: false }>) => {
    setSavedKeys((current) => remainingOnboardingSavedKeys(current, result.campos));
    setValues((current) => Object.fromEntries(Object.entries(current).map(([key, value]) =>
      [key, result.campos.includes(key) && isMaskedValue(value) ? "" : value],
    )));
    const fieldErrors = Object.fromEntries(result.campos.map((key) => [key, "Revisa este dato."]));
    setErrors((current) => ({ ...current, ...fieldErrors }));
    setDocErrors(Object.fromEntries(result.documentos.map((code) => [code, "Falta este documento o debes subirlo de nuevo."])));
    const firstStep = result.campos.map(onboardingStepOfField).find((value) => value !== null);
    if (firstStep) setStep(firstStep);
    else if (result.documentos.length) setStep(4);
    setBanner({ tone: "error", text: result.message });
  };

  const pendingWarning = onboardingPendingPhotosMessage(documents, pendingPhotos);
  const visibleBanner = banner?.text.startsWith("Tienes fotos sin subir en:") ? (pendingWarning ? { ...banner, text: pendingWarning } : null) : banner;

  function blockPendingPhotos(): boolean {
    const message = onboardingPendingPhotosMessage(documents, pendingPhotos);
    if (!message) return false;
    setBanner({ tone: "error", text: message });
    return true;
  }
  function goToStep(next: number) {
    if (busy === null && !blockPendingPhotos()) setStep(next);
  }

  async function persist(enviar: boolean): Promise<boolean> {
    if (blockPendingPhotos()) return false;
    const changed = Object.fromEntries([...dirty].map((key) => [key, values[key] ?? null]));
    const { datos, errors: problems } = cleanOnboardingDatos(changed, { pideMunicipio: catalogs.pideMunicipio, aceptaPaypal: catalogs.aceptaPaypal });
    if (dirty.has("numeroCuenta") && values["numeroCuenta"] && values["numeroCuenta"] !== accountAgain.trim()) problems.numeroCuenta = "Los dos números de cuenta no coinciden.";
    if (Object.keys(problems).length) {
      setErrors(problems);
      const firstStep = Object.keys(problems).map(onboardingStepOfField).find((value) => value !== null);
      if (firstStep) setStep(firstStep);
      setBanner({ tone: "error", text: "Hay datos por corregir. Revisa lo marcado." });
      return false;
    }
    if (!enviar && !Object.keys(datos).length) return true;
    setBusy(enviar ? "send" : "save");
    setBanner(null);
    try {
      const result = await actions.save(canEditData ? (datos as Record<string, Value>) : {}, enviar);
      if (!result.ok) {
        if (result.campos.length || result.documentos.length) showProblems(result);
        else setBanner({ tone: "error", text: result.message });
        return false;
      }
      applyResult(result);
      setDirty(new Set());
      return true;
    } catch {
      setBanner({ tone: "error", text: "No pudimos guardar. Tus datos siguen en pantalla: intenta de nuevo." });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function uploadDoc(code: string, files: File[]) {
    if (!files.length) return;
    const problem = onboardingUploadProblem(files.map((file) => ({ type: file.type, size: file.type === "application/pdf" ? file.size : 1 })));
    if (problem) return setDocErrors((current) => ({ ...current, [code]: problem }));
    setBusy(`doc:${code}`);
    setDocErrors(({ [code]: _gone, ...rest }) => rest);
    try {
      const result = await actions.upload(code, files);
      if (result.ok) {
        applyResult(result);
        setPendingPhotos(({ [code]: _gone, ...rest }) => rest);
      }
      else setDocErrors((current) => ({ ...current, [code]: result.message }));
    } catch (error) {
      setDocErrors((current) => ({ ...current, [code]: error instanceof Error && error.message ? error.message : "No se pudo subir. Intenta de nuevo." }));
    } finally {
      setBusy(null);
    }
  }

  function pickDoc(code: string, files: File[]) {
    if (!files.length) return;
    const result = appendOnboardingPhotos(pendingPhotos[code] ?? [], files);
    if (!result.ok) {
      setDocErrors((current) => ({ ...current, [code]: result.message }));
      return;
    }
    setDocErrors(({ [code]: _gone, ...rest }) => rest);
    if (result.pdf) void uploadDoc(code, [result.pdf]);
    else setPendingPhotos((current) => ({ ...current, [code]: result.photos }));
  }

  if (!onboardingEditable(status.status)) {
    const text =
      status.status === "en_revision"
        ? "Recibimos tu información y tus documentos. El equipo de E4CC los está revisando; si hace falta corregir algo, te escribiremos."
        : status.status === "cancelada"
          ? "Este proceso de ingreso fue cancelado. Si crees que es un error, escríbenos."
          : "Tu información ya fue aprobada. No necesitas hacer nada más aquí.";
    return (
      <div className="py-6 text-center">
        <CheckCircle2 className="mx-auto h-12 w-12 text-success" />
        <h1 className="mt-4 text-2xl font-bold">{status.status === "cancelada" ? "Proceso cancelado" : "¡Listo!"}</h1>
        <p className="mt-3 text-muted-foreground">{text}</p>
      </div>
    );
  }

  const fieldError = (key: OnboardingFieldKey) => errors[key] && <p className="text-xs text-destructive">{errors[key]}</p>;
  const text = (key: OnboardingFieldKey, options: { type?: string; optional?: boolean; hint?: string } = {}) => {
    const max = (ONBOARDING_FIELDS[key] as { max?: number }).max;
    return (
      <div className="space-y-1.5">
        <Label htmlFor={key}>{label(key)}{options.optional && <span className="font-normal text-muted-foreground"> (opcional)</span>}</Label>
        <Input id={key} type={options.type ?? "text"} autoComplete="off" maxLength={max} disabled={!canEditData} aria-invalid={Boolean(errors[key])}
          value={String(values[key] ?? "")} onChange={(event) => set(key, event.target.value)} />
        {options.hint && <p className="text-xs text-muted-foreground">{options.hint}</p>}
        {fieldError(key)}
      </div>
    );
  };
  /** Numbers Nomi4 already holds show masked; they are only sent again if the person chooses to change them. */
  const secret = (key: OnboardingFieldKey, optional = false) => {
    const saved = savedKeys.includes(key) && !editingSecret.has(key);
    if (!saved) return text(key, { optional });
    return (
      <div className="space-y-1.5">
        <Label>{label(key)}</Label>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
          <span className="truncate">{isMaskedValue(values[key]) ? String(values[key]) : "••••"} — guardado</span>
          {canEditData && <Button type="button" size="sm" variant="outline" onClick={() => { setEditingSecret((current) => new Set(current).add(key)); set(key, ""); }}>Cambiar</Button>}
        </div>
      </div>
    );
  };
  const choice = (key: OnboardingFieldKey, options: { id: number; nombre: string }[], optional = false) => (
    <div className="space-y-1.5">
      <Label htmlFor={key}>{label(key)}{optional && <span className="font-normal text-muted-foreground"> (opcional)</span>}</Label>
      <Select value={values[key] ? String(values[key]) : ""} disabled={!canEditData} onValueChange={(value) => set(key, Number(value))}>
        <SelectTrigger id={key} aria-invalid={Boolean(errors[key])}><SelectValue placeholder="Elige una opción" /></SelectTrigger>
        <SelectContent>{options.map((option) => <SelectItem key={option.id} value={String(option.id)}>{option.nombre}</SelectItem>)}</SelectContent>
      </Select>
      {fieldError(key)}
    </div>
  );

  const missing = missingOnboardingFields(values, savedKeys, { pideMunicipio: catalogs.pideMunicipio });
  const pendingDocs = shownDocs.filter((doc) => doc.status === "pendiente" || doc.status === "rechazado");

  return (
    <div>
      <h1 className="text-2xl font-bold">Completa tu ingreso a E4CC</h1>
      <p className="mt-1 text-sm text-muted-foreground">Paso {step} de {STEPS.length}: {STEPS[step - 1]}</p>
      <ol className="mt-4 grid grid-cols-5 gap-1.5" aria-label="Avance">
        {STEPS.map((name, index) => (
          <li key={name}>
            <button type="button" disabled={busy !== null} aria-label={`Ir al paso ${index + 1}: ${name}`} aria-current={step === index + 1 ? "step" : undefined} onClick={() => goToStep(index + 1)}
              className={`h-2 w-full rounded-full ${index + 1 < step ? "bg-primary" : index + 1 === step ? "bg-primary/60" : "bg-muted"}`} />
          </li>
        ))}
      </ol>

      {status.status === "correccion" && (
        <div className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <p className="font-semibold">Necesitamos que corrijas algo.</p>
          {status.dataStatus === "rechazado" ? <p>Datos: {status.dataReason || "revisa tus datos."}</p> : <p>Tus datos están bien; solo sube de nuevo los documentos marcados.</p>}
        </div>
      )}
      {visibleBanner && (
        <div role="alert" className={`mt-4 flex items-start gap-2 rounded-xl border p-3 text-sm ${visibleBanner.tone === "error" ? "border-destructive/30 bg-destructive/10 text-destructive" : "border-success/30 bg-success/10 text-foreground"}`}>
          {visibleBanner.tone === "error" ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <Check className="mt-0.5 h-4 w-4 shrink-0" />}<span>{visibleBanner.text}</span>
        </div>
      )}

      <div className="mt-6 space-y-4">
        {step === 1 && <>
          <div className="grid gap-4 sm:grid-cols-2">
            {text("primerNombre")}{text("segundoNombre", { optional: true })}{text("tercerNombre", { optional: true })}
            {text("primerApellido")}{text("segundoApellido", { optional: true })}{text("apellidoCasada", { optional: true })}
            {secret("documentoIdentidad")}{text("fechaNacimiento", { type: "date" })}
            {choice("idGenero", catalogs.generos)}{choice("idEstadoCivil", catalogs.estadosCiviles)}
            {choice("idPaisNacimiento", catalogs.paisesNacimiento)}{text("profesion")}
            {secret("identificacionTributaria", true)}{secret("numeroSeguroSocial", true)}
            {catalogs.entidadesPension.length > 0 && <>{choice("idEntidadPension", catalogs.entidadesPension, true)}{secret("numeroPension", true)}</>}
          </div>
        </>}
        {step === 2 && <div className="grid gap-4 sm:grid-cols-2">
          {text("telefono", { type: "tel", hint: "Un solo número." })}{text("correo", { type: "email" })}
          {catalogs.pideMunicipio && <>
            <div className="space-y-1.5">
              <Label htmlFor="departamento">Departamento</Label>
              <Select value={department} disabled={!canEditData} onValueChange={(value) => { setDepartment(value); set("idMunicipio", null); }}>
                <SelectTrigger id="departamento"><SelectValue placeholder="Elige una opción" /></SelectTrigger>
                <SelectContent>{catalogs.departamentos.map((d) => <SelectItem key={d.id} value={String(d.id)}>{d.nombre}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {choice("idMunicipio", municipalities)}
          </>}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="direccion">{label("direccion")}</Label>
            <Textarea id="direccion" rows={2} maxLength={500} disabled={!canEditData} value={String(values["direccion"] ?? "")} onChange={(event) => set("direccion", event.target.value.replace(/[\r\n]+/g, " "))} />
            {fieldError("direccion")}
          </div>
          {text("emergenciaNombre")}{choice("idParentesco", catalogs.parentescos)}{text("emergenciaTelefono", { type: "tel" })}
        </div>}
        {step === 3 && <>
          <fieldset className="space-y-2" disabled={!canEditData}>
            <legend className="text-sm font-medium">{label("metodoPago")}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {catalogs.bancos.length > 0 && <MethodOption checked={values["metodoPago"] === "banco"} title="Cuenta bancaria" onPick={() => { set("metodoPago", "banco"); set("correoPaypal", null); }} />}
              {catalogs.aceptaPaypal && <MethodOption checked={paypal} title="PayPal" onPick={() => { set("metodoPago", "paypal"); set("idBanco", null); set("idTipoCuenta", null); set("numeroCuenta", null); setAccountAgain(""); }} />}
            </div>
            {fieldError("metodoPago")}
          </fieldset>
          {values["metodoPago"] === "banco" && <div className="grid gap-4 sm:grid-cols-2">
            {choice("idBanco", catalogs.bancos)}{choice("idTipoCuenta", catalogs.tiposCuenta)}{secret("numeroCuenta")}
            {(!savedKeys.includes("numeroCuenta") || editingSecret.has("numeroCuenta")) && <div className="space-y-1.5">
              <Label htmlFor="numeroCuenta2">Repite el número de cuenta</Label>
              <Input id="numeroCuenta2" autoComplete="off" maxLength={100} disabled={!canEditData} value={accountAgain} onChange={(event) => { setAccountAgain(event.target.value); setErrors(({ numeroCuenta: _gone, ...rest }) => rest); }} />
            </div>}
          </div>}
          {paypal && text("correoPaypal", { type: "email" })}
        </>}
        {step === 4 && <ul className="space-y-3">
          {shownDocs.map((doc) => {
            const editable = onboardingDocEditable(status.status, doc.status);
            const loading = busy === `doc:${doc.code}`;
            const photos = pendingPhotos[doc.code] ?? [];
            return (
              <li key={doc.code} className={`rounded-xl border p-3 ${docErrors[doc.code] || doc.status === "rechazado" ? "border-destructive/40" : "border-border"}`}>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{doc.name}</p>
                    <p className={`text-xs ${doc.status === "rechazado" ? "text-destructive" : "text-muted-foreground"}`}>{DOC_STATUS[doc.status] ?? doc.status}{doc.status === "rechazado" && doc.reason ? ` — ${doc.reason}` : ""}</p>
                  </div>
                  {editable && photos.length === 0 && <Button asChild size="sm" variant={doc.status === "pendiente" || doc.status === "rechazado" ? "default" : "outline"} className="min-h-11 shrink-0">
                    <label className={loading ? "pointer-events-none opacity-70" : "cursor-pointer"}>
                      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
                      {loading ? "Subiendo…" : doc.status === "pendiente" ? "Subir" : "Reemplazar"}
                      <input type="file" className="sr-only" accept="application/pdf,image/jpeg,image/png" multiple disabled={busy !== null} aria-label={`Subir ${doc.name}`}
                        onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; pickDoc(doc.code, files); }} />
                    </label>
                  </Button>}
                </div>
                {doc.code === "identidad" && <p className="mt-2 text-xs text-muted-foreground">Si tu documento tiene dos lados, agrega el frente y el reverso.</p>}
                {photos.length > 0 && <div className="mt-3 space-y-3">
                  <ol className="grid grid-cols-2 gap-2">
                    {photos.map((file, index) => <PendingPhoto key={`${file.name}:${file.lastModified}:${index}`} file={file} page={index + 1} documentName={doc.name} disabled={busy !== null}
                      onRemove={() => {
                        setPendingPhotos((current) => ({ ...current, [doc.code]: (current[doc.code] ?? []).filter((_, i) => i !== index) }));
                        setDocErrors(({ [doc.code]: _gone, ...rest }) => rest);
                      }} />)}
                  </ol>
                  <div className="grid gap-2 sm:flex sm:flex-wrap">
                    {photos.length < 4 && <Button asChild variant="outline" className="min-h-11">
                      <label className={busy !== null ? "pointer-events-none opacity-70" : "cursor-pointer"}>
                        Agregar otra foto
                        <input type="file" className="sr-only" accept="application/pdf,image/jpeg,image/png" multiple disabled={busy !== null} aria-label={`Agregar otra foto de ${doc.name}`}
                          onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; pickDoc(doc.code, files); }} />
                      </label>
                    </Button>}
                    <Button type="button" className="min-h-11" disabled={busy !== null} aria-label={`Subir ${photos.length} ${photos.length === 1 ? "foto" : "fotos"} de ${doc.name}`} onClick={() => void uploadDoc(doc.code, photos)}>
                      {loading && <Loader2 className="h-4 w-4 animate-spin" />}{loading ? "Subiendo…" : `Subir ${photos.length} ${photos.length === 1 ? "foto" : "fotos"}`}
                    </Button>
                    <Button type="button" variant="ghost" className="min-h-11" disabled={busy !== null} aria-label={`Cancelar fotos de ${doc.name}`} onClick={() => {
                      setPendingPhotos(({ [doc.code]: _gone, ...rest }) => rest);
                      setDocErrors(({ [doc.code]: _gone, ...rest }) => rest);
                      setBanner(null);
                    }}>Cancelar</Button>
                  </div>
                </div>}
                {docErrors[doc.code] && <p className="mt-2 text-xs text-destructive">{docErrors[doc.code]}</p>}
              </li>
            );
          })}
          <li className="text-xs text-muted-foreground">Cada documento: un PDF o hasta 4 fotos (máximo 10 MB en total). Puedes tomarlas una por una.</li>
        </ul>}
        {step === 5 && <>
          {missing.length > 0 && canEditData && <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm">
            <p className="font-semibold text-destructive">Te falta completar:</p>
            <ul className="mt-1 list-disc pl-5">{missing.map((key) => <li key={key}><button type="button" className="underline underline-offset-2" onClick={() => setStep(ONBOARDING_FIELDS[key].step)}>{label(key)}</button></li>)}</ul>
          </div>}
          {pendingDocs.length > 0 && <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm">
            <p className="font-semibold text-destructive">Documentos por subir:</p>
            <ul className="mt-1 list-disc pl-5">{pendingDocs.map((doc) => <li key={doc.code}><button type="button" className="underline underline-offset-2" onClick={() => setStep(4)}>{doc.name}</button></li>)}</ul>
          </div>}
          {missing.length === 0 && pendingDocs.length === 0 && <p className="rounded-xl border border-success/30 bg-success/10 p-3 text-sm">Todo está completo. Revisa y envía.</p>}
          <p className="text-sm text-muted-foreground">E4CC usará estos datos y documentos únicamente para tu contratación y el pago de tu planilla.</p>
          <label className="flex items-start gap-3 rounded-xl border border-border p-3 text-sm">
            <Checkbox checked={confirmed} onCheckedChange={(value) => setConfirmed(value === true)} aria-label="Confirmo que mis datos son correctos" className="mt-0.5" />
            <span>Confirmo que mis datos y documentos son correctos.</span>
          </label>
        </>}
      </div>

      <div className="mt-6 grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
        <Button type="button" variant="outline" disabled={step === 1 || busy !== null} onClick={() => goToStep(step - 1)}>Atrás</Button>
        <Button type="button" variant="ghost" className="sm:justify-self-start" disabled={busy !== null}
          onClick={async () => { if (await persist(false)) setBanner({ tone: "ok", text: "Tu avance quedó guardado. Puedes volver después con este mismo enlace." }); }}>
          Guardar y continuar después
        </Button>
        {step < 5
          ? <Button type="button" disabled={busy !== null} onClick={async () => { if (await persist(false)) setStep(step + 1); }}>{busy === "save" && <Loader2 className="h-4 w-4 animate-spin" />}Guardar y seguir</Button>
          : <Button type="button" disabled={busy !== null || !confirmed} onClick={() => void persist(true)}>{busy === "send" && <Loader2 className="h-4 w-4 animate-spin" />}Enviar</Button>}
      </div>
    </div>
  );
}

function PendingPhoto({ file, page, documentName, disabled, onRemove }: { file: File; page: number; documentName: string; disabled: boolean; onRemove: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const preview = URL.createObjectURL(file);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [file]);
  return <li className="relative overflow-hidden rounded-lg border border-border">
    {url && <img src={url} alt={`Página ${page} de ${documentName}`} className="h-28 w-full object-contain bg-muted" />}
    <div className="flex items-center justify-between gap-1 pl-2 text-xs">
      <span>Página {page}</span>
      <Button type="button" size="icon" variant="ghost" className="h-11 w-11 shrink-0" disabled={disabled} aria-label={`Quitar página ${page} de ${documentName}`} onClick={onRemove}><X className="h-4 w-4" /></Button>
    </div>
  </li>;
}

function MethodOption({ checked, title, onPick }: { checked: boolean; title: string; onPick: () => void }) {
  return (
    <label className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm ${checked ? "border-primary bg-primary/5" : "border-border"}`}>
      <input type="radio" name="metodoPago" className="h-4 w-4 accent-primary" checked={checked} onChange={onPick} />
      <span className="font-medium">{title}</span>
    </label>
  );
}
