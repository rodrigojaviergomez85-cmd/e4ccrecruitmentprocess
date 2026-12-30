import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";

import { BrandMark } from "@/components/BrandMark";
import { OnboardingWizard, type OnboardingActions } from "@/components/onboarding/OnboardingWizard";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { ONBOARDING_LINK_UNAVAILABLE } from "@/lib/onboarding";
import { getOnboardingForm, requestOnboardingUploads, saveOnboardingStep, submitOnboardingFile } from "@/lib/onboarding.functions";
import { shrinkOnboardingPhoto } from "@/lib/onboarding-upload";

export const Route = createFileRoute("/ingreso/$token")({
  head: () => ({
    meta: [
      { title: "Completa tu ingreso — E4CC" },
      { name: "description", content: "Completa tus datos y sube tus documentos para tu ingreso a E4CC." },
      { property: "og:title", content: "Completa tu ingreso — E4CC" },
      { property: "og:description", content: "Enlace personal para completar tu ingreso a E4CC." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: IngresoPage,
});

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto w-full max-w-2xl">
        <BrandMark className="mx-auto" />
        <section className="mt-6 rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-8">{children}</section>
      </div>
    </main>
  );
}

function IngresoPage() {
  const { token } = Route.useParams();
  const load = useServerFn(getOnboardingForm);
  const save = useServerFn(saveOnboardingStep);
  const request = useServerFn(requestOnboardingUploads);
  const submit = useServerFn(submitOnboardingFile);
  // The form holds personal data: it is fetched once in the browser and never cached to storage.
  const query = useQuery({ queryKey: ["ingreso", token], queryFn: () => load({ data: { token } }), staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false });

  if (query.isPending) return <Shell><div className="space-y-3" aria-busy="true"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-40 w-full" /></div></Shell>;
  const form = query.data;
  if (query.isError || (form?.available && !form.ready))
    return <Shell><div className="text-center"><h1 className="text-2xl font-bold">No pudimos cargar tu ingreso</h1><p className="mt-3 text-muted-foreground">{form?.available && !form.ready ? form.message : "Revisa tu conexión e inténtalo de nuevo."}</p><Button className="mt-6" onClick={() => void query.refetch()} disabled={query.isFetching}>Reintentar</Button></div></Shell>;
  if (!form?.available) return <Shell><div className="text-center"><h1 className="text-2xl font-bold">Enlace no disponible</h1><p className="mt-3 text-muted-foreground">{ONBOARDING_LINK_UNAVAILABLE}</p></div></Shell>;

  const actions: OnboardingActions = {
    save: (values, enviar) => save({ data: { token, values, enviar } }),
    upload: async (code, files) => {
      const blobs = await Promise.all(files.map(shrinkOnboardingPhoto));
      const targets = await request({ data: { token, code, files: blobs.map((blob) => ({ type: blob.type, size: blob.size })) } });
      for (const [index, target] of targets.entries()) {
        const blob = blobs[index];
        if (!blob) continue;
        const sent = await supabase.storage.from("onboarding-uploads").uploadToSignedUrl(target.path, target.token, blob, { contentType: blob.type });
        if (sent.error) throw new Error("No se pudo subir el archivo. Revisa tu conexión e intenta de nuevo.");
      }
      return submit({ data: { token, code, paths: targets.map((target) => target.path) } });
    },
  };
  return <Shell><OnboardingWizard form={form} actions={actions} /></Shell>;
}
