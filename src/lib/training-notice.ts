/** Internal "passed to Training" notice: who receives it and what it says. Pure rules, shared by server and tests. */

export type NoticeScope = "coach" | "admon";

/** Always copied, for Coaches and ADMON alike. */
export const NOTICE_ALWAYS_CC = ["glenda.cortez@e4ccglobal.com", "morena.lemus@e4ccglobal.com", "kennia.vasquez@e4ccglobal.com"] as const;
const ADMON_SV_NI = "christian.orellana@e4ccglobal.com";
const ADMON_GT = "steven.cruz@e4ccglobal.com";
const ADMON_ONLINE = ["natali.banos@e4ccglobal.com", "jonathan.martinez@e4ccglobal.com"];

const fold = (v: string | null | undefined) => (v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
const clean = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

/** An ADMON candidate is Online when country or branch says Online, or when Natali Baños or Jonathan Martinez evaluated the second filter. */
export function isAdmonOnline(o: { country?: string | null | undefined; branch?: string | null | undefined; interviewerEmail?: string | null | undefined }): boolean {
  if (fold(o.country) === "ONLINE" || fold(o.branch) === "ONLINE") return true;
  const email = clean(o.interviewerEmail);
  return Boolean(email && ADMON_ONLINE.includes(email));
}

/** Derives the LOB and country shown in the ADMON notice so Online candidates always show LOB = ONLINE without repeating ONLINE as country. */
export function admonNoticePlace(o: { country?: string | null | undefined; branch?: string | null | undefined; interviewerEmail?: string | null | undefined }): { lob: string; country: string } {
  const rawCountry = (o.country ?? "").trim();
  if (isAdmonOnline(o)) return { lob: "ONLINE", country: fold(rawCountry) === "ONLINE" ? "" : rawCountry };
  return { lob: rawCountry, country: rawCountry };
}

/** ADMON copies Natali Baños and Jonathan Martinez for Online (by country, branch or interviewer), or the Operations lead for El Salvador/Nicaragua or Guatemala. */
export function admonCountryCc(country: string | null | undefined, extra?: { branch?: string | null | undefined; interviewerEmail?: string | null | undefined }): string[] {
  if (isAdmonOnline({ country, branch: extra?.branch, interviewerEmail: extra?.interviewerEmail })) return ADMON_ONLINE;
  const c = fold(country);
  if (c === "EL SALVADOR" || c === "SV" || c === "NICARAGUA" || c === "NI") return [ADMON_SV_NI];
  if (c === "GUATEMALA" || c === "GT") return [ADMON_GT];
  const email = clean(extra?.interviewerEmail);
  if (email === ADMON_SV_NI || email === ADMON_GT) return [email];
  return [];
}

export type NoticeRecipients = { to: string[]; cc: string[] };

/** Generalistas receive it; the fixed copies plus the country lead (ADMON) or the candidate's Country Manager (Coaches) are copied. Nobody appears twice. */
export function trainingNoticeRecipients(o: { scope: NoticeScope; country: string | null | undefined; branch?: string | null | undefined; generalistas: (string | null | undefined)[]; managerEmail?: string | null | undefined }): NoticeRecipients {
  const to = [...new Set(o.generalistas.map(clean).filter(Boolean))];
  const extra = o.scope === "admon" ? admonCountryCc(o.country, { branch: o.branch, interviewerEmail: o.managerEmail }) : [o.managerEmail];
  const cc = [...new Set([...NOTICE_ALWAYS_CC, ...extra].map(clean).filter(Boolean))].filter((e) => !to.includes(e));
  return { to, cc };
}

/** One email for everyone still owed the notice: Generalistas in "to", the rest copied; with no Generalista left, the copied people become "to" so the email always has a recipient. */
export function singleNoticeEnvelope(people: { email: string; role: string }[]): NoticeRecipients {
  const to = people.filter((p) => p.role === "to").map((p) => clean(p.email));
  const cc = people.filter((p) => p.role !== "to").map((p) => clean(p.email));
  return to.length ? { to, cc } : { to: cc, cc: [] };
}

export function trainingNoticeKey(scope: NoticeScope, subjectId: string, email: string) {
  return `${scope}:${subjectId}:${clean(email)}`;
}

/** Make acceptance is not delivery, but it still blocks a repeat; only a clear failure is retried. */
export function trainingNoticeBlocked(status: string | null | undefined) {
  return status === "requesting" || status === "accepted" || status === "sent";
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Online agreements always carry the fixed Online training hours; hours typed before a change of modality never apply. */
export function noticeSchedule(online: boolean, typed: string | null | undefined, onlineFixed: string) {
  return online ? onlineFixed : (typed ?? "").trim();
}

/** 2026-12-21 -> 21/12/2026; anything else is shown as typed. */
export function noticeDate(value: string | null | undefined) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((value ?? "").trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (value ?? "").trim();
}

export type TrainingNoticeDetails = {
  scope: NoticeScope;
  fullName: string;
  country: string;
  /** Training branch from the agreement (Coaches) or the candidate's branch (ADMON). */
  branch: string;
  /** Coaches only, from the agreement. */
  startDate?: string;
  schedule?: string;
  modality?: string;
  lob?: string;
  /** ADMON only; the last four come from the second filter. */
  position?: string;
  contractType?: string;
  trainingStart?: string;
  trainingSchedule?: string;
  details?: string;
  recipients: NoticeRecipients;
  /** Marks a verification send. */
  testLabel?: string;
};

/** Informative only: never includes scores, red flags or interview comments. */
export function buildTrainingNoticeEmail(o: TrainingNoticeDetails) {
  const area = o.scope === "coach" ? "Coaches" : "ADMON";
  const rows: [string, string][] = o.scope === "coach"
    ? [
        ["Nombre completo", o.fullName],
        ["Inicio de Training (según convenio)", noticeDate(o.startDate)],
        ["Horario de Training (según convenio)", o.schedule ?? ""],
        ["País", o.country],
        ["Sucursal de Training (según convenio)", o.branch],
        ["Modalidad", o.modality ?? ""],
        ["LOB", o.lob ?? ""],
      ]
    : [
        ["Nombre completo", o.fullName],
        ["Puesto", o.position ?? ""],
        ["LOB", o.lob ?? ""],
        ["País", o.country],
        ["Sucursal", o.branch],
        ["Tipo de plaza", o.contractType ?? ""],
        ["Inicio del próximo Training", noticeDate(o.trainingStart)],
        ["Horario de Training", o.trainingSchedule ?? ""],
        ["Otros detalles", o.details ?? ""],
      ];
  const prefix = o.testLabel ? `${o.testLabel} — ` : "";
  const place = o.scope === "admon"
    ? [area, o.lob, o.country && fold(o.country) !== fold(o.lob) ? o.country : ""].filter(Boolean).join(" · ")
    : [area, o.country].filter(Boolean).join(" · ");
  const list = (label: string, emails: string[]) => (emails.length ? `<p style="margin:0 0 4px;color:#555;font-size:12px"><strong>${label}:</strong> ${emails.map(escapeHtml).join(", ")}</p>` : "");
  return {
    // ADMON still has the polygraph ahead, so its notice never says the candidate is already in Training.
    subject: `${prefix}E4CC — ${o.scope === "coach" ? "Pasa a Training" : "Listo(a) para polígrafo"}: ${o.fullName} (${place})`,
    html: `<h2>${escapeHtml(prefix)}${o.scope === "coach" ? "Aviso: pasa a Training" : "Aviso: aprobó los 3 filtros y está listo(a) para polígrafo"} · ${escapeHtml(area)}</h2>`
      + `<p>${o.scope === "coach" ? "El siguiente candidato fue aprobado para Training por el Gerente." : "El siguiente candidato ya pasó los tres procesos de ADMON (Reclutamiento, segundo filtro y tercer filtro) y está listo(a) para programar su polígrafo."}</p>`
      + `<table style="border-collapse:collapse">${rows.filter(([, v]) => v.trim()).map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#555">${escapeHtml(k)}</td><td style="padding:4px 0"><strong>${escapeHtml(v)}</strong></td></tr>`).join("")}</table>`
      + `<p>Este correo es solo informativo.</p>`
      + list("Enviado a", o.recipients.to) + list("Con copia a", o.recipients.cc)
      + `<p>Equipo de Reclutamiento E4CC</p>`,
  };
}
