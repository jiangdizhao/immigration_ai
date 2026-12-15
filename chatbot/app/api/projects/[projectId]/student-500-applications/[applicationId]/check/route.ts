import { isStudent500WorkspaceStep } from "@/lib/projects/stage-keys";
import {
  currentPreparationCheck,
  receiveIssue,
} from "@/lib/student-500/current-preparation-check";
import {
  preparationFailure,
  preparationResponse,
  preparationScope,
} from "@/lib/student-500/preparation-details-http";
import { queuePublicTopics } from "@/lib/student-500/public-rules";

type Context = {
  params: Promise<{ projectId: string; applicationId: string }>;
};
async function check(request: Request, ctx: Context) {
  const scope = await preparationScope(await ctx.params);
  if (scope instanceof Response) {
    return scope;
  }
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return preparationResponse({ status: "invalid_request" }, 400);
  }
  try {
    const params = new URL(request.url).searchParams;
    const step = params.get("step");
    // The first opening of a step may bind its Chat during this read.
    // Recompose once against fresh authority. Never return the discarded result.
    let check = await currentPreparationCheck(scope).catch((error) => {
      if (
        request.method === "GET" &&
        error instanceof Error &&
        error.message === "check_inputs_changed"
      )
        return currentPreparationCheck(scope);
      throw error;
    });
    if (request.method === "GET" && isStudent500WorkspaceStep(step)) {
      await queuePublicTopics(step);
    }
    if (request.method === "POST" && isStudent500WorkspaceStep(step)) {
      if (params.get("notice") === "1") {
        return preparationResponse({
          issue: await receiveIssue(scope, check, step),
        });
      }
      await queuePublicTopics(step, step === "student500_review");
      check = await currentPreparationCheck(scope);
    }
    return preparationResponse({ check });
  } catch (error) {
    return preparationFailure(error);
  }
}
export { check as GET, check as POST };
