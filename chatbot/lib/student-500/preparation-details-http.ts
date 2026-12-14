import "server-only";

import { z } from "zod";
import { auth } from "@/app/(auth)/auth";
import { ProjectFoundationError } from "@/lib/db/project-foundation-utils";
import { projectChatWritesEnabled } from "@/lib/projects/chat-policy";
import { Student500Error, student500ApplicationsEnabled } from "./contracts";

export const preparationScopeSchema = z.object({
  projectId: z.string().uuid(),
  applicationId: z.string().uuid(),
});

export function preparationResponse(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function preparationScope(params: unknown, allowNewDraft = false) {
  const session = await auth();
  const scope = (
    allowNewDraft
      ? preparationScopeSchema.extend({
          applicationId: z.union([z.string().uuid(), z.literal("new")]),
        })
      : preparationScopeSchema
  ).safeParse(params);
  if (session?.user.type !== "regular" || session.user.role !== "user") {
    return preparationResponse({ status: "unauthorized" }, 401);
  }
  if (!scope.success) {
    return preparationResponse({ status: "not_found" }, 404);
  }
  if (!student500ApplicationsEnabled() || !projectChatWritesEnabled()) {
    return preparationResponse({ status: "unavailable" }, 503);
  }
  return { ...scope.data, actorUserId: session.user.id };
}

export function preparationFailure(error: unknown) {
  if (
    error instanceof ProjectFoundationError &&
    ["project_forbidden", "project_not_found", "project_closed"].includes(
      error.code
    )
  ) {
    return preparationResponse({ status: "not_found" }, 404);
  }
  if (error instanceof Student500Error) {
    if (
      [
        "revision_conflict",
        "idempotency_conflict",
        "application_archived",
      ].includes(error.code)
    ) {
      return preparationResponse({ status: "changed" }, 409);
    }
    if (
      [
        "actor_not_eligible",
        "project_forbidden",
        "project_not_found",
        "project_closed",
        "application_not_found",
      ].includes(error.code)
    ) {
      return preparationResponse({ status: "not_found" }, 404);
    }
  }
  return preparationResponse({ status: "unavailable" }, 503);
}
