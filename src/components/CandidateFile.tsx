import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ExternalLink, FileText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { agreementStatusLabel, candidateFileVisible, fileDuration, fileRows, type FileRow } from "@/lib/candidate-file";
import { SECTIONS } from "@/lib/evaluations";
import { RECONFIRM_CHECKS } from "@/lib/manager-scorecard";
import { getCandidateFile } from "@/lib/recruiter.functions";
import { resultLabel } from "@/lib/roles";

const when = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/El_Salvador" })
    : "";

const INTERVIEW_SECTIONS = [...SECTIONS.map((s) => ({ key: s.key as string, label: s.label as string })), { key: "grammar_test", label: "Grammar Test" }];
const AGREEMENT_FIELDS: [string, string][] = [
  ["fullName", "Full name"],
  ["startDate", "Training start date"],
  ["trainingSchedule", "Training schedule"],
  ["trainingBranch", "Training branch"],
  ["classBranch", "Class branch"],
  ["classSchedule", "Class schedule"],
  ["lob", "LOB"],
  ["trainer", "Trainer"],
];
const EMAIL_STATUS: Record<string, string> = {
  sent: "Sent",
  accepted: "Accepted for delivery",
  resent: "Resent",
  failed: "Failed",
  skipped: "Not sent",
};

function Rows({ rows }: { rows: FileRow[] }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">Nothing recorded.</p>;
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {rows.map((r) => (
        <div key={r.key} className={r.value.length > 60 ? "min-w-0 sm:col-span-2" : "min-w-0"}>
          <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{r.label}</dt>
          <dd className="mt-0.5 whitespace-pre-wrap break-words text-sm">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Fold({ title, summary, children }: { title: string; summary: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-2xl border border-border bg-background">
      <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block font-semibold">{title}</span>
          <span className="block truncate text-sm text-muted-foreground">{summary}</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-5 border-t border-border px-4 py-4">{children}</div>
    </details>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h4 className="mb-2 text-sm font-bold">{title}</h4>
      {children}
    </section>
  );
}

const join = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");

/** Read-only file of an approved candidate: Interview 1, Interview 2 and the agreement that was sent. */
export function CandidateFile({ applicationId }: { applicationId: string }) {
  const load = useServerFn(getCandidateFile);
  const file = useQuery({
    queryKey: ["candidate-file", applicationId],
    queryFn: () => load({ data: { id: applicationId } }),
    // Agreement links are short-lived, so a reopened page always asks for fresh ones.
    staleTime: 5 * 60 * 1000,
  });
  if (file.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading candidate file…</p>;
  if (file.isError) return (
    <div role="alert" className="space-y-2 rounded-2xl border border-border p-4">
      <p className="text-sm text-destructive">Could not load the candidate file. Please try again.</p>
      <Button variant="outline" size="sm" onClick={() => void file.refetch()}>Retry candidate file</Button>
    </div>
  );
  if (!file.data || !candidateFileVisible(file.data)) return null;
  const { interviews, managerEvaluations, agreements, welcomeEmails } = file.data;

  return (
    <section className="rounded-3xl border border-border bg-card p-5 shadow-sm" aria-labelledby="candidate-file-title">
      <h2 id="candidate-file-title" className="text-lg font-bold">Candidate file</h2>
      <p className="mt-1 text-sm text-muted-foreground">Read only. Open each part to review everything that was recorded.</p>
      <div className="mt-4 space-y-3">
        {interviews.map((i) => {
          const sections = (i.sections ?? {}) as Record<string, unknown>;
          const jobs = [...(i.evaluation_jobs ?? [])].sort((a, b) => a.slot - b.slot);
          const verbs = [...(i.evaluation_verbs ?? [])].sort((a, b) => a.position - b.position);
          return (
            <Fold
              key={i.id}
              title={`Interview 1 · Recruitment${interviews.length > 1 ? ` · attempt ${i.attempt_number}` : ""}`}
              summary={join([resultLabel(i.final_result) || i.status, i.evaluatorName, when(i.submitted_at) || i.interview_date])}
            >
              <Block title="Result">
                <Rows
                  rows={fileRows({
                    result: resultLabel(i.final_result) || i.status,
                    recruiter: i.evaluatorName,
                    finished: when(i.submitted_at),
                    duration: fileDuration(i.handle_seconds),
                    live_english_level: i.live_cefr,
                    profile: i.profile_tier,
                    hiring_bonus: i.hiring_bonus,
                    not_approved_reasons: i.not_approved_reasons,
                    other_reason: i.not_approved_other,
                    retake_reason: i.retake_reason,
                    retake_date: i.retake_date,
                    comments: i.comments,
                    "red_flags_(internal)": i.red_flags,
                  })}
                />
              </Block>
              {INTERVIEW_SECTIONS.map((s) => {
                const rows = fileRows(sections[s.key]);
                if (!rows.length && s.key !== "jobs") return null;
                return (
                  <Block key={s.key} title={s.label}>
                    {rows.length > 0 && <Rows rows={rows} />}
                    {s.key === "jobs" &&
                      (jobs.length ? (
                        <div className="mt-3 space-y-3">
                          {jobs.map((j) => {
                            const { id: _id, evaluation_id: _e, slot: _s, created_at: _c, ...job } = j;
                            return (
                              <div key={j.id} className="rounded-xl border border-border p-3">
                                <p className="mb-2 text-sm font-semibold">Job {j.slot}</p>
                                <Rows rows={fileRows(job)} />
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        !rows.length && <p className="text-sm text-muted-foreground">Nothing recorded.</p>
                      ))}
                    {s.key === "english" && verbs.length > 0 && (
                      <p className="mt-3 text-sm">
                        <span className="font-semibold">Verbs: {verbs.filter((v) => v.correct).length}/{verbs.length} correct.</span>{" "}
                        {verbs.map((v) => `${v.verb} ${v.correct ? "✓" : "✗"}`).join(" · ")}
                      </p>
                    )}
                  </Block>
                );
              })}
            </Fold>
          );
        })}
        {interviews.length === 0 && (
          <p className="rounded-2xl border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">Interview 1 · Recruitment — not recorded.</p>
        )}

        {managerEvaluations.map((m) => {
          const checks = (m.checks ?? {}) as Record<string, unknown>;
          const confirmed = RECONFIRM_CHECKS.filter(([key]) => checks[key] === true).map(([, label]) => label);
          return (
            <Fold
              key={m.id}
              title={`Interview 2 · Manager${managerEvaluations.length > 1 ? ` · attempt ${m.attempt_number}` : ""}`}
              summary={join([m.final_decision ?? m.status, m.managerName, when(m.decided_at ?? m.submitted_at)])}
            >
              <Block title="Decision">
                <Rows
                  rows={fileRows({
                    decision: m.final_decision ?? m.status,
                    manager: m.managerName,
                    decided: when(m.decided_at ?? m.submitted_at),
                    interview_time: when(m.appointment_at),
                    duration: fileDuration(m.handle_seconds),
                    profile: m.profile_tier,
                    decision_reason: m.decision_reason,
                    eligible_again_date: m.eligible_again_date,
                    demo_topic: m.demo_topic,
                    improvement_areas: m.improvement_areas,
                    "internal_comments_(internal)": m.internal_comments,
                    "red_flags_(internal)": m.red_flags,
                  })}
                />
              </Block>
              <Block title="Reconfirmed with the candidate">
                <p className="text-sm">{confirmed.length ? confirmed.join(" · ") : "Nothing marked."}</p>
              </Block>
              <Block title="Notes, Training and agreement details">
                <Rows rows={fileRows(m.evidence)} />
              </Block>
            </Fold>
          );
        })}
        {managerEvaluations.length === 0 && (
          <p className="rounded-2xl border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">Interview 2 · Manager — not recorded yet.</p>
        )}

        {agreements.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">Agreement — none generated yet.</p>
        ) : (
          <Fold
            title="Agreement sent"
            summary={join([agreements[0] && agreementStatusLabel(agreements[0]), agreements[0] && when(agreements[0].sent_at ?? agreements[0].generated_at)])}
          >
            {agreements.map((a, index) => {
              const data = (a.data ?? {}) as Record<string, unknown>;
              return (
                <div key={a.id} className="rounded-xl border border-border p-3">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        {a.kind === "online" ? "Online" : "Onsite"} agreement{index === 0 ? " · latest" : ""}
                      </p>
                      <p className="text-sm text-muted-foreground">{join([agreementStatusLabel(a), when(a.sent_at ?? a.generated_at ?? a.created_at)])}</p>
                      {a.error_message && (
                        <p className={`mt-1 break-words text-sm ${a.document_status === "failed" || a.email_status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>{a.error_message}</p>
                      )}
                    </div>
                    {a.url && (
                      <Button asChild size="sm" variant="outline" className="shrink-0">
                        <a href={a.url} target="_blank" rel="noreferrer">
                          <FileText className="mr-2 h-4 w-4" /> View agreement PDF <ExternalLink className="ml-2 h-3.5 w-3.5" />
                        </a>
                      </Button>
                    )}
                  </div>
                  <div className="mt-3">
                    <Rows rows={AGREEMENT_FIELDS.flatMap(([key, label]) => fileRows({ [key]: data[key] }).map((r) => ({ ...r, label })))} />
                  </div>
                </div>
              );
            })}
            {welcomeEmails.length > 0 && (
              <Block title="Welcome to Training email">
                <ul className="space-y-1 text-sm">
                  {welcomeEmails.map((e) => (
                    <li key={e.id} className="break-words">
                      {join([when(e.created_at), e.to_email, EMAIL_STATUS[e.status] ?? e.status])}
                    </li>
                  ))}
                </ul>
              </Block>
            )}
          </Fold>
        )}
      </div>
    </section>
  );
}
