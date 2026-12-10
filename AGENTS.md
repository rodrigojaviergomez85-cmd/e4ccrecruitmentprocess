<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->
- ADMON booked screenings resolve an existing source-linked/contact-matched file before creating one with a stable booking UUID; CV links are filled from Leads only when empty, and opening never changes attendance or sends email. Why: one-click interviews must preserve existing work and avoid duplicate files.
- Agreement PDFs are built in-app with pdf-lib from `src/lib/agreements/templates.data.ts` (extracted from the official Word files); why: no DOCX→PDF converter runs in the Worker and the user chose no external service.
- Emails with attachments go to Make with `route: "with_attachment"` + `attachment_url` (7-day signed URL, private `agreements` bucket); why: Make downloads and attaches the file, and mutually exclusive router filters prevent double sends.
- Candidate application videos have a hard one-minute limit in both the recorder and save validation; why: both required answers must remain concise.
- Manager stages enforce edit locking with their own disabled fieldsets; the read-only Recruitment disclosure stays outside that lock inside Reconfirmation so staff can consult completed interviews without enabling edits.
- Trainer-only accounts are limited to Training Tracker and Generalista-only accounts to Training Tracker plus all of ADMON (`admonAccess` + `restrictedPathAllowed`) in the route guard and server role checks; RLS accepts only full staff roles. Why: training access must not expose recruitment files.
- Training updates use separate server-enforced permissions for documents, reference calls and training fields; why: Generalistas and Recruitment have distinct responsibilities.
- Training requisitions are spot counts per LOB+wave; open spots = spots minus candidates holding one (drop out before training / no show release it) and render as PENDIENTE DE RECLUTAR rows inside the same roster table; why: one list, no manual assignment, and the recruiter goal is derived from it.
- All authenticated recruitment screens use the shared internal navigation rendered by StaffGate; why: navigation, active state, responsive behavior, and role visibility must stay consistent across direct loads and client navigation.
- Calendly sync stores one appointment per invitee (unique `calendly_invitee_uri`), matches applications by normalized email and creates minimal records when missing; staff-triggered syncs (auto every 5 min from Interviews, or the Sync Calendly button) never send emails or change the pipeline. Why: group events hold many candidates and bookings must not depend on webhooks or screening.
- "Interviews" (`/evaluations`) is the single interview screen (Today/Upcoming/Past/Unscheduled evaluations, appointment-based); `/interviews` is admin-only scheduling settings and redirects others. Why: avoid two competing interview views.
- Interview contact corrections update the canonical application through a separately validated, audited staff action with the interview's country scope; why: booked candidates without screening need editable contact details without duplicating interview answers or changing scheduling.
- Candidate detail, activity and detail edits use `candidate-access.ts` for the interview-staff exception on countryless Calendly bookings; why: opening a booked candidate must not contradict interview access, while known-country restrictions remain enforced.
- Referral portal (/mis-referidos) uses its own email code + httpOnly session cookie, and the referrer is derived only from that session; referral tables are server-only (no browser grants). Why: collaborators have no accounts and must only see their own referrals.
- Recruitment→Training metrics: server returns one row per application (paged, country-scoped) and the Scorecard tabs aggregate client-side with pure rules in `scorecard-metrics.ts`; why: every number must drill down to the same filtered list and totals must match breakdowns.
- A/B/C candidate quality is a manual per-evaluation classification (Recruitment and Manager stored separately; Manager wins as final) saved via `profile-tier.functions.ts`; why: no numeric thresholds exist and the CEO view must not infer quality from approval.
- Leads import uses the native CSV export per tab gid, not gviz (gviz blanks numbers in mixed-type columns like TELEFONO). Leads (`/leads`) store the four sheet fields (Filtro lead, Mensaje, Resultado de llamada, Resultado de entrevista) verbatim per LOB in `recruitment_leads`, imported from the public Google Sheet CSV; groups/metrics live in `src/lib/leads.ts`. Why: original values and per-LOB catalogs must be preserved; rows edited in the platform are not overwritten by re-imports.
- Managers see applicants, interviews, training and Leads from every country/modality (country scope applies only to Recruitment); why: Managers support interviews across all LOBs.
- AHT keeps original attribution in timer_owner_id and grants heartbeat/pause control through timer_active_user_id only on a paused-to-running transition; why: colleague resumes must count without letting active-page visitors steal attribution or stop another user's segment.
- ADMON leads live separately from academic leads and retain original sheet fields; source-linked screening creation reuses matching email+position and enforces a unique source link, so repeat clicks do not create another process.
- ADMON Training uses the same candidate and reference-call records after all three approvals; preparation emails use an atomic unique-candidate claim and remain accepted until delivery is verified, preventing duplicate requests and keeping academic workflows separate.
- ADMON reference contacts and calls share one editor in candidate detail and Training; save contacts into screening.references while preserving historical fields and stage decisions, so imported approvals can add contacts without reopening interviews.
- ADMON technical interviewers (Sales Manager) read every ADMON candidate and may evaluate any candidate in stage 3; Operations Managers see src/lib/AGENTS.md. Why: sales leadership follows the whole ADMON pipeline.
- Native booking reuses token/checklist gates, locks candidate and shared capacity, and claims delivery once; why: prevent overbooking, duplicate profiles and emails.
- Native scheduling keeps existing Calendly appointments and sync; uses weekly blocks, OFF dates and rolling 72 hours; why: preserve bookings and honor availability.
- Agenda: timer rows merge per evaluation+user+30-min bucket; manual entries align to :00/:30. Why: half-hour blocks.
- Applicants includes portal drafts with a recorded Recruitment interview via the embedded interview relation; its search folds accents and verifies broad ILIKE matches without editing saved contact data. Why: staff-interviewed candidates must remain findable before submitting screening.
