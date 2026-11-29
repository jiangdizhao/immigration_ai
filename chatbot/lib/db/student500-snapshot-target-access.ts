import { guestRegex } from "@/lib/constants";

type ProjectAccess = "owner" | "member" | "none";

type Student500SnapshotTargetAccessInput = {
  actor: { email: string | null; role: string } | null;
  application: {
    id: string;
    ownerUserId: string;
    projectId: string;
    status: string;
  } | null;
  actorUserId: string;
  projectAccess: ProjectAccess;
  projectId: string;
  targetId: string;
};

/**
 * Student 500 readiness is private to the application's owner even when another
 * customer has active Project membership. Keep this check ahead of every M4/M8
 * metadata read in the managed-handoff snapshot transaction.
 */
export function isStudent500SnapshotTargetAuthorized(
  input: Student500SnapshotTargetAccessInput
): boolean {
  return (
    input.projectAccess !== "none" &&
    input.actor?.role === "user" &&
    !guestRegex.test(input.actor.email ?? "") &&
    input.application !== null &&
    input.application.id === input.targetId &&
    input.application.projectId === input.projectId &&
    input.application.ownerUserId === input.actorUserId &&
    input.application.status !== "archived"
  );
}
