import { deterministicMessageId } from "@/lib/conversations/message-identity";
import type { ProjectAssistantContext } from "@/lib/projects/project-assistant-context";
import { bindProjectActionSuggestion } from "./ai-action-suggestions";
import {
  bindCourseResearchResultWithDiagnostics,
  courseResearchDiagnosticsSchema,
  courseResearchScopeFingerprint,
} from "./course-research";

export function bindDirectProjectTurnOutput(input: {
  data: {
    course_research_result?: unknown;
    ai_action_suggestion?: unknown;
    retrieval_debug?: Record<string, unknown>;
  };
  context: ProjectAssistantContext | null;
  chatId: string | null;
  projectId: string | null;
  turnId: string | null;
  catalogueScopeKey?: string;
}) {
  const { context, chatId, projectId, data, turnId } = input;
  if (!turnId || !context?.activeStep || !projectId || !chatId) {
    return {
      courseResearchResult: null,
      aiActionSuggestion: null,
      courseResearchDiagnostics: null,
    };
  }

  const binding = bindCourseResearchResultWithDiagnostics({
    value: data.course_research_result,
    context,
    chatId,
    projectId,
    assistantMessageId: deterministicMessageId(`assistant:${turnId}`),
  });
  const parsed = courseResearchDiagnosticsSchema.safeParse(
    data.retrieval_debug?.course_research
  );
  const scope = parsed.success
    ? courseResearchScopeFingerprint({
        projectId,
        chatId,
        activeStep: context.activeStep,
      })
    : null;
  const courseResearchDiagnostics =
    parsed.success && scope && parsed.data.scope_fingerprint === scope
      ? courseResearchDiagnosticsSchema.parse({
          ...parsed.data,
          server_scope_fingerprint: scope,
          frontend_binding_status: binding.status,
          frontend_binding_reason: binding.reason,
          frontend_bound_candidate_count: binding.boundCandidateCount,
        })
      : null;
  return {
    courseResearchResult:
      binding.result && input.catalogueScopeKey
        ? { ...binding.result, catalogueScopeKey: input.catalogueScopeKey }
        : binding.result,
    aiActionSuggestion: bindProjectActionSuggestion({
      value: data.ai_action_suggestion,
      context,
      chatId,
      projectId,
    }),
    courseResearchDiagnostics,
  };
}
