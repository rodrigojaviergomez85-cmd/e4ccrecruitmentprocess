import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Loader2 } from "lucide-react";

import { BrandMark } from "@/components/BrandMark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isEmail, normalizeEmail, phoneKey } from "@/lib/referrals";
import { submitCoachReferral } from "@/lib/referrals.functions";

export const Route = createFileRoute("/referir")({
  head: () => ({
    meta: [
      { title: "Refiere a un coach — E4CC" },
      { name: "description", content: "Formulario para que los coaches activos de E4CC refieran a nuevos coaches." },
      { property: "og:title", content: "Refiere a un coach — E4CC" },
      { property: "og:description", content: "¿Conoces a alguien con buen inglés? Refiérelo a E4CC en un minuto." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: ReferPage,
});

type Form = { referrerName: string; referrerPhone: string; referrerEmail: string; employeeId: string; referredName: string; referredPhone: string; website: string };
type Errors = Partial<Record<keyof Form, string>>;
const EMPTY: Form = { referrerName: "", referrerPhone: "", referrerEmail: "", employeeId: "", referredName: "", referredPhone: "", website: "" };

const isFullName = (v: string) => v.trim().length >= 5 && v.trim().split(/\s+/).length >= 2;

function ReferPage() {
  const submit = useServerFn(submitCoachReferral);
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [done, setDone] = useState<{ name: string; repeated: boolean } | null>(null);
  const send = useMutation({
    mutationFn: (data: Form) => submit({ data }),
    onSuccess: (r, sent) => setDone({ name: sent.referredName.trim(), repeated: r.repeated }),
  });

  const set = (patch: Partial<Form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in patch))));
  };

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const next: Errors = {};
    if (!isFullName(form.referrerName)) next.referrerName = "Escribe tu nombre completo (nombres y apellidos).";
    if (!phoneKey(form.referrerPhone)) next.referrerPhone = "Escribe tu número con código de país.";
    if (!isEmail(normalizeEmail(form.referrerEmail))) next.referrerEmail = "Escribe un correo válido.";
    if (!isFullName(form.referredName)) next.referredName = "Escribe el nombre completo de tu referido.";
    if (!phoneKey(form.referredPhone)) next.referredPhone = "Escribe el número de tu referido con código de país.";
    else if (phoneKey(form.referredPhone) === phoneKey(form.referrerPhone)) next.referredPhone = "El número del referido no puede ser el tuyo.";
    setErrors(next);
    if (Object.keys(next).length === 0) send.mutate(form);
  }

  return (
    <main className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto w-full max-w-xl">
        <BrandMark className="mx-auto" />
        <section className="mt-6 rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-8">
          {done ? (
            <div className="text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
              <h1 className="mt-3 text-2xl font-bold">{done.repeated ? "Ya teníamos este referido" : "¡Gracias por tu referido!"}</h1>
              <p className="mx-auto mt-3 max-w-md text-sm text-muted-foreground">
                {done.repeated
                  ? `Ya habías enviado a ${done.name}. No necesitas enviarlo otra vez.`
                  : `Recibimos los datos de ${done.name}. El equipo de Recruitment se pondrá en contacto.`}
              </p>
              {!done.repeated && (
                <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                  Con tu correo podrás ver cómo va tu referido en «Consulta tus referidos». Si es la primera vez que lo usas con nosotros, Recruitment lo confirmará primero.
                </p>
              )}
              <Button className="mt-6" onClick={() => { setDone(null); setForm({ ...EMPTY, referrerName: form.referrerName, referrerPhone: form.referrerPhone, referrerEmail: form.referrerEmail, employeeId: form.employeeId }); }}>
                Referir a otra persona
              </Button>
            </div>
          ) : (
            <>
              <h1 className="text-2xl font-bold">Refiere a un coach</h1>
              <p className="mt-1 text-sm text-muted-foreground">¿Conoces a alguien con buen inglés? Déjanos sus datos y lo contactamos.</p>

              <form className="mt-6 space-y-6" onSubmit={onSubmit} noValidate>
                <fieldset className="space-y-4">
                  <legend className="text-sm font-semibold uppercase tracking-wide text-primary">Tus datos</legend>
                  <Field label="Tu nombre completo" id="rf-name" error={errors.referrerName}>
                    <Input id="rf-name" autoComplete="name" maxLength={150} value={form.referrerName}
                      onChange={(e) => set({ referrerName: e.target.value })} placeholder="Nombres y apellidos" />
                  </Field>
                  <Field label="Tu número de teléfono" id="rf-phone" error={errors.referrerPhone} hint="Con código de país. Ej: 50376089076">
                    <Input id="rf-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={25} value={form.referrerPhone}
                      onChange={(e) => set({ referrerPhone: e.target.value })} placeholder="50370000000" />
                  </Field>
                  <Field label="Tu correo electrónico" id="rf-email" error={errors.referrerEmail} hint="Con este correo podrás consultar cómo van tus referidos.">
                    <Input id="rf-email" type="email" inputMode="email" autoComplete="email" maxLength={255} value={form.referrerEmail}
                      onChange={(e) => set({ referrerEmail: e.target.value })} placeholder="tucorreo@ejemplo.com" />
                  </Field>
                  <Field label="ID de empleado (opcional)" id="rf-id" error={errors.employeeId}>
                    <Input id="rf-id" maxLength={40} value={form.employeeId} onChange={(e) => set({ employeeId: e.target.value })} placeholder="Si lo tienes a la mano" />
                  </Field>
                </fieldset>

                <fieldset className="space-y-4">
                  <legend className="text-sm font-semibold uppercase tracking-wide text-primary">Tu referido</legend>
                  <Field label="Nombre completo de tu referido" id="rf-rname" error={errors.referredName}>
                    <Input id="rf-rname" maxLength={150} value={form.referredName}
                      onChange={(e) => set({ referredName: e.target.value })} placeholder="Nombres y apellidos" />
                  </Field>
                  <Field label="Número de teléfono de tu referido" id="rf-rphone" error={errors.referredPhone} hint="Con código de país. Ej: 50376089076">
                    <Input id="rf-rphone" type="tel" inputMode="tel" maxLength={25} value={form.referredPhone}
                      onChange={(e) => set({ referredPhone: e.target.value })} placeholder="50370000000" />
                  </Field>
                </fieldset>

                <div className="hidden" aria-hidden="true">
                  <label htmlFor="rf-website">Sitio web</label>
                  <input id="rf-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set({ website: e.target.value })} />
                </div>

                {send.isError && (
                  <p role="alert" className="text-sm text-destructive">
                    {send.error instanceof Error && send.error.message.length < 120 ? send.error.message : "No pudimos guardar tu referido. Intenta de nuevo."}
                  </p>
                )}
                <Button type="submit" size="lg" className="w-full" disabled={send.isPending}>
                  {send.isPending && <Loader2 className="animate-spin" />} Enviar referido
                </Button>
              </form>
            </>
          )}
        </section>
        <p className="mt-4 text-center text-sm text-muted-foreground">
          ¿Ya referiste a alguien? <Link to="/mis-referidos" className="font-medium text-primary underline">Consulta tus referidos</Link>
        </p>
      </div>
    </main>
  );
}

function Field({ label, id, error, hint, children }: { label: string; id: string; error?: string | undefined; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
