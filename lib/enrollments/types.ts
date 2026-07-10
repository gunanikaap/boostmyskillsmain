// Enrolment domain types. Errors are typed codes the UI can translate into safe
// messages WITHOUT exposing database details.

export type EnrollmentStatus = "active" | "inactive";

/** Where an enrolment originated: a direct credential enrol, or programme fan-out. */
export type EnrollmentSource = "direct" | "programme";

export interface EnrollmentRecord {
  id: string;
  userId: string;
  nodeId: string;
  status: EnrollmentStatus;
  source: EnrollmentSource;
  /** Set when source === 'programme'. */
  programmeId: string | null;
  enrolledAt: string;
}

export type EnrollmentErrorCode =
  | "not_authenticated"
  | "not_found"
  | "wrong_node_type"
  | "not_visible";

export interface EnrollmentFailure {
  ok: false;
  code: EnrollmentErrorCode;
}

export interface CredentialEnrollmentSuccess {
  ok: true;
  /** false when an identical active enrolment already existed (idempotent no-op). */
  created: boolean;
  enrollment: EnrollmentRecord;
}

export type CredentialEnrollmentResult = CredentialEnrollmentSuccess | EnrollmentFailure;

export interface ProgrammeEnrollmentSuccess {
  ok: true;
  createdProgramme: boolean;
  programme: EnrollmentRecord;
  /** One entry per linked, eligible credential that was enrolled (or already was). */
  credentials: Array<{ created: boolean; enrollment: EnrollmentRecord }>;
  /** Credentials linked to the programme that were skipped because they are not eligible. */
  skippedCredentialIds: string[];
}

export type ProgrammeEnrollmentResult = ProgrammeEnrollmentSuccess | EnrollmentFailure;
