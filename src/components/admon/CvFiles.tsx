import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { FileText, ImageIcon, Loader2, Paperclip, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { CV_ACCEPT, CV_BUCKET, CV_MAX_FILES, cvFileProblem, type AdmonCvFile } from "@/lib/admon-cv";
import { attachAdmonCv, getAdmonCvLink, removeAdmonCv, requestAdmonCvUpload } from "@/lib/admon-cv.functions";

/** Uploads photos/files of a CV to one candidate; returns how many were attached. */
export function useAdmonCvUpload() {
  const request = useServerFn(requestAdmonCvUpload);
  const attach = useServerFn(attachAdmonCv);
  return async (id: string, files: File[], alreadyAttached: number) => {
    let done = 0;
    for (const file of files) {
      const problem = cvFileProblem(file, alreadyAttached + done);
      if (problem) { toast.error(`${file.name}: ${problem}`); continue; }
      try {
        const target = await request({ data: { id, type: file.type, size: file.size } });
        const up = await supabase.storage.from(CV_BUCKET).uploadToSignedUrl(target.path, target.token, file, { contentType: file.type });
        if (up.error) throw up.error;
        await attach({ data: { id, path: target.path, name: file.name.slice(0, 200) || "CV", type: file.type } });
        done += 1;
      } catch (e) { toast.error(`${file.name}: ${e instanceof Error ? e.message : "no se pudo subir"}`); }
    }
    return done;
  };
}

/** File picker shared by the candidate file and the "Nuevo candidato" form. */
export function CvFilePicker({ onPick, busy, label = "Adjuntar foto o archivo" }: { onPick: (files: File[]) => void; busy?: boolean; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <input ref={input} type="file" accept={CV_ACCEPT} multiple hidden aria-label="Archivos del CV"
      onChange={(e) => { const picked = Array.from(e.target.files ?? []); e.target.value = ""; if (picked.length) onPick(picked); }} />
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => input.current?.click()}>{busy ? <Loader2 className="animate-spin" /> : <Paperclip />} {label}</Button>
  </>;
}

export function AdmonCvFiles({ candidate, editable }: { candidate: { id: string; cv_files?: AdmonCvFile[] | null }; editable: boolean }) {
  const files = candidate.cv_files ?? [];
  const upload = useAdmonCvUpload();
  const link = useServerFn(getAdmonCvLink);
  const remove = useServerFn(removeAdmonCv);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["admon"] }), qc.invalidateQueries({ queryKey: ["admon-training"] })]);

  async function add(picked: File[]) {
    setBusy(true);
    try { const done = await upload(candidate.id, picked, files.length); if (done) { await refresh(); toast.success(done === 1 ? "CV adjuntado" : `${done} archivos adjuntados`); } }
    finally { setBusy(false); }
  }
  async function open(path: string) {
    // Opened before the request so the browser does not block it as a pop-up.
    const tab = window.open("", "_blank");
    try { const { url } = await link({ data: { id: candidate.id, path } }); if (tab) { tab.opener = null; tab.location.href = url; } else window.location.href = url; }
    catch (e) { tab?.close(); toast.error(e instanceof Error ? e.message : "No se pudo abrir el archivo"); }
  }
  async function drop(file: AdmonCvFile) {
    if (!confirm(`¿Quitar "${file.name}"?`)) return;
    setBusy(true);
    try { await remove({ data: { id: candidate.id, path: file.path } }); await refresh(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo quitar"); } finally { setBusy(false); }
  }

  if (!files.length && !editable) return null;
  return <div className="min-w-0 space-y-2">
    {files.length > 0 && <ul className="flex flex-wrap gap-2" aria-label="CV adjunto">
      {files.map((f, i) => <li key={f.path} className="inline-flex max-w-full items-center rounded-md border border-border text-sm">
        <button type="button" className="inline-flex min-w-0 items-center gap-1.5 px-2 py-1 text-primary underline" onClick={() => void open(f.path)}>
          {f.type === "application/pdf" ? <FileText className="h-4 w-4 shrink-0" /> : <ImageIcon className="h-4 w-4 shrink-0" />}
          <span className="truncate">{files.length > 1 ? `CV ${i + 1}` : "CV adjunto"} · {f.name}</span>
        </button>
        {editable && <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" disabled={busy} title="Quitar archivo" aria-label={`Quitar ${f.name}`} onClick={() => void drop(f)}><X /></Button>}
      </li>)}
    </ul>}
    {editable && files.length < CV_MAX_FILES && <CvFilePicker onPick={(p) => void add(p)} busy={busy} label={files.length ? "Agregar otra foto o archivo" : "Adjuntar foto o archivo del CV"} />}
  </div>;
}
