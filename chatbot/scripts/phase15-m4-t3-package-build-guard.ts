import {
  SUBMISSION_PACKAGE_ERROR_CODES,
  SubmissionPackageError,
} from "@/lib/submission-packages/contracts";

export type M4T3PackageBuildTarget = {
  readonly projectId: string;
  readonly applicationId: string;
  readonly revision: number;
};

/**
 * Validate the fresh owning-service target and return its authoritative revision.
 * The package count is deliberately not an input: expectedVersion is the target
 * revision, even when no M8 package version exists yet.
 */
export function m4T3PackageBuildTargetVersion(input: {
  readonly target: M4T3PackageBuildTarget;
  readonly expectedProjectId: string;
  readonly expectedApplicationId: string;
  readonly expectedRevision: number;
}): number {
  if (
    input.target.projectId !== input.expectedProjectId ||
    input.target.applicationId !== input.expectedApplicationId ||
    !Number.isSafeInteger(input.target.revision) ||
    input.target.revision < 1 ||
    input.target.revision !== input.expectedRevision
  ) {
    throw new Error("m4_t3_package_target_revision_conflict");
  }
  return input.target.revision;
}

/** Only the package service's finite domain-code union is safe to emit. */
export function sanitizedSubmissionPackageErrorCode(
  error: unknown
): (typeof SUBMISSION_PACKAGE_ERROR_CODES)[number] | null {
  if (!(error instanceof SubmissionPackageError)) {
    return null;
  }
  return SUBMISSION_PACKAGE_ERROR_CODES.includes(error.code)
    ? error.code
    : null;
}

/** Preserve the pre-build target revision failure as a distinct safe code. */
export function sanitizedM4T3PackageBuildPreconditionCode(
  error: unknown
): "m4_t3_package_target_revision_conflict" | null {
  return error instanceof Error &&
    error.message === "m4_t3_package_target_revision_conflict"
    ? "m4_t3_package_target_revision_conflict"
    : null;
}
