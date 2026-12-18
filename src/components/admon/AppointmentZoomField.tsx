import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

export function AppointmentZoomField({ id, name, defaultZoom, value, onChange, editable }: { id: string; name: string; defaultZoom: string; value: string; onChange: (v: string) => void; editable: boolean }) {
  return <div className="min-w-0 space-y-1">
    <Label htmlFor={id}>Enlace de Zoom de {name || "el Gerente de Operaciones"}</Label>
    <Input id={id} type="url" maxLength={300} value={value} onChange={(e) => onChange(e.target.value)} readOnly={!editable} placeholder="https://zoom.us/j/…" />
    <p className="text-xs text-muted-foreground">Puedes cambiarlo solo para esta entrevista. El enlace habitual no cambia.</p>
    {editable && defaultZoom && value !== defaultZoom && <Button type="button" size="sm" variant="ghost" onClick={() => onChange(defaultZoom)}>Usar enlace habitual</Button>}
  </div>;
}