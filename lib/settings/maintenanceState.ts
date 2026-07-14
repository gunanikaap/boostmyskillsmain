// Day 7 — maintenance state: the PURE half.
//
// Deliberately imports nothing at all (no db, no next/*), so the node test runner loads it
// directly as real code — the same discipline as lib/auth/roles.ts, lib/player/youtube.ts
// and lib/content/validators.ts.
//
// This module is the entire trust surface for the stored settings row: it decides whether
// the platform is locked. Keeping it dependency-free is what makes that decision testable.

export const MAINTENANCE_KEY = "maintenance_mode";

export const DEFAULT_MAINTENANCE_MESSAGE = "BoostMySkills is temporarily undergoing maintenance.";

const MESSAGE_MAX = 500;

export interface MaintenanceState {
  enabled: boolean;
  message: string;
  updatedAt: string | null;
  /** A SAFE admin identifier — the user id, never an email. The audit trail carries the rest. */
  updatedBy: string | null;
}

/**
 * Parse the stored jsonb defensively. Never throws.
 *
 * FAILS SAFE: `enabled` is true only when the stored value is the boolean `true`. A
 * corrupt, missing, string ("true"), numeric (1) or otherwise junk row therefore means the
 * site is OPEN. Getting this backwards would let one bad row lock every learner out of the
 * platform, which is a far worse failure than a maintenance flag that silently does
 * nothing — so the parser is deliberately strict about what counts as "on".
 *
 * It also tolerates the Day 1 seed's original shape, `{"enabled": false}`, which carries
 * none of the Day 7 fields.
 */
export function parseMaintenanceState(value: unknown): MaintenanceState {
  const v = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<
    string,
    unknown
  >;

  const rawMessage =
    typeof v.message === "string" && v.message.trim().length > 0
      ? v.message.trim()
      : DEFAULT_MAINTENANCE_MESSAGE;

  return {
    enabled: v.enabled === true,
    message: rawMessage.slice(0, MESSAGE_MAX),
    updatedAt: typeof v.updatedAt === "string" ? v.updatedAt : null,
    updatedBy: typeof v.updatedBy === "string" ? v.updatedBy : null,
  };
}

export function validateMaintenanceMessage(message: string): { ok: boolean; error?: string } {
  if (message.length > MESSAGE_MAX) {
    return { ok: false, error: `The message must be ${MESSAGE_MAX} characters or fewer.` };
  }
  return { ok: true };
}
