import { ipAddress } from "@vercel/functions";
import type { z } from "zod";
import { auth } from "@/app/(auth)/auth";
import { allowedModelIds } from "@/lib/ai/models";
import { normalizeAssistantMode } from "@/lib/assistant-mode";
import {
  assistantModeAccessPolicy,
  isGuestAssistantUser,
} from "@/lib/assistant-mode-access";
import { deterministicMessageId } from "@/lib/conversations/message-identity";
import { updateWidgetConversationBookkeeping } from "@/lib/conversations/widget-conversation-bookkeeping";
import {
  beginWidgetTurn,
  completeWidgetTurn,
  completeWidgetTurnFromParts,
  failWidgetTurn,
  resolveClientTurnId,
  startWidgetTurnHeartbeat,
  type WidgetTurnHeartbeat,
  type WidgetTurnPersistence,
  type WidgetTurnStart,
  widgetFieldsFromAssistantParts,
} from "@/lib/conversations/widget-turn";
import {
  type messageSchema,
  legalCheckWidgetRequestSchema as widgetRequestBodySchema,
} from "@/lib/conversations/widget-turn-schemas";
import {
  getImmigrationConversationByChatId,
  getUserEntitlementById,
} from "@/lib/db/queries";
import { defaultAgentRuntimeDebug } from "@/lib/default-agent-runtime-debug";
import { ChatbotError } from "@/lib/errors";
import { createImmigrationAnswerTraceLink } from "@/lib/lawyer-requests/service";
import { buildImmigrationAnswerTraceLinkValues } from "@/lib/lawyer-requests/trace-link";
import { requestLegalService } from "@/lib/legal-service-transport";
import { customerDocumentSources } from "@/lib/matter-documents/ai-evidence";
import {
  acknowledgedCustomerDocumentProvenance,
  customerDocumentUsageState,
  persistedCustomerDocumentUsedIds,
} from "@/lib/matter-documents/customer-document-provenance";
import { resolveConversationPolicyTopicContextEntry } from "@/lib/policy-intelligence-server";
import {
  blockedResponseForLocale,
  evaluateWidgetSubmission,
  sanitizePoliticalHistory,
} from "@/lib/political-gate";
import { activeStepContextFailureResponse } from "@/lib/projects/active-step-http";
import { guardProjectChatIngress } from "@/lib/projects/chat-ingress";
import { projectContextRequestPayload } from "@/lib/projects/project-context";
import {
  student500CurrentMessage,
  student500ScopedDocuments,
} from "@/lib/projects/student500-frontend-history";
import { student500TurnProvenance } from "@/lib/projects/student500-turn-provenance";
import { preservePublicAnswer } from "@/lib/public-answer-preservation";
import { checkIpRateLimit } from "@/lib/ratelimit";
import { LEGAL_SERVICE_TIMEOUT_MS } from "@/lib/server-http-timeouts";
import {
  ActiveStepContextError,
  type ActiveStepContextV1,
  type ActiveStepSelectionV1,
} from "@/lib/workspace/active-step-context";
import { bindProjectActionSuggestion } from "@/lib/workspace/ai-action-suggestions";
import { resolveWorkspaceContext } from "@/lib/workspace/context-resolver";
import {
  bindCourseResearchResultWithDiagnostics,
  courseResearchDiagnosticsSchema,
  courseResearchScopeFingerprint,
  courseResearchSelectionScopeFingerprint,
} from "@/lib/workspace/course-research";
import { collectionRequestIdentity } from "@/lib/workspace/course-turn";
import {
  catalogueResearchScopeKey,
  courseTurnProviderPayload,
} from "@/lib/workspace/course-turn-server";
import { bindProjectNavigationAnswer } from "@/lib/workspace/project-platform-actions";

export const maxDuration = 390;

const SHOW_WIDGET_DEBUG = process.env.NEXT_PUBLIC_WIDGET_DEBUG === "true";

type ResponseLanguage = "en" | "zh";

type LegalCitation = {
  title?: string;
  authority?: string | null;
  section_ref?: string | null;
  url?: string | null;
  quote_text?: string | null;
  source_id?: string | null;
  source_type?: string | null;
  used_for?: string | null;
};

type LegalServiceResponse = {
  customer_document_evidence_used?: boolean;
  customer_document_usage?: string;
  /** R2: bounded, request-authorized acknowledged document ids. */
  customer_document_used_ids?: string[];
  trace_id?: string | null;
  answer?: string;
  architecture_version?: string | null;
  ai_action_suggestion?: unknown;
  course_research_result?: unknown;
  response_language?: string | null;
  research_status?: "not_required" | "complete" | "incomplete" | null;
  citations?: LegalCitation[];
  compact_sources?: string[];
  user_display_mode?: string | null;
  follow_up_questions?: string[];
  missing_facts?: string[];
  confidence?: string | null;
  escalate?: boolean;
  next_action?: string | null;
  matter_id?: string | null;
  conversation_state?: string | null;
  case_hypothesis?: {
    issue_type?: string | null;
    visa_type?: string | null;
    primary_operation_type?: string | null;
    candidates?: Array<{
      operation_type?: string | null;
      score?: number | null;
      why_it_fits?: string | null;
    }> | null;
    decisive_next_facts?: string[] | null;
  } | null;
  fact_slot_states?: Array<{
    fact_key?: string | null;
    label?: string | null;
    status?: string | null;
    value?: unknown;
    value_display?: string | null;
    source?: string | null;
    required?: boolean;
    blocking?: boolean;
    why_needed?: string | null;
  }> | null;
  interaction_plan?: {
    mode?: string | null;
    answer_mode?: string | null;
    next_action?: string | null;
    primary_prompt?: string | null;
    requested_facts?: Array<{
      fact_key?: string | null;
      label?: string | null;
      prompt?: string | null;
      input_type?: string | null;
      options?: string[] | null;
      required?: boolean;
      blocking?: boolean;
      why_needed?: string | null;
    }> | null;
    missing_required_facts?: string[] | null;
    warnings?: string[] | null;
    known_facts_summary?: Record<string, unknown> | null;
    progress?: {
      collected_required?: number | null;
      total_required?: number | null;
    } | null;
  } | null;
  retrieval_debug?: Record<string, any>;
};

function serializeFrontendMessages(messages: z.infer<typeof messageSchema>[]) {
  return messages.map((message, index) => ({
    id: message.id,
    role: message.role,
    index,
    text: message.parts
      .filter((part): part is { type: "text"; text: string } => {
        return (
          typeof part === "object" && part !== null && part.type === "text"
        );
      })
      .map((part) => part.text)
      .join("\n")
      .trim(),
  }));
}

function extractLatestUserText(
  messages: z.infer<typeof messageSchema>[]
): string | null {
  const lastUserMessage = [...messages]
    .reverse()
    .find((m) => m.role === "user");
  if (!lastUserMessage) {
    return null;
  }

  const text = lastUserMessage.parts
    .filter((part): part is { type: "text"; text: string } => {
      return typeof part === "object" && part !== null && part.type === "text";
    })
    .map((part) => part.text)
    .join("\n")
    .trim();

  return text.length > 0 ? text : null;
}

function latestUserMessageId(
  messages: z.infer<typeof messageSchema>[]
): string | null {
  const lastUserMessage = [...messages]
    .reverse()
    .find((message) => message.role === "user");
  const id = lastUserMessage?.id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

function detectResponseLanguage(text: string): ResponseLanguage {
  return /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(text) ? "zh" : "en";
}

function normalizeResponseLanguage(
  value: string | null | undefined,
  fallback: ResponseLanguage
): ResponseLanguage {
  return value?.toLowerCase().startsWith("zh") ? "zh" : fallback;
}

function fallbackText(
  data: LegalServiceResponse,
  responseLanguage: ResponseLanguage
): string {
  if (data.answer?.trim()) {
    return data.answer.trim();
  }
  return responseLanguage === "zh"
    ? "抱歉，我现在无法生成回复。"
    : "Sorry, I could not generate a response right now.";
}

function firstRequestedFactPrompt(data: LegalServiceResponse): string | null {
  const prompt = data.interaction_plan?.requested_facts?.[0]?.prompt;
  return typeof prompt === "string" && prompt.trim() ? prompt.trim() : null;
}

function publicFallbackAnswer(
  data: LegalServiceResponse,
  responseLanguage: ResponseLanguage
): string {
  const nextPrompt = firstRequestedFactPrompt(data);
  const operation = data.case_hypothesis?.primary_operation_type ?? "";
  const is485 =
    operation.startsWith("485") || operation.includes("temporary_graduate");

  if (responseLanguage === "zh") {
    let answer = is485
      ? "根据你提供的信息，这看起来是一个 Subclass 485 Temporary Graduate visa 问题。我可以先给你一般性方向，但还需要一个关键信息才能更准确判断。"
      : "我可以先给你一般性方向，但还需要一个关键信息，才能把说明更准确地对应到你的情况。";
    if (nextPrompt) {
      answer += `

一个简单问题：${nextPrompt}`;
    }
    return answer;
  }

  let answer = is485
    ? "Based on what you told me, this appears to be a Subclass 485 Temporary Graduate visa question. I can give a cautious first view, but I need one key detail before making it more specific."
    : "I can give general guidance, but I need one key detail before making it more specific to your situation.";
  if (nextPrompt) {
    answer += `

One quick question: ${nextPrompt}`;
  }
  return answer;
}

function publicSafeText(
  data: LegalServiceResponse,
  responseLanguage: ResponseLanguage
): { text: string; preservedBackendAnswer: boolean } {
  return preservePublicAnswer({
    backendAnswer: data.answer,
    emptyFallback: fallbackText(data, responseLanguage),
    forbiddenFallback: publicFallbackAnswer(data, responseLanguage),
  });
}

function normalizeNextAction(nextAction: string | null | undefined) {
  if (nextAction === "answer") {
    return "provide_answer";
  }
  if (
    nextAction === "ask_followup" ||
    nextAction === "suggest_consultation" ||
    nextAction === "provide_answer" ||
    nextAction === "wait_for_user" ||
    nextAction === "none"
  ) {
    return nextAction;
  }
  return "ask_followup";
}

function uniqueStrings(values: string[]) {
  return Array.from(
    new Set(values.map((value) => value.trim()).filter(Boolean))
  );
}

function _pfvdLiveChunkCount(debug: Record<string, any>) {
  const value =
    debug.proposal_first_verification_depth?.evidence_summary?.live_chunk_count;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function pfvdEvidenceSummaryFromDebug(dbg: Record<string, any>) {
  return dbg.proposal_first_verification_depth?.evidence_summary ?? null;
}

function pfvdLiveChunkCountFromDebug(dbg: Record<string, any>) {
  const count = pfvdEvidenceSummaryFromDebug(dbg)?.live_chunk_count;
  return typeof count === "number" && Number.isFinite(count) ? count : 0;
}

function normalizedLiveFetchUsedFromDebug(dbg: Record<string, any>) {
  return Boolean(dbg.live_fetch_used) || pfvdLiveChunkCountFromDebug(dbg) > 0;
}

function normalizedLiveResultCountFromDebug(dbg: Record<string, any>) {
  if (
    typeof dbg.live_result_count === "number" &&
    Number.isFinite(dbg.live_result_count)
  ) {
    return dbg.live_result_count;
  }
  return pfvdLiveChunkCountFromDebug(dbg);
}

function normalizeCompactSources(data: LegalServiceResponse) {
  const fromBackend = uniqueStrings(
    (data.compact_sources ?? []).filter(
      (item): item is string => typeof item === "string"
    )
  );
  if (fromBackend.length > 0) {
    return fromBackend;
  }

  const fromCitations = uniqueStrings(
    (data.citations ?? [])
      .map((citation) => {
        const title = citation.title?.trim();
        const authority = citation.authority?.trim();
        if (authority && title) {
          return `${authority} — ${title}`;
        }
        return title || authority || "";
      })
      .filter(Boolean)
  );
  return fromCitations;
}

function normalizeCaseHypothesis(
  caseHypothesis: LegalServiceResponse["case_hypothesis"]
) {
  if (!caseHypothesis) {
    return null;
  }
  return {
    issue_type: caseHypothesis.issue_type ?? null,
    visa_type: caseHypothesis.visa_type ?? null,
    primary_operation_type: caseHypothesis.primary_operation_type ?? null,
    candidate_operations: (caseHypothesis.candidates ?? [])
      .filter((candidate) => candidate?.operation_type)
      .map((candidate) => ({
        operation_type: candidate.operation_type ?? "",
        score: candidate.score ?? null,
        reason: candidate.why_it_fits ?? null,
      })),
    decisive_next_facts: caseHypothesis.decisive_next_facts ?? [],
  };
}

function normalizeFactSlotStates(
  factSlotStates: LegalServiceResponse["fact_slot_states"]
) {
  return (factSlotStates ?? [])
    .filter((slot) => slot?.fact_key)
    .map((slot) => ({
      key: slot.fact_key ?? "",
      fact_key: slot.fact_key ?? "",
      label: slot.label ?? slot.fact_key ?? "",
      status: slot.status ?? null,
      value:
        typeof slot.value === "string" ||
        typeof slot.value === "number" ||
        typeof slot.value === "boolean"
          ? slot.value
          : null,
      valueDisplay:
        slot.value_display ??
        (typeof slot.value === "string" ||
        typeof slot.value === "number" ||
        typeof slot.value === "boolean"
          ? String(slot.value)
          : null),
      source: slot.source ?? null,
      required: Boolean(slot.required),
      blocking: Boolean(slot.blocking),
      why_needed: slot.why_needed ?? null,
      input_type: null,
      options: [],
    }));
}

function normalizeInteractionPlan(
  interactionPlan: LegalServiceResponse["interaction_plan"]
) {
  if (!interactionPlan) {
    return null;
  }

  const completed = interactionPlan.progress?.collected_required ?? 0;
  const total = interactionPlan.progress?.total_required ?? 0;

  return {
    mode: interactionPlan.mode ?? null,
    answer_mode: interactionPlan.answer_mode ?? null,
    next_action: normalizeNextAction(interactionPlan.next_action),
    primary_prompt: interactionPlan.primary_prompt ?? null,
    requested_facts: (interactionPlan.requested_facts ?? [])
      .filter((fact) => fact?.fact_key)
      .map((fact) => ({
        key: fact.fact_key ?? "",
        fact_key: fact.fact_key ?? "",
        label: fact.label ?? fact.fact_key ?? "",
        prompt: fact.prompt ?? null,
        why_needed: fact.why_needed ?? null,
        required: Boolean(fact.required),
        blocking: Boolean(fact.blocking),
        input_type: fact.input_type ?? "short_text",
        options: fact.options ?? [],
      })),
    missing_required_facts: interactionPlan.missing_required_facts ?? [],
    warnings: interactionPlan.warnings ?? [],
    known_facts_summary: (interactionPlan.known_facts_summary ?? {}) as Record<
      string,
      string | number | boolean | null
    >,
    progress: {
      completed,
      total,
      ratio: total > 0 ? completed / total : 0,
    },
  };
}

function normalizeRetrievalDebug(
  retrievalDebug: LegalServiceResponse["retrieval_debug"]
) {
  const dbg = retrievalDebug ?? {};
  const pfvd = dbg.proposal_first_verification_depth ?? {};
  const customerQuality = dbg.customer_answer_quality ?? {};
  const customerPlan = customerQuality.customer_answer_plan ?? {};
  const normalized = {
    effective_question:
      (typeof dbg.effective_question === "string" && dbg.effective_question) ||
      (typeof dbg.contextualization?.standalone_question === "string" &&
        dbg.contextualization.standalone_question) ||
      null,
    local_sufficient: dbg.sufficiency_gate?.local_sufficient ?? null,
    need_live_fetch: dbg.sufficiency_gate?.need_live_fetch ?? null,
    live_fetch_used: normalizedLiveFetchUsedFromDebug(dbg),
    live_result_count: normalizedLiveResultCountFromDebug(dbg),
    top_titles: Array.isArray(dbg.top_titles) ? dbg.top_titles : [],
    stageTiming: dbg.stage_timing ?? pfvd.stage_timing ?? null,
    pfvdStageTiming: pfvd.stage_timing ?? null,
    pfvdEvidenceSummary: pfvd.evidence_summary ?? null,
    answerScopeContract:
      pfvd.answer_scope_contract ??
      customerQuality.answer_scope_contract ??
      customerPlan.answer_scope_contract ??
      null,
    coverageAudit:
      pfvd.coverage_audit ??
      customerQuality.coverage_audit ??
      customerPlan.coverage_audit ??
      null,
    publicOptionCoverageMap:
      pfvd.public_option_coverage_map ??
      customerQuality.public_option_coverage_map ??
      customerPlan.public_option_coverage_map ??
      [],
  };
  const runtimeDebug = defaultAgentRuntimeDebug(dbg);
  return runtimeDebug
    ? { ...normalized, defaultAgentRuntime: runtimeDebug }
    : normalized;
}

function withCourseResearchFrontendBinding(
  retrievalDebug: ReturnType<typeof normalizeRetrievalDebug>,
  binding: ReturnType<typeof bindCourseResearchResultWithDiagnostics> | null,
  identity: {
    chatId: string | null;
    selection: ActiveStepSelectionV1 | null;
    serverResolved: ActiveStepContextV1 | null;
  }
) {
  if (!retrievalDebug || !binding) {
    return retrievalDebug;
  }
  const runtimeValue = (retrievalDebug as Record<string, unknown>)
    .defaultAgentRuntime;
  const runtime =
    runtimeValue &&
    typeof runtimeValue === "object" &&
    !Array.isArray(runtimeValue)
      ? (runtimeValue as Record<string, unknown>)
      : {};
  const diagnostics = courseResearchDiagnosticsSchema.safeParse(
    runtime.course_research
  );
  if (!diagnostics.success) {
    return retrievalDebug;
  }
  const clientScopeFingerprint =
    identity.chatId && identity.selection
      ? courseResearchSelectionScopeFingerprint({
          chatId: identity.chatId,
          selection: identity.selection,
        })
      : null;
  const serverScopeFingerprint =
    identity.chatId && identity.serverResolved
      ? courseResearchScopeFingerprint({
          projectId: identity.serverResolved.projectId,
          chatId: identity.chatId,
          activeStep: identity.serverResolved,
        })
      : null;
  const pythonScopeFingerprint = diagnostics.data.scope_fingerprint;
  const hasAnyScope = Boolean(
    identity.selection || identity.serverResolved || pythonScopeFingerprint
  );
  const scopeMatch = hasAnyScope
    ? Boolean(
        clientScopeFingerprint &&
          serverScopeFingerprint &&
          pythonScopeFingerprint &&
          clientScopeFingerprint === serverScopeFingerprint &&
          serverScopeFingerprint === pythonScopeFingerprint
      )
    : null;
  const nextDiagnostics = courseResearchDiagnosticsSchema.safeParse({
    ...diagnostics.data,
    client_scope_fingerprint: clientScopeFingerprint,
    server_scope_fingerprint: serverScopeFingerprint,
    scope_match: scopeMatch,
    client_requested_workflow_kind: identity.selection?.workflowKind ?? null,
    client_requested_step_key: identity.selection?.stepKey ?? null,
    client_requested_target_kind: identity.selection?.targetKind ?? null,
    server_resolved_workflow_kind:
      identity.serverResolved?.workflowKind ?? null,
    server_resolved_step_key: identity.serverResolved?.stepKey ?? null,
    server_resolved_target_kind: identity.serverResolved?.targetKind ?? null,
    frontend_binding_status: binding.status,
    frontend_binding_reason: binding.reason,
    frontend_bound_candidate_count: binding.boundCandidateCount,
  });
  if (!nextDiagnostics.success) {
    return retrievalDebug;
  }
  return {
    ...retrievalDebug,
    defaultAgentRuntime: {
      ...runtime,
      course_research: nextDiagnostics.data,
    },
  };
}

function extractEvidenceGaps(
  retrievalDebug: LegalServiceResponse["retrieval_debug"]
) {
  if (!SHOW_WIDGET_DEBUG) {
    return [];
  }
  const dbg = retrievalDebug ?? {};
  if (Array.isArray(dbg.evidence_gaps)) {
    return dbg.evidence_gaps.filter(
      (item: unknown): item is string => typeof item === "string"
    );
  }
  if (Array.isArray(dbg.internal_evidence_gaps)) {
    return dbg.internal_evidence_gaps.filter(
      (item: unknown): item is string => typeof item === "string"
    );
  }
  return [];
}

function logWidgetDebug(params: {
  sessionId: string;
  question: string;
  matterId?: string | null;
  response: LegalServiceResponse;
  responseLanguage: ResponseLanguage;
  researchStatus?: LegalServiceResponse["research_status"];
}) {
  const dbg = params.response.retrieval_debug ?? {};
  const pfvd = dbg.proposal_first_verification_depth ?? null;
  const customerQuality = dbg.customer_answer_quality ?? null;
  const unified =
    dbg.unified_context ?? dbg.proposal_first_exhaustive_discovery ?? null;
  console.log("\n=== widget-chat debug ===");
  console.log("sessionId:", params.sessionId);
  console.log("matterId(in):", params.matterId ?? null);
  console.log("matterId(out):", params.response.matter_id ?? null);
  console.log("responseLanguage:", params.responseLanguage);
  console.log("researchStatus:", params.researchStatus ?? null);
  console.log("originalQuestion:", dbg.original_question ?? params.question);
  console.log(
    "effectiveQuestion:",
    dbg.effective_question ??
      dbg.contextualization?.standalone_question ??
      params.question
  );
  console.log("usedHistory:", dbg.contextualization?.used_history ?? false);
  console.log("contextReason:", dbg.contextualization?.reason ?? null);
  console.log(
    "localSufficient:",
    dbg.sufficiency_gate?.local_sufficient ?? null
  );
  console.log("sufficiencyReason:", dbg.sufficiency_gate?.reason ?? null);
  console.log("needLiveFetch:", dbg.sufficiency_gate?.need_live_fetch ?? null);
  console.log(
    "initialLocalSufficient:",
    dbg.initial_sufficiency_gate?.local_sufficient ?? null
  );
  console.log(
    "initialSufficiencyReason:",
    dbg.initial_sufficiency_gate?.reason ?? null
  );
  console.log("liveFetchUsed:", normalizedLiveFetchUsedFromDebug(dbg));
  console.log("liveDomainsUsed:", dbg.live_domains_used ?? []);
  console.log("liveResultCount:", normalizedLiveResultCountFromDebug(dbg));
  console.log("topTitles:", dbg.top_titles ?? []);
  console.log("sourceTypeCounts:", dbg.source_type_counts ?? {});
  console.log("authorityCounts:", dbg.authority_counts ?? {});
  console.log("bucketCounts:", dbg.bucket_counts ?? {});
  console.log("sourceClassCounts:", dbg.source_class_counts ?? {});
  console.log(
    "answerabilityProfile:",
    dbg.sufficiency_gate?.answerability?.profile_name ?? null
  );
  console.log(
    "answerMode:",
    dbg.sufficiency_gate?.answerability?.answer_mode ?? null
  );
  console.log(
    "missingRequiredFacts:",
    dbg.sufficiency_gate?.answerability?.required_facts_missing ?? []
  );
  console.log(
    "missingRequiredSourceClasses:",
    dbg.sufficiency_gate?.answerability?.required_source_classes_missing ?? []
  );
  console.log("policy:", dbg.policy ?? {});
  console.log("conversationAction:", dbg.conversation_action ?? null);
  console.log("taskFulfillment:", dbg.task_fulfillment ?? null);
  console.log("semanticTurnAnalysis:", dbg.semantic_turn_analysis ?? null);
  console.log("legalDecisionObject:", dbg.legal_decision_object ?? null);
  console.log("communicationPlan:", dbg.communication_plan ?? null);
  console.log("naturalResponse:", dbg.natural_response ?? null);
  console.log("stageTiming:", dbg.stage_timing ?? null);
  console.log("liveTrigger:", dbg.sufficiency_gate?.live_trigger ?? null);
  console.log("riskFlags:", dbg.risk_flags ?? {});
  console.log(
    "interactionMode:",
    params.response.interaction_plan?.mode ?? null
  );
  console.log(
    "requestedFacts:",
    (params.response.interaction_plan?.requested_facts ?? []).map(
      (fact) => fact?.fact_key ?? null
    )
  );
  console.log("conversationIdentity:", unified?.conversation_identity ?? null);
  console.log("memoryPacket:", unified?.memory_packet ?? null);
  console.log("reasoningTier:", unified?.reasoning_depth ?? null);
  console.log("pfvdStageTiming:", pfvd?.stage_timing ?? null);
  console.log("pfvdEvidenceSummary:", pfvd?.evidence_summary ?? null);
  console.log(
    "answerScopeContract:",
    pfvd?.answer_scope_contract ??
      customerQuality?.answer_scope_contract ??
      customerQuality?.customer_answer_plan?.answer_scope_contract ??
      null
  );
  console.log(
    "coverageAudit:",
    pfvd?.coverage_audit ??
      customerQuality?.coverage_audit ??
      customerQuality?.customer_answer_plan?.coverage_audit ??
      null
  );
  console.log(
    "publicOptionCoverageMap:",
    pfvd?.public_option_coverage_map ??
      customerQuality?.public_option_coverage_map ??
      customerQuality?.customer_answer_plan?.public_option_coverage_map ??
      []
  );
  console.log(
    "rankedCandidateMap:",
    pfvd?.ranked_candidate_map ??
      customerQuality?.customer_answer_plan?.ranked_candidate_map ??
      null
  );
  console.log(
    "answerCompositionPlan:",
    pfvd?.answer_composition_plan ??
      customerQuality?.answer_composition_plan ??
      customerQuality?.customer_answer_plan?.answer_composition_plan ??
      null
  );
  console.log(
    "customerVisibleSourceRefs:",
    pfvd?.customer_visible_source_refs ??
      customerQuality?.customer_visible_source_refs ??
      []
  );
  console.log(
    "debugHiddenSourceRefs:",
    pfvd?.debug_hidden_source_refs ??
      customerQuality?.debug_hidden_source_refs ??
      []
  );
  console.log(
    "legacySchedule2Exhaustive:",
    pfvd?.legacy_schedule2_exhaustive_discovery ??
      unified?.legacy_schedule2_exhaustive_discovery ??
      unified?.schedule2_exhaustive_discovery ??
      null
  );
  console.log("compactSources:", params.response.compact_sources ?? []);
  console.log("userDisplayMode:", params.response.user_display_mode ?? null);
  console.log("confidence:", params.response.confidence ?? null);
  console.log("nextAction:", params.response.next_action ?? null);
  console.log("escalate:", params.response.escalate ?? false);
  console.log("answerPreview:", (params.response.answer ?? "").slice(0, 300));
  console.log("=== end widget-chat debug ===\n");
}

function emptyWidgetResponse(
  text: string,
  matterId?: string | null,
  responseLanguage: ResponseLanguage = detectResponseLanguage(text),
  userDisplayMode: string | null = null
) {
  return Response.json({
    text,
    customerDocumentEvidenceUsed: false,
    responseLanguage,
    citations: [],
    compactSources: [],
    userDisplayMode,
    followUpQuestions: [],
    missingFacts: [],
    evidenceGaps: [],
    escalate: false,
    nextAction: "ask_followup",
    matterId: matterId ?? null,
    conversationState: null,
    caseHypothesis: null,
    factSlotStates: [],
    interactionPlan: null,
    retrievalDebug: null,
  });
}

type LegalServiceJsonResult =
  | { ok: true; data: LegalServiceResponse }
  | { ok: false; response: Response };

function legalServiceFallbackText(responseLanguage: ResponseLanguage): string {
  return responseLanguage === "zh"
    ? "抱歉，法律服务暂时不可用。请稍后再试，或联系律师人工确认。"
    : "Sorry, the legal service is temporarily unavailable. Please try again shortly, or contact the lawyer for manual confirmation.";
}

async function fetchLegalServiceJson(params: {
  url: string;
  apiKey?: string;
  payload: Record<string, unknown>;
  responseLanguage: ResponseLanguage;
  matterId: string | null;
  requestId: string;
}): Promise<LegalServiceJsonResult> {
  const result = await requestLegalService({
    ...params,
    timeoutMs: LEGAL_SERVICE_TIMEOUT_MS,
  });
  if (result.ok) {
    return { ok: true, data: result.data as LegalServiceResponse };
  }
  const response = emptyWidgetResponse(
    legalServiceFallbackText(params.responseLanguage),
    params.matterId,
    params.responseLanguage
  );
  response.headers.set("X-Request-ID", params.requestId);
  return { ok: false, response };
}

export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  const started = performance.now();
  console.info(
    JSON.stringify({ event: "widget_request_received", request_id: requestId })
  );
  const response = await handleWidgetRequest(request, requestId);
  response.headers.set("X-Request-ID", requestId);
  console.info(
    JSON.stringify({
      event: "widget_request_finished",
      request_id: requestId,
      http_status: response.status,
      elapsed_ms: Math.round(performance.now() - started),
    })
  );
  return response;
}

async function handleWidgetRequest(request: Request, requestId: string) {
  let activeStepFailureLanguage: ResponseLanguage = "en";
  let failedTurn: {
    userId: string;
    chatId: string;
    clientTurnId: string;
    executionOwnerId?: string | null;
    executionAttempt?: number | null;
  } | null = null;
  let heartbeat: WidgetTurnHeartbeat | null = null;
  const stopHeartbeat = () => {
    if (heartbeat) {
      heartbeat.stop();
      heartbeat = null;
    }
  };
  try {
    const json = await request.json();
    const {
      id,
      frontendChatId,
      clientTurnId: parsedClientTurnId,
      policySlug,
      messages,
      selectedChatModel,
      assistantMode: requestedAssistantMode,
      intakeFacts,
      responseLanguage: requestedResponseLanguage,
      answerPreference,
      currentIntakeFacts,
      activeStepSelection,
      courseTurn,
    } = widgetRequestBodySchema.parse(json);

    // This is intentionally before rate limiting, authentication, database
    // access, FastAPI, and persistence. Direct/stale callers cannot make a
    // blocked turn reach any normal server-side state.
    const gateDecision = evaluateWidgetSubmission({
      messages,
      currentIntakeFacts,
    });
    if (gateDecision.decision === "block") {
      const blockedResponse = blockedResponseForLocale(gateDecision.locale);
      return emptyWidgetResponse(
        blockedResponse.text,
        null,
        blockedResponse.responseLanguage,
        "political_gate_blocked"
      );
    }

    // A client may carry history created before this gate ran, or may be a
    // direct/stale caller. Remove blocked message carriers before they reach
    // FastAPI/model history. The current user message was checked above.
    const safeMessages = sanitizePoliticalHistory(messages) as typeof messages;

    const assistantMode = normalizeAssistantMode(requestedAssistantMode);

    if (!allowedModelIds.has(selectedChatModel)) {
      return new ChatbotError("bad_request:api").toResponse();
    }

    await checkIpRateLimit(ipAddress(request));

    const session = await auth();
    console.info(
      JSON.stringify({
        event: "widget_auth_result",
        request_id: requestId,
        authenticated: Boolean(session?.user),
        user_type:
          session?.user?.type === "guest"
            ? "guest"
            : session?.user?.type === "regular"
              ? "regular"
              : null,
      })
    );
    if (!session?.user) {
      return new ChatbotError("unauthorized:chat").toResponse();
    }
    if (isGuestAssistantUser(session.user)) {
      return Response.json(
        {
          error:
            "Legal Check requires a registered account. Use Fast — Quick Answer, or sign in.",
          loginPath: "/login",
        },
        { status: 403 }
      );
    }
    const entitlement = await getUserEntitlementById(session.user.id);
    if (!entitlement) {
      return new ChatbotError("unauthorized:chat").toResponse();
    }
    const modeAccess = assistantModeAccessPolicy({
      user: session.user,
      entitlement,
    });
    if (!modeAccess.slowAllowed) {
      return Response.json(
        {
          error: "Legal Check requires an active VIP membership.",
          upgradePath: "/vip",
        },
        { status: 403 }
      );
    }
    const frontendUserId = session.user.id;
    const projectIngressResponse = await guardProjectChatIngress({
      id,
      frontendChatId,
    });
    if (projectIngressResponse) {
      return projectIngressResponse;
    }
    const activeFrontendChatId = frontendChatId ?? id;
    const ownedConversation = frontendChatId
      ? await getImmigrationConversationByChatId({
          chatId: frontendChatId,
          userId: frontendUserId,
          allowProject: true,
        })
      : null;

    if (frontendChatId && !ownedConversation) {
      return Response.json(
        { error: "Conversation not found" },
        { status: 404 }
      );
    }

    // Matter identity is server-owned just like conversation identity. A
    // client-provided matterId may never select another customer's matter.
    const effectiveMatterId = ownedConversation?.legalMatterId ?? null;

    const question = extractLatestUserText(safeMessages);
    if (!question) {
      return emptyWidgetResponse(
        "Please enter a question so I can help.",
        effectiveMatterId,
        "en"
      );
    }

    // Phase 12 Stage 1: the user turn is written durably before the research /
    // model stage. The same client turn id makes retries idempotent and lets an
    // already-completed turn be replayed without a second expensive model call.
    const clientTurnId = resolveClientTurnId({
      clientTurnId: parsedClientTurnId ?? null,
      userMessageId: latestUserMessageId(safeMessages),
      fallbackId: `srv-${requestId}`,
    });
    const turnStart: WidgetTurnStart = frontendChatId
      ? await beginWidgetTurn({
          userId: frontendUserId,
          chatId: frontendChatId,
          clientTurnId,
          question,
          userMessageId: latestUserMessageId(safeMessages),
          assistantMode,
          activeStepSelection,
          courseRequestIdentity: collectionRequestIdentity(courseTurn),
        })
      : { status: "unscoped" };
    if (frontendChatId) {
      failedTurn = {
        userId: frontendUserId,
        chatId: frontendChatId,
        clientTurnId,
        executionOwnerId:
          turnStart.status === "proceed" ? turnStart.executionOwnerId : null,
        executionAttempt:
          turnStart.status === "proceed" ? turnStart.executionAttempt : null,
      };
    }

    if (turnStart.status === "unauthorized") {
      return new ChatbotError("unauthorized:chat").toResponse();
    }
    if (turnStart.status === "persistence_failed") {
      return Response.json(
        {
          error:
            "Your message could not be saved to your account yet. Nothing was lost, please send it again.",
          code: "conversation_turn_not_persisted",
          persistence: turnStart.persistence,
        },
        { status: 503 }
      );
    }
    if (turnStart.status === "in_progress") {
      // A duplicate request must never start a second research/model stage.
      return Response.json(
        {
          error:
            "This message is already being answered. Please wait a moment for the saved answer.",
          code: "client_turn_in_progress",
          persistence: turnStart.persistence,
          retryAfterMs: turnStart.persistence.retryAfterMs,
        },
        { status: 409 }
      );
    }
    if (turnStart.status === "conflict") {
      return Response.json(
        {
          error:
            "This turn identifier was already used for a different message. Send the message again as a new turn.",
          code: "client_turn_conflict",
          persistence: turnStart.persistence,
        },
        { status: 409 }
      );
    }
    if (turnStart.status === "replay" && frontendChatId) {
      const replayFields = widgetFieldsFromAssistantParts(
        turnStart.replay.parts
      );
      return Response.json({
        requestId,
        text: replayFields.text,
        assistantMessageId: turnStart.replay.assistantMessageId,
        responseLanguage: detectResponseLanguage(replayFields.text),
        citations: replayFields.metadata.citations,
        compactSources: replayFields.metadata.compactSources,
        customerDocumentEvidenceUsed:
          replayFields.metadata.customerDocumentEvidenceUsed,
        customerDocumentUsage: replayFields.metadata.customerDocumentUsage,
        customerDocumentSources: replayFields.metadata.customerDocumentSources,
        confidence: replayFields.metadata.confidence,
        researchStatus: replayFields.metadata.researchStatus,
        followUpQuestions: replayFields.metadata.followUpQuestions,
        missingFacts: [],
        evidenceGaps: [],
        escalate: false,
        nextAction: "ask_followup",
        matterId: replayFields.metadata.matterId ?? effectiveMatterId,
        conversationState: null,
        caseHypothesis: null,
        factSlotStates: [],
        interactionPlan: null,
        retrievalDebug: replayFields.metadata.retrievalDebug ?? null,
        aiActionSuggestion: replayFields.metadata.aiActionSuggestion,
        platformNavigation: replayFields.metadata.platformNavigation,
        courseResearchResult: replayFields.metadata.courseResearchResult,
        persistence: turnStart.persistence,
        replayed: true,
      });
    }

    if (turnStart.status === "resume" && frontendChatId) {
      // A previous attempt generated this answer but failed to store it. Finish
      // the durable write from the persisted payload instead of paying for a
      // second model call.
      const resumedFields = widgetFieldsFromAssistantParts(turnStart.parts);
      const resumedPersistence = await completeWidgetTurnFromParts({
        userId: frontendUserId,
        chatId: frontendChatId,
        clientTurnId,
        parts: turnStart.parts,
        userTurnPersisted: turnStart.persistence.userTurnPersisted,
        attempts: turnStart.persistence.attempts,
        executionOwnerId: turnStart.executionOwnerId,
        executionAttempt: turnStart.executionAttempt,
      });
      return Response.json({
        requestId,
        text: resumedFields.text,
        assistantMessageId: resumedPersistence.assistantMessageId,
        responseLanguage: detectResponseLanguage(resumedFields.text),
        citations: resumedFields.metadata.citations,
        compactSources: resumedFields.metadata.compactSources,
        customerDocumentEvidenceUsed:
          resumedFields.metadata.customerDocumentEvidenceUsed,
        customerDocumentUsage: resumedFields.metadata.customerDocumentUsage,
        customerDocumentSources: resumedFields.metadata.customerDocumentSources,
        confidence: resumedFields.metadata.confidence,
        researchStatus: resumedFields.metadata.researchStatus,
        followUpQuestions: resumedFields.metadata.followUpQuestions,
        missingFacts: [],
        evidenceGaps: [],
        escalate: false,
        nextAction: "ask_followup",
        matterId: resumedFields.metadata.matterId ?? effectiveMatterId,
        conversationState: null,
        caseHypothesis: null,
        factSlotStates: [],
        interactionPlan: null,
        retrievalDebug: resumedFields.metadata.retrievalDebug ?? null,
        aiActionSuggestion: resumedFields.metadata.aiActionSuggestion,
        platformNavigation: resumedFields.metadata.platformNavigation,
        courseResearchResult: resumedFields.metadata.courseResearchResult,
        persistence: resumedPersistence,
        replayed: true,
      });
    }

    /**
     * Phase 12 Stage 2: Legal Check (AgentRuntime or the supported legacy
     * serving path) reads the same authenticated, conversation-scoped context as
     * Fast and Premium. The policy topic comes from the persisted binding, the
     * evidence stays scoped to this conversation, and the availability summary
     * tells the backend when the customer's files produced nothing usable.
     */
    const responseLanguage: ResponseLanguage =
      requestedResponseLanguage ?? detectResponseLanguage(question);
    activeStepFailureLanguage = responseLanguage;
    const workspaceContext = await resolveWorkspaceContext({
      userId: frontendUserId,
      actorType: session.user.type,
      question,
      chatId: ownedConversation?.chatId ?? null,
      matterId: effectiveMatterId,
      clientPolicySlug: policySlug,
      publicCourseTurn: Boolean(courseTurn),
      activeStepSelection: activeStepSelection ?? null,
    });
    if (turnStart.status === "proceed") {
      // Only the lease holder runs the Legal Check research stage; renew the
      // lease while it runs so a crashed attempt cannot hold the turn forever.
      heartbeat = startWidgetTurnHeartbeat({
        turnId: turnStart.turnId,
        executionOwnerId: turnStart.executionOwnerId,
        executionAttempt: turnStart.executionAttempt,
      });
    }

    /**
     * R1: the topic hint comes from the persisted binding snapshot, not from a
     * live lookup of the bound slug. An archived, withdrawn or superseded
     * publication must not erase the conversation's topic, and a newer revision
     * is reported separately instead of silently replacing it.
     */
    const policyTopicContext = await resolveConversationPolicyTopicContextEntry(
      {
        binding: workspaceContext.policyBinding,
      }
    );

    const legalServiceUrl =
      process.env.LEGAL_SERVICE_URL ?? "http://127.0.0.1:8000";
    const apiKey = process.env.LEGAL_SERVICE_API_KEY;
    const jurisdiction = process.env.LEGAL_SERVICE_JURISDICTION ?? "Cth";
    const sourceTypes = (
      process.env.LEGAL_SERVICE_SOURCE_TYPES ?? "guidance,legislation,procedure"
    )
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const currentProjectContext =
      await workspaceContext.refreshProjectContextBeforeProvider();
    const scopedDocuments = student500ScopedDocuments(
      currentProjectContext,
      workspaceContext.documents
    );
    const {
      evidence: customerDocumentEvidence,
      manifest: workspaceDocumentManifest,
    } = scopedDocuments;
    const customerDocumentManifest = courseTurn
      ? []
      : workspaceDocumentManifest;
    const customerDocumentStatus = scopedDocuments.status;

    const publicCoursePayload = courseTurn
      ? await courseTurnProviderPayload({
          turn: courseTurn,
          packet: currentProjectContext,
          chatId: activeFrontendChatId ?? null,
        })
      : null;
    const legalServiceResult = await fetchLegalServiceJson({
      requestId,
      url: `${legalServiceUrl}/api/v1/query`,
      apiKey,
      responseLanguage,
      matterId: effectiveMatterId,
      payload: {
        client_turn_id: requestId,
        question,
        response_language: responseLanguage,
        session_id: id,
        frontend_chat_id: activeFrontendChatId,
        frontend_user_id: frontendUserId,
        preferred_jurisdiction: jurisdiction,
        preferred_source_types: sourceTypes,
        top_k: 8,
        answer_preference: answerPreference,
        assistant_mode: assistantMode,
        political_gate_version: gateDecision.policyVersion,
        political_gate_decision_id: gateDecision.decisionId,
        ...(publicCoursePayload ?? {
          matter_id: effectiveMatterId,
          intake_facts: currentProjectContext?.privateStudent500
            ? {}
            : (intakeFacts ?? {}),
          current_intake_facts: currentProjectContext?.privateStudent500
            ? null
            : (currentIntakeFacts ?? null),
          frontend_messages: [
            ...serializeFrontendMessages(
              currentProjectContext?.privateStudent500
                ? student500CurrentMessage(safeMessages)
                : safeMessages
            ),
            ...(policyTopicContext ? [policyTopicContext] : []),
          ],
          customer_document_evidence: customerDocumentEvidence,
          /**
           * Bounded availability counts + filenames of this conversation's files.
           * Not evidence: it prevents an answer from implying it read a file whose
           * extraction produced nothing usable.
           */
          customer_document_summary: customerDocumentStatus,
          ...projectContextRequestPayload(currentProjectContext),
        }),
      },
    });

    if (!legalServiceResult.ok) {
      return legalServiceResult.response;
    }

    const data = legalServiceResult.data;
    const aiActionSuggestion =
      assistantMode === "default" &&
      data.architecture_version === "phase2.default_agent_runtime"
        ? bindProjectActionSuggestion({
            value: data.ai_action_suggestion,
            context: currentProjectContext?.assistantContext ?? null,
            chatId: activeFrontendChatId,
            projectId: currentProjectContext?.projectId ?? null,
          })
        : null;
    const predictedAssistantMessageId =
      turnStart.status === "proceed"
        ? deterministicMessageId(`assistant:${turnStart.turnId}`)
        : null;
    const courseResearchBinding =
      assistantMode === "default" &&
      data.architecture_version === "phase2.default_agent_runtime"
        ? bindCourseResearchResultWithDiagnostics({
            value: data.course_research_result,
            context: currentProjectContext?.assistantContext ?? null,
            chatId: activeFrontendChatId,
            projectId: currentProjectContext?.projectId ?? null,
            assistantMessageId: predictedAssistantMessageId,
          })
        : null;
    const boundCourseResult = courseResearchBinding?.result ?? null;
    const catalogueScopeKey = catalogueResearchScopeKey(courseTurn);
    const courseResearchResult =
      boundCourseResult && catalogueScopeKey
        ? { ...boundCourseResult, catalogueScopeKey }
        : boundCourseResult;
    const finalResponseLanguage = normalizeResponseLanguage(
      data.response_language,
      responseLanguage
    );
    const publicAnswer = publicSafeText(data, finalResponseLanguage);
    const documentProvenance = acknowledgedCustomerDocumentProvenance(
      customerDocumentManifest,
      data.customer_document_evidence_used,
      publicAnswer.preservedBackendAnswer,
      data.customer_document_used_ids
    );
    const customerDocumentEvidenceUsed = documentProvenance.used;
    const answeredCustomerDocumentManifest = documentProvenance.manifest;
    /**
     * R1: the backend tri-state distinguishes "no file supplied" from "file
     * supplied but use unverified". The customer-visible used-claim stays gated
     * on the verified boolean, and this state is never upgraded client-side.
     */
    const customerDocumentUsage = customerDocumentUsageState(
      data.customer_document_usage,
      customerDocumentEvidenceUsed
    );
    const navigation = bindProjectNavigationAnswer(
      publicAnswer.text,
      publicAnswer.preservedBackendAnswer ? currentProjectContext : null,
      activeFrontendChatId
    );
    const finalText = navigation.text || publicAnswer.text;
    const platformNavigation = navigation.navigation;
    const normalizedCitations = (data.citations ?? []).map((c) => ({
      source_id: c.source_id ?? null,
      title: c.title ?? "",
      authority: c.authority ?? null,
      url: c.url ?? null,
      quote: c.quote_text ?? null,
      source_type: c.source_type ?? null,
      used_for: c.used_for ?? null,
    }));
    const compactSources = normalizeCompactSources(data);
    const retrievalDebug = SHOW_WIDGET_DEBUG
      ? withCourseResearchFrontendBinding(
          normalizeRetrievalDebug(data.retrieval_debug),
          courseResearchBinding,
          {
            chatId: activeFrontendChatId,
            selection: activeStepSelection ?? null,
            serverResolved:
              currentProjectContext?.assistantContext?.activeStep ?? null,
          }
        )
      : null;
    const persistedAssistantMetadata = {
      student500TurnProvenance: student500TurnProvenance({
        packet: currentProjectContext,
        actorUserId: frontendUserId,
        chatId: activeFrontendChatId,
        clientTurnId,
        turnId: turnStart.status === "proceed" ? turnStart.turnId : null,
        userMessageId:
          turnStart.status === "proceed" ? turnStart.userMessageId : null,
      }),
      type: "metadata",
      compactSources,
      citations: normalizedCitations,
      customerDocumentEvidenceUsed,
      customerDocumentUsage,
      /**
       * R2: persist the *packaged* manifest this turn's request carried, plus
       * the acknowledged id subset. Lawyer review can then show which files were
       * attached to the conversation while never claiming an unacknowledged
       * file was used by the answer.
       */
      ...(customerDocumentManifest.length > 0
        ? {
            customerDocumentManifest,
            customerDocumentUsedIds: persistedCustomerDocumentUsedIds(
              answeredCustomerDocumentManifest,
              customerDocumentEvidenceUsed
            ),
          }
        : {}),
      confidence: data.confidence ?? null,
      researchStatus: data.research_status ?? null,
      followUpQuestions: data.follow_up_questions ?? [],
      matterId: data.matter_id ?? effectiveMatterId,
      retrievalDebug,
      aiActionSuggestion,
      platformNavigation,
      courseResearchResult,
    };

    let persistence: WidgetTurnPersistence | null = null;
    let persistedAssistantMessageId: string | null = null;
    if (frontendChatId && turnStart.status === "proceed") {
      persistence = await completeWidgetTurn({
        userId: frontendUserId,
        chatId: frontendChatId,
        clientTurnId,
        text: finalText,
        metadata: persistedAssistantMetadata,
        userTurnPersisted: turnStart.persistence.userTurnPersisted,
        attempts: turnStart.persistence.attempts,
        executionOwnerId: turnStart.executionOwnerId,
        executionAttempt: turnStart.executionAttempt,
      });
      persistedAssistantMessageId = persistence.assistantMessageId;
      if (persistedAssistantMessageId) {
        const traceLink = buildImmigrationAnswerTraceLinkValues({
          chatId: frontendChatId,
          assistantMessageId: persistedAssistantMessageId,
          legalMatterId: data.matter_id ?? effectiveMatterId,
          answerTraceId: data.trace_id,
        });
        if (traceLink) {
          try {
            await createImmigrationAnswerTraceLink(traceLink);
          } catch {
            console.warn(
              JSON.stringify({
                event: "widget_trace_link_failed",
                request_id: requestId,
              })
            );
          }
        }
      }

      // Conversation bookkeeping must never replace a generated answer.
      try {
        await updateWidgetConversationBookkeeping({
          chatId: frontendChatId,
          userId: frontendUserId,
          title: question.slice(0, 80) || "Immigration conversation",
          legalMatterId: courseTurn ? null : (data.matter_id ?? null),
        });
      } catch {
        if (persistence) {
          persistence = {
            ...persistence,
            errorCode: persistence.errorCode ?? "conversation_touch_failed",
          };
        }
      }
    }

    if (!currentProjectContext?.privateStudent500) {
      logWidgetDebug({
        sessionId: id,
        question,
        matterId: effectiveMatterId,
        response: data,
        responseLanguage: finalResponseLanguage,
        researchStatus: data.research_status ?? null,
      });
    }

    return Response.json({
      requestId,
      text: finalText,
      assistantMessageId: persistedAssistantMessageId,
      persistence,
      responseLanguage: finalResponseLanguage,
      citations: normalizedCitations,
      customerDocumentEvidenceUsed,
      customerDocumentUsage,
      customerDocumentSources: customerDocumentSources(
        answeredCustomerDocumentManifest
      ),
      compactSources,
      userDisplayMode:
        data.user_display_mode ?? data.interaction_plan?.answer_mode ?? null,
      followUpQuestions: data.follow_up_questions ?? [],
      missingFacts: SHOW_WIDGET_DEBUG ? (data.missing_facts ?? []) : [],
      evidenceGaps: extractEvidenceGaps(data.retrieval_debug),
      escalate: Boolean(data.escalate),
      nextAction: normalizeNextAction(data.next_action),
      confidence: data.confidence ?? null,
      matterId: data.matter_id ?? effectiveMatterId,
      conversationState: data.conversation_state ?? null,
      caseHypothesis: normalizeCaseHypothesis(data.case_hypothesis),
      factSlotStates: normalizeFactSlotStates(data.fact_slot_states),
      interactionPlan: normalizeInteractionPlan(data.interaction_plan),
      retrievalDebug,
      aiActionSuggestion,
      platformNavigation,
      courseResearchResult,
    });
  } catch (error) {
    const contextError = error instanceof ActiveStepContextError ? error : null;
    if (!contextError) {
      console.error(
        JSON.stringify({ event: "widget_request_error", request_id: requestId })
      );
    }
    if (failedTurn) {
      await failWidgetTurn({
        userId: failedTurn.userId,
        chatId: failedTurn.chatId,
        clientTurnId: failedTurn.clientTurnId,
        errorCode: contextError?.code ?? "assistant_generation_failed",
        executionOwnerId: failedTurn.executionOwnerId ?? null,
        executionAttempt: failedTurn.executionAttempt ?? null,
      });
    }
    if (contextError) {
      return activeStepContextFailureResponse(contextError, {
        requestId,
        language: activeStepFailureLanguage,
        route: "widget-chat",
      });
    }
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }

    return Response.json(
      {
        text: "Sorry, I could not generate a response right now.",
        customerDocumentEvidenceUsed: false,
        responseLanguage: "en",
        citations: [],
        compactSources: [],
        userDisplayMode: null,
        followUpQuestions: [],
        missingFacts: [],
        evidenceGaps: [],
        escalate: false,
        nextAction: "ask_followup",
        matterId: null,
        conversationState: null,
        caseHypothesis: null,
        factSlotStates: [],
        interactionPlan: null,
        retrievalDebug: null,
        persistence: failedTurn
          ? {
              clientTurnId: failedTurn.clientTurnId,
              userTurnPersisted: false,
              assistantTurnPersisted: false,
              assistantMessageId: null,
              errorCode: "assistant_generation_failed",
              replayed: false,
              attempts: 1,
              saved: false,
              retryable: true,
              retryAfterMs: null,
            }
          : null,
      },
      { status: 200 }
    );
  } finally {
    stopHeartbeat();
  }
}
