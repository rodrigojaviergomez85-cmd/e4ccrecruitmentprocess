import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getTrainingProfile } from "@/lib/training.functions";
import { CandidateFile } from "@/components/CandidateFile";

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt><dd className="font-medium">{value || "—"}</dd></div>;
}

/** Read-only, compact interview file shown from the Training Tracker. */
export function TrainingProfileDialog({ applicationId, open, onOpenChange }: { applicationId: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const get = useServerFn(getTrainingProfile);
  const { data, isLoading, error } = useQuery({ queryKey: ["training-profile", applicationId], queryFn: () => get({ data: { applicationId } }), enabled: open });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader><DialogTitle>{data?.fullName ?? "Candidate file"}</DialogTitle></DialogHeader>
        {isLoading && <Loader2 className="h-5 w-5 animate-spin" />}
        {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
        {data && <div className="space-y-5 text-sm">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Item label="Country" value={data.country} /><Item label="City" value={data.city} /><Item label="Modality" value={data.modality} />
            <Item label="Phone" value={data.phone} /><Item label="Email" value={data.email} /><Item label="Grammar test" value={data.grammarScore ?? "—"} />
            <Item label="English level AI" value={data.aiLevel} />
          </dl>
          <CandidateFile applicationId={applicationId} />
        </div>}
      </DialogContent>
    </Dialog>
  );
}
