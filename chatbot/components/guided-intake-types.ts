import type { BoundAIActionSuggestionV1 } from "@/lib/workspace/ai-action-suggestions";
import type {
  BoundCourseResearchResultV1,
  CourseResearchDiagnosticsV1,
} from "@/lib/workspace/course-research";
import type { BoundProjectNavigation } from "@/lib/workspace/project-platform-actions";

export interface CustomerDocumentSource {
  documentId: string;
  runId: string;
  originalFilename: string;
  runStatus: "complete" | "partial" | "needs_review";
  extractionMethod: string;
  truncated: boolean;
  locators: Record<string, string | number>[];
}

export type ResponseLanguage = "en" | "zh" | string;
export type AnswerPreference =
  | "auto"
  | "answer_first"
  | "continue_intake"
  | "final_recommendation";
export type ConfidenceLevel = "low" | "medium" | "high";

export type InputType =
  | "boolean"
  | "single_select"
  | "date"
  | "short_text"
  | "long_text"
  | "document";

export type InteractionMode =
  | "guided_intake"
  | "analysis_ready"
  | "answer"
  | "escalation";

export type NextAction =
  | "ask_followup"
  | "suggest_consultation"
  | "provide_answer"
  | "wait_for_user"
  | "none";

export interface CitationItem {
  source_id?: string | null;
  title?: string | null;
  quote?: string | null;
  used_for?: string | null;
  url?: string | null;
  source_type?: string | null;
  authority?: string | null;
}

export interface FactSlotState {
  key: string;
  fact_key?: string | null;
  label?: string | null;
  status?: string | null;
  value?: string | number | boolean | null;
  valueDisplay?: string | null;
  value_display?: string | null;
  source?: string | null;
  required?: boolean;
  blocking?: boolean;
  why_needed?: string | null;
  input_type?: InputType | null;
  options?: string[] | null;
}

export interface CaseHypothesis {
  issue_type?: string | null;
  visa_type?: string | null;
  primary_operation_type?: string | null;
  candidate_operations?: Array<{
    operation_type: string;
    score?: number | null;
    reason?: string | null;
  }> | null;
  decisive_next_facts?: string[] | null;
}

export interface InteractionFactRequest {
  key: string;
  fact_key?: string | null;
  label: string;
  prompt?: string | null;
  why_needed?: string | null;
  required?: boolean;
  blocking?: boolean;
  input_type?: InputType | null;
  options?: string[] | null;
}

export interface InteractionPlan {
  mode?: InteractionMode | null;
  answer_mode?: string | null;
  next_action?: NextAction | null;
  primary_prompt?: string | null;
  requested_facts?: InteractionFactRequest[] | null;
  missing_required_facts?: string[] | null;
  warnings?: string[] | null;
  known_facts_summary?: Record<string, string | number | boolean | null> | null;
  progress?: {
    completed?: number;
    total?: number;
    ratio?: number;
  } | null;
}

export interface RetrievalDebug {
  effective_question?: string | null;
  local_sufficient?: boolean | null;
  need_live_fetch?: boolean | null;
  live_fetch_used?: boolean | null;
  top_titles?: string[] | null;
  courseResearch?: CourseResearchDiagnosticsV1;
  defaultAgentRuntime?: {
    course_research?: CourseResearchDiagnosticsV1 | null;
  } | null;
}

export interface WidgetAssistantMessage {
  id: string;
  role: "assistant";
  text: string;
  /** The database message ID used by persisted actions such as lawyer review. */
  persistedAssistantMessageId?: string | null;
  isStreaming?: boolean;
  responseLanguage?: ResponseLanguage | null;
  researchStatus?: "not_required" | "complete" | "incomplete" | null;
  citations?: CitationItem[];
  compactSources?: string[];
  customerDocumentEvidenceUsed?: boolean;
  /** R1: verified use vs supplied-but-unconfirmed. */
  customerDocumentUsage?: "not_supplied" | "supplied_unconfirmed" | "confirmed";
  customerDocumentSources?: CustomerDocumentSource[];
  userDisplayMode?: string | null;
  followUpQuestions?: string[];
  missingFacts?: string[];
  evidenceGaps?: string[];
  confidence?: ConfidenceLevel | null;
  escalate?: boolean;
  nextAction?: NextAction | null;
  matterId?: string | null;
  conversationState?: string | null;
  caseHypothesis?: CaseHypothesis | null;
  factSlotStates?: FactSlotState[] | null;
  interactionPlan?: InteractionPlan | null;
  retrievalDebug?: RetrievalDebug | null;
  aiActionSuggestion?: BoundAIActionSuggestionV1 | null;
  platformNavigation?: BoundProjectNavigation | null;
  courseResearchResult?: BoundCourseResearchResultV1 | null;
}

export interface WidgetUserMessage {
  id: string;
  role: "user";
  text: string;
}

export type WidgetMessage = WidgetAssistantMessage | WidgetUserMessage;

export interface WidgetTurnPersistence {
  clientTurnId: string;
  userTurnPersisted: boolean;
  assistantTurnPersisted: boolean;
  assistantMessageId?: string | null;
  errorCode?: string | null;
  replayed?: boolean;
  attempts?: number;
  /**
   * True only when the user message and the assistant answer are both durably
   * stored and linked on the server. The client must never imply "saved"
   * otherwise, even when `assistantTurnPersisted` is true.
   */
  saved?: boolean;
  retryable?: boolean;
  retryAfterMs?: number | null;
}

export interface WidgetRouteResponse {
  text: string;
  assistantMessageId?: string | null;
  persistence?: WidgetTurnPersistence | null;
  replayed?: boolean;
  responseLanguage?: ResponseLanguage | null;
  researchStatus?: "not_required" | "complete" | "incomplete" | null;
  citations?: CitationItem[];
  compactSources?: string[];
  customerDocumentEvidenceUsed?: boolean;
  /** R1: verified use vs supplied-but-unconfirmed. */
  customerDocumentUsage?: "not_supplied" | "supplied_unconfirmed" | "confirmed";
  customerDocumentSources?: CustomerDocumentSource[];
  userDisplayMode?: string | null;
  followUpQuestions?: string[];
  missingFacts?: string[];
  evidenceGaps?: string[];
  confidence?: ConfidenceLevel | null;
  escalate?: boolean;
  nextAction?: NextAction | null;
  matterId?: string | null;
  conversationState?: string | null;
  caseHypothesis?: CaseHypothesis | null;
  factSlotStates?: FactSlotState[] | null;
  interactionPlan?: InteractionPlan | null;
  retrievalDebug?: RetrievalDebug | null;
  aiActionSuggestion?: BoundAIActionSuggestionV1 | null;
  platformNavigation?: BoundProjectNavigation | null;
  courseResearchResult?: BoundCourseResearchResultV1 | null;
}

export type IntakeFacts = Record<string, string | number | boolean | null>;
