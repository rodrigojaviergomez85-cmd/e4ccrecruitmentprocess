import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Shows the interviewer's saved Zoom, or asks for it once when it is missing. */
export function ZoomLinkField({ id, name, zoom, canSet, value, onChange }: { id: string; name: string; zoom: string; canSet: boolean; value: string; onChange: (v: string) => void }) {
  const who = name || "el entrevistador";
  if (zoom) return <p className="break-all text-sm"><b>Zoom de {who}:</b> {zoom}</p>;
  if (!canSet) return <p className="text-sm text-destructive">Falta el enlace de Zoom de {who}; pídele a Reclutamiento que lo agregue.</p>;
  return (
    <div>
      <Label htmlFor={id} className="text-xs">Enlace de Zoom de {who} (falta; se guarda para sus próximas citas)</Label>
      <Input id={id} type="url" inputMode="url" className="bg-background" placeholder="https://zoom.us/j/…" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
