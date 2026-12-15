/** ADMON (administrative/sales) hiring: form definitions shared by UI and server. */
import { canonicalBranchName } from "./branches";

/** Canonical display identity plus the raw value an unrelated basics edit must preserve. */
export function withAdmonBranchDisplay<T extends { branch: string }>(candidate: T): T & { raw_branch: string } {
  return { ...candidate, raw_branch: candidate.branch, branch: canonicalBranchName(candidate.branch) };
}

export const ADMON_SALES_SERVICE_POSITION = "AGENTE DE VENTAS Y ATENCION AL CLIENTE";
const positionKey = (position: string) => position.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().replace(/\s+/g, " ").toUpperCase();
/** Exact stored forms accepted by database filters; canonicalAdmonPosition also folds case and accents. */
export const ADMON_SALES_SERVICE_POSITION_ALIASES = [
  ADMON_SALES_SERVICE_POSITION, "AGENTE DE VENTAS Y ATENCIÓN AL CLIENTE", "Agente de Ventas y Atención al Cliente",
  "AGENTE DE VENTAS", "Agente de Ventas", "AGENTE DE ATENCION AL CLIENTE", "AGENTE DE ATENCIÓN AL CLIENTE", "Agente de Atención al Cliente",
  "AGENTE DE ATENCION AL CLIENTE EN ESPANOL", "AGENTE DE ATENCIÓN AL CLIENTE EN ESPAÑOL", "Agente de Atención al Cliente en Español",
] as const;
const SALES_SERVICE_POSITIONS = new Set(ADMON_SALES_SERVICE_POSITION_ALIASES.map(positionKey));
/** Sales and Customer Service are one vacancy, including records and sheet rows saved under either former name. */
export function canonicalAdmonPosition(position: string): string {
  const trimmed = position.trim();
  return SALES_SERVICE_POSITIONS.has(positionKey(trimmed)) ? ADMON_SALES_SERVICE_POSITION : trimmed;
}
export function withAdmonPositionDisplay<T extends { position: string }>(candidate: T): T {
  return { ...candidate, position: canonicalAdmonPosition(candidate.position) };
}

export const ADMON_POSITIONS = [
  ADMON_SALES_SERVICE_POSITION, "GERENTE DE VENTAS", "COORDINADOR ACADEMICO", "RESPONSABLE DE IT", "AUDIOVISUAL",
  "AUXILIAR DE COMPRAS", "AUXILIAR CONTABLE", "MANTENIMIENTO", "TECNICO EN LIMPIEZA", "ASISTENTE ADMINISTRATIVO",
] as const;
export const ADMON_COUNTRIES = ["EL SALVADOR", "NICARAGUA", "GUATEMALA", "ONLINE"] as const;
export const ADMON_BRANCHES = [
  "Las Américas", "Las Brisas", "Metrocentro Managua", "Masaya", "Zona 13", "Metronorte", "San José Pinula", "Galerías Primma",
  "Metrocentro Villa Nueva", "Plaza Mundo Soyapango", "San Marcos", "Metrosur", "Salvador del Mundo", "Plaza Merliot", "Plaza Lourdes",
  "Santa Ana", "TODAS SV", "TODAS GT", "TODAS NIC", "POSICIÓN REGIONAL",
] as const;
export const ADMON_EVALUATORS = ["HELLEN GARCIA", "KENNIA VASQUEZ", "MORENA LEMUS"] as const;

/** HDHI and sales roleplay apply to the unified Sales/Customer Service vacancy and to Sales Managers. */
export const isSalesPosition = (p: string) => canonicalAdmonPosition(p) === ADMON_SALES_SERVICE_POSITION || positionKey(p) === "GERENTE DE VENTAS";

export type AdmonStage = "screening" | "operations" | "technical" | "hired" | "rejected";
export const STAGE_LABELS: Record<AdmonStage, string> = {
  screening: "1. Screening",
  operations: "2. Gerente de Operaciones",
  technical: "3. Entrevista técnica",
  hired: "Contratado",
  rejected: "No aprobado",
};

/** The three filters, and where a candidate stands in each: waiting for it, stopped by it, or past it. */
export type ProcessStage = "screening" | "operations" | "technical";
export type StageBucket = "pending" | "failed" | "passed";
export const FILTER_NUMBER: Record<ProcessStage, number> = { screening: 1, operations: 2, technical: 3 };
type Decisions = { stage: AdmonStage; screening_decision: string | null; operations_decision: string | null; technical_decision: string | null };
export function stageBucket(c: Decisions, stage: ProcessStage): StageBucket | null {
  if (c.stage === stage) return "pending";
  const decision = c[`${stage}_decision`];
  return decision === "Pasa" ? "passed" : decision === "No pasa" ? "failed" : null;
}
/** The filter that said "No pasa" to a candidate who is out of the process. */
export function failedStage(c: Decisions): ProcessStage | null {
  if (c.stage !== "rejected") return null;
  return (["technical", "operations", "screening"] as const).find((s) => c[`${s}_decision`] === "No pasa") ?? null;
}
/** The active stage when a Dropout was recorded; its saved draft remains reachable read-only. */
export function admonDropoutStage(c: Decisions & { dropout_at?: string | null }): ProcessStage | null {
  if (!c.dropout_at) return null;
  if (!c.screening_decision) return "screening";
  if (c.screening_decision === "Pasa" && !c.operations_decision) return "operations";
  if (c.operations_decision === "Pasa" && !c.technical_decision) return "technical";
  return null;
}

/** A person with a process still open (or already approved) must not get a second file; a not-approved one may apply again. */
const phoneKey = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-8);
/** Same person matching used by the board and by dropout reminder cancellation. */
export function admonBookingMatchesCandidate(
  b: { lead_id: string | null; email: string | null; phone: string | null },
  c: { source_lead_id?: string | null; email: string | null; phone: string | null },
) {
  return Boolean((b.lead_id && c.source_lead_id === b.lead_id)
    || (b.email && c.email && b.email.toLowerCase() === c.email.toLowerCase())
    || (phoneKey(b.phone).length === 8 && phoneKey(b.phone) === phoneKey(c.phone)));
}
export function findOpenDuplicate<T extends { stage: AdmonStage; email: string | null; phone: string | null }>(existing: T[], who: { email: string; phone: string }): T | undefined {
  const email = who.email.trim().toLowerCase();
  const phone = phoneKey(who.phone);
  return existing.find((c) => c.stage !== "rejected"
    && ((email !== "" && (c.email ?? "").trim().toLowerCase() === email) || (phone.length === 8 && phoneKey(c.phone) === phone)));
}

export const REFERENCE_CALL_RESULTS = ["Pendiente", "Positiva", "Negativa", "No contestó", "Número incorrecto"] as const;
export type ReferenceCall = { result: string; comment: string; by?: string | null; at?: string | null };

/** Result filters: each later approval implies the earlier ones. */
export type AdmonResultFilter = "interviewed" | "passed_screening" | "passed_operations" | "approved_training";
export function matchesResult(c: { screening_decision: string | null; operations_decision: string | null; technical_decision: string | null }, f: AdmonResultFilter) {
  if (f === "interviewed") return c.screening_decision != null;
  if (f === "passed_screening") return c.screening_decision === "Pasa";
  if (f === "passed_operations") return c.operations_decision === "Pasa";
  return c.technical_decision === "Pasa";
}

/** What a signed-in person may do in ADMON. Generalistas get the whole module; Operations Managers also screen; Sales Managers read everything. */
export type AdmonAccess = { operationsOnly: boolean; myStages: ("operations" | "technical")[]; seesAll: boolean; canScreen: boolean };
type AdmonOwners = { stage: AdmonStage; screening_by: string | null; operations_interviewer: string | null; technical_interviewer: string | null; polygraph_status?: string | null; dropout_at?: string | null };
export const ADMON_DROPOUT_REASON_LABELS = {
  no_response: "Dejó de contestar",
  withdrew: "Dijo que no continuará",
  no_show: "No se conectó",
} as const;
export type AdmonDropoutReason = keyof typeof ADMON_DROPOUT_REASON_LABELS;
/** Only a missed-interview closure sends the thank-you; other Dropouts close silently. */
export const admonDropoutSendsThanks = (reason: AdmonDropoutReason) => reason === "no_show";
export function dropoutLabel(c: { dropout_at?: string | null; dropout_reason?: string | null }): string | null {
  if (!c.dropout_at) return null;
  return ADMON_DROPOUT_REASON_LABELS[c.dropout_reason as AdmonDropoutReason] ?? "No continuará con el proceso";
}
export function canEditAdmonPolygraph(tier: { isGeneralista: boolean }) {
  return tier.isGeneralista;
}
export function admonAccess(tier: { isStaff: boolean; isGeneralista?: boolean; isOperationsManager: boolean; isTechnicalInterviewer: boolean }): AdmonAccess | null {
  if (tier.isStaff || tier.isGeneralista) return { operationsOnly: false, myStages: [], seesAll: true, canScreen: true };
  if (!tier.isOperationsManager && !tier.isTechnicalInterviewer) return null;
  return {
    operationsOnly: true,
    myStages: [...(tier.isOperationsManager ? ["operations" as const] : []), ...(tier.isTechnicalInterviewer ? ["technical" as const] : [])],
    seesAll: tier.isTechnicalInterviewer,
    canScreen: tier.isOperationsManager,
  };
}
/** All ADMON staff can consult onboarding; restricted managers cannot change it. */
export const canViewAdmonOnboarding = (access: AdmonAccess | null) => access !== null;
export const canManageAdmonOnboarding = (access: AdmonAccess | null) => access !== null && !access.operationsOnly;
const onboardingCandidate = (c: AdmonOwners) => c.stage === "hired" || (c.stage === "rejected" && c.polygraph_status === "failed");
const assignedTo = (c: AdmonOwners, stage: "operations" | "technical") => (stage === "operations" ? c.operations_interviewer : c.technical_interviewer);
export function canSeeAdmonCandidate(a: AdmonAccess, me: string, c: AdmonOwners) {
  return !a.operationsOnly || a.seesAll || (canViewAdmonOnboarding(a) && onboardingCandidate(c)) || (a.canScreen && (c.stage === "screening" || c.screening_by === me))
    || a.myStages.some((s) => assignedTo(c, s) === me);
}
export function canEditAdmonStage(a: AdmonAccess, me: string, stage: "screening" | "operations" | "technical", c: AdmonOwners) {
  if (!a.operationsOnly) return true;
  if (stage === "screening") return a.canScreen;
  return a.myStages.includes(stage) && (assignedTo(c, stage) === me || (a.seesAll && stage === "technical"));
}
export function canCloseAdmonProcess(a: AdmonAccess, me: string, c: AdmonOwners) {
  return (c.stage === "screening" || c.stage === "operations" || c.stage === "technical")
    && canEditAdmonStage(a, me, c.stage, c);
}
export function canReopenAdmonStage(a: AdmonAccess, me: string, stage: "screening" | "operations" | "technical", c: AdmonOwners) {
  if (c.polygraph_status === "failed" || c.dropout_at) return false;
  if (!a.operationsOnly) return true;
  if (stage === "screening") return a.canScreen && c.screening_by === me;
  return a.myStages.includes(stage) && assignedTo(c, stage) === me;
}

/** Next stage after a "pasa" decision; any "no pasa" ends the process. */
export function nextStage(stage: "screening" | "operations" | "technical", passes: boolean): AdmonStage {
  if (!passes) return "rejected";
  return stage === "screening" ? "operations" : stage === "operations" ? "technical" : "hired";
}

export type FieldTone = "green" | "yellow" | "red";
export type Field = { key: string; label: string; hint?: string; type: "text" | "long" | "yesno" | "score" | "done" | "choice" | "date"; options?: readonly string[]; tones?: Readonly<Record<string, FieldTone>> };

/** Third-filter classification chosen by the Sales Manager: A green, B yellow, C red (does not pass). Internal only, never in candidate emails. */
export const PLAYER_TIERS = ["A PLAYER", "B PLAYER", "C PLAYER"] as const;
export type PlayerTier = (typeof PLAYER_TIERS)[number];
export const PLAYER_TIER_TONE: Record<PlayerTier, FieldTone> = { "A PLAYER": "green", "B PLAYER": "yellow", "C PLAYER": "red" };
export function playerTier(technical: unknown): PlayerTier | null {
  const raw = technical && typeof technical === "object" ? (technical as Record<string, unknown>)["player_tier"] : null;
  const value = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return (PLAYER_TIERS as readonly string[]).includes(value) ? (value as PlayerTier) : null;
}
/** Why the third filter cannot close with this decision, or null: a classification is required and a C PLAYER never passes. */
export function technicalCloseBlock(technical: unknown, finish: "pass" | "fail"): string | null {
  const tier = playerTier(technical);
  if (!tier) return "Elige si el candidato es A PLAYER, B PLAYER o C PLAYER antes de cerrar el tercer filtro.";
  if (finish === "pass" && tier === "C PLAYER") return "Un C PLAYER no pasa: cambia la clasificación o marca «No pasa».";
  return null;
}
export type Section = { title: string; intro?: string; fields: Field[]; salesOnly?: boolean };

/** Test every candidate completes before the first interview; the link goes out when they book, and Recruitment records the result in Filtro 1. */
export const ADMON_TEST_URL = "https://app.testgorilla.com/s/k8vrcn1n";

export const SCREENING_SECTIONS: Section[] = [
  {
    title: "Prueba antes de la entrevista (TestGorilla)",
    intro: `El candidato recibe el enlace de la prueba al agendar su primera entrevista: ${ADMON_TEST_URL} — Revisa su resultado en TestGorilla y anótalo aquí.`,
    fields: [
      { key: "test_done", label: "Completó la prueba", type: "done" },
      { key: "test_score", label: "Resultado de la prueba", hint: "Puntaje o porcentaje que muestra TestGorilla.", type: "text" },
      { key: "test_pass", label: "¿Aprobó la prueba?", type: "yesno" },
    ],
  },
  {
    title: "HDHI y Roleplay — Ventas y Atención al Cliente", salesOnly: true,
    intro: "“Estoy buscando a una superestrella. ¿Por qué deberíamos proceder a la entrevista?” Espera respuesta… “No percibo ese perfil de superestrella.” Si insiste, seguimos adelante.",
    fields: [
      { key: "hdhi_pass", label: "¿Perfil pasa?", type: "yesno" },
      { key: "hdhi_notes", label: "Comentarios sobre la respuesta HDHI", type: "long" },
      { key: "roleplay", label: "Roleplay de ventas", type: "long" },
      { key: "roleplay_pass", label: "¿Pasa el roleplay?", type: "yesno" },
    ],
  },
  {
    title: "Screening",
    fields: [
      { key: "goals", label: "¿Cuáles son tus metas/objetivos profesionales?", hint: "Lo que espera lograr a corto, mediano o largo plazo.", type: "long" },
      { key: "good_at", label: "¿En qué eres realmente bueno(a) profesionalmente?", type: "long" },
      { key: "not_good_at", label: "¿En qué no eres bueno(a) o qué no te interesa hacer profesionalmente?", type: "long" },
      { key: "screening_pass", label: "¿Pasa?", type: "yesno" },
    ],
  },
];
export const REFERENCE_FIELDS: Field[] = [
  { key: "company", label: "Empresa y tiempo trabajado", type: "text" },
  { key: "boss", label: "Nombre y contacto del jefe", type: "text" },
  { key: "score", label: "Nota del 1 al 10 del ex jefe", type: "score" },
  { key: "notes", label: "Observaciones", hint: "Razón de la nota · razón de salida · preguntas de validación", type: "long" },
];
export const SCREENING_CLOSE: Field[] = [
  { key: "comments", label: "Comentarios", type: "long" },
  { key: "flags", label: "Fortalezas, áreas de mejora y posibles red flags para el Gerente", type: "long" },
];

export const OPERATIONS_SECTIONS: Section[] = [
  {
    title: "Bienvenida",
    intro: "Preséntate y confirma la plaza. Comparte salario base + bono por métricas. Pregunta si revisó el perfil de la plaza. Explica que dura 45–60 min en tres partes (historia personal, experiencia profesional, conexión entre ambas) y pide permiso para preguntas personales.",
    fields: [{ key: "welcome_done", label: "Bienvenida realizada", type: "done" }],
  },
  {
    title: "Parte 2 — Relax (preguntas personales)",
    fields: [
      { key: "childhood", label: "¿Cómo fue tu niñez y cómo era la relación con tu padre y madre?", type: "long" },
      { key: "events", label: "¿Qué eventos te marcaron y formaron la persona que ahora eres?", type: "long" },
      { key: "proud", label: "Dime 3–4 cosas de las que estés más orgulloso en tu vida.", type: "long" },
      { key: "against", label: "Una ocasión cuando todo estaba en tu contra. ¿Qué hiciste y cómo saliste exitoso?", type: "long" },
      { key: "mastery", label: "¿Alcanzaste maestría en algo (deportes, música, hobbies…)?", type: "long" },
      { key: "friends", label: "¿Cómo te describirían tus amigos?", type: "long" },
      { key: "learning", label: "¿Último libro, curso o seminario que tomaste?", type: "long" },
      { key: "sport", label: "¿Practicas algún deporte o ejercicio? ¿Con qué frecuencia?", type: "long" },
      { key: "personal_pass", label: "¿Pasa?", type: "yesno" },
    ],
  },
];
/** Chronological walkthrough: the form repeated these per job; here they appear once per job. */
export const JOB_FIELDS: Field[] = [
  { key: "place", label: "Lugar de trabajo", type: "text" },
  { key: "dates", label: "Fechas + tiempo", type: "text" },
  { key: "hired_for", label: "¿Para qué te contrataron?", hint: "Metas y métricas · ¿cómo sabías si eras exitoso?", type: "long" },
  { key: "achievements", label: "¿Logros de los que te sientes más orgulloso/a?", hint: "Jugadores A hablan de resultados y metas; B y C de eventos y personas.", type: "long" },
  { key: "low_points", label: "Puntos bajos en ese trabajo", hint: "¿Qué salió mal? · error más grande · ¿qué harías diferente? · ¿qué no te gustaba?", type: "long" },
  { key: "boss", label: "Nombre del jefe y cómo fue trabajar con él", type: "long" },
  { key: "boss_strength", label: "Mayor fortaleza de tu jefe como líder", type: "long" },
  { key: "boss_gap", label: "Mayor área de oportunidad de tu jefe", hint: "Escucha: así hablará luego de ti como líder.", type: "long" },
  { key: "leaders", label: "Preguntas para líderes (solo si tuvo gente a cargo)", hint: "¿Qué pensaba tu jefe de trabajar contigo? · fortaleza/debilidad · nota del equipo heredado · cambios · ¿contrataste/despediste? · ¿qué dirá tu equipo?", type: "long" },
  { key: "why_left", label: "¿Por qué dejó el trabajo?", type: "long" },
];
/** Chosen by the Operations Manager in the second filter. */
export const CONTRACT_TYPES = ["TEMPORAL", "PLAZA FIJA"] as const;

/** What the second filter decided about the position and the next Training; only known values and trimmed text. */
export function operationsHiringDetails(answers: unknown) {
  const a = (answers && typeof answers === "object" ? answers : {}) as Record<string, unknown>;
  const text = (k: string) => (typeof a[k] === "string" ? (a[k] as string).trim() : "");
  const contract = text("contract_type").toUpperCase();
  return {
    contractType: (CONTRACT_TYPES as readonly string[]).includes(contract) ? contract : "",
    trainingStart: text("training_start"),
    trainingSchedule: text("training_schedule"),
    details: text("hiring_details"),
  };
}

export const OPERATIONS_CLOSE: Section[] = [
  {
    title: "Valores",
    fields: [
      { key: "health", label: "¿Qué haces para mantenerte saludable?", type: "long" },
      { key: "spiritual", label: "¿Cuáles son tus creencias espirituales y cómo las practicas?", type: "long" },
      { key: "sleep", label: "¿A qué hora te duermes y te despiertas frecuentemente?", type: "text" },
      { key: "day", label: "Cuéntame cómo es un día normal para ti", type: "long" },
      { key: "values_pass", label: "¿Pasa?", type: "yesno" },
    ],
  },
  {
    title: "Plaza y Training",
    intro: "Estos datos salen en el correo interno que reciben las Generalistas cuando el candidato aprueba el tercer filtro.",
    fields: [
      { key: "contract_type", label: "Tipo de plaza", hint: "Obligatorio para dar «Pasa».", type: "choice", options: CONTRACT_TYPES },
      { key: "training_start", label: "Inicio del próximo Training", type: "date" },
      { key: "training_schedule", label: "Horario de Training", hint: "Ejemplo: Lunes a viernes, 8:00 AM – 5:00 PM", type: "text" },
      { key: "hiring_details", label: "Otros detalles para Generalistas", hint: "Lo que deban saber para la contratación. No escribas notas ni red flags de la entrevista.", type: "long" },
    ],
  },
  {
    title: "Finalización",
    fields: [
      { key: "fail_reason", label: "Motivo por el que no pasa (si aplica)", type: "long" },
      { key: "expectations", label: "Selling + expectativas dadas al candidato", type: "long" },
    ],
  },
];
export const TECHNICAL_SECTIONS: Section[] = [
  {
    title: "Clasificación del candidato",
    intro: "Obligatoria para cerrar el tercer filtro. A PLAYER y B PLAYER pueden pasar; C PLAYER no pasa.",
    fields: [{ key: "player_tier", label: "Tipo de jugador", type: "choice", options: PLAYER_TIERS, tones: PLAYER_TIER_TONE }],
  },
  {
    title: "Entrevista técnica",
    intro: "Formato general: registra lo que evaluaste según el puesto.",
    fields: [
      { key: "criteria", label: "Conocimientos técnicos evaluados", type: "long" },
      { key: "practical", label: "Prueba práctica o caso evaluado", type: "long" },
      { key: "strengths", label: "Fortalezas técnicas", type: "long" },
      { key: "improve", label: "Áreas de mejora", type: "long" },
      { key: "comments", label: "Comentarios generales", type: "long" },
    ],
  },
];
export const MAX_REFERENCES = 7;
export const MAX_JOBS = 5;
