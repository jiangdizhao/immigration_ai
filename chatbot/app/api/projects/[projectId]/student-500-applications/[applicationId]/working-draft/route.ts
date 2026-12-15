import { z } from "zod";
import { readBoundedEditorialJsonBody } from "@/lib/policy-intelligence/editorial-api";
import { evaluateWidgetSubmission } from "@/lib/political-gate";
import { listStageChatBindings } from "@/lib/projects/stage-chat-repository";
import { STUDENT_500_WORKSPACE_STEPS } from "@/lib/projects/stage-keys";
import { student500WorkingDraft } from "@/lib/student-500/postgres-repository";
import { student500PreparationService } from "@/lib/student-500/preparation/runtime";
import {
  preparationFailure,
  preparationResponse,
  preparationScope,
} from "@/lib/student-500/preparation-details-http";

type Context = {
  params: Promise<{ projectId: string; applicationId: string }>;
};
const keySchema = z
  .object({
    step: z.enum(STUDENT_500_WORKSPACE_STEPS),
    kind: z.enum(["basic", "preparation", "gs", "chat"]),
  })
  .strict();
const writeSchema = z
  .object({
    expectedRevision: z.number().int().nonnegative(),
    baseVersion: z.string().max(96),
    operationId: z.string().uuid(),
    content: z.record(z.string(), z.unknown()).nullable(),
  })
  .strict();

async function draft(request: Request, context: Context) {
  const scope = await preparationScope(await context.params, true);
  if (scope instanceof Response) {
    return scope;
  }
  if (
    request.headers.get("sec-fetch-site") === "cross-site" ||
    request.headers.get("x-draft-actor") !== scope.actorUserId
  ) {
    return preparationResponse({ status: "not_found" }, 404);
  }
  const key = keySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams)
  );
  if (!key.success) {
    return preparationResponse({ status: "invalid_request" }, 400);
  }
  const validChat = async (base: string) => {
    const stage = key.data.step;
    return (await listStageChatBindings(scope)).some(
      (b) => b.stageKey === stage && b.chatId === base
    );
  };
  try {
    if (request.method === "GET") {
      const draft = await student500WorkingDraft(scope, key.data);
      if (
        draft?.content &&
        key.data.kind === "chat" &&
        !(await validChat(draft.baseVersion))
      ) {
        // Legacy unsent text was already keyed by step. Only rebase its read
        // view when both the old and the new owner bindings are proven.
        if (
          key.data.step === "student500_identity" ||
          key.data.step === "student500_education"
        ) {
          const owned = await listStageChatBindings(scope);
          const next = owned.find((b) => b.stageKey === key.data.step);
          if (
            next &&
            owned.some(
              (b) =>
                b.stageKey === "student500_planning" &&
                b.chatId === draft.baseVersion
            )
          )
            return preparationResponse({
              draft: { ...draft, baseVersion: next.chatId },
            });
        }
        return preparationResponse({ status: "not_found" }, 404);
      }
      if (key.data.kind === "gs" && draft?.content) {
        const base = await student500PreparationService.getDraft({
          ...scope,
          draftId: draft.baseVersion,
        });
        if (base.redactedSectionCount) {
          return preparationResponse({ status: "sources_changed" }, 409);
        }
      }
      return preparationResponse({ draft });
    }
    if (!request.headers.get("content-type")?.startsWith("application/json")) {
      return preparationResponse({ status: "invalid_request" }, 400);
    }
    const body = await readBoundedEditorialJsonBody(request, 65_536);
    if (body instanceof Response) {
      return body;
    }
    const change = writeSchema.safeParse(body);
    if (
      !change.success ||
      evaluateWidgetSubmission({ currentIntakeFacts: change.data.content })
        .decision === "block"
    ) {
      return preparationResponse({ status: "invalid_request" }, 400);
    }
    const content = change.data.content;
    if (content) {
      const shape = {
        chat: z.object({ text: z.string() }).strict(),
        basic: z.object({ draft: z.record(z.string(), z.unknown()) }).strict(),
        preparation: z
          .object({
            details: z.record(z.string(), z.unknown()),
            declaration: z.enum([
              "unknown",
              "reported_held",
              "reported_not_held",
            ]),
          })
          .strict(),
        gs: z.object({ edits: z.record(z.string(), z.string()) }).strict(),
      }[key.data.kind];
      if (!shape.safeParse(content).success) {
        return preparationResponse({ status: "invalid_request" }, 400);
      }
    }
    if (
      key.data.kind === "chat" &&
      !(await validChat(change.data.baseVersion))
    ) {
      return preparationResponse({ status: "not_found" }, 404);
    }
    if (key.data.kind === "gs" && change.data.content) {
      const base = await student500PreparationService.getDraft({
        ...scope,
        draftId: change.data.baseVersion,
      });
      if (base.redactedSectionCount) {
        return preparationResponse({ status: "sources_changed" }, 409);
      }
    }
    return preparationResponse({
      draft: await student500WorkingDraft(scope, key.data, change.data),
    });
  } catch (error) {
    return preparationFailure(error);
  }
}
export { draft as GET, draft as PUT };
