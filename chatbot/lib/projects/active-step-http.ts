import {
  type ActiveStepContextError,
  activeStepContextErrorMessage,
} from "@/lib/workspace/active-step-context";

export function activeStepContextFailureResponse(
  error: ActiveStepContextError,
  context: { requestId: string; language: "en" | "zh"; route: string }
): Response {
  const status = {
    active_step_selection_stale: 409,
    active_step_selection_invalid: 400,
    active_step_context_unavailable: 503,
  }[error.code];
  console.warn(
    JSON.stringify({
      event: "widget_active_step_context_rejected",
      request_id: context.requestId,
      route: context.route,
      code: error.code,
    })
  );
  return Response.json(
    {
      code: error.code,
      error: activeStepContextErrorMessage(error.code, context.language),
    },
    { status, headers: { "X-Request-ID": context.requestId } }
  );
}
