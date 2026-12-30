export const normalizeApplicantEmail = (email: string) => email.trim().toLowerCase();

export const EXISTING_APPLICANT_MESSAGE =
  "An application already exists for this email. Please use Continue My Retake on the home page to access your existing application, or contact Recruitment. Do not create another profile.";

export function isDuplicateApplicantError(error: { message: string } | null) {
  return Boolean(error?.message.includes("applicant_email_exists"));
}