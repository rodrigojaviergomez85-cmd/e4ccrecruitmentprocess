import { createFileRoute, redirect } from "@tanstack/react-router";

/** Old address of Aprobados ADMON: it now lives in the Training tab of Contratación ADMON. */
export const Route = createFileRoute("/_authenticated/admon/training")({
  beforeLoad: () => { throw redirect({ to: "/admon", search: { tab: "training" } }); },
});
