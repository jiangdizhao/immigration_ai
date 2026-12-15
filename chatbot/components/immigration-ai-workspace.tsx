"use client";
import { ProjectUploadSession } from "./project-upload-session";

import {
  ArrowLeft,
  Bot,
  CalendarDays,
  Loader2,
  Sparkles,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import {
  type AssistantMode,
  widgetRouteForAssistantMode,
} from "@/lib/assistant-mode";
import { consultationCreateHref } from "@/lib/consultations/customer-ui";
import {
  allCourseResearchResults,
  latestCourseResearchResults,
} from "@/lib/conversations/message-parts";
import { resolveWorkspacePersistence } from "@/lib/conversations/persistence-notice";
import {
  buildWidgetTurnRequestBody,
  requestPolicySlugForConversation,
} from "@/lib/conversations/widget-turn-request";
import { ChatbotError, type ErrorCode } from "@/lib/errors";
import { persistedAssistantMessageIdForReview } from "@/lib/lawyer-requests/message-identity";
import { conversationDocumentsAvailableForOrigin } from "@/lib/matter-documents/workspace-panel";
import {
  type ConversationPolicyBindingView,
  normalizePolicyBindingView,
  type PolicyLaunchRequestState,
  policyLaunchKey,
  policyWorkspaceReferenceFromBinding,
  shouldApplyPolicyBinding,
} from "@/lib/policy-intelligence/conversation-policy-binding";
import type { PolicyWorkspaceReference } from "@/lib/policy-intelligence-product";
import { getPolicyProductCopy } from "@/lib/policy-intelligence-product-copy";
import {
  blockedResponseForLocale,
  evaluateWidgetSubmission,
  type PoliticalGateResult,
  sanitizePoliticalHistory,
} from "@/lib/political-gate";
import {
  isStudent500WorkspaceStep,
  type ProjectConversationStageKey,
  type Student500WorkspaceStep,
  student500StageForTask,
  student500WorkspaceStepForTask,
} from "@/lib/projects/stage-keys";
import { student500StepNames } from "@/lib/student-500/workspace-requirements";
import { cn, generateUUID } from "@/lib/utils";
import {
  ActiveStepContextError,
  type ActiveStepSelectionV1,
  activeStepContextErrorMessage,
  activeStepSelectionForTask,
  isActiveStepContextErrorCode,
} from "@/lib/workspace/active-step-context";
import { boundSuggestionMatchesTask } from "@/lib/workspace/ai-action-suggestions";
import {
  type ConversationOrigin,
  normalizeConversationOrigin,
  resolveConversationInteraction,
  shouldApplyConversationDetail,
  shouldApplyOlderMessages,
} from "@/lib/workspace/conversation-origin";
import type { CourseSelection, CourseTurn } from "@/lib/workspace/course-turn";
import { createMobileSheetActionCloser } from "@/lib/workspace/mobile-sheet-actions";
import {
  clearPolicyLaunchId,
  decodePolicyLaunchFailure,
  type PolicyLaunchFailure,
  readOrCreatePolicyLaunchId,
} from "@/lib/workspace/policy-launch";
import {
  buildStandaloneConversationRequest,
  createOrdinaryProjectChat,
  isProjectNavigationBusy,
  loadRecentOrdinaryProjectChat,
  type ProjectEntryAvailability,
  type ProjectEntryProject,
  runProjectNavigationAction,
  shouldShowNeutralProjectSelection,
} from "@/lib/workspace/project-entry";
import {
  type BusinessSave,
  type GuidanceDestination,
  type MaterialOrigin,
  type MaterialProgress,
  materialReturnDestination,
} from "@/lib/workspace/project-guidance";
import {
  readProjectJourney,
  useProjectJourney,
} from "@/lib/workspace/project-journey-client";
import { deriveProjectOverview } from "@/lib/workspace/project-overview";
import {
  type BoundProjectNavigation,
  resolveProjectNavigation,
} from "@/lib/workspace/project-platform-actions";
import {
  PROJECT_SPLITTER_HANDLE_WIDTH,
  PROJECT_SPLITTER_MIN_CENTER,
  PROJECT_SPLITTER_MIN_RIGHT,
  projectWorkspaceSplitColumns,
} from "@/lib/workspace/project-splitter";
import {
  loadProjectStageChats,
  openProjectStageChat,
} from "@/lib/workspace/project-stage-chats";
import {
  deriveProjectStages,
  stageSignalsFromSummary,
} from "@/lib/workspace/project-stages";
import {
  prepareTaskSuggestion,
  taskQuestions,
} from "@/lib/workspace/project-task-chat-copy";
import {
  businessKindForView,
  businessTargetForSelection,
} from "@/lib/workspace/project-task-target";
import {
  projectWorkbenchDefaultTaskIdForNode,
  projectWorkbenchEffectiveTask,
  projectWorkbenchSelectionForWorkflowTask,
  readActiveStepForProjectTurn,
  reconcileProjectWorkbenchTarget,
  reconcileProjectWorkbenchTaskId,
  refreshProjectWorkbenchSelection,
} from "@/lib/workspace/project-workbench-model";
import { getProjectWorkflowCopy } from "@/lib/workspace/project-workflow-copy";
import {
  projectGoalTask,
  projectWorkflowTaskById,
  type WorkflowTaskProjectionV1,
} from "@/lib/workspace/project-workflows";
import {
  EMPTY_PROJECT_WORKSPACE_DATA,
  type ProjectWorkspaceData,
  projectWorkspaceDataForSelection,
  projectWorkspaceDataOnSelectionChange,
  shouldApplyProjectWorkspaceSummary,
} from "@/lib/workspace/project-workspace-state";
import { loadProjectWorkspaceSummary } from "@/lib/workspace/project-workspace-summary-client";
import {
  nextProjectWorkspaceView,
  type ProjectWorkspaceView,
  projectSwitchClearsConversation,
  workspaceUrlWithoutChat,
} from "@/lib/workspace/project-workspace-view";
import { WORKSPACE_NAVIGATION_MIN_STANDALONE_CONTENT } from "@/lib/workspace/workspace-navigation-splitter";
import {
  buildWorkspaceCaseSummary,
  shouldClearWorkspaceCaseSummary,
} from "@/lib/workspace-case-summary";
import { getWorkspaceCopy } from "@/lib/workspace-copy";
import {
  AssistantRichMarkdown,
  hasTerminalReferenceSection,
} from "./assistant-rich-markdown";
import { CollapsibleSourceList } from "./collapsible-source-list";
import { GuidedIntakeCard } from "./guided-intake-card";
import type {
  AnswerPreference,
  IntakeFacts,
  WidgetAssistantMessage,
  WidgetMessage,
  WidgetRouteResponse,
  WidgetTurnPersistence,
} from "./guided-intake-types";
import { LawyerRequestAction } from "./lawyer-request-action";
import {
  LegacyConversationBadge,
  LegacyConversationNotice,
} from "./legacy-conversation-notice";
import { MatterDocumentsPanel } from "./matter-documents-panel";
import {
  MobileWorkspaceNavigation,
  type MobileWorkspaceNavKey,
  type MobileWorkspaceSheetMode,
} from "./mobile-workspace-navigation";
import { ProjectEntryPanel } from "./project-entry-panel";
import { ProjectStepMaterialsPanel } from "./project-step-materials-panel";
import {
  ProjectTaskWorkspacePanel,
  ProjectWorkbenchHeader,
} from "./project-workbench";
import { ProjectWorkflowNavigation } from "./project-workflow-navigation";
import { ProjectWorkspaceHome } from "./project-workspace-home";
import { ProjectWorkspaceNav } from "./project-workspace-nav";
import {
  ProjectWorkspaceSplitSeparator,
  useResizableProjectWorkspaceSplit,
} from "./resizable-project-workspace-split";
import {
  useResizableWorkspaceNavigationSplit,
  WorkspaceNavigationSplitSeparator,
} from "./resizable-workspace-navigation-split";
import { useSiteLocale } from "./site-locale-provider";
import { StepIssueNotice } from "./student-500-check-result";
import { Student500FileCentre } from "./student-500-file-centre";
import {
  useStudentWorkingDraft,
  WorkingDraftStatus,
} from "./student-500-working-draft";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent } from "./ui/card";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "./ui/sheet";
import { UserDocumentHistoryPanel } from "./user-document-history-panel";
import { WorkspaceChatComposer } from "./workspace-chat-composer";

const TYPEWRITER_TICK_MS = 38;
const TYPEWRITER_WORDS_PER_TICK = 3;
const SHOW_WORKSPACE_DEBUG = process.env.NEXT_PUBLIC_WIDGET_DEBUG === "true";

/**
 * Phase 13 M9-A R1-04: section labels for the document centre's truthful
 * "return to the previous view" action.
 */
const PROJECT_VIEW_TAB_LABEL_KEYS = {
  admissions: "projectSchoolAdmissionsTab",
  applications: "projectSchoolApplicationsTab",
  documents: "projectDocumentsTab",
  home: "projectHomeTab",
  review: "projectReviewTab",
  student500: "projectStudent500Tab",
} as const satisfies Record<
  ProjectWorkspaceView,
  keyof ReturnType<typeof getWorkspaceCopy>["projectEntry"]
>;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });

function splitIntoDisplayTokens(text: string) {
  return text.match(/\S+\s*/g) ?? [text];
}

function isAssistantMessage(
  message: WidgetMessage
): message is WidgetAssistantMessage {
  return message.role === "assistant";
}

function buildGuidedIntakeSummary(draftFacts: IntakeFacts) {
  const populatedEntries = Object.entries(draftFacts).filter(
    ([, value]) => value !== null && value !== undefined && value !== ""
  );

  if (!populatedEntries.length) {
    return "Guided intake update.";
  }

  const lines = populatedEntries.map(
    ([key, value]) => `${key}: ${String(value)}`
  );
  return `Guided intake update:\n${lines.join("\n")}`;
}

function buildGuidedIntakeDisplaySummary(
  draftFacts: IntakeFacts,
  copy: ReturnType<typeof getWorkspaceCopy>,
  locale: "zh-CN" | "en"
) {
  const populatedEntries = Object.entries(draftFacts).filter(
    ([, value]) => value !== null && value !== undefined && value !== ""
  );

  if (!populatedEntries.length) {
    return locale === "zh-CN"
      ? "我已更新咨询信息。"
      : "I updated the intake details.";
  }

  const labels = populatedEntries.map(
    ([key]) => copy.factLabels[key] ?? key.replaceAll("_", " ")
  );
  if (locale === "zh-CN") {
    return `我已更新以下信息：${labels.join("、")}。`;
  }
  if (labels.length === 1) {
    return `I updated my ${labels[0]}.`;
  }
  return `I updated these intake details: ${labels.join(", ")}.`;
}

function compactSourcesForMessage(message?: WidgetAssistantMessage | null) {
  if (!message) {
    return [];
  }
  if (message.compactSources?.length) {
    return message.compactSources;
  }

  const fallback = (message.citations ?? [])
    .map((citation) => {
      const title = citation.title?.trim();
      const authority = citation.authority?.trim();
      if (authority && title) {
        return `${authority} — ${title}`;
      }
      return title || authority || "";
    })
    .filter(Boolean);

  return Array.from(new Set(fallback));
}

function formatConversationUpdatedAt(
  updatedAt: string | null | undefined,
  createdAt: string | null | undefined,
  locale: "zh-CN" | "en",
  unavailable: string
) {
  const value = updatedAt ?? createdAt;
  if (!value) {
    return unavailable;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return unavailable;
  }

  const formatted = new Intl.DateTimeFormat(
    locale === "zh-CN" ? "zh-CN" : "en-AU",
    {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    }
  ).format(parsed);
  return locale === "zh-CN"
    ? `更新于 ${formatted} UTC`
    : `Updated ${formatted} UTC`;
}

function statusText(
  status: "ready" | "submitted" | "typing",
  copy: ReturnType<typeof getWorkspaceCopy>
) {
  return status === "submitted"
    ? copy.status.submitted
    : status === "typing"
      ? copy.status.typing
      : copy.status.ready;
}

const WORKSPACE_PROGRESS_STAGES_ZH = [
  {
    afterMs: 0,
    title: "正在理解你的问题",
    detail: "正在识别签证类型、关键事实和当前问题焦点。",
  },
  {
    afterMs: 6000,
    title: "正在查找相关法规和官方信息",
    detail: "复杂问题可能需要核对本地资料、Schedule 2 和官方来源。",
  },
  {
    afterMs: 16_000,
    title: "正在判断风险和下一步",
    detail: "我会先给可用的一般性方向，再保留一个关键追问。",
  },
  {
    afterMs: 30_000,
    title: "正在整理最终答复",
    detail: "这个问题需要多步核对，感谢等待。",
  },
] as const;

const WORKSPACE_PROGRESS_STAGES_EN = [
  {
    afterMs: 0,
    title: "Understanding your question",
    detail: "Identifying the visa type, key facts, and current focus.",
  },
  {
    afterMs: 6000,
    title: "Checking relevant rules and official sources",
    detail:
      "Complex questions may require local sources, Schedule 2, and official guidance.",
  },
  {
    afterMs: 16_000,
    title: "Assessing risk and next steps",
    detail:
      "The answer should be useful first and keep one key follow-up question.",
  },
  {
    afterMs: 30_000,
    title: "Preparing the final answer",
    detail: "This is taking several checks. Thanks for waiting.",
  },
] as const;

const FAST_PROGRESS_STAGES_EN = [
  {
    afterMs: 0,
    title: "Preparing a quick answer",
    detail: "Keeping the response concise and focused on your question.",
  },
  {
    afterMs: 5000,
    title: "Checking whether fresh information is needed",
    detail: "Fast may use native web search when current information matters.",
  },
  {
    afterMs: 15_000,
    title: "Finishing the quick answer",
    detail:
      "For deeper source-aware verification, use Legal Check when available.",
  },
] as const;

const FAST_PROGRESS_STAGES_ZH = [
  {
    afterMs: 0,
    title: "正在准备快速答复",
    detail: "保持答复简洁，并聚焦于你的问题。",
  },
  {
    afterMs: 5000,
    title: "正在判断是否需要最新信息",
    detail: "如果问题涉及当前信息，Fast 可能使用原生网页搜索。",
  },
  {
    afterMs: 15_000,
    title: "正在完成快速答复",
    detail: "如需更深入的来源核对，请在可用时使用 Legal Check。",
  },
] as const;

function looksChineseText(text: string) {
  return /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(text);
}

function isZhLanguage(responseLanguage?: string | null) {
  return (responseLanguage ?? "").toLowerCase().startsWith("zh");
}

function workspaceProgressStage(
  elapsedMs: number,
  isZh: boolean,
  assistantMode: AssistantMode
) {
  const stages =
    assistantMode === "fast"
      ? isZh
        ? FAST_PROGRESS_STAGES_ZH
        : FAST_PROGRESS_STAGES_EN
      : isZh
        ? WORKSPACE_PROGRESS_STAGES_ZH
        : WORKSPACE_PROGRESS_STAGES_EN;
  return stages.reduce((current, stage) => {
    if (elapsedMs >= stage.afterMs) {
      return stage;
    }
    return current;
  });
}

type ImmigrationConversationSummary = {
  chatId: string;
  legalMatterId?: string | null;
  title?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  /**
   * Phase 12 Stage 1 R3: `legacy_chat` marks retained history whose immigration
   * conversation record does not exist, so the chat is read-only in the UI.
   */
  origin?: ConversationOrigin;
  projectId?: string | null;
  readOnly?: boolean;
  /** Phase 12 Stage 2: the conversation's persisted policy topic, if any. */
  policyBinding?: ConversationPolicyBindingView | null;
};

type ImmigrationStoredMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  createdAt?: string | null;
  citations?: WidgetAssistantMessage["citations"];
  compactSources?: string[];
  confidence?: WidgetAssistantMessage["confidence"];
  researchStatus?: WidgetAssistantMessage["researchStatus"];
  followUpQuestions?: string[];
  matterId?: string | null;
  retrievalDebug?: WidgetAssistantMessage["retrievalDebug"];
  customerDocumentEvidenceUsed?: boolean;
  customerDocumentUsage?: "not_supplied" | "supplied_unconfirmed" | "confirmed";
  customerDocumentSources?: WidgetAssistantMessage["customerDocumentSources"];
  aiActionSuggestion?: WidgetAssistantMessage["aiActionSuggestion"];
  platformNavigation?: WidgetAssistantMessage["platformNavigation"];
  courseResearchResult?: WidgetAssistantMessage["courseResearchResult"];
};

type ImmigrationConversationDetail = ImmigrationConversationSummary & {
  messages: ImmigrationStoredMessage[];
  hasOlderMessages?: boolean;
  olderMessagesCursor?: string | null;
};

type ConversationListPage = {
  conversations?: ImmigrationConversationSummary[];
  hasMore?: boolean;
  nextCursor?: string | null;
  totalCount?: number;
};

type PendingTurnSubmission = {
  courseTurn?: CourseTurn;
  clientTurnId: string;
  conversationId: string;
  messages: WidgetMessage[];
  activeStepSelection: ActiveStepSelectionV1 | null;
};

function assistantFromStoredMessage(
  message: ImmigrationStoredMessage
): WidgetAssistantMessage {
  return {
    id: message.id,
    role: "assistant",
    text: message.text,
    persistedAssistantMessageId: message.id,
    isStreaming: false,
    responseLanguage: looksChineseText(message.text) ? "zh" : "en",
    researchStatus: message.researchStatus ?? null,
    citations: message.citations ?? [],
    compactSources: message.compactSources ?? [],
    customerDocumentEvidenceUsed: message.customerDocumentEvidenceUsed === true,
    customerDocumentUsage: message.customerDocumentUsage ?? "not_supplied",
    customerDocumentSources: message.customerDocumentSources ?? [],
    userDisplayMode: null,
    followUpQuestions: message.followUpQuestions ?? [],
    missingFacts: [],
    evidenceGaps: [],
    confidence: message.confidence ?? null,
    escalate: false,
    nextAction: null,
    matterId: message.matterId ?? null,
    conversationState: null,
    caseHypothesis: null,
    factSlotStates: [],
    interactionPlan: null,
    retrievalDebug: message.retrievalDebug ?? null,
    aiActionSuggestion: message.aiActionSuggestion ?? null,
    platformNavigation: message.platformNavigation ?? null,
    courseResearchResult: message.courseResearchResult ?? null,
  };
}

function widgetMessageFromStoredMessage(
  message: ImmigrationStoredMessage
): WidgetMessage {
  if (message.role === "assistant") {
    return assistantFromStoredMessage(message);
  }
  return {
    id: message.id,
    role: "user",
    text: message.text,
  };
}

function setWorkspaceChatParam(
  chatId: string,
  policySlug: string | null = null
) {
  if (typeof window === "undefined") {
    return;
  }
  const url = new URL(window.location.href);
  url.searchParams.set("chatId", chatId);
  url.searchParams.delete("launch");
  if (policySlug) {
    url.searchParams.set("policy", policySlug);
  } else {
    url.searchParams.delete("policy");
  }
  window.history.replaceState(null, "", url.toString());
}

function clearWorkspaceChatParam() {
  if (typeof window === "undefined") {
    return;
  }
  window.history.replaceState(
    null,
    "",
    workspaceUrlWithoutChat(window.location.href)
  );
}

/**
 * Conversation requests in the workspace carry a typed reason when they fail, so
 * a refused policy launch can be explained and retried instead of being shown as
 * an apparently successful blank conversation.
 */
class WorkspaceConversationError extends Error {
  readonly failure: PolicyLaunchFailure;

  constructor(message: string, failure: PolicyLaunchFailure) {
    super(message);
    this.name = "WorkspaceConversationError";
    this.failure = failure;
  }
}

export function normalizeConversationListPage(
  page: ConversationListPage
): ImmigrationConversationSummary[] {
  return (page.conversations ?? []).map((conversation) => ({
    ...conversation,
    // The list payload carries each conversation's own persisted policy topic so
    // a reopened history entry shows the correct card without another request.
    policyBinding: normalizePolicyBindingView(conversation.policyBinding),
  }));
}

function conversationFailureFrom(error: unknown): PolicyLaunchFailure | null {
  return error instanceof WorkspaceConversationError ? error.failure : null;
}

function blockedWidgetResponse(
  decision: PoliticalGateResult
): WidgetRouteResponse {
  const blockedResponse = blockedResponseForLocale(decision.locale);
  return {
    text: blockedResponse.text,
    responseLanguage: blockedResponse.responseLanguage,
    citations: [],
    compactSources: [],
    userDisplayMode: "political_gate_blocked",
    followUpQuestions: [],
    missingFacts: [],
    evidenceGaps: [],
    confidence: null,
    escalate: false,
    nextAction: "none",
    matterId: null,
    conversationState: null,
    caseHypothesis: null,
    factSlotStates: [],
    interactionPlan: null,
    retrievalDebug: null,
  };
}

function WorkspaceProcessingCard({
  elapsedMs,
  isZh,
  assistantMode,
}: {
  elapsedMs: number;
  isZh: boolean;
  assistantMode: AssistantMode;
}) {
  const stage = workspaceProgressStage(elapsedMs, isZh, assistantMode);
  const seconds = Math.max(1, Math.floor(elapsedMs / 1000));
  return (
    <div className="flex gap-3">
      <div className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-2xl bg-[#001736] text-white shadow-sm">
        <Bot className="size-4" />
      </div>
      <div className="max-w-[86%] rounded-[24px] border border-sky-100 bg-white px-4 py-3 text-sm leading-7 text-slate-700 shadow-sm">
        <div className="flex items-start gap-3">
          <Loader2 className="mt-1 size-4 shrink-0 animate-spin text-sky-600" />
          <div className="min-w-0">
            <p className="font-semibold text-slate-950">{stage.title}</p>
            <p className="mt-1 text-sm leading-6 text-slate-600">
              {stage.detail}
            </p>
            <p className="mt-2 text-xs text-slate-400">
              {isZh ? `已等待约 ${seconds} 秒` : `Waiting about ${seconds}s`}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

async function fetchConversationHistory(url: string) {
  const response = await fetch(url);
  if (!response.ok) {
    throw await ChatbotError.fromHttpResponse(response, "history");
  }
  return response.json();
}

export function ImmigrationAIWorkspace({
  assistantMode = "default",
  policyReference = null,
  policyLaunch = false,
  policyLaunchState = "resolved",
  requestedPolicySlug = null,
  initialChatId = null,
  onFileCentreVisibleChange,
  onPrivateStudentProjectChange,
  userType = "regular",
  projectAvailability = "available",
  temporaryGuestProject = false,
  schoolPreparationRestricted = false,
  schoolApplicationsEnabled = false,
  catalogueViewerId,
  schoolAdmissionsEnabled = false,
  projectFactsEnabled = false,
  projectReviewEnabled = false,
  student500Enabled = false,
  submissionCapabilityEnabled = false,
}: {
  assistantMode?: AssistantMode;
  policyReference?: PolicyWorkspaceReference | null;
  policyLaunch?: boolean;
  /** Explicit policy launch state resolved by the server page. */
  policyLaunchState?: PolicyLaunchRequestState;
  requestedPolicySlug?: string | null;
  initialChatId?: string | null;
  onFileCentreVisibleChange?: (open: boolean) => void;
  onPrivateStudentProjectChange?: (open: boolean) => void;
  /**
   * Phase 12 Stage 2: the authenticated account type. A guest account cannot own
   * documents, so the workspace states that instead of surfacing an API error.
   */
  userType?: "guest" | "regular";
  /**
   * Phase 13 P1: server-resolved personal Project capability. The Project entry
   * is always rendered; a disabled or schema-unavailable installation shows an
   * explicit, safe unavailable state instead of hiding the surface.
   */
  projectAvailability?: ProjectEntryAvailability;
  /** Guest Projects are tied to the temporary guest session. */
  temporaryGuestProject?: boolean;
  /** M5 preparation is enabled but this identity is not eligible for it. */
  schoolPreparationRestricted?: boolean;
  /** Phase 13 M5.1 school applications: enabled by capability + eligibility. */
  schoolApplicationsEnabled?: boolean;
  catalogueViewerId?: string;
  /** Phase 13 M5.2 school admissions: enabled by capability + eligibility. */
  schoolAdmissionsEnabled?: boolean;
  /** Phase 13 M9-B exact-version review surface (server keeps the real gate). */
  projectFactsEnabled?: boolean;
  projectReviewEnabled?: boolean;
  /** Phase 13 M6.1 Student 500 preparation: capability + eligibility. */
  student500Enabled?: boolean;
  /**
   * Phase 13 M8 submission capability, resolved server-side. Default-OFF, so the
   * overview reports submission readiness as unavailable instead of implying progress
   * towards a submission.
   */
  submissionCapabilityEnabled?: boolean;
}) {
  const { locale } = useSiteLocale();
  const router = useRouter();
  const copy = getWorkspaceCopy(locale);
  const policyCopy = getPolicyProductCopy(locale);
  const quickQuestions = copy.quickQuestions;
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversationProjectId, setConversationProjectId] = useState<
    string | null
  >(null);
  const [projectEntryEpoch, setProjectEntryEpoch] = useState(0);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null
  );
  const [selectedProjectTargetId, setSelectedProjectTargetId] = useState<
    string | null
  >(null);
  const [selectedProjectWorkflowTaskId, setSelectedProjectWorkflowTaskId] =
    useState<string | null>(null);
  const [
    selectedProjectWorkflowTaskSelection,
    setSelectedProjectWorkflowTaskSelection,
  ] = useState<ActiveStepSelectionV1 | null>(null);
  const [mobileProjectSurface, setMobileProjectSurface] = useState<
    "chat" | "task"
  >("chat");
  const projectJourneyResource = useProjectJourney(selectedProjectId);
  const refreshProjectJourney = projectJourneyResource.refresh;
  const preparingProjectTurn = useRef(false);
  const openingStageChat = useRef(false);
  const stageNavigationSequence = useRef(0);
  const stageChatFlight = useRef<{
    projectId: string;
    stageKey: ProjectConversationStageKey;
    sequence: number;
  } | null>(null);
  const workflowNavigationBusyRef = useRef(false);
  const [pendingStageChatKey, setPendingStageChatKey] =
    useState<ProjectConversationStageKey | null>(null);
  const [stageChatError, setStageChatError] = useState<string | null>(null);
  const [appliedStageBinding, setAppliedStageBinding] = useState<{
    projectId: string;
    chatId: string;
    stageKey: ProjectConversationStageKey;
  } | null>(null);
  const projectTurnSelectionVersion = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a committed selection change invalidates a pending turn.
  useLayoutEffect(() => {
    return () => {
      projectTurnSelectionVersion.current += 1;
    };
  }, [
    selectedProjectId,
    selectedProjectTargetId,
    selectedProjectWorkflowTaskId,
  ]);
  const projectSplit = useResizableProjectWorkspaceSplit(
    selectedProjectId !== null
  );
  /**
   * Phase 13 UX: the selected Project record and the main-area section. The
   * section is presentation only; every panel behind it re-checks server
   * authorization, so it can never widen access.
   */
  const [selectedProject, setSelectedProject] =
    useState<ProjectEntryProject | null>(null);
  const [projectView, setProjectView] = useState<ProjectWorkspaceView>("home");
  /**
   * Phase 13 M9-A R1-04: the section the customer came from, so the document centre can
   * offer a truthful "return to the previous view" (there is no authorized
   * document→step association to claim).
   */
  const [previousProjectView, setPreviousProjectView] =
    useState<ProjectWorkspaceView>("home");
  const previousProjectViewRef = useRef<ProjectWorkspaceView>("home");
  /** Mirrors the selection so a Project switch can reset the section safely. */
  const selectedProjectIdRef = useRef<string | null>(null);
  /**
   * Mirrors the navigation-busy contract for stable callbacks, so a Project
   * section change cannot run while a turn or a conversation load is active.
   */
  const projectNavigationBusyRef = useRef(false);
  const businessDraftDirtyRef = useRef(false);
  const [businessDraftDirty, setBusinessDraftDirty] = useState(false);
  const handleBusinessDraftDirtyChange = useCallback((dirty: boolean) => {
    businessDraftDirtyRef.current = dirty;
    setBusinessDraftDirty(dirty);
  }, []);
  const [businessViewTarget, setBusinessViewTarget] = useState<
    string | null | undefined
  >(undefined);
  const [businessSave, setBusinessSave] = useState<{
    save: BusinessSave;
    afterRequestId: number;
    confirmedRequestId?: number;
  } | null>(null);
  const [guidanceDestination, setGuidanceDestination] =
    useState<GuidanceDestination | null>(null);
  const [materialWorkflow, setMaterialWorkflow] = useState<{
    projectId: string;
    origin?: MaterialOrigin;
    progress?: MaterialProgress | null;
    schoolSelection?: {
      nodeId: string;
      applicationId: string;
      assetId: string;
      versionId: string;
    };
  } | null>(null);
  const [openedCourseResultId, setOpenedCourseResultId] = useState<
    string | null
  >(null);
  const [pendingBusinessFocus, setPendingBusinessFocus] = useState<{
    projectId: string;
    kind: BusinessSave["kind"];
    targetId: string;
  } | null>(null);
  const [projectSelectionReset, setProjectSelectionReset] = useState(0);
  const conversationIdRef = useRef<string | null>(null);
  const [conversationOrigin, setConversationOrigin] =
    useState<ConversationOrigin>("immigration");
  const conversationOriginRef = useRef<ConversationOrigin>("immigration");
  const [projectChatReadOnly, setProjectChatReadOnly] = useState(false);
  const projectChatReadOnlyRef = useRef(false);
  /**
   * Phase 12 Stage 2: the visible policy card is driven by the server-persisted
   * binding, not by transient launch props. `policyBinding` is the conversation's
   * own recorded topic; `pendingPolicyReference` only previews a launch that has
   * not been persisted yet.
   */
  const [policyBinding, setPolicyBinding] =
    useState<ConversationPolicyBindingView | null>(null);
  const [policyLaunchFailure, setPolicyLaunchFailure] =
    useState<PolicyLaunchFailure | null>(null);
  const [launchingPolicy, setLaunchingPolicy] = useState(false);
  const policyLaunchInFlightRef = useRef<string | null>(null);
  const appliedPolicyLaunchKeyRef = useRef<string | null>(null);
  const initializationStartedRef = useRef(false);
  const [conversations, setConversations] = useState<
    ImmigrationConversationSummary[]
  >([]);
  const [conversationCursor, setConversationCursor] = useState<string | null>(
    null
  );
  const [conversationHasMore, setConversationHasMore] = useState(false);
  const [conversationTotalCount, setConversationTotalCount] = useState<
    number | null
  >(null);
  const [loadingOlderConversations, setLoadingOlderConversations] =
    useState(false);
  const [conversationLoadFailed, setConversationLoadFailed] = useState(false);
  const [olderMessagesCursor, setOlderMessagesCursor] = useState<string | null>(
    null
  );
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [persistenceNotice, setPersistenceNotice] =
    useState<WidgetTurnPersistence | null>(null);
  const [retryingPersistence, setRetryingPersistence] = useState(false);
  const conversationLoadSeqRef = useRef(0);
  const pendingSubmissionRef = useRef<PendingTurnSubmission | null>(null);
  const courseSelection = useRef<CourseSelection | null>(null);
  const courseMode = useRef(assistantMode);
  courseMode.current = assistantMode;
  const [courseFeedback, setCourseFeedback] = useState<{
    chatId: string | null;
    projectId: string;
    taskId: string;
    text: string;
  } | null>(null);
  const courseSubmitting = useRef(false);
  const [courseBusy, setCourseBusy] = useState(false);
  const recordCourseSelection = useCallback(
    (selection: CourseSelection | null) => {
      courseSelection.current = selection;
    },
    []
  );

  const [conversationLoading, setConversationLoading] = useState(false);
  const [conversationReady, setConversationReady] = useState(false);
  const [matterId, setMatterId] = useState<string | null>(null);
  const [messages, setMessages] = useState<WidgetMessage[]>([]);
  const [input, setInput] = useState("");
  const composerInput = useRef("");
  const projectChatDrafts = useRef(new Map<string, string>());
  useEffect(() => {
    composerInput.current = input;
  }, [input]);
  const [status, setStatus] = useState<"ready" | "submitted" | "typing">(
    "ready"
  );
  const [submittedAt, setSubmittedAt] = useState<number | null>(null);
  const [progressNow, setProgressNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [draftFacts, setDraftFacts] = useState<IntakeFacts>({});
  const [intakeFacts, setIntakeFacts] = useState<IntakeFacts>({});
  const [caseSummarySnapshot, setCaseSummarySnapshot] = useState<ReturnType<
    typeof buildWorkspaceCaseSummary
  > | null>(null);
  /**
   * Phase 12 Stage 2: one revision counter tells every context panel that
   * server-side document state changed (upload, delete, reprocess), so the
   * conversation file list and the account-wide file history refresh themselves
   * instead of waiting for a manual reload.
   */
  const [documentsRevision, setDocumentsRevision] = useState(0);
  /**
   * Phase 14-A: below the `xl` breakpoint the Workspace offers exactly one bottom
   * navigation bar and exactly one shared Sheet. The Sheet mode is presentation
   * only: everything behind it reuses the existing navigation, ownership and
   * authorization contracts, so it cannot widen access.
   */
  const [mobileSheetMode, setMobileSheetMode] =
    useState<MobileWorkspaceSheetMode>("navigation");
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  /**
   * The soft keyboard owns the viewport while the composer has focus, so the
   * bottom bar steps aside instead of covering the input or the safe area.
   */
  const [composerFocused, setComposerFocused] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);

  const clearProjectSelection = useCallback(() => {
    stageNavigationSequence.current += 1;
    conversationLoadSeqRef.current += 1;
    openingStageChat.current = false;
    setPendingStageChatKey(null);
    setStageChatError(null);
    setAppliedStageBinding(null);
    setConversationLoading(false);
    setError(null);
    selectedProjectIdRef.current = null;
    setSelectedProjectId(null);
    setSelectedProject(null);
    setSelectedProjectTargetId(null);
    setSelectedProjectWorkflowTaskId(null);
    setSelectedProjectWorkflowTaskSelection(null);
    setBusinessViewTarget(undefined);
    setPendingBusinessFocus(null);
    setBusinessSave(null);
    setGuidanceDestination(null);
    setOpenedCourseResultId(null);
    setMobileProjectSurface("chat");
    setProjectView("home");
    setProjectSelectionReset((current) => current + 1);
  }, []);

  /**
   * Drop every trace of the active conversation. The load sequence is bumped
   * first, so a delayed `/api/immigration-conversations/{id}` response for the
   * previous Chat is discarded instead of repainting the new Project context.
   * No Chat is created, closed or deleted by this reset.
   */
  const resetProjectConversation = useCallback(() => {
    conversationLoadSeqRef.current += 1;
    conversationIdRef.current = null;
    setConversationId(null);
    setConversationProjectId(null);
    conversationOriginRef.current = "immigration";
    setConversationOrigin("immigration");
    projectChatReadOnlyRef.current = false;
    setProjectChatReadOnly(false);
    setConversationReady(false);
    setConversationLoading(false);
    setMessages([]);
    setHasOlderMessages(false);
    setOlderMessagesCursor(null);
    setPolicyBinding(null);
    setPolicyLaunchFailure(null);
    setMatterId(null);
    setPersistenceNotice(null);
    setCaseSummarySnapshot(null);
    setProjectView("home");
    clearWorkspaceChatParam();
  }, []);

  /**
   * Phase 13 UX: a Project change resets the main-area section, so Project B can
   * never open on a form whose data was loaded for Project A, and drops any
   * Project Chat that belonged to the previous Project.
   */
  const handleSelectedProjectChange = useCallback(
    (
      projectId: string | null,
      project: ProjectEntryProject | null = null,
      keepConversation = false
    ) => {
      const previousProjectId = selectedProjectIdRef.current;
      if (previousProjectId !== projectId && businessDraftDirtyRef.current) {
        toast.error(
          "Save or cancel the current form before changing Projects."
        );
        return false;
      }
      setProjectView((current) =>
        nextProjectWorkspaceView({
          current,
          previousProjectId,
          nextProjectId: projectId,
        })
      );
      selectedProjectIdRef.current = projectId;
      setSelectedProjectId(projectId);
      setSelectedProject(project);
      // Phase 13 M9-A R1-04: a different Project must not inherit the previous
      // Project's remembered section.
      if (previousProjectId !== projectId) {
        stageNavigationSequence.current += 1;
        conversationLoadSeqRef.current += 1;
        openingStageChat.current = false;
        setConversationLoading(false);
        setPendingStageChatKey(null);
        setStageChatError(null);
        setAppliedStageBinding(null);
        setBusinessViewTarget(undefined);
        setPendingBusinessFocus(null);
        setMaterialWorkflow(null);
        setBusinessSave(null);
        setGuidanceDestination(null);
        setOpenedCourseResultId(null);
        previousProjectViewRef.current = "home";
        setPreviousProjectView("home");
        setSelectedProjectTargetId(null);
        setSelectedProjectWorkflowTaskId(null);
        setSelectedProjectWorkflowTaskSelection(null);
        setMobileProjectSurface("chat");
      }
      if (
        !keepConversation &&
        projectSwitchClearsConversation({
          previousProjectId,
          nextProjectId: projectId,
          conversationOrigin: conversationOriginRef.current,
        })
      ) {
        // Project B must not inherit Project A's Chat identity or its `chatId`.
        resetProjectConversation();
        setConversationReady(true);
        setInput("");
      }
      return true;
    },
    [resetProjectConversation]
  );

  /**
   * Section navigation follows the same busy contract as Project Chat navigation:
   * while a turn or a conversation load is in progress the section is unchanged.
   *
   * Phase 13 M9-A R1-04: the section the customer leaves is remembered, so the document
   * centre can offer a correctly labelled "return to the previous view" instead of
   * claiming a document's (non-existent, unauthorized) originating step.
   */
  const handleSelectProjectView = useCallback(
    (view: ProjectWorkspaceView) => {
      if (businessDraftDirtyRef.current) {
        toast.error(
          locale === "zh-CN"
            ? "请先保存或取消当前表单。"
            : "Save or cancel the current form before leaving it."
        );
        return;
      }
      const navigation = runProjectNavigationAction({
        isBusy: () => workflowNavigationBusyRef.current,
        action: () => {
          if (openingStageChat.current || conversationLoading) {
            stageNavigationSequence.current += 1;
            conversationLoadSeqRef.current += 1;
            openingStageChat.current = false;
            setConversationLoading(false);
            setPendingStageChatKey(null);
            setStageChatError(null);
          }
          const kind = businessKindForView(view);
          if (
            kind &&
            selectedProjectWorkflowTaskSelection?.targetKind !== kind
          ) {
            projectTurnSelectionVersion.current += 1;
            setSelectedProjectTargetId(null);
            setSelectedProjectWorkflowTaskId(null);
            setSelectedProjectWorkflowTaskSelection(null);
            setBusinessSave(null);
          }
          setMaterialWorkflow(null);
          setBusinessViewTarget(undefined);
          setPendingBusinessFocus(null);
          setGuidanceDestination(null);
          setProjectView((current) => {
            if (current !== view) {
              previousProjectViewRef.current = current;
              setPreviousProjectView(current);
            }
            return view;
          });
        },
      });
      if (!navigation.allowed) {
        return;
      }
    },
    [
      locale,
      selectedProjectWorkflowTaskSelection?.targetKind,
      conversationLoading,
    ]
  );

  const handleSelectProjectTarget = useCallback(
    (nodeId: string) => {
      if (businessDraftDirtyRef.current) {
        toast.error(
          locale === "zh-CN"
            ? "请先保存或取消当前表单。"
            : "Save or cancel the current form first."
        );
        return;
      }
      const load = projectJourneyResource.load;
      const selectedNode =
        load.status === "ready"
          ? load.journey.nodes.find((node) => node.id === nodeId)
          : undefined;
      const exactNodeId =
        selectedNode?.kind === "route_entry"
          ? (selectedNode.route?.parentNodeId ?? null)
          : (selectedNode?.id ?? null);
      if (
        projectNavigationBusyRef.current ||
        businessDraftDirtyRef.current ||
        load.status !== "ready" ||
        load.journey.project.id !== selectedProjectIdRef.current ||
        !selectedNode ||
        !exactNodeId
      ) {
        return;
      }
      projectTurnSelectionVersion.current += 1;
      setMaterialWorkflow(null);
      setBusinessSave(null);
      setBusinessViewTarget(undefined);
      setPendingBusinessFocus(null);
      setGuidanceDestination(null);
      setOpenedCourseResultId(null);
      setSelectedProjectTargetId(exactNodeId);
      const taskId = projectWorkbenchDefaultTaskIdForNode(
        load.journey,
        exactNodeId
      );
      const task = projectWorkflowTaskById(
        load.journey.workflowProjection.tasks,
        taskId
      );
      setSelectedProjectWorkflowTaskId(taskId);
      setSelectedProjectWorkflowTaskSelection(
        task ? activeStepSelectionForTask(task) : null
      );
      setProjectView("home");
      setMobileProjectSurface("task");
      setMobileSheetOpen(false);
    },
    [locale, projectJourneyResource.load]
  );

  const openStudent500Task = useRef<
    (
      task: WorkflowTaskProjectionV1,
      nodeId: string,
      destination?: GuidanceDestination
    ) => void
  >(() => undefined);

  const handleSelectProjectWorkflowTask = useCallback(
    (taskId: string) => {
      if (businessDraftDirtyRef.current) {
        toast.error(
          locale === "zh-CN"
            ? "请先保存或取消当前表单。"
            : "Save or cancel the current form first."
        );
        return;
      }
      const load = projectJourneyResource.load;
      if (
        workflowNavigationBusyRef.current ||
        load.status !== "ready" ||
        load.journey.project.id !== selectedProjectIdRef.current
      ) {
        return;
      }
      const selection = projectWorkbenchSelectionForWorkflowTask(
        load.journey,
        taskId
      );
      if (!selection) {
        return;
      }
      const task = projectWorkflowTaskById(
        load.journey.workflowProjection.tasks,
        selection.taskId
      );
      if (!task) {
        return;
      }
      if (
        task.targetKind === "student500_application" &&
        selection.targetNodeId &&
        student500StageForTask(task.stepKey) &&
        !task.reasonCodes.includes("target_archived")
      ) {
        openStudent500Task.current(task, selection.targetNodeId);
        return;
      }
      if (openingStageChat.current || conversationLoading) {
        stageNavigationSequence.current += 1;
        conversationLoadSeqRef.current += 1;
        openingStageChat.current = false;
        setConversationLoading(false);
        setPendingStageChatKey(null);
        setStageChatError(null);
      }
      projectTurnSelectionVersion.current += 1;
      setMaterialWorkflow(null);
      setBusinessSave(null);
      setBusinessViewTarget(undefined);
      setPendingBusinessFocus(null);
      setGuidanceDestination(null);
      setOpenedCourseResultId(null);
      setSelectedProjectWorkflowTaskId(selection.taskId);
      setSelectedProjectWorkflowTaskSelection(activeStepSelectionForTask(task));
      setSelectedProjectTargetId(selection.targetNodeId);
      setProjectView("home");
      setMobileProjectSurface("task");
      setMobileSheetOpen(false);
    },
    [locale, projectJourneyResource.load, conversationLoading]
  );

  const handleBusinessFocus = useCallback(
    (kind: BusinessSave["kind"], targetId: string | null) => {
      const projectId = selectedProjectIdRef.current;
      if (
        !projectId ||
        projectId !== selectedProjectId ||
        projectNavigationBusyRef.current
      ) {
        return false;
      }
      projectTurnSelectionVersion.current += 1;
      setBusinessSave((current) =>
        current?.save.kind === kind && current.save.targetId === targetId
          ? current
          : null
      );
      setBusinessViewTarget(targetId);
      setGuidanceDestination(null);
      setPendingBusinessFocus(targetId ? { projectId, kind, targetId } : null);
      return true;
    },
    [selectedProjectId]
  );

  // A created record may only appear in the next authorized Project read.
  // Keep Chat guarded until the exact record is available.
  useEffect(() => {
    const load = projectJourneyResource.load;
    if (
      !pendingBusinessFocus ||
      load.status !== "ready" ||
      load.journey.project.id !== pendingBusinessFocus.projectId ||
      selectedProjectIdRef.current !== pendingBusinessFocus.projectId
    ) {
      return;
    }
    const { journey } = load;
    const node = journey.nodes.find(
      (entry) =>
        entry.kind !== "route_entry" &&
        entry.targetKind === pendingBusinessFocus.kind &&
        entry.targetId === pendingBusinessFocus.targetId
    );
    if (!node) {
      return;
    }
    const current = journey.workflowProjection.tasks.find(
      (task) =>
        task.taskId === selectedProjectWorkflowTaskId &&
        task.targetId === node.targetId &&
        task.targetKind === node.targetKind
    );
    const task =
      current ??
      projectWorkflowTaskById(
        journey.workflowProjection.tasks,
        projectWorkbenchDefaultTaskIdForNode(journey, node.id)
      );
    projectTurnSelectionVersion.current += 1;
    setSelectedProjectTargetId(node.id);
    setSelectedProjectWorkflowTaskId(task?.taskId ?? null);
    setSelectedProjectWorkflowTaskSelection(
      task ? activeStepSelectionForTask(task) : null
    );
    setPendingBusinessFocus(null);
  }, [
    pendingBusinessFocus,
    projectJourneyResource.load,
    selectedProjectWorkflowTaskId,
  ]);

  const guidanceLoad = projectJourneyResource.load;
  const recordBusinessSave = useCallback(
    (save: BusinessSave) => {
      const projectId = selectedProjectIdRef.current;
      if (
        !projectId ||
        projectId !== selectedProjectId ||
        guidanceLoad.status === "idle"
      ) {
        return;
      }
      setBusinessSave({ save, afterRequestId: guidanceLoad.requestId });
      if (save.operation === "course") {
        handleBusinessFocus(save.kind, save.targetId);
        setProjectView("applications");
        setMobileProjectSurface("task");
      }
      refreshProjectJourney();
    },
    [
      guidanceLoad,
      handleBusinessFocus,
      refreshProjectJourney,
      selectedProjectId,
    ]
  );

  // Keep the operation through its authorized refresh and target reconciliation.
  // A later projection gets its own guidance from current state.
  useEffect(() => {
    if (guidanceLoad.status !== "ready" || guidanceLoad.refreshing) {
      return;
    }
    setBusinessSave((current) => {
      if (!current || guidanceLoad.requestId <= current.afterRequestId) {
        return current;
      }
      if (current.confirmedRequestId === undefined) {
        return { ...current, confirmedRequestId: guidanceLoad.requestId };
      }
      return current.confirmedRequestId === guidanceLoad.requestId
        ? current
        : null;
    });
  }, [guidanceLoad]);
  const guidanceSave =
    guidanceLoad.status === "ready" &&
    !guidanceLoad.refreshing &&
    businessSave &&
    guidanceLoad.requestId > businessSave.afterRequestId &&
    (businessSave.confirmedRequestId === undefined ||
      businessSave.confirmedRequestId === guidanceLoad.requestId)
      ? businessSave.save
      : null;

  const handleMaterialProgress = useCallback(
    (progress: MaterialProgress | null) => {
      const projectId = selectedProjectIdRef.current;
      if (projectId && projectId === selectedProjectId) {
        setMaterialWorkflow((current) => ({
          ...(current?.projectId === projectId ? current : { projectId }),
          progress,
        }));
      }
    },
    [selectedProjectId]
  );

  const navigateToGuidance = useCallback(
    (destination: GuidanceDestination) => {
      const currentStudentTask =
        projectView === "student500" &&
        destination.view === "student500" &&
        destination.nodeId === selectedProjectTargetId &&
        Boolean(destination.taskId);
      if (
        currentStudentTask
          ? workflowNavigationBusyRef.current
          : projectNavigationBusyRef.current
      ) {
        return;
      }
      const focusingCurrentView =
        destination.view === projectView &&
        (!destination.nodeId ||
          destination.nodeId === selectedProjectTargetId) &&
        (!destination.taskId ||
          destination.taskId === selectedProjectWorkflowTaskId) &&
        Boolean(destination.control);
      if (focusingCurrentView && !destination.resultId) {
        setGuidanceDestination({ ...destination });
        setMobileProjectSurface("task");
        setMobileSheetOpen(false);
        return;
      }
      if (businessDraftDirtyRef.current) {
        toast.error(
          locale.startsWith("zh")
            ? "请先保存或取消当前表单。"
            : "Save or cancel the current form first."
        );
        return;
      }
      const load = projectJourneyResource.load;
      if (
        load.status !== "ready" ||
        load.journey.project.id !== selectedProjectIdRef.current
      ) {
        return;
      }
      const { journey } = load;
      const node = destination.nodeId
        ? journey.nodes.find(
            (entry) =>
              entry.id === destination.nodeId && entry.kind !== "route_entry"
          )
        : null;
      if (destination.nodeId && !node) {
        return;
      }
      if (node?.kind === "student500_application" && destination.taskId) {
        const task = projectWorkflowTaskById(
          journey.workflowProjection.tasks,
          destination.taskId
        );
        if (
          task &&
          task.targetId === node.targetId &&
          student500StageForTask(task.stepKey)
        ) {
          openStudent500Task.current(task, node.id, destination);
          return;
        }
      }
      if (destination.taskId) {
        const selection = projectWorkbenchSelectionForWorkflowTask(
          journey,
          destination.taskId
        );
        if (!selection || (node && selection.targetNodeId !== node.id)) {
          return;
        }
        if (
          destination.taskId !== selectedProjectWorkflowTaskId ||
          projectView !== "home"
        ) {
          handleSelectProjectWorkflowTask(destination.taskId);
        }
      } else if (node) {
        if (node.id !== selectedProjectTargetId) {
          handleSelectProjectTarget(node.id);
        }
      } else if (
        destination.view === "applications" ||
        destination.view === "admissions" ||
        destination.view === "student500"
      ) {
        projectTurnSelectionVersion.current += 1;
        setBusinessSave(null);
        setSelectedProjectTargetId(null);
        setSelectedProjectWorkflowTaskId(null);
        setSelectedProjectWorkflowTaskSelection(null);
      }
      if (projectView !== destination.view) {
        projectTurnSelectionVersion.current += 1;
      }
      if (
        destination.view === "documents" &&
        node &&
        projectView !== "documents"
      ) {
        setMaterialWorkflow({
          projectId: journey.project.id,
          origin: {
            projectId: journey.project.id,
            nodeId: node.id,
            taskId: selectedProjectWorkflowTaskId ?? undefined,
          },
        });
      } else if (
        destination.materialReturn &&
        node?.kind === "school_application" &&
        materialWorkflow?.projectId === journey.project.id
      ) {
        const document =
          destination.materialDocument ?? materialWorkflow.progress;
        if (document?.assetId && document.versionId) {
          setMaterialWorkflow({
            projectId: journey.project.id,
            schoolSelection: {
              nodeId: node.id,
              applicationId: node.targetId,
              assetId: document.assetId,
              versionId: document.versionId,
            },
          });
        }
      }
      setBusinessViewTarget(undefined);
      setPendingBusinessFocus(null);
      previousProjectViewRef.current = projectView;
      setPreviousProjectView(projectView);
      setProjectView(destination.view);
      if (destination.resultId) {
        setOpenedCourseResultId(destination.resultId);
      }
      setGuidanceDestination({ ...destination });
      setMobileProjectSurface("task");
      setMobileSheetOpen(false);
    },
    [
      handleSelectProjectTarget,
      handleSelectProjectWorkflowTask,
      locale,
      materialWorkflow,
      projectJourneyResource.load,
      projectView,
      selectedProjectTargetId,
      selectedProjectWorkflowTaskId,
    ]
  );

  function openArtifactOwner(
    view: ProjectWorkspaceView,
    artifact?: {
      targetId: string | null;
      kind: string;
      referenceId: string;
    }
  ) {
    const load = projectJourneyResource.load;
    const node =
      load.status === "ready" && artifact?.targetId
        ? load.journey.nodes.find(
            (entry) =>
              entry.targetId === artifact.targetId &&
              ((view === "applications" &&
                entry.kind === "school_application") ||
                (view === "student500" &&
                  entry.kind === "student500_application"))
          )
        : null;
    if (!node || !artifact) {
      handleSheetAwareSelectProjectView(view);
      return;
    }
    const control =
      artifact.kind === "student500_gs_draft" ||
      artifact.kind === "student500_snapshot"
        ? `prep-artifact-${artifact.referenceId}`
        : artifact.kind === "school_application_package"
          ? "school-application-detail"
          : "submission-package-section";
    const artifactTask =
      load.status === "ready" &&
      (artifact.kind === "student500_gs_draft" ||
        artifact.kind === "student500_snapshot")
        ? load.journey.workflowProjection.tasks.find(
            (task) =>
              task.targetId === node.targetId &&
              task.stepKey === "genuine_student_preparation"
          )
        : undefined;
    navigateToGuidance({
      view,
      nodeId: node.id,
      control,
      taskId: artifactTask?.taskId,
    });
  }

  /** Back to the section the customer came from (the document centre's return path). */
  const returnToPreviousProjectView = useCallback(() => {
    const navigation = runProjectNavigationAction({
      isBusy: () => projectNavigationBusyRef.current,
      action: () => {
        const target = previousProjectViewRef.current;
        if (!target || target === "documents") {
          return;
        }
        previousProjectViewRef.current = "documents";
        setPreviousProjectView("documents");
        setMaterialWorkflow(null);
        setProjectView(target);
      },
    });
    if (!navigation.allowed) {
      return;
    }
  }, []);

  /**
   * Phase 14-A mobile navigation. The four entries delegate to the existing
   * guarded actions, so the bottom bar cannot create, delete or re-origin a Chat,
   * cannot abandon an in-flight turn and cannot widen any authorization.
   */
  const openMobileSheet = useCallback((mode: MobileWorkspaceSheetMode) => {
    setMobileSheetMode(mode);
    setMobileSheetOpen(true);
  }, []);

  const handleMobileAllConversations = useCallback(() => {
    const navigation = runProjectNavigationAction({
      isBusy: () =>
        projectNavigationBusyRef.current || businessDraftDirtyRef.current,
      action: () => {
        clearProjectSelection();
        if (conversationOriginRef.current === "project") {
          // Leaving a Project Chat is the existing reset, which also drops its
          // `chatId` from the URL. It never archives or deletes the Chat itself.
          resetProjectConversation();
          setInput("");
        }
      },
    });
    if (!navigation.allowed) {
      return;
    }
    openMobileSheet("navigation");
  }, [clearProjectSelection, openMobileSheet, resetProjectConversation]);

  const handleMobileProjectHome = useCallback(() => {
    if (!selectedProjectIdRef.current) {
      // Nothing to return to: expose the existing Project selection path in the
      // shared Sheet instead of fabricating a Project.
      openMobileSheet("navigation");
      return;
    }
    // M3-E1 keeps the single Project Chat mounted while the Task surface changes.
    handleSelectProjectView("home");
    setMobileProjectSurface("task");
    setMobileSheetOpen(false);
  }, [handleSelectProjectView, openMobileSheet]);

  const handleMobileNavigationSelect = useCallback(
    (key: MobileWorkspaceNavKey) => {
      if (key === "conversations") {
        handleMobileAllConversations();
        return;
      }
      if (key === "projectHome") {
        handleMobileProjectHome();
        return;
      }
      openMobileSheet(key);
    },
    [handleMobileAllConversations, handleMobileProjectHome, openMobileSheet]
  );

  /**
   * Phase 13 M9-A: the Project overview projection, the actor's own step-conversation
   * bindings and the step-chat request state. Everything is keyed to the selected
   * Project: a selection change clears the projection immediately and a late response
   * is dropped, so Project A's overview can never render on Project B.
   */
  const [workspaceData, setWorkspaceData] = useState<ProjectWorkspaceData>(
    EMPTY_PROJECT_WORKSPACE_DATA
  );
  const workspaceDataSequenceRef = useRef(0);

  const refreshProjectWorkspaceData = useCallback(
    async (opened?: {
      chatId: string;
      stageKey: ProjectConversationStageKey;
    }) => {
      const projectId = selectedProjectIdRef.current;
      workspaceDataSequenceRef.current += 1;
      const sequence = workspaceDataSequenceRef.current;
      if (!projectId) {
        setWorkspaceData(EMPTY_PROJECT_WORKSPACE_DATA);
        return;
      }
      // Never keep another Project's summary while this request is in flight.
      setWorkspaceData((current) =>
        current.summary?.projectId === projectId
          ? current
          : projectWorkspaceDataOnSelectionChange({ nextProjectId: projectId })
      );
      const result = await loadProjectWorkspaceSummary({ projectId });
      if (workspaceDataSequenceRef.current !== sequence) {
        return;
      }
      if (
        result.ok &&
        shouldApplyProjectWorkspaceSummary({
          latestRequestSequence: sequence,
          requestProjectId: projectId,
          requestSequence: sequence,
          selectedProjectId: selectedProjectIdRef.current,
          summaryProjectId: result.summary.projectId,
        })
      ) {
        const summary = result.summary;
        if (
          opened &&
          !summary.stageChats.bindings.some(
            (binding) => binding.chatId === opened.chatId
          )
        ) {
          summary.stageChats = {
            state: "available",
            bindings: [...summary.stageChats.bindings, opened],
          };
        }
        setWorkspaceData({ state: "ready", summary });
        return;
      }
      if (workspaceDataSequenceRef.current !== sequence) {
        return;
      }
      setWorkspaceData({ state: "failed", summary: null });
    },
    []
  );

  /**
   * A Project switch must invalidate the previous projection **before** the async
   * reload resolves, so the effect resets state synchronously and the render gate
   * below additionally hides any summary that does not match the current selection.
   */
  useEffect(() => {
    setWorkspaceData((current) =>
      current.summary
        ? projectWorkspaceDataOnSelectionChange({
            nextProjectId: selectedProjectId,
          })
        : current
    );
    if (!selectedProjectId) {
      return;
    }
    refreshProjectWorkspaceData().catch(() => undefined);
  }, [selectedProjectId, refreshProjectWorkspaceData]);

  const visibleWorkspaceData = projectWorkspaceDataForSelection({
    data: workspaceData,
    selectedProjectId,
  });
  const workspaceSummary = visibleWorkspaceData.summary;
  const workspaceSummaryState = visibleWorkspaceData.state;

  const latestAssistant = useMemo(
    () => [...messages].reverse().find(isAssistantMessage) ?? null,
    [messages]
  );
  /**
   * The card's reference: the conversation's own persisted binding once it
   * exists, otherwise the topic the current launch resolved server-side.
   */
  const activePolicyReference = useMemo<PolicyWorkspaceReference | null>(() => {
    if (policyBinding) {
      return policyWorkspaceReferenceFromBinding(policyBinding);
    }
    if (policyLaunch && policyLaunchState === "resolved") {
      return policyReference;
    }
    return null;
  }, [policyBinding, policyLaunch, policyLaunchState, policyReference]);
  const notifyDocumentsChanged = useCallback(() => {
    setDocumentsRevision((current) => current + 1);
  }, []);
  /** Guest accounts cannot own documents; files require an account. */
  const canUseDocuments = userType !== "guest";
  /**
   * Desktop keeps the three-column layout. Narrow viewports get the chat as the
   * primary area plus one labelled panel strip, instead of squeezing a
   * right-hand column into a phone width.
   */
  const [isWideViewport, setIsWideViewport] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) {
      return;
    }
    const query = window.matchMedia("(min-width: 1280px)");
    const apply = () => setIsWideViewport(query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);
  const workspaceNavigationSplit = useResizableWorkspaceNavigationSplit({
    enabled: isWideViewport,
    minimumMainContentWidth:
      selectedProjectId !== null
        ? PROJECT_SPLITTER_MIN_CENTER +
          PROJECT_SPLITTER_HANDLE_WIDTH +
          PROJECT_SPLITTER_MIN_RIGHT
        : WORKSPACE_NAVIGATION_MIN_STANDALONE_CONTENT,
    projectMode: selectedProjectId !== null,
  });
  /**
   * Phase 12 Stage 1 R3: one contract decides whether this conversation accepts
   * new work. Read-only is derived from the origin that was applied together
   * with the loaded conversation, so a stale or delayed response cannot leave
   * the workspace in the wrong mode.
   */
  const interaction = useMemo(
    () =>
      resolveConversationInteraction({
        origin: conversationOrigin,
        projectReadOnly: projectChatReadOnly,
        conversationReady,
        conversationLoading,
        turnInFlight: status !== "ready",
      }),
    [
      conversationOrigin,
      projectChatReadOnly,
      conversationReady,
      conversationLoading,
      status,
    ]
  );
  const isReadOnlyConversation = interaction.readOnly;
  const projectNavigationBusy = isProjectNavigationBusy(
    status,
    conversationLoading
  );
  projectNavigationBusyRef.current = projectNavigationBusy;
  const workflowNavigationBusy = isProjectNavigationBusy(
    status,
    conversationLoading && !selectedProjectId
  );
  workflowNavigationBusyRef.current = workflowNavigationBusy;
  const isNeutralProjectSelection = shouldShowNeutralProjectSelection({
    selectedProjectId,
    conversationOrigin,
    conversationProjectId,
  });
  const isActiveSelectedProjectConversation = Boolean(
    selectedProjectId &&
      pendingStageChatKey === null &&
      conversationOrigin === "project" &&
      conversationProjectId === selectedProjectId
  );

  const effectiveWorkflowTask =
    projectJourneyResource.load.status === "ready" &&
    projectJourneyResource.load.journey.project.id === selectedProjectId
      ? projectWorkbenchEffectiveTask({
          journey: projectJourneyResource.load.journey,
          selectedNodeId: selectedProjectTargetId,
          selectedTaskId: selectedProjectWorkflowTaskId,
          selectedTaskSelection: selectedProjectWorkflowTaskSelection,
        })
      : null;
  const effectiveWorkflowTaskId =
    effectiveWorkflowTask?.status === "available"
      ? effectiveWorkflowTask.task.taskId
      : null;

  const materialsLoad = projectJourneyResource.load;
  const lastMaterialJourney = useRef<
    Extract<typeof materialsLoad, { status: "ready" }>["journey"] | null
  >(null);
  if (
    materialsLoad.status === "ready" &&
    materialsLoad.journey.project.id === selectedProjectId
  ) {
    lastMaterialJourney.current = materialsLoad.journey;
  } else if (
    materialsLoad.status === "failed" ||
    lastMaterialJourney.current?.project.id !== selectedProjectId
  ) {
    lastMaterialJourney.current = null;
  }
  const materialsJourney =
    (materialsLoad.status === "ready" || materialsLoad.status === "loading") &&
    lastMaterialJourney.current?.project.id === selectedProjectId
      ? lastMaterialJourney.current
      : null;
  const returnToMaterialOrigin = materialReturnDestination(
    materialsJourney,
    materialWorkflow?.origin
  );
  const projectDocumentsEnabled =
    materialsJourney?.sources.some(
      (source) =>
        source.key === "projectDocuments" && source.state === "available"
    ) ?? false;
  const currentBusinessKind = businessKindForView(projectView);
  const projectOnlyDiscussion = Boolean(
    currentBusinessKind &&
      (businessViewTarget === null ||
        selectedProjectWorkflowTaskSelection?.targetKind !==
          currentBusinessKind)
  );
  const discussionQuestions = projectOnlyDiscussion
    ? currentBusinessKind === "student500_application"
      ? taskQuestions(locale, "student_500", "study_evidence_coe")
      : currentBusinessKind === "school_admission_case"
        ? taskQuestions(locale, "school_admissions", "admissions_requirements")
        : taskQuestions(locale, "school_application", "school_discovery")
    : effectiveWorkflowTask?.status === "available"
      ? taskQuestions(
          locale,
          effectiveWorkflowTask.task.workflowKind,
          effectiveWorkflowTask.task.stepKey
        )
      : [];
  function openCourseResearch() {
    const load = projectJourneyResource.load;
    if (
      load.status !== "ready" ||
      load.journey.project.id !== selectedProjectIdRef.current ||
      businessDraftDirtyRef.current ||
      projectNavigationBusyRef.current
    ) {
      toast.error(copy.projectEntry.projectWorkbench.targetUnavailable);
      return;
    }
    const selected =
      effectiveWorkflowTask?.status === "available"
        ? effectiveWorkflowTask.task
        : null;
    const discovery =
      selected?.stepKey === "school_discovery" && projectView === "home"
        ? selected
        : load.journey.workflowProjection.tasks.find(
            (task) =>
              task.targetKind === "project" &&
              task.stepKey === "school_discovery" &&
              task.applicability === "applicable"
          );
    if (!discovery) {
      toast.error(copy.projectEntry.projectWorkbench.targetUnavailable);
      return;
    }
    handleSelectProjectWorkflowTask(discovery.taskId);
    toast.info(
      locale === "zh-CN"
        ? "已打开课程研究。可继续查看已保存的结果，或在当前对话中输入新的公开课程条件。"
        : "Course research is open. Review saved results or enter new public course criteria in this conversation."
    );
    setMobileProjectSurface("chat");
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLTextAreaElement>('[data-testid="workspace-input"]')
        ?.focus({ preventScroll: true });
    });
  }

  const openAssistantNavigation = async (binding: BoundProjectNavigation) => {
    const version = projectTurnSelectionVersion.current;
    if (
      binding.projectId !== selectedProjectIdRef.current ||
      binding.chatId !== conversationIdRef.current ||
      businessDraftDirtyRef.current ||
      projectNavigationBusyRef.current
    ) {
      return;
    }
    const fresh = await readProjectJourney(
      binding.projectId,
      AbortSignal.timeout(8000)
    ).catch(() => null);
    if (
      version !== projectTurnSelectionVersion.current ||
      binding.projectId !== selectedProjectIdRef.current ||
      binding.chatId !== conversationIdRef.current
    ) {
      return;
    }
    const action =
      fresh?.ok && !businessDraftDirtyRef.current
        ? resolveProjectNavigation(binding, fresh.journey, binding.chatId)
        : undefined;
    if (!action) {
      toast.error(
        locale.startsWith("zh")
          ? "此操作已更新或暂不可用。请查看当前行动指南。"
          : "This action changed or is unavailable. Check the current Action Guide."
      );
      return;
    }
    if (action.guidance.destination.openCourseChat) {
      openCourseResearch();
    } else {
      navigateToGuidance(action.guidance.destination);
    }
  };
  const activeStepSelectionForCurrentTurn = ():
    | { ok: true; selection: ActiveStepSelectionV1 | null }
    | { ok: false } => {
    if (!isActiveSelectedProjectConversation || projectOnlyDiscussion) {
      return { ok: true, selection: null };
    }
    const load = projectJourneyResource.load;
    if (
      load.status !== "ready" ||
      load.journey.project.id !== selectedProjectId
    ) {
      return selectedProjectWorkflowTaskId === null
        ? { ok: true, selection: null }
        : { ok: false };
    }
    const effective = projectWorkbenchEffectiveTask({
      journey: load.journey,
      selectedNodeId: selectedProjectTargetId,
      selectedTaskId: selectedProjectWorkflowTaskId,
      selectedTaskSelection: selectedProjectWorkflowTaskSelection,
    });
    if (effective.status === "unavailable") {
      return selectedProjectWorkflowTaskId === null
        ? { ok: true, selection: null }
        : { ok: false };
    }
    return {
      ok: true,
      selection: activeStepSelectionForTask(effective.task),
    };
  };

  useEffect(() => {
    const load = projectJourneyResource.load;
    if (
      load.status === "ready" &&
      load.journey.project.id === selectedProjectId
    ) {
      if (selectedProjectWorkflowTaskId !== null) {
        if (selectedProjectWorkflowTaskSelection) {
          const refreshed = refreshProjectWorkbenchSelection({
            journey: load.journey,
            selectedNodeId: selectedProjectTargetId,
            selection: selectedProjectWorkflowTaskSelection,
          });
          if (
            refreshed &&
            projectWorkbenchEffectiveTask({
              journey: load.journey,
              selectedNodeId: selectedProjectTargetId,
              selectedTaskId: selectedProjectWorkflowTaskId,
              selectedTaskSelection: selectedProjectWorkflowTaskSelection,
            }).status === "unavailable"
          ) {
            setSelectedProjectWorkflowTaskSelection(refreshed);
          }
        }
        return;
      }
      if (currentBusinessKind && selectedProjectTargetId === null) {
        return;
      }
      const targetId = reconcileProjectWorkbenchTarget(
        selectedProjectTargetId,
        load.journey
      );
      const taskId = reconcileProjectWorkbenchTaskId(
        null,
        load.journey,
        targetId
      );
      const nextTask = projectWorkflowTaskById(
        load.journey.workflowProjection.tasks,
        taskId
      );
      setSelectedProjectTargetId((current) =>
        current === targetId ? current : targetId
      );
      setSelectedProjectWorkflowTaskId((current) =>
        current === taskId ? current : taskId
      );
      setSelectedProjectWorkflowTaskSelection(
        nextTask ? activeStepSelectionForTask(nextTask) : null
      );
    }
  }, [
    currentBusinessKind,
    projectJourneyResource.load,
    selectedProjectId,
    selectedProjectTargetId,
    selectedProjectWorkflowTaskId,
    selectedProjectWorkflowTaskSelection,
  ]);
  /**
   * Phase 13 M9-A navigation/overview. Derived only from the server-authorized
   * projection: no summary means no stages and no fabricated counts.
   */
  const projectStages = useMemo(() => {
    if (!workspaceSummary) {
      return [];
    }
    const admissionsCapability = schoolAdmissionsEnabled
      ? "available"
      : schoolPreparationRestricted
        ? "restricted"
        : "disabled";
    return deriveProjectStages({
      boundStageKeys: workspaceSummary.stageChats.bindings.map(
        (binding) => binding.stageKey
      ),
      signals: stageSignalsFromSummary({
        admissionsCapability,
        summary: workspaceSummary,
      }),
      stageChatsAvailable: workspaceSummary.stageChats.state === "available",
    });
  }, [schoolAdmissionsEnabled, schoolPreparationRestricted, workspaceSummary]);
  const projectOverview = useMemo(
    () =>
      workspaceSummary
        ? deriveProjectOverview({
            stages: projectStages,
            submissionCapabilityEnabled,
            summary: workspaceSummary,
          })
        : null,
    [projectStages, submissionCapabilityEnabled, workspaceSummary]
  );
  /** Which step conversation, if any, the open Chat is bound to. */
  const activeStageChatKey = useMemo(() => {
    if (!conversationId) return null;
    const matchingBinding =
      appliedStageBinding?.projectId === selectedProjectId &&
      appliedStageBinding.chatId === conversationId
        ? appliedStageBinding.stageKey
        : null;
    return (
      workspaceSummary?.stageChats.bindings.find(
        (binding) => binding.chatId === conversationId
      )?.stageKey ?? matchingBinding
    );
  }, [
    conversationId,
    workspaceSummary,
    appliedStageBinding,
    selectedProjectId,
  ]);
  const student500Workflow =
    student500Enabled &&
    materialsJourney?.project.purpose.state === "recorded" &&
    ["student_500", "school_and_student_500"].includes(
      materialsJourney.project.purpose.goal
    );
  const student500Only =
    student500Workflow &&
    projectJourneyResource.load.status === "ready" &&
    projectJourneyResource.load.journey.project.purpose.state === "recorded" &&
    projectJourneyResource.load.journey.project.purpose.goal === "student_500";
  const fileCentreOpen = student500Workflow && projectView === "documents";
  useEffect(() => {
    onPrivateStudentProjectChange?.(student500Workflow);
  }, [onPrivateStudentProjectChange, student500Workflow]);
  useEffect(() => {
    onFileCentreVisibleChange?.(fileCentreOpen);
    if (fileCentreOpen) {
      refreshProjectWorkspaceData().catch(() => undefined);
    }
  }, [fileCentreOpen, onFileCentreVisibleChange, refreshProjectWorkspaceData]);
  const requestedStudent500Step = pendingStageChatKey ?? activeStageChatKey;
  const studentSelection =
    selectedProjectWorkflowTaskSelection ??
    (effectiveWorkflowTask?.status === "available"
      ? effectiveWorkflowTask.task
      : null);
  const selectedStudentTask = studentSelection?.stepKey;
  const student500Step =
    student500Workflow && isStudent500WorkspaceStep(requestedStudent500Step)
      ? selectedStudentTask &&
        student500StageForTask(selectedStudentTask) === requestedStudent500Step
        ? student500WorkspaceStepForTask(selectedStudentTask)
        : requestedStudent500Step
      : undefined;
  const chatCheckpoint = useStudentWorkingDraft({
    projectId: selectedProjectId,
    applicationId: studentSelection?.targetId,
    kind: "chat",
    step: student500Step,
    baseVersion: conversationId ?? "",
    enabled:
      !!conversationId &&
      conversationOrigin === "project" &&
      conversationProjectId === selectedProjectId &&
      !pendingStageChatKey &&
      !isReadOnlyConversation &&
      studentSelection?.targetKind === "student500_application",
    reset: () => setInput(""),
    restore: (content, base) => {
      if (base === conversationId && typeof content.text === "string")
        setInput(content.text);
    },
  });
  const issueEndpoint =
    student500Step &&
    conversationProjectId === selectedProjectId &&
    studentSelection?.targetKind === "student500_application"
      ? `/api/projects/${selectedProjectId}/student-500-applications/${studentSelection.targetId}`
      : null;
  const [issueEpoch, setIssueEpoch] = useState(0);
  useEffect(() => {
    let pending: number | undefined;
    const changed = (event: Event) => {
      if (!issueEndpoint || (event as CustomEvent).detail !== issueEndpoint) return;
      window.clearTimeout(pending);
      pending = window.setTimeout(() => {
        setIssueEpoch((n) => n + 1);
        void refreshProjectJourney();
      }, 80);
    };
    window.addEventListener("student500-preparation-checked", changed);
    window.addEventListener("student500-evidence-changed", changed);
    return () => {
      window.clearTimeout(pending);
      window.removeEventListener("student500-preparation-checked", changed);
      window.removeEventListener("student500-evidence-changed", changed);
    };
  }, [issueEndpoint, refreshProjectJourney]);
  const openStudentTaskByStep = (
    step: Student500WorkspaceStep,
    applicationId: string
  ) => {
    const task = materialsJourney?.workflowProjection.tasks.find(
      (entry) =>
        entry.targetId === applicationId &&
        student500WorkspaceStepForTask(entry.stepKey) === step
    );
    if (task) {
      handleSelectProjectWorkflowTask(task.taskId);
    }
  };
  const studentStepTitle = student500Step
    ? student500StepNames[student500Step][locale.startsWith("zh") ? 1 : 0]
    : null;
  const reopenedStudentStep = useRef<string | null>(null);
  useEffect(() => {
    const load = projectJourneyResource.load;
    if (
      fileCentreOpen ||
      !student500Step ||
      pendingStageChatKey !== null ||
      !conversationId ||
      load.status !== "ready" ||
      reopenedStudentStep.current === conversationId
    ) {
      return;
    }
    const tasks = load.journey.workflowProjection.tasks.filter(
      (task) =>
        task.targetKind === "student500_application" &&
        student500WorkspaceStepForTask(task.stepKey) === student500Step &&
        !task.reasonCodes.includes("target_archived")
    );
    const matching =
      tasks.find((task) => task.targetId === businessViewTarget) ??
      (tasks.length === 1 ? tasks[0] : undefined);
    const selection =
      matching &&
      projectWorkbenchSelectionForWorkflowTask(load.journey, matching.taskId);
    if (matching && selection) {
      reopenedStudentStep.current = conversationId;
      setBusinessViewTarget(matching.targetId);
      setSelectedProjectTargetId(selection.targetNodeId);
      setSelectedProjectWorkflowTaskId(matching.taskId);
      setSelectedProjectWorkflowTaskSelection(
        activeStepSelectionForTask(matching)
      );
      setProjectView("student500");
    }
  }, [
    businessViewTarget,
    conversationId,
    fileCentreOpen,
    projectJourneyResource.load,
    student500Step,
    pendingStageChatKey,
  ]);
  const latestKnownFacts =
    latestAssistant?.interactionPlan?.known_facts_summary ?? {};
  const latestRequestedFacts =
    latestAssistant?.interactionPlan?.requested_facts ?? [];
  const latestWorkspaceCaseSummary = useMemo(
    () =>
      buildWorkspaceCaseSummary(
        latestKnownFacts,
        latestRequestedFacts,
        copy.factLabels,
        locale
      ),
    [latestKnownFacts, latestRequestedFacts, copy.factLabels, locale]
  );

  const isNearBottom = () => {
    const container = listRef.current;
    if (!container) {
      return true;
    }
    return (
      container.scrollHeight - container.scrollTop - container.clientHeight < 96
    );
  };

  const scrollToBottom = useCallback((force = false) => {
    const container = listRef.current;
    if (!container) {
      return;
    }
    if (!force && !shouldAutoScrollRef.current) {
      return;
    }

    requestAnimationFrame(() => {
      container.scrollTop = container.scrollHeight;
    });
  }, []);

  const handleMessageListScroll = () => {
    shouldAutoScrollRef.current = isNearBottom();
  };

  useEffect(() => {
    scrollToBottom();
  }, [scrollToBottom]);

  useEffect(() => {
    if (status !== "submitted" || submittedAt === null) {
      return;
    }

    setProgressNow(Date.now());
    const intervalId = window.setInterval(() => {
      setProgressNow(Date.now());
      scrollToBottom(true);
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [status, submittedAt, scrollToBottom]);

  const refreshConversationList = useCallback(async () => {
    try {
      const data = (await fetchConversationHistory(
        "/api/immigration-conversations?limit=50"
      )) as ConversationListPage;
      const conversationsFromPage = normalizeConversationListPage(data);
      setConversations(conversationsFromPage);
      setConversationCursor(data.nextCursor ?? null);
      setConversationHasMore(data.hasMore === true);
      setConversationTotalCount(
        typeof data.totalCount === "number" ? data.totalCount : null
      );
      setConversationLoadFailed(false);
      return conversationsFromPage;
    } catch (listError) {
      setConversationLoadFailed(true);
      throw listError;
    }
  }, []);

  /**
   * Appends the next page of older conversations. Complete history stays
   * reachable regardless of how many conversations the account has, and the
   * append is de-duplicated so a race can never show a conversation twice.
   */
  const loadOlderConversations = useCallback(async () => {
    if (!conversationCursor || loadingOlderConversations) {
      return;
    }
    setLoadingOlderConversations(true);
    try {
      const data = (await fetchConversationHistory(
        `/api/immigration-conversations?limit=50&cursor=${encodeURIComponent(
          conversationCursor
        )}`
      )) as ConversationListPage;
      const page = normalizeConversationListPage(data);
      setConversations((current) => {
        const seen = new Set(current.map((item) => item.chatId));
        return [...current, ...page.filter((item) => !seen.has(item.chatId))];
      });
      setConversationCursor(data.nextCursor ?? null);
      setConversationHasMore(data.hasMore === true);
      if (typeof data.totalCount === "number") {
        setConversationTotalCount(data.totalCount);
      }
    } catch (listError) {
      const message =
        listError instanceof Error
          ? listError.message
          : copy.history.loadFailed;
      toast.error(message);
    } finally {
      setLoadingOlderConversations(false);
    }
  }, [conversationCursor, copy.history.loadFailed, loadingOlderConversations]);

  const loadConversation = useCallback(
    async (
      chatIdToLoad: string,
      stage?: { projectId: string; onApplied: () => void }
    ) => {
      const requestSeq = conversationLoadSeqRef.current + 1;
      conversationLoadSeqRef.current = requestSeq;
      setConversationLoading(true);
      try {
        const data = (await fetchConversationHistory(
          `/api/immigration-conversations/${chatIdToLoad}?messageLimit=200`
        )) as ImmigrationConversationDetail;
        // A late response for conversation A must never replace conversation B.
        if (requestSeq !== conversationLoadSeqRef.current) {
          return false;
        }
        if (stage && data.chatId !== chatIdToLoad) {
          throw new Error("stage_chat_scope");
        }
        if (
          !shouldApplyConversationDetail({
            requestSeq,
            latestRequestSeq: conversationLoadSeqRef.current,
            requestedChatId: chatIdToLoad,
            loadedChatId: data.chatId ?? null,
          })
        ) {
          return false;
        }
        const nextOrigin = normalizeConversationOrigin(data.origin);
        if (
          stage &&
          (nextOrigin !== "project" ||
            data.projectId !== stage.projectId ||
            selectedProjectIdRef.current !== stage.projectId ||
            data.readOnly)
        ) {
          throw new Error("stage_chat_scope");
        }
        if (conversationIdRef.current !== data.chatId) {
          const previousId = conversationIdRef.current;
          if (previousId && conversationOriginRef.current === "project") {
            projectChatDrafts.current.delete(previousId);
            if (composerInput.current) {
              projectChatDrafts.current.set(previousId, composerInput.current);
            }
            if (projectChatDrafts.current.size > 24) {
              const oldest = projectChatDrafts.current.keys().next().value;
              if (oldest) {
                projectChatDrafts.current.delete(oldest);
              }
            }
          }
          setInput(
            nextOrigin === "project"
              ? (projectChatDrafts.current.get(data.chatId) ?? "")
              : ""
          );
        }
        if (
          shouldClearWorkspaceCaseSummary(
            conversationIdRef.current,
            data.chatId
          )
        ) {
          setCaseSummarySnapshot(null);
        }
        conversationIdRef.current = data.chatId;
        setConversationId(data.chatId);
        // The read-only mode is applied atomically with the conversation: this
        // origin belongs to the chat id that was just applied.
        if (
          nextOrigin === "project" &&
          data.projectId &&
          !data.readOnly &&
          selectedProjectIdRef.current !== data.projectId &&
          !businessDraftDirtyRef.current
        ) {
          handleSelectedProjectChange(data.projectId, null, true);
          setProjectEntryEpoch((current) => current + 1);
        }
        setConversationProjectId(
          nextOrigin === "project" ? (data.projectId ?? null) : null
        );
        conversationOriginRef.current = nextOrigin;
        setConversationOrigin(nextOrigin);
        const nextProjectReadOnly =
          nextOrigin === "project" && data.readOnly === true;
        projectChatReadOnlyRef.current = nextProjectReadOnly;
        setProjectChatReadOnly(nextProjectReadOnly);
        /**
         * Phase 12 Stage 2: the policy card is recovered from the conversation
         * itself on every read path — reload, history reopening and a second
         * device all take the same persisted binding, and a delayed response from
         * another conversation can never paint it here.
         */
        const loadedBinding = normalizePolicyBindingView(data.policyBinding);
        setPolicyBinding(
          shouldApplyPolicyBinding({
            binding: loadedBinding,
            activeChatId: data.chatId,
            requestedChatId: chatIdToLoad,
          })
            ? loadedBinding
            : null
        );
        setWorkspaceChatParam(data.chatId, loadedBinding?.policySlug ?? null);
        setMatterId(data.legalMatterId ?? null);
        setMessages(
          sanitizePoliticalHistory(
            (data.messages ?? []).map(widgetMessageFromStoredMessage)
          ) as WidgetMessage[]
        );
        setHasOlderMessages(data.hasOlderMessages === true);
        setOlderMessagesCursor(data.olderMessagesCursor ?? null);
        setDraftFacts({});
        setIntakeFacts({});
        setPersistenceNotice(null);
        setConversationReady(true);
        stage?.onApplied();
        // Restoring this Chat does not depend on refreshing the separate history list.
        if (!stage) {
          refreshConversationList().catch(() => undefined);
        }
        return requestSeq === conversationLoadSeqRef.current;
      } catch (loadError) {
        if (requestSeq === conversationLoadSeqRef.current) {
          throw loadError;
        }
        return false;
      } finally {
        if (requestSeq === conversationLoadSeqRef.current) {
          setConversationLoading(false);
        }
      }
    },
    [handleSelectedProjectChange, refreshConversationList]
  );

  /**
   * Phase 13 M9-A: open (or reopen) the actor's own conversation for one Project
   * step. The server performs the find-or-create and returns the Chat identity, so a
   * repeated click can never create a second Chat, and the response is only applied
   * while the same Project is still selected.
   */
  const refreshProjectAfterMutation = useCallback(
    (projectId: string) => {
      if (selectedProjectIdRef.current === projectId) {
        refreshProjectJourney();
      }
    },
    [refreshProjectJourney]
  );

  const [startingProjectConversation, setStartingProjectConversation] =
    useState(false);
  const projectChatStartAttempt = useRef<{
    projectId: string;
    operationId: string;
  } | null>(null);
  const primaryChatStartBusy = useRef(false);
  const primaryChatSelection = useRef<string | null>(null);

  useEffect(() => {
    if (!selectedProjectId) {
      primaryChatSelection.current = null;
      return;
    }
    if (
      !conversationReady ||
      isActiveSelectedProjectConversation ||
      conversationLoading ||
      pendingStageChatKey !== null ||
      primaryChatSelection.current === selectedProjectId
    ) {
      return;
    }
    const projectId = selectedProjectId;
    const sequence = conversationLoadSeqRef.current;
    const abort = new AbortController();
    async function reopen() {
      try {
        const stage = await loadProjectStageChats({ projectId });
        if (!stage.ok || abort.signal.aborted) {
          return;
        }
        const chatId = await loadRecentOrdinaryProjectChat({
          projectId,
          stageChatIds: stage.stageChats.map((entry) => entry.chatId),
          signal: abort.signal,
        });
        if (
          abort.signal.aborted ||
          selectedProjectIdRef.current !== projectId ||
          conversationLoadSeqRef.current !== sequence ||
          projectNavigationBusyRef.current ||
          businessDraftDirtyRef.current ||
          primaryChatStartBusy.current
        ) {
          return;
        }
        primaryChatSelection.current = projectId;
        if (chatId) {
          await loadConversation(chatId);
        }
      } catch {
        // The explicit start control and existing history remain available.
      }
    }
    reopen().catch(() => undefined);
    return () => abort.abort();
  }, [
    conversationLoading,
    conversationReady,
    isActiveSelectedProjectConversation,
    loadConversation,
    pendingStageChatKey,
    selectedProjectId,
  ]);

  async function startProjectConversation(reuseRecent = false) {
    const projectId = selectedProjectIdRef.current;
    if (
      !projectId ||
      primaryChatStartBusy.current ||
      projectNavigationBusyRef.current ||
      businessDraftDirtyRef.current
    ) {
      return;
    }
    primaryChatStartBusy.current = true;
    setStartingProjectConversation(true);
    const sequence = conversationLoadSeqRef.current;
    const operationId =
      projectChatStartAttempt.current?.projectId === projectId
        ? projectChatStartAttempt.current.operationId
        : crypto.randomUUID();
    projectChatStartAttempt.current = { projectId, operationId };
    try {
      if (reuseRecent) {
        const stageChats = await loadProjectStageChats({ projectId });
        if (!stageChats.ok) {
          return null;
        }
        const recent = await loadRecentOrdinaryProjectChat({
          projectId,
          stageChatIds: stageChats.stageChats.map((entry) => entry.chatId),
          signal: new AbortController().signal,
        });
        if (
          selectedProjectIdRef.current !== projectId ||
          conversationLoadSeqRef.current !== sequence
        ) {
          return null;
        }
        if (recent) {
          await loadConversation(recent);
          return conversationIdRef.current === recent &&
            conversationOriginRef.current === "project"
            ? recent
            : null;
        }
      }
      const chat = await createOrdinaryProjectChat({ projectId, operationId });
      refreshProjectAfterMutation(projectId);
      if (
        selectedProjectIdRef.current === projectId &&
        conversationLoadSeqRef.current === sequence
      ) {
        await loadConversation(chat.chatId);
        projectChatStartAttempt.current = null;
        return conversationIdRef.current === chat.chatId &&
          conversationOriginRef.current === "project"
          ? chat.chatId
          : null;
      }
    } catch {
      toast.error(copy.projectEntry.requestFailed);
    } finally {
      primaryChatStartBusy.current = false;
      setStartingProjectConversation(false);
    }
  }

  const handleOpenStageConversation = useCallback(
    async (
      stageKey: ProjectConversationStageKey,
      selection?: {
        task: WorkflowTaskProjectionV1;
        nodeId: string;
        destination?: GuidanceDestination;
      }
    ) => {
      if (businessDraftDirtyRef.current) {
        toast.error(
          locale.startsWith("zh")
            ? "请先保存或取消当前表单。"
            : "Save or discard your current form changes first."
        );
        return false;
      }
      const projectId = selectedProjectIdRef.current;
      if (!projectId || workflowNavigationBusyRef.current) {
        return false;
      }
      if (isStudent500WorkspaceStep(stageKey)) {
        if (selection) {
          projectTurnSelectionVersion.current += 1;
          setMaterialWorkflow(null);
          setBusinessSave(null);
          setOpenedCourseResultId(null);
          setPendingBusinessFocus(null);
          setSelectedProjectTargetId(selection.nodeId);
          setSelectedProjectWorkflowTaskId(selection.task.taskId);
          setSelectedProjectWorkflowTaskSelection(
            activeStepSelectionForTask(selection.task)
          );
          setBusinessViewTarget(selection.task.targetId);
          setGuidanceDestination(selection.destination ?? null);
        }
        setProjectView("student500");
        setMobileProjectSurface("task");
        setMobileSheetOpen(false);
      }
      const flight = stageChatFlight.current;
      if (
        flight?.projectId === projectId &&
        flight.stageKey === stageKey &&
        flight.sequence === stageNavigationSequence.current
      ) {
        return true;
      }
      if (
        selection &&
        !openingStageChat.current &&
        !stageChatError &&
        activeStageChatKey === stageKey &&
        conversationIdRef.current &&
        conversationOriginRef.current === "project" &&
        !projectChatReadOnlyRef.current
      ) {
        reopenedStudentStep.current = conversationIdRef.current;
        return true;
      }
      const navigationSequence = ++stageNavigationSequence.current;
      stageChatFlight.current = {
        projectId,
        stageKey,
        sequence: navigationSequence,
      };
      conversationLoadSeqRef.current += 1;
      const loadSequence = conversationLoadSeqRef.current;
      openingStageChat.current = true;
      setConversationLoading(true);
      setPendingStageChatKey(stageKey);
      setStageChatError(null);
      const zh = locale.startsWith("zh");
      const bindingFailed = zh
        ? "暂时无法打开此对话，请重试。"
        : "Could not open this conversation. Please try again.";
      const historyFailed = zh
        ? "对话记录加载失败，请重试。"
        : "Could not load the conversation history. Please try again.";
      const scopeFailed = zh
        ? "无法确认此步骤的对话，请重试。"
        : "Could not confirm the conversation for this step. Please try again.";
      let bindingResolved = false;
      let completed = false;
      try {
        const result = await openProjectStageChat({ projectId, stageKey });
        if (
          selectedProjectIdRef.current !== projectId ||
          stageNavigationSequence.current !== navigationSequence
        ) {
          return false;
        }
        if (!result.ok) {
          if (
            result.state === "authentication_required" ||
            result.state === "not_found" ||
            result.state === "forbidden"
          ) {
            resetProjectConversation();
            clearProjectSelection();
            toast.error(
              zh ? "此项目暂不可访问。" : "This Project is unavailable."
            );
          } else {
            setStageChatError(bindingFailed);
          }
          return false;
        }
        bindingResolved = true;
        if (conversationLoadSeqRef.current !== loadSequence) {
          return false;
        }
        const binding = { chatId: result.chatId, stageKey };
        if (workspaceSummary?.projectId !== projectId) {
          refreshProjectWorkspaceData(binding).catch(() => undefined);
        }
        if (
          selectedProjectIdRef.current !== projectId ||
          stageNavigationSequence.current !== navigationSequence ||
          conversationLoadSeqRef.current !== loadSequence
        ) {
          return false;
        }
        const applyBinding = () => {
          setAppliedStageBinding({
            projectId,
            chatId: binding.chatId,
            stageKey,
          });
          setWorkspaceData((current) => {
            const summary = current.summary;
            if (
              !summary ||
              summary.projectId !== projectId ||
              summary.stageChats.bindings.some(
                ({ chatId }) => chatId === binding.chatId
              )
            ) {
              return current;
            }
            return {
              ...current,
              summary: {
                ...summary,
                stageChats: {
                  state: "available",
                  bindings: [
                    ...summary.stageChats.bindings.filter(
                      (entry) => entry.stageKey !== stageKey
                    ),
                    binding,
                  ],
                },
              },
            };
          });
          if (isStudent500WorkspaceStep(stageKey)) {
            reopenedStudentStep.current = result.chatId;
          }
        };
        if (
          !(await loadConversation(result.chatId, {
            projectId,
            onApplied: applyBinding,
          }))
        ) {
          if (stageNavigationSequence.current === navigationSequence) {
            setPendingStageChatKey(null);
          }
          return false;
        }
        if (!result.replayed) {
          refreshProjectAfterMutation(projectId);
        }
        completed = true;
        return true;
      } catch (error) {
        if (
          selectedProjectIdRef.current === projectId &&
          stageNavigationSequence.current === navigationSequence
        ) {
          if (
            error instanceof ChatbotError &&
            [401, 403, 404].includes(error.statusCode)
          ) {
            resetProjectConversation();
            clearProjectSelection();
            toast.error(
              zh
                ? "此项目对话暂不可访问。"
                : "This Project conversation is unavailable."
            );
          } else {
            setStageChatError(
              error instanceof Error && error.message === "stage_chat_scope"
                ? scopeFailed
                : bindingResolved
                  ? historyFailed
                  : bindingFailed
            );
          }
        }
        return false;
      } finally {
        if (stageNavigationSequence.current === navigationSequence) {
          stageChatFlight.current = null;
          openingStageChat.current = false;
          setConversationLoading(false);
          if (completed) setPendingStageChatKey(null);
        }
      }
    },
    [
      activeStageChatKey,
      refreshProjectAfterMutation,
      refreshProjectWorkspaceData,
      workspaceSummary,
      loadConversation,
      locale,
      stageChatError,
      resetProjectConversation,
      clearProjectSelection,
    ]
  );

  useEffect(() => {
    openStudent500Task.current = (task, nodeId, destination) => {
      const stage = student500StageForTask(task.stepKey);
      if (
        student500WorkspaceStepForTask(task.stepKey) === student500Step &&
        task.taskId === selectedProjectWorkflowTaskId &&
        pendingStageChatKey === null
      ) {
        setProjectView("student500");
        setGuidanceDestination(destination ?? null);
        setMobileProjectSurface("task");
        return;
      }
      if (stage) {
        handleOpenStageConversation(stage, { task, nodeId, destination }).catch(
          () => undefined
        );
      }
    };
  }, [
    handleOpenStageConversation,
    selectedProjectWorkflowTaskId,
    student500Step,
    pendingStageChatKey,
  ]);

  /**
   * Phase 14-A: the shared rail and panel contents are reachable from the mobile
   * Sheet, so the navigation they trigger closes it — but only after the action
   * actually succeeded. A refused, pending or failed navigation keeps the Sheet
   * open, so it can never look like a successful move.
   */
  const handleSheetAwareSelectProjectView = useCallback(
    (view: ProjectWorkspaceView) => {
      if (
        view === "documents" &&
        student500Workflow &&
        selectedProjectIdRef.current
      ) {
        if (!businessDraftDirtyRef.current) {
          setProjectView((current) => {
            if (current !== "documents") {
              previousProjectViewRef.current = current;
            }
            return "documents";
          });
          setMobileProjectSurface("task");
          setMobileSheetOpen(false);
        }
        return;
      }
      if (projectNavigationBusyRef.current) {
        return;
      }
      handleSelectProjectView(view);
      if (selectedProjectIdRef.current) {
        setMobileProjectSurface("task");
      }
      setMobileSheetOpen(false);
    },
    [handleSelectProjectView, student500Workflow]
  );

  const handleSheetAwareOpenStageChat = useCallback(
    (stageKey: ProjectConversationStageKey) => {
      handleOpenStageConversation(stageKey)
        .then((opened) => {
          if (opened) {
            setMobileProjectSurface("chat");
            setMobileSheetOpen(false);
          }
        })
        .catch(() => undefined);
    },
    [handleOpenStageConversation]
  );

  const handleSheetAwareOpenConversation = useCallback(
    (chatId: string) => {
      const navigation = runProjectNavigationAction({
        isBusy: () => projectNavigationBusyRef.current,
        action: () => loadConversation(chatId),
      });
      if (!navigation.allowed) {
        return;
      }
      navigation.result
        .then(() => {
          if (selectedProjectIdRef.current) {
            setMobileProjectSurface("chat");
          }
          setMobileSheetOpen(false);
        })
        .catch(() => undefined);
    },
    [loadConversation]
  );

  const loadOlderMessages = useCallback(async () => {
    const chatId = conversationIdRef.current;
    if (!chatId || !olderMessagesCursor || loadingOlderMessages) {
      return;
    }
    setLoadingOlderMessages(true);
    try {
      const data = (await fetchConversationHistory(
        `/api/immigration-conversations/${chatId}?messageLimit=200&olderCursor=${encodeURIComponent(
          olderMessagesCursor
        )}`
      )) as ImmigrationConversationDetail;
      if (
        !shouldApplyOlderMessages({
          loadedChatId: data.chatId ?? null,
          activeChatId: conversationIdRef.current,
        })
      ) {
        return;
      }
      const older = sanitizePoliticalHistory(
        (data.messages ?? []).map(widgetMessageFromStoredMessage)
      ) as WidgetMessage[];
      setMessages((current) => {
        const seen = new Set(current.map((message) => message.id));
        return [
          ...older.filter((message) => !seen.has(message.id)),
          ...current,
        ];
      });
      setHasOlderMessages(data.hasOlderMessages === true);
      setOlderMessagesCursor(data.olderMessagesCursor ?? null);
    } catch (loadError) {
      const message =
        loadError instanceof Error
          ? loadError.message
          : copy.history.loadFailed;
      toast.error(message);
    } finally {
      setLoadingOlderMessages(false);
    }
  }, [copy.history.loadFailed, loadingOlderMessages, olderMessagesCursor]);

  const createConversation = useCallback(
    async (options?: {
      title?: string;
      policySlug?: string | null;
      policyLaunchId?: string | null;
    }) => {
      if (businessDraftDirtyRef.current) {
        toast.error(
          locale === "zh-CN"
            ? "请先保存或取消当前表单。"
            : "Save or cancel the current form before leaving it."
        );
        return null;
      }
      if (conversationOriginRef.current === "project") {
        resetProjectConversation();
        setInput("");
      }
      clearProjectSelection();
      setConversationLoading(true);
      try {
        /**
         * Phase 12 Stage 2: conversation creation is a plain, explicitly decoded
         * request. A policy launch that the server refuses (unresolvable topic,
         * missing binding schema, duplicate launch) must surface as a typed
         * recoverable failure — never as an apparently successful blank chat.
         */
        const response = await fetch("/api/immigration-conversations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            buildStandaloneConversationRequest({
              title: options?.title ?? "New immigration conversation",
              policySlug: options?.policySlug,
              policyLaunchId: options?.policyLaunchId,
            })
          ),
        });
        const body = (await response.json().catch(() => null)) as
          | (ImmigrationConversationSummary & { code?: string })
          | null;
        if (!response.ok || !body?.chatId) {
          throw new WorkspaceConversationError(
            response.ok
              ? "Unable to create a new conversation."
              : copy.history.createFailed,
            decodePolicyLaunchFailure({ status: response.status, body })
          );
        }
        const data = body;
        setCaseSummarySnapshot(null);
        /**
         * The binding returned by the API is the server's own resolved snapshot.
         * It is accepted only when it names this conversation, so a malformed or
         * foreign payload cannot paint a policy card.
         */
        const createdBinding = normalizePolicyBindingView(data.policyBinding);
        setPolicyBinding(
          shouldApplyPolicyBinding({
            binding: createdBinding,
            activeChatId: data.chatId,
            requestedChatId: data.chatId,
          })
            ? createdBinding
            : null
        );
        setPolicyLaunchFailure(null);
        conversationIdRef.current = data.chatId;
        setConversationId(data.chatId);
        setConversationProjectId(null);
        // A conversation created here is always a normal, writable conversation.
        conversationOriginRef.current = "immigration";
        setConversationOrigin("immigration");
        projectChatReadOnlyRef.current = false;
        setProjectChatReadOnly(false);
        setWorkspaceChatParam(data.chatId, createdBinding?.policySlug ?? null);
        setMatterId(data.legalMatterId ?? null);
        setMessages([]);
        setDraftFacts({});
        setIntakeFacts({});
        setConversationReady(true);
        await refreshConversationList();
        return data.chatId;
      } finally {
        setConversationLoading(false);
      }
    },
    [
      clearProjectSelection,
      copy.history.createFailed,
      locale,
      refreshConversationList,
      resetProjectConversation,
    ]
  );

  /**
   * Phase 12 Stage 1 R3: the archived-conversation screen only ever offers this
   * one mutation — an explicit new conversation. It is never triggered by merely
   * opening or reading an archived chat.
   */
  const startNewConversation = useCallback(() => {
    createConversation().catch((conversationError) => {
      const message =
        conversationError instanceof Error
          ? conversationError.message
          : "Unable to create a new conversation.";
      toast.error(message);
    });
  }, [createConversation]);

  /**
   * Phase 12 Stage 2: launch a policy conversation.
   *
   * The launch is keyed by the policy entry the workspace is currently on, so a
   * hot client-side navigation to a different policy starts that policy's
   * conversation, while a re-render of the same entry cannot create a second
   * one. The browser remembers the launch id per policy, so a retry after a
   * failed request resolves to the same server-side launch.
   */
  const launchPolicyConversation = useCallback(
    async (input: { slug: string; title: string; launchKey: string }) => {
      if (policyLaunchInFlightRef.current === input.launchKey) {
        return;
      }
      policyLaunchInFlightRef.current = input.launchKey;
      setLaunchingPolicy(true);
      setPolicyLaunchFailure(null);
      try {
        const launchId = readOrCreatePolicyLaunchId(
          window.sessionStorage,
          input.slug,
          generateUUID
        );
        await createConversation({
          title: input.title,
          policySlug: input.slug,
          policyLaunchId: launchId,
        });
        clearPolicyLaunchId(window.sessionStorage, input.slug);
      } catch (launchError) {
        const failure =
          conversationFailureFrom(launchError) ??
          decodePolicyLaunchFailure({ status: undefined, body: null });
        setPolicyLaunchFailure(failure);
        // A failed launch must not be presented as a usable workspace: the
        // conversation stays empty and the user gets an explicit recovery path.
        setMessages([]);
        setConversationReady(true);
        if (!failure.schemaUnavailable) {
          toast.error(
            failure.retryable
              ? copy.policy.launchFailedTitle
              : copy.policy.sourceUnavailableTitle
          );
        }
      } finally {
        policyLaunchInFlightRef.current = null;
        setLaunchingPolicy(false);
      }
    },
    [
      copy.policy.launchFailedTitle,
      copy.policy.sourceUnavailableTitle,
      createConversation,
    ]
  );

  /**
   * Retries a policy launch that failed. The same launch id is reused (it is
   * remembered per policy), so a retry can never create a duplicate
   * conversation for a launch the server may already have accepted.
   */
  const retryPolicyLaunch = useCallback(() => {
    const slug = requestedPolicySlug;
    if (!slug) {
      return;
    }
    const titleBase = (policyReference?.title[locale] ?? "")
      .trim()
      .slice(0, 90);
    launchPolicyConversation({
      slug,
      title: (locale === "zh-CN"
        ? `政策咨询：${titleBase || slug}`
        : `Policy question: ${titleBase || slug}`
      ).slice(0, 120),
      launchKey: policyLaunchKey({
        chatId: null,
        launchIntent: "policy",
        policySlug: slug,
      }),
    }).catch(() => undefined);
  }, [launchPolicyConversation, locale, policyReference, requestedPolicySlug]);

  useEffect(() => {
    const requestedChatId = initialChatId;
    const launchKey = policyLaunchKey({
      chatId: requestedChatId,
      launchIntent: policyLaunch ? "policy" : null,
      policySlug: policyLaunch ? (requestedPolicySlug ?? null) : null,
    });
    /**
     * Initialization runs once per launch identity instead of once per mount.
     * The previous one-shot guard meant a policy opened while the workspace was
     * already mounted never initialized, which is exactly how an unrelated
     * historical conversation stayed on screen.
     */
    const isFirstRun = !initializationStartedRef.current;
    if (isFirstRun) {
      initializationStartedRef.current = true;
    } else if (appliedPolicyLaunchKeyRef.current === launchKey) {
      return;
    }
    appliedPolicyLaunchKeyRef.current = launchKey;

    async function initializeConversation() {
      try {
        const conversationsFromApi = await refreshConversationList();
        const url =
          typeof window === "undefined" ? null : new URL(window.location.href);
        const urlChatId = url?.searchParams.get("chatId") ?? null;
        const targetChatId = requestedChatId ?? urlChatId;

        if (policyLaunch && !targetChatId) {
          if (policyLaunchState === "unavailable") {
            /**
             * The published topic could not be resolved. Never fall through to a
             * historical chat or a generic blank one: report the explicit,
             * recoverable state and stop.
             */
            setPolicyLaunchFailure({
              code: "policy_topic_unavailable",
              retryable: true,
              schemaUnavailable: false,
            });
            setConversationReady(true);
            return;
          }
          if (!requestedPolicySlug) {
            setPolicyLaunchFailure({
              code: "policy_topic_unavailable",
              retryable: true,
              schemaUnavailable: false,
            });
            setConversationReady(true);
            return;
          }
          const titleBase = (policyReference?.title[locale] ?? "")
            .trim()
            .slice(0, 90);
          const title =
            locale === "zh-CN"
              ? `政策咨询：${titleBase || requestedPolicySlug}`
              : `Policy question: ${titleBase || requestedPolicySlug}`;
          await launchPolicyConversation({
            slug: requestedPolicySlug,
            title: title.slice(0, 120),
            launchKey,
          });
          return;
        }

        if (selectedProjectIdRef.current && !targetChatId) {
          setConversationReady(true);
          return;
        }

        const target =
          targetChatId ||
          conversationsFromApi[0]?.chatId ||
          (await createConversation());
        if (target) {
          await loadConversation(target);
        }
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to load immigration conversations.";
        setError(message);
        toast.error(message);
        setConversationReady(true);
      }
    }

    initializeConversation();
  }, [
    createConversation,
    initialChatId,
    launchPolicyConversation,
    loadConversation,
    locale,
    policyLaunch,
    policyLaunchState,
    policyReference,
    refreshConversationList,
    requestedPolicySlug,
  ]);

  const appendAssistantMessage = async (
    data: WidgetRouteResponse,
    submittedUserMessageId?: string
  ) => {
    if (
      data.userDisplayMode === "political_gate_blocked" &&
      submittedUserMessageId
    ) {
      // Next.js/FastAPI may be the layer that blocks after this user message
      // was optimistically rendered. Never retain that raw turn in browser
      // history, where it would be resent on the next submission.
      setMessages((current) =>
        current.filter((message) => message.id !== submittedUserMessageId)
      );
    }

    // Durability is reported by the backend, not assumed by the client. A turn
    // counts as saved only when the server stored and linked both messages.
    const persistence = data.persistence ?? null;
    const persistenceState = resolveWorkspacePersistence(persistence);
    if (persistence && !persistenceState.saved) {
      setPersistenceNotice(persistence);
    } else {
      setPersistenceNotice(null);
      if (persistenceState.saved) {
        pendingSubmissionRef.current = null;
      }
    }

    if (data.matterId) {
      setMatterId(data.matterId);
      refreshConversationList().catch((refreshError) => {
        console.error("Failed to refresh conversation list", refreshError);
      });
    }

    const knownFactsFromBackend =
      data.interactionPlan?.known_facts_summary ?? {};
    if (Object.keys(knownFactsFromBackend).length > 0) {
      setIntakeFacts((current) => ({
        ...current,
        ...knownFactsFromBackend,
      }));
    }

    const fullText =
      data.text?.trim() && data.text.trim().length > 0
        ? data.text.trim()
        : data.responseLanguage === "zh"
          ? "抱歉，我现在无法生成回复。"
          : "Sorry, I could not generate a response right now.";

    const persistedAssistantMessageId = data.assistantMessageId ?? null;
    const assistantMessageId = persistedAssistantMessageId ?? generateUUID();
    const assistantMessage: WidgetAssistantMessage = {
      id: assistantMessageId,
      role: "assistant",
      text: "",
      persistedAssistantMessageId,
      isStreaming: true,
      responseLanguage: data.responseLanguage ?? null,
      researchStatus: data.researchStatus ?? null,
      citations: data.citations ?? [],
      compactSources: data.compactSources ?? [],
      customerDocumentEvidenceUsed: data.customerDocumentEvidenceUsed === true,
      customerDocumentUsage: data.customerDocumentUsage ?? "not_supplied",
      customerDocumentSources: data.customerDocumentSources ?? [],
      userDisplayMode: data.userDisplayMode ?? null,
      followUpQuestions: data.followUpQuestions ?? [],
      missingFacts: data.missingFacts ?? [],
      evidenceGaps: data.evidenceGaps ?? [],
      confidence: data.confidence ?? null,
      escalate: Boolean(data.escalate),
      nextAction: data.nextAction ?? null,
      matterId: data.matterId ?? null,
      conversationState: data.conversationState ?? null,
      caseHypothesis: data.caseHypothesis ?? null,
      factSlotStates: data.factSlotStates ?? [],
      interactionPlan: data.interactionPlan ?? null,
      retrievalDebug: data.retrievalDebug ?? null,
      aiActionSuggestion: data.aiActionSuggestion ?? null,
      platformNavigation: data.platformNavigation ?? null,
      courseResearchResult: data.courseResearchResult ?? null,
    };

    shouldAutoScrollRef.current = true;
    setStatus("typing");
    setMessages((current) => [...current, assistantMessage]);
    scrollToBottom(true);

    const tokens = splitIntoDisplayTokens(fullText);
    let visibleTokenCount = 0;

    while (visibleTokenCount < tokens.length) {
      visibleTokenCount = Math.min(
        visibleTokenCount + TYPEWRITER_WORDS_PER_TICK,
        tokens.length
      );

      const visibleText = tokens.slice(0, visibleTokenCount).join("");
      setMessages((current) =>
        current.map((message) =>
          message.id === assistantMessageId && message.role === "assistant"
            ? { ...message, text: visibleText }
            : message
        )
      );

      await sleep(TYPEWRITER_TICK_MS);
    }

    setMessages((current) =>
      current.map((message) =>
        message.id === assistantMessageId && message.role === "assistant"
          ? { ...message, text: fullText, isStreaming: false }
          : message
      )
    );
  };

  const appendBlockedResponse = async (decision: PoliticalGateResult) => {
    setInput("");
    setDraftFacts({});
    setError(null);
    await appendAssistantMessage(blockedWidgetResponse(decision));
  };

  const sendToWidgetRoute = async (
    nextMessages: WidgetMessage[],
    facts: IntakeFacts,
    currentFacts: IntakeFacts = {},
    answerPreference: AnswerPreference = "answer_first",
    activeConversationId: string | null = conversationId,
    clientTurnId?: string,
    activeStepSelection: ActiveStepSelectionV1 | null = null,
    courseTurn?: CourseTurn
  ) => {
    const stableConversationId =
      activeConversationId ?? conversationId ?? generateUUID();
    /**
     * Phase 12 Stage 2: the request-scoped policy topic is the conversation's own
     * persisted binding. It is only a topic hint for the backend; the backend
     * resolves it again from the stored binding, so this value can never widen
     * access or invent a policy identity. A conversation without a binding sends
     * no `policySlug` field at all (an explicit JSON `null` used to be rejected).
     */
    const requestPolicySlug = requestPolicySlugForConversation({
      conversationId: stableConversationId,
      bindingChatId: policyBinding?.chatId ?? null,
      bindingSlug: policyBinding?.policySlug ?? null,
    });
    const body = JSON.stringify(
      buildWidgetTurnRequestBody({
        conversationId: stableConversationId,
        clientTurnId,
        matterId: courseTurn ? null : (matterId ?? null),
        intakeFacts: courseTurn ? {} : facts,
        currentIntakeFacts: courseTurn ? {} : currentFacts,
        answerPreference,
        assistantMode,
        policySlug: requestPolicySlug,
        activeStepSelection,
        courseTurn,
        messages: nextMessages.map((message) => ({
          id: message.id,
          role: message.role,
          text: message.text,
        })),
      })
    );

    /**
     * A duplicate submission (double click, network retry, second device) is
     * answered with `client_turn_in_progress` while the first request is still
     * generating. Retrying the same client turn is bounded and ends with the
     * server replaying the single saved answer instead of a second generation.
     */
    const maxAttempts = courseTurn ? 1 : 3;
    let attempt = 0;
    while (true) {
      attempt += 1;
      let response: Response;
      try {
        response = await fetch(widgetRouteForAssistantMode(assistantMode), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        });
      } catch (fetchError) {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          throw new ChatbotError("offline:chat");
        }
        throw fetchError;
      }
      if (response.ok) {
        return (await response.json()) as WidgetRouteResponse;
      }

      const failure = (await response.json().catch(() => null)) as {
        code?: string;
        cause?: string;
        error?: string;
        retryAfterMs?: number;
      } | null;

      if (
        failure?.code === "client_turn_in_progress" &&
        attempt < maxAttempts
      ) {
        const delay = Math.min(
          Math.max(Number(failure.retryAfterMs) || 1000, 500),
          5000
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }

      if (isActiveStepContextErrorCode(failure?.code)) {
        const contextError = new ActiveStepContextError(failure.code);
        contextError.message = activeStepContextErrorMessage(
          failure.code,
          locale === "zh-CN" ? "zh" : "en"
        );
        throw contextError;
      }
      const localizedMessage =
        failure?.code === "client_turn_in_progress"
          ? copy.persistence.answerInProgress
          : failure?.code === "conversation_turn_not_persisted"
            ? copy.persistence.messageNotSaved
            : null;
      const failureError = new ChatbotError(
        (failure?.code ?? "bad_request:api") as ErrorCode,
        failure?.cause
      );
      const serverMessage =
        typeof failure?.error === "string" && failure.error.trim()
          ? failure.error.trim()
          : null;
      failureError.message =
        localizedMessage ?? serverMessage ?? failureError.message;
      throw failureError;
    }
  };

  const submitMessage = async (
    messageText: string,
    answerPreference: AnswerPreference = "answer_first",
    /**
     * Phase 14-A R1-02: reports that this submission produced its workspace
     * outcome — a rendered blocked response, or a dispatched turn. The promise
     * itself resolves only when a whole turn has finished, so the mobile Sheet
     * relies on this signal to reveal the chat at the right moment. Guard
     * rejections (empty, busy, read-only) and request failures never call it.
     */
    onAccepted?: () => void,
    explicitCourse?: { turn: CourseTurn; task: WorkflowTaskProjectionV1 }
  ) => {
    const trimmed = messageText.trim();
    if (
      !trimmed ||
      status !== "ready" ||
      preparingProjectTurn.current ||
      (!explicitCourse && courseSubmitting.current) ||
      openingStageChat.current ||
      pendingStageChatKey !== null ||
      retryingPersistence
    ) {
      return;
    }
    // Read-only archived history: the answer route requires a real immigration
    // conversation, so a new question is refused here instead of failing late.
    if (conversationOriginRef.current === "legacy_chat") {
      toast.error(copy.legacy.readOnlySubmitBlocked);
      return;
    }
    if (
      conversationOriginRef.current === "project" &&
      projectChatReadOnlyRef.current
    ) {
      toast.error(copy.projectChat.readOnlySubmitBlocked);
      return;
    }
    // Never send into a conversation that is still being switched away from.
    if (
      conversationLoading ||
      (explicitCourse && businessDraftDirtyRef.current)
    ) {
      return;
    }

    const nextUserMessage: WidgetMessage = {
      id: generateUUID(),
      role: "user",
      text: trimmed,
    };

    const selectedCourses =
      selectedProjectWorkflowTaskSelection?.stepKey === "school_discovery" &&
      !projectOnlyDiscussion &&
      isActiveSelectedProjectConversation
        ? courseSelection.current
        : null;
    const courseTurn: CourseTurn | undefined =
      explicitCourse?.turn ??
      (selectedCourses
        ? { operation: "context", ...selectedCourses }
        : undefined);
    const nextMessages = courseTurn
      ? [nextUserMessage]
      : [
          ...(!selectedProjectId || isActiveSelectedProjectConversation
            ? (sanitizePoliticalHistory(messages) as WidgetMessage[])
            : []),
          nextUserMessage,
        ];
    const submissionDecision = evaluateWidgetSubmission({
      messages: nextMessages,
      currentIntakeFacts: {},
    });
    if (submissionDecision.decision === "block") {
      if (
        !explicitCourse &&
        (!selectedProjectId || isActiveSelectedProjectConversation)
      ) {
        await appendBlockedResponse(submissionDecision);
      } else if (!explicitCourse) {
        toast.error(
          locale.startsWith("zh")
            ? "此消息无法发送。"
            : "This message cannot be sent."
        );
      }
      setStatus("ready");
      // The refusal is rendered as a real response, so the view can be revealed
      // (and a second tap cannot append a duplicate block card behind the Sheet).
      onAccepted?.();
      return;
    }

    let projectConversationId = conversationId;
    let submittedActiveStepSelection: ActiveStepSelectionV1 | null = null;
    if (
      selectedProjectId ||
      explicitCourse ||
      conversationOriginRef.current === "project"
    ) {
      const projectId = selectedProjectId;
      if (
        !projectId ||
        projectJourneyResource.load.status !== "ready" ||
        projectJourneyResource.load.journey.project.id !== projectId ||
        projectJourneyResource.load.journey.project.status !== "active"
      ) {
        toast.error(copy.projectEntry.projectWorkbench.targetUnavailable);
        return;
      }
      if (
        !explicitCourse &&
        (pendingBusinessFocus ||
          (["applications", "admissions", "student500"].includes(projectView) &&
            businessViewTarget != null &&
            businessViewTarget !==
              selectedProjectWorkflowTaskSelection?.targetId))
      ) {
        toast.error(copy.projectEntry.projectWorkbench.targetUnavailable);
        return;
      }
      const selectionVersion = projectTurnSelectionVersion.current;
      if (!isActiveSelectedProjectConversation) {
        if (
          explicitCourse &&
          explicitCourse.turn.operation !== "discover" &&
          (!("collection" in explicitCourse.turn) ||
            !explicitCourse.turn.collection?.catalogue ||
            explicitCourse.turn.collection.references.some(
              ({ source }) => source === "research"
            ))
        ) {
          return;
        }
        projectConversationId = (await startProjectConversation(true)) ?? null;
        if (input) {
          setInput((current) => current || input);
        }
      }
      if (
        !projectConversationId ||
        selectedProjectIdRef.current !== projectId ||
        projectTurnSelectionVersion.current !== selectionVersion ||
        courseMode.current !== assistantMode
      ) {
        return;
      }
      const displayed = activeStepSelectionForCurrentTurn();
      const selection = explicitCourse
        ? activeStepSelectionForTask(explicitCourse.task)
        : projectOnlyDiscussion
          ? null
          : (selectedProjectWorkflowTaskSelection ??
            (displayed.ok ? displayed.selection : null));
      const loadSequence = conversationLoadSeqRef.current;
      const isCurrent = () =>
        selectedProjectIdRef.current === projectId &&
        conversationIdRef.current === projectConversationId &&
        courseMode.current === assistantMode &&
        conversationOriginRef.current === "project" &&
        !projectChatReadOnlyRef.current &&
        !openingStageChat.current &&
        conversationLoadSeqRef.current === loadSequence &&
        projectTurnSelectionVersion.current === selectionVersion;
      preparingProjectTurn.current = true;
      try {
        const result = await readActiveStepForProjectTurn({
          projectId,
          projectOnly: !explicitCourse && projectOnlyDiscussion,
          selectedNodeId: explicitCourse
            ? explicitCourse.task.targetKind === "project"
              ? null
              : selectedProjectTargetId
            : projectOnlyDiscussion
              ? null
              : selectedProjectTargetId,
          selectedTaskId:
            explicitCourse?.task.taskId ??
            (projectOnlyDiscussion
              ? null
              : (selectedProjectWorkflowTaskId ?? selection?.taskId ?? null)),
          selection,
          readJourney: projectJourneyResource.readForTurn,
          isCurrent,
        });
        if (!isCurrent()) {
          return;
        }
        if (!result?.isCurrent()) {
          toast.error(copy.projectEntry.projectWorkbench.targetUnavailable);
          return;
        }
        submittedActiveStepSelection = result.selection;
      } finally {
        preparingProjectTurn.current = false;
      }
    }

    const activeConversationId =
      projectConversationId ?? (await createConversation());
    if (!activeConversationId) {
      toast.error("Unable to create a new conversation.");
      return;
    }

    shouldAutoScrollRef.current = true;
    if (courseTurn) {
      setMessages((current) => [...current, nextUserMessage]);
      if (explicitCourse?.turn.operation === "discover") {
        setOpenedCourseResultId(null);
      }
    } else {
      setMessages(nextMessages);
    }
    scrollToBottom(true);
    if (!explicitCourse) {
      setInput("");
    }
    const requestStartedAt = Date.now();
    setStatus("submitted");
    setSubmittedAt(requestStartedAt);
    setProgressNow(requestStartedAt);
    setError(null);

    try {
      // Recorded before the request so a failed or in-progress turn can be
      // retried with the same client turn id, which is what makes the server
      // replay one saved answer instead of generating another one.
      pendingSubmissionRef.current = {
        clientTurnId: nextUserMessage.id,
        conversationId: activeConversationId,
        messages: nextMessages,
        activeStepSelection: submittedActiveStepSelection,
        courseTurn,
      };
      // Phase 14-A R1-02: the turn is recorded and about to be dispatched, which
      // is the point at which the chat has genuinely become the active view.
      onAccepted?.();
      const draftEditAtDispatch = chatCheckpoint.editSequence();
      const data = await sendToWidgetRoute(
        nextMessages,
        intakeFacts,
        {},
        answerPreference,
        activeConversationId,
        nextUserMessage.id,
        submittedActiveStepSelection,
        courseTurn
      );
      await appendAssistantMessage(
        courseTurn ? { ...data, matterId } : data,
        nextUserMessage.id
      );
      if (
        !explicitCourse &&
        chatCheckpoint.editSequence() === draftEditAtDispatch
      ) {
        chatCheckpoint.edit(null);
      }
      return data;
    } catch (requestError) {
      if (requestError instanceof ActiveStepContextError) {
        pendingSubmissionRef.current = null;
        setPersistenceNotice(null);
        setMessages((current) =>
          current.filter((message) => message.id !== nextUserMessage.id)
        );
        if (!explicitCourse) {
          setInput((current) => current || messageText);
        }
        if (requestError.code === "active_step_selection_stale") {
          refreshProjectJourney();
        }
      }
      const message =
        requestError instanceof ChatbotError
          ? requestError.message
          : requestError instanceof Error
            ? requestError.message
            : "Unable to reach the assistant right now.";
      const failureCode =
        requestError instanceof ChatbotError ? String(requestError.type) : null;
      if (
        failureCode === "client_turn_in_progress" ||
        failureCode === "conversation_turn_not_persisted"
      ) {
        setPersistenceNotice({
          clientTurnId: nextUserMessage.id,
          userTurnPersisted: false,
          assistantTurnPersisted: false,
          assistantMessageId: null,
          errorCode: failureCode,
          replayed: false,
          attempts: 1,
          saved: false,
          retryable: true,
          retryAfterMs: null,
        });
      }
      setError(message);
      toast.error(message);
    } finally {
      setStatus("ready");
      setSubmittedAt(null);
    }
  };

  async function submitCourseTurn(
    question: string,
    task: WorkflowTaskProjectionV1,
    turn: CourseTurn
  ) {
    if (
      courseSubmitting.current ||
      projectNavigationBusyRef.current ||
      task.projectId !== selectedProjectIdRef.current ||
      businessDraftDirtyRef.current
    ) {
      return;
    }
    const load = projectJourneyResource.load;
    if (load.status !== "ready" || load.journey.project.id !== task.projectId) {
      return;
    }
    if (
      selectedProjectWorkflowTaskId !== task.taskId ||
      projectView !== "home"
    ) {
      // Commit the search's own task selection before its request snapshots
      // the navigation version. Later user navigation still invalidates it.
      flushSync(() => handleSelectProjectWorkflowTask(task.taskId));
    }
    const selectionVersion = projectTurnSelectionVersion.current;
    courseSubmitting.current = true;
    setCourseBusy(true);
    setCourseFeedback(null);
    const zh = locale.startsWith("zh");
    try {
      const data = await submitMessage(question, "answer_first", undefined, {
        task,
        turn,
      });
      if (
        selectedProjectIdRef.current === task.projectId &&
        projectTurnSelectionVersion.current === selectionVersion
      ) {
        const count = data?.courseResearchResult?.candidates.length ?? 0;
        const text =
          turn.operation === "analyze" && data?.persistence?.saved
            ? zh
              ? "课程分析已加入项目对话。"
              : "Course analysis was added to the Project conversation."
            : count && data?.researchStatus === "incomplete"
              ? zh
                ? `研究尚未全部完成，已有 ${count} 个可比较的课程。`
                : `Research was incomplete. You can compare the ${count} courses returned.`
              : count
                ? zh
                  ? `本轮返回 ${count} 个课程选项。`
                  : `This search returned ${count} course options.`
                : data?.researchStatus === "incomplete"
                  ? zh
                    ? "研究未能完成。您可缩小范围后重新研究，或查看已保存的课程。"
                    : "Research did not finish. Narrow the criteria and start a new search, or open your saved courses."
                  : data?.courseResearchResult?.researchStatus === "completed"
                    ? zh
                      ? "本轮没有可比较的课程。您可调整公开条件。"
                      : "This search found no comparable courses. You can refine the public criteria."
                    : zh
                      ? "本轮未生成可用课程结果。已保存的研究仍可查看。"
                      : "This search produced no usable course cards. Saved results are still available.";
        setCourseFeedback({
          chatId: conversationIdRef.current,
          projectId: task.projectId,
          taskId: task.taskId,
          text,
        });
      }
    } finally {
      courseSubmitting.current = false;
      setCourseBusy(false);
    }
  }

  /**
   * Phase 14-A R1-02: the two rail actions that live inside the shared mobile
   * Sheet. Both reuse the existing conversation lifecycle — no second creation or
   * submission path — and only reveal the Workspace once the action really
   * produced its outcome:
   *
   * - a new standalone Chat closes the Sheet once `createConversation` has applied
   *   the new Chat (its promise resolves only after that), and a failed creation
   *   keeps the Sheet open with the existing error toast;
   * - a quick question closes the Sheet on `submitMessage`'s acceptance signal
   *   (a dispatched turn or a rendered blocked response), never on a guard
   *   rejection or a failed request, and it is submitted exactly once.
   */
  const startStandaloneConversation = () => {
    const closer = createMobileSheetActionCloser(() =>
      setMobileSheetOpen(false)
    );
    createConversation()
      .then(() => {
        closer.settle("accepted");
      })
      .catch((conversationError) => {
        closer.settle("rejected");
        const message =
          conversationError instanceof Error
            ? conversationError.message
            : "Unable to create a new conversation.";
        toast.error(message);
      });
  };

  const submitMessageFromRail = (question: string) => {
    const closer = createMobileSheetActionCloser(() =>
      setMobileSheetOpen(false)
    );
    submitMessage(question, "answer_first", () => {
      closer.settle("accepted");
    }).catch(() => undefined);
  };

  /**
   * Retries only the durable write of an already-generated answer by resending
   * the same client turn id. The backend completes persistence from the stored
   * payload without another model call.
   */
  const retryPersistence = async () => {
    const pending = pendingSubmissionRef.current;
    if (!pending || retryingPersistence || preparingProjectTurn.current) {
      return;
    }
    if (conversationOriginRef.current === "legacy_chat") {
      toast.error(copy.legacy.readOnlySubmitBlocked);
      return;
    }
    if (
      conversationOriginRef.current === "project" &&
      projectChatReadOnlyRef.current
    ) {
      toast.error(copy.projectChat.readOnlySubmitBlocked);
      return;
    }
    setRetryingPersistence(true);
    try {
      const data = await sendToWidgetRoute(
        pending.messages,
        intakeFacts,
        {},
        "answer_first",
        pending.conversationId,
        pending.clientTurnId,
        pending.activeStepSelection,
        pending.courseTurn
      );
      const persistence = data.persistence ?? null;
      const persistenceState = resolveWorkspacePersistence(persistence);
      if (persistenceState.saved) {
        setPersistenceNotice(null);
        pendingSubmissionRef.current = null;
      } else {
        setPersistenceNotice((current) => persistence ?? current);
        toast.error(copy.persistence.notSaved);
      }
    } catch (retryError) {
      if (retryError instanceof ActiveStepContextError) {
        pendingSubmissionRef.current = null;
        setPersistenceNotice(null);
        if (retryError.code === "active_step_selection_stale") {
          refreshProjectJourney();
        }
      }
      const message =
        retryError instanceof Error
          ? retryError.message
          : copy.persistence.notSaved;
      toast.error(message);
    } finally {
      setRetryingPersistence(false);
    }
  };

  const handleDraftChange = (
    key: string,
    value: string | number | boolean | null
  ) => {
    setDraftFacts((current) => ({ ...current, [key]: value }));
  };

  const handleSubmitDraftFacts = async () => {
    if (status !== "ready" || preparingProjectTurn.current) {
      return;
    }
    // Guided intake writes a turn into the conversation, so it is unavailable in
    // read-only archived history.
    if (
      conversationOriginRef.current === "legacy_chat" ||
      conversationOriginRef.current === "project"
    ) {
      toast.error(
        conversationOriginRef.current === "project"
          ? copy.projectChat.unsupportedWorkflowBlocked
          : copy.legacy.readOnlyIntakeBlocked
      );
      return;
    }
    if (conversationLoading) {
      return;
    }

    const mergedFacts = { ...intakeFacts, ...draftFacts };
    const syntheticText = buildGuidedIntakeSummary(draftFacts);
    const visibleText = buildGuidedIntakeDisplaySummary(
      draftFacts,
      copy,
      locale
    );

    const visibleUserMessage: WidgetMessage = {
      id: generateUUID(),
      role: "user",
      text: visibleText,
    };
    const backendUserMessage: WidgetMessage = {
      id: generateUUID(),
      role: "user",
      text: syntheticText,
    };

    const safeHistory = sanitizePoliticalHistory(messages) as WidgetMessage[];
    const visibleMessages = [...safeHistory, visibleUserMessage];
    const backendMessages = [...safeHistory, backendUserMessage];

    const submissionDecision = evaluateWidgetSubmission({
      messages: backendMessages,
      currentIntakeFacts: draftFacts,
    });
    if (submissionDecision.decision === "block") {
      await appendBlockedResponse(submissionDecision);
      setStatus("ready");
      return;
    }

    const activeConversationId = conversationId ?? (await createConversation());
    if (!activeConversationId) {
      toast.error("Unable to create a new conversation.");
      return;
    }

    shouldAutoScrollRef.current = true;
    setMessages(visibleMessages);
    scrollToBottom(true);
    setIntakeFacts(mergedFacts);
    setDraftFacts({});
    const requestStartedAt = Date.now();
    setStatus("submitted");
    setSubmittedAt(requestStartedAt);
    setProgressNow(requestStartedAt);
    setError(null);

    try {
      const data = await sendToWidgetRoute(
        backendMessages,
        mergedFacts,
        draftFacts,
        "answer_first",
        activeConversationId,
        undefined,
        null
      );
      await appendAssistantMessage(data, visibleUserMessage.id);
    } catch (requestError) {
      const message =
        requestError instanceof ChatbotError
          ? requestError.message
          : requestError instanceof Error
            ? requestError.message
            : "Unable to submit the intake details right now.";
      setError(message);
      toast.error(message);
    } finally {
      setStatus("ready");
      setSubmittedAt(null);
    }
  };
  const handleBookConsultation = (_responseLanguage?: string | null) => {
    if (
      conversationOriginRef.current === "legacy_chat" ||
      conversationOriginRef.current === "project"
    ) {
      toast.error(
        conversationOriginRef.current === "project"
          ? copy.projectChat.unsupportedWorkflowBlocked
          : copy.legacy.readOnlyLawyerBlocked
      );
      return;
    }
    router.push(consultationCreateHref(conversationId));
  };

  const pendingElapsedMs = submittedAt === null ? 0 : progressNow - submittedAt;
  const latestUserMessage = [...messages]
    .reverse()
    .find((message) => message.role === "user");
  const pendingIsZh =
    latestUserMessage?.role === "user"
      ? looksChineseText(latestUserMessage.text)
      : false;

  /**
   * Phase 14-A: each rail body is rendered exactly once — inside the desktop
   * asides at `xl`, or inside the single shared mobile Sheet below it — so there
   * is never a second Project controller or a duplicated panel instance.
   */
  const researchedTaskIds = new Set(
    isActiveSelectedProjectConversation
      ? latestCourseResearchResults(
          messages.filter(
            (message) =>
              message.role === "assistant" &&
              message.courseResearchResult?.researchStatus === "completed"
          )
        ).map((result) => result.taskId)
      : []
  );
  const sidebarRailContent = (
    <ProjectEntryPanel
      activeConversationId={conversationId}
      availability={projectAvailability}
      canCloseProject={() =>
        !businessDraftDirtyRef.current &&
        !primaryChatStartBusy.current &&
        !preparingProjectTurn.current
      }
      clearSelectionSignal={projectSelectionReset}
      copy={copy.projectEntry}
      generalHeader={
        <div className="space-y-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-950">
              {getProjectWorkflowCopy(locale).navigation.workspaceTitle}
            </h2>
            <p className="mt-1 text-xs leading-4 text-slate-600">
              {copy.history.quickQuestions}
            </p>
          </div>
          <button
            className="flex min-h-12 w-full items-center gap-2 rounded-xl bg-[#001736] px-3 py-2 text-left text-sm font-semibold text-white transition hover:bg-[#002b5b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="new-standalone-conversation"
            disabled={status !== "ready" || conversationLoading}
            onClick={startStandaloneConversation}
            type="button"
          >
            <span aria-hidden="true" className="text-lg leading-none">
              +
            </span>
            {copy.history.newConversation}
          </button>
        </div>
      }
      key={projectEntryEpoch}
      locale={locale}
      navigationBusy={projectNavigationBusy}
      onOpenProjectChat={handleSheetAwareOpenConversation}
      onProjectChatCreated={refreshProjectAfterMutation}
      onSelectedProjectChange={handleSelectedProjectChange}
      projectConversationAction={
        <button
          className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          data-testid="new-standalone-conversation-from-project"
          disabled={status !== "ready" || conversationLoading}
          onClick={startStandaloneConversation}
          type="button"
        >
          {copy.projectEntry.standaloneConversation}
        </button>
      }
      projectToolsNavigation={
        student500Only ? null : (
          <ProjectWorkspaceNav
            activeStageChatKey={activeStageChatKey}
            copy={copy.projectEntry.projectWorkspace}
            navigationBusy={projectNavigationBusy}
            onOpenStageChat={handleSheetAwareOpenStageChat}
            onSelectView={handleSheetAwareSelectProjectView}
            pendingStageChatKey={pendingStageChatKey}
            stageChatError={stageChatError}
            stages={projectStages}
            view={projectView}
          />
        )
      }
      recentConversations={
        <section
          aria-label={
            getProjectWorkflowCopy(locale).navigation.recentConversations
          }
          className="space-y-2"
          data-testid="workspace-recent-conversations"
        >
          <div className="flex items-center gap-2 px-1">
            <h3 className="text-xs font-semibold tracking-wide text-slate-700">
              {getProjectWorkflowCopy(locale).navigation.recentConversations}
            </h3>
            {conversationTotalCount !== null ? (
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                {conversationTotalCount}
              </span>
            ) : null}
          </div>
          <div className="space-y-1">
            {conversationLoading ? (
              <p className="rounded-lg bg-white p-2.5 text-xs text-slate-500">
                {copy.history.loading}
              </p>
            ) : null}
            {conversations.map((conversation) => {
              const active = conversation.chatId === conversationId;
              return (
                <button
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "w-full min-w-0 rounded-lg border px-2.5 py-2 text-left text-xs leading-4 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-1",
                    active
                      ? "border-blue-800 bg-[#001736] text-white shadow-sm"
                      : "border-transparent bg-white text-slate-700 hover:border-blue-200 hover:bg-blue-50/70"
                  )}
                  disabled={status !== "ready" || conversationLoading}
                  key={conversation.chatId}
                  onClick={() => {
                    if (businessDraftDirtyRef.current) {
                      toast.error(
                        "Save or cancel the current form before leaving it."
                      );
                      return;
                    }
                    clearProjectSelection();
                    handleSheetAwareOpenConversation(conversation.chatId);
                  }}
                  type="button"
                >
                  <span className="block truncate font-semibold">
                    {conversation.title || copy.history.unnamed}
                  </span>
                  <span className="mt-1 flex min-w-0 items-center gap-1.5">
                    {conversation.origin === "legacy_chat" ? (
                      <LegacyConversationBadge copy={copy} />
                    ) : conversation.origin === "project" ? (
                      <span
                        className={`inline-flex max-w-full truncate rounded-full px-1.5 py-0.5 text-[9px] font-medium ${active ? "bg-white/15 text-white" : "bg-blue-100 text-blue-900"}`}
                        data-testid="project-chat-history-badge"
                      >
                        {conversation.readOnly
                          ? copy.projectChat.readOnlyBadge
                          : copy.projectChat.badge}
                      </span>
                    ) : null}
                    {conversation.policyBinding ? (
                      <span
                        className={`inline-flex shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${active ? "bg-violet-300/20 text-violet-100" : "bg-violet-100 text-violet-900"}`}
                        data-testid="conversation-policy-badge"
                        title={
                          conversation.policyBinding.title[locale] ||
                          copy.history.policyTopicBadge
                        }
                      >
                        {copy.history.policyTopicBadge}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-1 block text-[10px] opacity-75">
                    {formatConversationUpdatedAt(
                      conversation.updatedAt,
                      conversation.createdAt,
                      locale,
                      copy.history.updatedUnavailable
                    )}
                  </span>
                  {conversation.origin === "legacy_chat" ? (
                    <span className="mt-1 block truncate text-[10px] opacity-75">
                      {copy.legacy.listHint}
                    </span>
                  ) : conversation.origin === "project" &&
                    conversation.readOnly ? (
                    <span className="mt-1 block truncate text-[10px] opacity-75">
                      {copy.projectChat.listHint}
                    </span>
                  ) : null}
                </button>
              );
            })}
            {!conversationLoading && conversations.length === 0 ? (
              <p className="rounded-lg bg-white p-3 text-xs text-slate-500">
                {copy.history.empty}
              </p>
            ) : null}
            {conversationLoadFailed ? (
              <p
                className="rounded-lg bg-red-50 p-3 text-xs text-red-700"
                role="alert"
              >
                {copy.history.loadFailed}
              </p>
            ) : null}
            {conversationHasMore ? (
              <button
                className="min-h-10 w-full rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                data-testid="load-older-conversations"
                disabled={status !== "ready" || loadingOlderConversations}
                onClick={() => loadOlderConversations()}
                type="button"
              >
                {loadingOlderConversations
                  ? copy.history.loading
                  : copy.history.loadOlder}
              </button>
            ) : conversations.length > 0 ? (
              <p className="px-1 text-[10px] text-slate-400">
                {copy.history.allLoaded}
              </p>
            ) : null}
          </div>
          <div className="space-y-1.5 border-t border-slate-200 pt-3">
            <p className="text-[10px] font-semibold text-slate-500">
              {copy.history.quickQuestions}
            </p>
            {quickQuestions.map((question) => (
              <button
                className="min-h-9 w-full rounded-lg bg-white px-2.5 py-1.5 text-left text-[11px] leading-4 text-slate-700 transition hover:bg-cyan-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:opacity-50"
                disabled={!interaction.canUseSuggestedQuestions}
                key={question}
                onClick={() => submitMessageFromRail(question)}
                type="button"
              >
                {question}
              </button>
            ))}
          </div>
        </section>
      }
      selectedProjectId={selectedProjectId}
      showProjectToolsExpanded={false}
      temporaryGuestProject={temporaryGuestProject}
      workflowNavigation={
        <>
          <ProjectWorkflowNavigation
            journeyCopy={copy.projectEntry.projectJourney}
            journeyLoad={projectJourneyResource.load}
            key={selectedProjectId ?? "no-project"}
            locale={locale}
            navigationBusy={workflowNavigationBusy || businessDraftDirty}
            onOpenPreparation={navigateToGuidance}
            onRefresh={projectJourneyResource.refresh}
            onSelectTarget={handleSelectProjectTarget}
            onSelectWorkflowTask={handleSelectProjectWorkflowTask}
            researchedTaskIds={researchedTaskIds}
            selectedNodeId={
              projectOnlyDiscussion ? null : selectedProjectTargetId
            }
            selectedWorkflowTaskId={
              projectOnlyDiscussion ? null : effectiveWorkflowTaskId
            }
          />
          {student500Workflow ? (
            <button
              aria-pressed={fileCentreOpen}
              className="flex min-h-11 w-full items-center rounded-lg border border-slate-200 bg-white px-3 text-left text-sm font-semibold text-slate-900 hover:bg-blue-50 aria-pressed:border-blue-600 aria-pressed:bg-blue-50"
              data-testid="project-nav-stage-documents"
              disabled={businessDraftDirty}
              onClick={() => handleSheetAwareSelectProjectView("documents")}
              type="button"
            >
              {locale.startsWith("zh") ? "项目文件" : "Project files"}
            </button>
          ) : null}
        </>
      }
    />
  );

  const projectContextRailContent = (
    <>
      {/*
        Phase 13 M9-A: the right rail is scoped to the selected step, so switching
        Project or section cannot leave stale detail behind. The component is keyed
        by Project + section for exactly that reason.
      */}
      <ProjectStepMaterialsPanel
        copy={copy.projectEntry.projectWorkspace}
        key={`project-step-materials:${selectedProjectId ?? "none"}:${projectView}`}
        navigationBusy={projectNavigationBusy}
        onSelectView={handleSheetAwareSelectProjectView}
        overview={projectOverview}
        stages={projectStages}
        view={projectView}
      />
      <p className="mt-2 rounded-xl bg-white p-3 text-[11px] leading-5 text-slate-600">
        {copy.projectEntry.projectContextUnavailable}
      </p>
    </>
  );

  const conversationContextRailContent = (
    <>
      {/*
      This conversation's own files are the AI evidence scope. They are
      managed here, next to the composer, instead of growing under it.
    */}
      <section
        className="rounded-xl bg-white"
        data-testid="workspace-conversation-files"
      >
        <MatterDocumentsPanel
          accountAccess={canUseDocuments}
          chatId={conversationId}
          conversationDocumentsAvailable={conversationDocumentsAvailableForOrigin(
            conversationOrigin
          )}
          copy={copy}
          disabled={!interaction.canUploadDocuments}
          key={`conversation-documents:${conversationOrigin}:${conversationId ?? "new"}`}
          onDocumentsChanged={notifyDocumentsChanged}
        />
        <p className="px-4 pb-3 text-[11px] leading-4 text-slate-500">
          {copy.panels.conversationFilesHint}
        </p>
      </section>

      <div data-testid="workspace-account-files">
        <UserDocumentHistoryPanel
          accountAccess={canUseDocuments}
          copy={copy}
          refreshToken={documentsRevision}
        />
      </div>

      <div className="space-y-3" data-testid="workspace-case-summary">
        <section className="rounded-xl bg-white p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h3 className="mt-1 font-semibold text-slate-950">
                {copy.matter.knownFacts}
              </h3>
            </div>
            <Badge
              className="rounded-full bg-slate-100 text-[10px] text-slate-600 hover:bg-slate-100"
              variant="secondary"
            >
              {copy.matter.factsCount(
                latestWorkspaceCaseSummary.knownFacts.length
              )}
            </Badge>
          </div>
          {latestWorkspaceCaseSummary.knownFacts.length ? (
            <div className="space-y-2">
              {latestWorkspaceCaseSummary.knownFacts.map((fact) => (
                <div
                  className="rounded-lg bg-slate-50 p-3 text-sm"
                  key={fact.key}
                >
                  <p className="text-xs text-slate-500">{fact.label}</p>
                  <p className="mt-1 font-medium text-slate-800">
                    {fact.value}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm leading-6 text-slate-500">
              {copy.matter.noFacts}
            </p>
          )}
          <h4 className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
            {copy.matter.toConfirm}
          </h4>
          {latestWorkspaceCaseSummary.requestedFacts.length ? (
            <div className="space-y-2">
              {latestWorkspaceCaseSummary.requestedFacts.map((fact) => (
                <div
                  className="rounded-lg bg-cyan-50 p-3 text-sm"
                  key={fact.key}
                >
                  <p className="font-medium text-cyan-950">{fact.prompt}</p>
                  {fact.prompt !== fact.label ? (
                    <p className="mt-1 text-xs text-cyan-900">{fact.label}</p>
                  ) : null}
                  {fact.whyNeeded ? (
                    <p className="mt-2 text-xs leading-5 text-cyan-900">
                      <span className="font-medium">
                        {copy.matter.whyNeeded}:{" "}
                      </span>
                      {fact.whyNeeded}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm leading-6 text-slate-500">
              {copy.matter.noRequestedFacts}
            </p>
          )}
          <Button
            className="mt-4 w-full"
            onClick={() => setCaseSummarySnapshot(latestWorkspaceCaseSummary)}
            type="button"
            variant="outline"
          >
            {caseSummarySnapshot
              ? copy.matter.regenerateSummary
              : copy.matter.generateSummary}
          </Button>
        </section>

        {caseSummarySnapshot ? (
          <section
            className="rounded-xl border border-slate-200 bg-white p-4"
            data-testid="workspace-case-summary-snapshot"
          >
            <h3 className="text-sm font-semibold text-slate-950">
              {copy.matter.summaryGenerated}
            </h3>
            <div className="mt-3 space-y-3 text-sm">
              <div>
                <h4 className="font-medium text-slate-700">
                  {copy.matter.knownFacts}
                </h4>
                {caseSummarySnapshot.knownFacts.length ? (
                  <dl className="mt-2 space-y-2">
                    {caseSummarySnapshot.knownFacts.map((fact) => (
                      <div key={fact.key}>
                        <dt className="text-xs text-slate-500">{fact.label}</dt>
                        <dd className="text-slate-800">{fact.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="mt-1 text-slate-500">{copy.matter.noFacts}</p>
                )}
              </div>
              <div>
                <h4 className="font-medium text-slate-700">
                  {copy.matter.toConfirm}
                </h4>
                {caseSummarySnapshot.requestedFacts.length ? (
                  <ul className="mt-2 space-y-2">
                    {caseSummarySnapshot.requestedFacts.map((fact) => (
                      <li key={fact.key}>
                        <p className="font-medium text-slate-800">
                          {fact.prompt}
                        </p>
                        {fact.prompt !== fact.label ? (
                          <p className="text-xs text-slate-500">{fact.label}</p>
                        ) : null}
                        {fact.whyNeeded ? (
                          <p className="mt-1 text-xs text-slate-600">
                            {copy.matter.whyNeeded}: {fact.whyNeeded}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-slate-500">
                    {copy.matter.noRequestedFacts}
                  </p>
                )}
              </div>
            </div>
          </section>
        ) : null}
      </div>
    </>
  );

  return (
    <ProjectUploadSession project={selectedProjectId}>
    <section
      className={cn(
        "flex min-h-0 w-full flex-1 flex-col px-3 pt-2 sm:px-4 lg:px-6 xl:h-full xl:pb-3",
        isWideViewport
          ? ""
          : composerFocused
            ? "pb-[env(safe-area-inset-bottom)]"
            : "pb-[var(--workspace-mobile-navigation-inset)]"
      )}
      id="ai-workspace"
    >
      {/*
        Layout correction: the AI Workspace previously sat inside `mx-auto max-w-[1600px]`,
        which left large unused gutters on wide desktop displays. It is now a full-width
        surface with modest gutters so the Project content (region E) can actually use the
        screen. Public marketing pages keep their own max-widths and are unaffected.
      */}
      {selectedProjectId ? null : (
        <header className="mb-2 flex flex-col gap-2 rounded-xl bg-[#001736] px-3 py-2 text-white shadow-sm sm:flex-row sm:items-center sm:justify-between sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-white/10 text-cyan-200">
              <Bot className="size-3.5" />
            </div>
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <h1 className="truncate text-sm font-semibold">
                {copy.identity.title}
              </h1>
              <p className="truncate text-[11px] text-slate-300">
                {copy.identity.subtitle}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-200">
            <span
              aria-live="polite"
              className="inline-flex items-center gap-1.5"
            >
              <span className="size-1.5 rounded-full bg-emerald-300" />
              <span>
                {copy.status.label} · {statusText(status, copy)}
              </span>
            </span>
            <span>
              {copy.history.chat}{" "}
              <span className="font-mono text-cyan-100">
                {conversationId
                  ? conversationId.slice(0, 8)
                  : copy.status.loading}
              </span>
            </span>
            <span>
              {copy.history.matter}{" "}
              <span className="font-mono text-cyan-100">
                {matterId ? matterId.slice(0, 8) : copy.status.noMatter}
              </span>
            </span>
          </div>
        </header>
      )}

      {/*
        Phase 14-A: the cramped top panel strip is gone. Below `xl` the four
        persistent bottom entries (All conversations, Project home, Work steps,
        Navigation) drive ONE shared Sheet, whose content mode decides what it
        shows. The chat therefore keeps the full width and no panel is stacked
        underneath it; the rail and panel components are still the existing ones.
      */}

      {/* The desktop navigation width is measured from this grid container. Its
          24px handle and the active mode's minimum work area are included in the
          clamp; the independent E1 splitter measures its own inner Project grid. */}
      <div
        className={cn(
          "grid min-w-0 grid-cols-1 gap-3 xl:min-h-0 xl:flex-1 xl:gap-0 xl:overflow-hidden xl:rounded-2xl xl:bg-white xl:shadow-[0_24px_48px_-12px_rgba(0,23,54,0.12)]",
          selectedProjectId
            ? "min-h-0 flex-1 overflow-hidden grid-rows-[auto_minmax(0,1fr)] xl:grid-cols-[288px_24px_minmax(0,1fr)] xl:grid-rows-[auto_minmax(0,1fr)]"
            : "xl:grid-cols-[288px_24px_minmax(0,1fr)_220px]"
        )}
        data-testid="workspace-layout-grid"
        ref={workspaceNavigationSplit.containerRef}
        style={
          isWideViewport
            ? {
                gridTemplateColumns:
                  workspaceNavigationSplit.gridTemplateColumns,
              }
            : undefined
        }
      >
        {/*
          Phase 14-A: the rails are the desktop (`xl`) presentation only. Below
          that breakpoint the same content renders inside the single shared Sheet,
          so the chat is never squeezed or stacked between two sidebars.
        */}
        {isWideViewport ? (
          <aside
            className={cn(
              "order-2 min-w-0 rounded-2xl bg-[#f3f4f5] p-3 xl:order-1 xl:col-start-1 xl:row-start-1 xl:min-h-0 xl:overflow-y-auto xl:rounded-none xl:p-3",
              selectedProjectId ? "xl:row-span-2 xl:overscroll-y-contain" : ""
            )}
            data-testid="workspace-history-panel"
            id="workspace-history-panel"
          >
            {sidebarRailContent}
          </aside>
        ) : null}

        {isWideViewport ? (
          <WorkspaceNavigationSplitSeparator
            accessibleLabel={
              getProjectWorkflowCopy(locale).navigation
                .resizeWorkspaceNavigation
            }
            bounds={workspaceNavigationSplit.bounds}
            controls="workspace-history-panel"
            handlers={workspaceNavigationSplit.separatorHandlers}
            navigationWidth={workspaceNavigationSplit.navigationWidth}
            projectMode={selectedProjectId !== null}
          />
        ) : null}

        {selectedProjectId ? (
          <div className="order-1 min-w-0 xl:order-3 xl:col-start-3 xl:row-start-1">
            <ProjectWorkbenchHeader
              enabledSections={{
                applications: schoolApplicationsEnabled,
                admissions: schoolAdmissionsEnabled,
                student500: student500Enabled,
              }}
              journeyCopy={copy.projectEntry.projectJourney}
              journeyLoad={projectJourneyResource.load}
              locale={locale}
              mobileSurface={mobileProjectSurface}
              navigationBusy={projectNavigationBusy}
              onMobileSurfaceChange={setMobileProjectSurface}
              onRefresh={projectJourneyResource.refresh}
              onSelectGoal={() => {
                const load = projectJourneyResource.load;
                if (
                  load.status === "ready" &&
                  load.journey.project.id === selectedProjectId
                ) {
                  const task = projectGoalTask(
                    load.journey.workflowProjection.tasks,
                    selectedProjectId
                  );
                  if (task) {
                    handleSelectProjectWorkflowTask(task.taskId);
                  }
                }
              }}
              onSelectNode={handleSelectProjectTarget}
              onSelectView={(view) => {
                if (projectNavigationBusyRef.current) {
                  return;
                }
                handleSelectProjectView(view);
                setMobileProjectSurface("task");
              }}
              project={selectedProject}
              projectId={selectedProjectId}
              selectedNodeId={selectedProjectTargetId}
              workbenchCopy={copy.projectEntry.projectWorkbench}
            />
          </div>
        ) : null}

        <div
          className={cn(
            selectedProjectId
              ? "order-2 grid h-full min-h-0 min-w-0 grid-cols-1 grid-rows-[minmax(0,1fr)] gap-0 xl:order-4 xl:col-start-3 xl:row-start-2 xl:min-h-0 xl:grid-rows-1 xl:grid-cols-[minmax(460px,1fr)_24px_minmax(300px,0.72fr)]"
              : "contents"
          )}
          data-testid={
            selectedProjectId ? "project-workspace-split" : undefined
          }
          id={selectedProjectId ? "project-workspace-split-region" : undefined}
          ref={selectedProjectId ? projectSplit.paneRef : null}
          style={
            selectedProjectId && isWideViewport
              ? {
                  gridTemplateColumns: projectWorkspaceSplitColumns(
                    projectSplit.centerColumn
                  ),
                }
              : undefined
          }
        >
          <div
            className={cn(
              "order-1 flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl bg-white shadow-sm xl:h-auto xl:min-h-0 xl:rounded-none xl:shadow-none",
              selectedProjectId
                ? cn(
                    "h-full xl:order-1 xl:h-full",
                    mobileProjectSurface === "chat" ? "flex" : "hidden xl:flex"
                  )
                : isWideViewport
                  ? "h-auto min-h-[560px] xl:h-full"
                  : /*
                  Phase 14-A: a Project home/section is one natural page scroll, so
                  the centre column must not impose a viewport-fraction height. A
                  standalone conversations keep their existing bounded area. Project
                  Chat instead fills the remaining viewport track above the mobile
                  navigation and safe area.
                */
                    isNeutralProjectSelection
                    ? "min-h-[320px]"
                    : "h-[calc(100dvh_-_16rem)] min-h-[320px]"
            )}
            id={selectedProjectId ? "project-chat-region" : undefined}
            style={fileCentreOpen ? { display: "none" } : undefined}
          >
            {/*
            Layout correction: in Project-home mode the workspace home renders its own
            complete Project header (title, id, status, created date), so this strip is
            omitted instead of repeating the same Project identity a third time. Project
            Chat keeps it, because there the strip owns the conversation status, the
            read-only/legacy badges and the explicit return-to-project-home control.
          */}
            {selectedProjectId &&
            !isActiveSelectedProjectConversation ? null : !selectedProjectId &&
              isNeutralProjectSelection &&
              selectedProject ? null : (
              <div className="border-b border-slate-100 px-4 py-2 sm:px-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="inline-flex items-center gap-2 text-xs text-slate-500">
                      <span className="inline-flex size-2 rounded-full bg-emerald-400" />
                      {isNeutralProjectSelection
                        ? copy.projectEntry.selectedProject
                        : copy.consultation.status}
                    </p>
                    <h2 className="mt-1 text-base font-semibold text-slate-950">
                      {selectedProjectId
                        ? (studentStepTitle ?? copy.projectChat.badge)
                        : isNeutralProjectSelection && selectedProjectId
                          ? `${copy.projectEntry.selectedProject} · #${selectedProjectId.slice(0, 8)}`
                          : copy.consultation.title}
                    </h2>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {isNeutralProjectSelection && selectedProjectId ? (
                      <Badge
                        className="rounded-full bg-blue-100 text-[10px] text-blue-900 hover:bg-blue-100"
                        data-testid="selected-project-header-badge"
                        title={`${copy.projectEntry.projectId}: ${selectedProjectId}`}
                        variant="secondary"
                      >
                        {copy.projectEntry.projectId} #
                        {selectedProjectId.slice(0, 8)}
                      </Badge>
                    ) : isReadOnlyConversation ? (
                      <Badge
                        className="rounded-full bg-amber-100 text-[10px] text-amber-900 hover:bg-amber-100"
                        data-testid={
                          conversationOrigin === "project"
                            ? "project-chat-read-only-header-badge"
                            : "legacy-conversation-header-badge"
                        }
                        variant="secondary"
                      >
                        {conversationOrigin === "project"
                          ? copy.projectChat.readOnlyBadge
                          : copy.legacy.badge}
                      </Badge>
                    ) : conversationOrigin === "project" ? (
                      <Badge
                        className="rounded-full bg-blue-100 text-[10px] text-blue-900 hover:bg-blue-100"
                        data-testid="project-chat-header-badge"
                        variant="secondary"
                      >
                        {copy.projectChat.badge}
                      </Badge>
                    ) : null}
                    <Badge
                      className="rounded-full bg-slate-100 text-[10px] text-slate-700 hover:bg-slate-100"
                      variant="secondary"
                    >
                      {copy.consultation.generalInformation}
                    </Badge>
                    <Badge
                      className="rounded-full bg-cyan-50 text-[10px] text-cyan-800 hover:bg-cyan-50"
                      variant="secondary"
                    >
                      {copy.consultation.australiaFocus}
                    </Badge>
                  </div>
                </div>
              </div>
            )}

            {selectedProjectId && pendingStageChatKey !== null ? (
              <div
                className="flex min-h-0 flex-1 items-center justify-center px-5 text-center text-sm text-slate-600"
                data-testid="project-step-chat-loading"
                role="status"
              >
                {stageChatError ? (
                  <div className="space-y-2">
                    <p>{stageChatError}</p>
                    <button
                      className="min-h-8 underline"
                      onClick={() =>
                        handleOpenStageConversation(pendingStageChatKey).catch(
                          () => undefined
                        )
                      }
                      type="button"
                    >
                      {locale.startsWith("zh") ? "重试" : "Try again"}
                    </button>
                  </div>
                ) : locale.startsWith("zh") ? (
                  "正在打开此步骤的对话…"
                ) : (
                  "Opening this step’s conversation…"
                )}
              </div>
            ) : selectedProjectId && !isActiveSelectedProjectConversation ? (
              <div
                className="flex min-h-0 min-w-0 flex-1 flex-col"
                data-testid="project-chat-empty-state"
              >
                <div className="mx-auto flex max-w-lg flex-1 flex-col justify-center px-5 text-center">
                  <h2 className="text-lg font-semibold text-slate-950">
                    {locale.startsWith("zh")
                      ? "项目对话"
                      : "Project conversation"}
                  </h2>
                  <p className="mt-3 text-sm leading-6 text-slate-600">
                    {projectJourneyResource.load.status === "ready" &&
                    projectJourneyResource.load.journey.project.purpose
                      .state === "unknown"
                      ? locale.startsWith("zh")
                        ? "请先在工作区选择项目目标，也可以在此询问如何开始。"
                        : "Choose your Project goal in the work area, or ask here for help getting started."
                      : locale.startsWith("zh")
                        ? "输入您的第一个问题。对话会在发送时创建。"
                        : "Enter your first question. The conversation is created when you send it."}
                  </p>
                  {conversationLoading ? (
                    <p
                      aria-live="polite"
                      className="mt-3 text-xs text-slate-500"
                    >
                      {copy.history.loading}
                    </p>
                  ) : null}
                </div>
                <WorkspaceChatComposer
                  disabled={
                    conversationLoading ||
                    startingProjectConversation ||
                    projectJourneyResource.load.status !== "ready" ||
                    projectJourneyResource.load.journey.project.status !==
                      "active"
                  }
                  inputLabel={copy.consultation.inputLabel}
                  onSubmit={async (value) => {
                    await submitMessage(value);
                  }}
                  onValueChange={setInput}
                  placeholder={copy.consultation.placeholder}
                  sendLabel={copy.consultation.send}
                  status={status}
                  submittedLabel={copy.status.submitted}
                  typingLabel={copy.status.typing}
                  value={input}
                />
              </div>
            ) : !selectedProjectId && isNeutralProjectSelection ? (
              selectedProject ? (
                <ProjectWorkspaceHome
                  artifacts={workspaceSummary?.artifacts ?? null}
                  copy={copy.projectEntry}
                  locale={locale}
                  navigationBusy={projectNavigationBusy}
                  onOpenArtifactOwner={handleSelectProjectView}
                  onReturnToPreviousView={returnToPreviousProjectView}
                  onSelectView={handleSelectProjectView}
                  project={selectedProject}
                  projectDocumentsEnabled={projectDocumentsEnabled}
                  projectFactsEnabled={projectFactsEnabled}
                  projectReviewCopy={copy.projectReview}
                  projectReviewEnabled={projectReviewEnabled}
                  returnToPreviousViewLabel={
                    previousProjectView === "documents"
                      ? undefined
                      : `← ${
                          copy.projectEntry[
                            PROJECT_VIEW_TAB_LABEL_KEYS[previousProjectView]
                          ]
                        }`
                  }
                  schoolAdmissionsCopy={copy.schoolAdmissions}
                  schoolAdmissionsEnabled={schoolAdmissionsEnabled}
                  schoolApplicationsCopy={copy.schoolApplications}
                  schoolApplicationsEnabled={schoolApplicationsEnabled}
                  schoolPreparationRestricted={schoolPreparationRestricted}
                  student500Copy={copy.student500}
                  student500Enabled={student500Enabled}
                  summaryState={workspaceSummaryState}
                  temporaryGuestProject={temporaryGuestProject}
                  view={projectView}
                />
              ) : (
                <div
                  className="flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-y-auto px-5 py-8"
                  data-testid="project-selection-empty-state"
                >
                  <div className="max-w-xl text-center">
                    <h3 className="text-lg font-semibold text-slate-950">
                      {copy.projectEntry.selectedProject}
                    </h3>
                    <p className="mt-3 text-sm leading-6 text-slate-600">
                      {copy.projectEntry.projectChatHistoryScope}
                    </p>
                    <p className="mt-2 text-xs leading-5 text-slate-500">
                      {copy.projectEntry.projectContextUnavailable}
                    </p>
                  </div>
                </div>
              )
            ) : (
              <>
                <div
                  className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain bg-[linear-gradient(180deg,#ffffff_0%,#f8fafc_100%)] px-4 py-4 sm:px-5"
                  data-testid="workspace-message-list"
                  onScroll={handleMessageListScroll}
                  ref={listRef}
                >
                  {activePolicyReference &&
                  shouldApplyPolicyBinding({
                    binding: policyBinding,
                    activeChatId: conversationId,
                    requestedChatId: conversationId,
                  }) ? (
                    <section
                      className="mb-5 rounded-xl border border-violet-200 bg-violet-50/80 px-4 py-3"
                      data-policy-continuity="topic-reference-only"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-violet-800">
                            {policyCopy.askAi}
                          </p>
                          <h2 className="mt-1 break-words text-sm font-semibold text-slate-900">
                            {activePolicyReference.title[locale]}
                          </h2>
                          <p className="mt-1 text-xs leading-5 text-slate-600">
                            {policyCopy.workspaceOpener}
                          </p>
                          <p className="mt-2 text-[11px] font-medium text-violet-900">
                            {activePolicyReference.revision?.number
                              ? `${copy.policy.revision}: r${activePolicyReference.revision.number}`
                              : copy.policy.revisionUnknown}
                            {policyBinding?.boundAt
                              ? ` · ${copy.policy.boundAt}: ${formatConversationUpdatedAt(
                                  policyBinding.boundAt,
                                  null,
                                  locale,
                                  copy.history.updatedUnavailable
                                )}`
                              : null}
                          </p>
                          {/*
                      The snapshot is a topic reference, never verified current
                      law. This distinction is always visible with the card.
                    */}
                          <p className="mt-1 text-[11px] leading-4 text-violet-800/90">
                            {copy.policy.snapshotNotice}
                          </p>
                        </div>
                        {activePolicyReference.officialUrl ? (
                          <a
                            className="shrink-0 text-xs font-semibold text-violet-900 underline"
                            href={activePolicyReference.officialUrl}
                            rel="noreferrer"
                            target="_blank"
                          >
                            {policyCopy.officialSource}:{" "}
                            {activePolicyReference.officialTitle ??
                              activePolicyReference.title[locale]}
                          </a>
                        ) : (
                          <span className="shrink-0 text-xs text-violet-900/80">
                            {policyCopy.noOfficialSource}
                          </span>
                        )}
                      </div>
                    </section>
                  ) : null}
                  {policyLaunchFailure ? (
                    /**
                     * Phase 12 Stage 2: a policy launch that could not be persisted is
                     * reported explicitly, with honest recovery paths. It is never
                     * silently replaced by an unrelated chat or a blank one.
                     */
                    <section
                      className="mb-5 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-sm"
                      data-policy-launch-state={policyLaunchFailure.code}
                      role="alert"
                    >
                      <h2 className="font-semibold text-amber-900">
                        {policyLaunchFailure.schemaUnavailable
                          ? copy.policy.launchSchemaTitle
                          : policyLaunchFailure.retryable
                            ? copy.policy.launchFailedTitle
                            : copy.policy.sourceUnavailableTitle}
                      </h2>
                      <p className="mt-1 text-xs leading-5 text-amber-900/90">
                        {policyLaunchFailure.schemaUnavailable
                          ? copy.policy.launchSchemaBody
                          : policyLaunchFailure.retryable
                            ? copy.policy.launchFailedBody
                            : copy.policy.sourceUnavailableBody}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {policyLaunchFailure.retryable &&
                        requestedPolicySlug ? (
                          <Button
                            data-testid="policy-launch-retry"
                            onClick={() => retryPolicyLaunch()}
                            size="sm"
                            type="button"
                          >
                            {copy.policy.retry}
                          </Button>
                        ) : null}
                        {requestedPolicySlug ? (
                          <Button
                            asChild
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            <Link href={`/intelligence/${requestedPolicySlug}`}>
                              {copy.policy.openPolicy}
                            </Link>
                          </Button>
                        ) : null}
                        <Button
                          data-testid="policy-launch-continue-without"
                          onClick={() => {
                            // Explicit user choice: an ordinary conversation. This is
                            // the only path that may drop the policy topic.
                            setPolicyLaunchFailure(null);
                            startNewConversation();
                          }}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          {copy.policy.continueWithoutPolicy}
                        </Button>
                      </div>
                    </section>
                  ) : null}
                  {launchingPolicy ? (
                    <p
                      className="mb-5 rounded-xl border border-violet-200 bg-violet-50 px-4 py-2 text-xs text-violet-900"
                      data-testid="policy-launch-progress"
                    >
                      {copy.status.loading}
                    </p>
                  ) : null}
                  {messages.length === 0 ? (
                    <div className="flex min-h-full items-center justify-center py-8">
                      <div className="mx-auto max-w-2xl text-center">
                        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-[#001736] text-cyan-200">
                          <Sparkles className="size-5" />
                        </div>
                        <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                          {studentStepTitle ?? copy.consultation.emptyTitle}
                        </h3>
                        <p className="mt-3 text-sm leading-7 text-slate-600">
                          {studentStepTitle
                            ? locale.startsWith("zh")
                              ? "查看右侧已保存的信息和文件，或询问下一步。"
                              : "Review your information and files in the task panel, or ask what to do next."
                            : copy.consultation.emptyDescription}
                        </p>
                        <div className="mt-5 flex flex-wrap justify-center gap-2">
                          {(selectedProjectId
                            ? discussionQuestions
                            : quickQuestions
                          )
                            .slice(0, 3)
                            .map((question) => (
                              <button
                                className="rounded-full bg-slate-100 px-3 py-2 text-left text-xs leading-5 text-slate-700 transition hover:bg-cyan-50 disabled:opacity-50"
                                disabled={!interaction.canUseSuggestedQuestions}
                                key={question}
                                onClick={() => submitMessage(question)}
                                type="button"
                              >
                                {question.length > 58
                                  ? `${question.slice(0, 58)}…`
                                  : question}
                              </button>
                            ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="min-w-0 space-y-5 pb-4">
                      {hasOlderMessages ? (
                        <button
                          className="mx-auto block rounded-full border border-dashed border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
                          data-testid="load-earlier-messages"
                          disabled={status !== "ready" || loadingOlderMessages}
                          onClick={() => loadOlderMessages()}
                          type="button"
                        >
                          {loadingOlderMessages
                            ? copy.messages.loadingEarlier
                            : copy.messages.loadEarlier}
                        </button>
                      ) : null}
                      {messages.map((message) => {
                        const isAssistant = message.role === "assistant";
                        const isLatestAssistant =
                          isAssistant && latestAssistant?.id === message.id;
                        const navigation =
                          isAssistant &&
                          message.platformNavigation &&
                          isActiveSelectedProjectConversation &&
                          message.platformNavigation.projectId ===
                            selectedProjectId &&
                          message.platformNavigation.chatId === conversationId
                            ? message.platformNavigation
                            : null;
                        const action =
                          navigation &&
                          conversationId &&
                          projectJourneyResource.load.status === "ready"
                            ? resolveProjectNavigation(
                                navigation,
                                projectJourneyResource.load.journey,
                                conversationId
                              )
                            : undefined;
                        const proposal =
                          isLatestAssistant &&
                          isAssistant &&
                          isActiveSelectedProjectConversation &&
                          message.aiActionSuggestion &&
                          projectJourneyResource.load.status === "ready"
                            ? message.aiActionSuggestion
                            : null;
                        const proposalJourney =
                          projectJourneyResource.load.status === "ready"
                            ? projectJourneyResource.load.journey
                            : null;
                        const proposalTask =
                          proposalJourney?.workflowProjection.tasks.find(
                            ({ taskId }) => taskId === proposal?.taskId
                          ) ?? null;
                        const proposalTarget =
                          proposalJourney &&
                          proposalTask &&
                          boundSuggestionMatchesTask({
                            suggestion: proposal,
                            projectId: selectedProjectId,
                            chatId: conversationId,
                            task: proposalTask,
                          })
                            ? projectWorkbenchSelectionForWorkflowTask(
                                proposalJourney,
                                proposalTask.taskId
                              )
                            : null;
                        return (
                          <div
                            className={cn(
                              "flex min-w-0 gap-3",
                              isAssistant ? "items-start" : "justify-end"
                            )}
                            key={message.id}
                          >
                            {isAssistant ? (
                              <div className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#001736] text-cyan-200">
                                <Bot className="size-4" />
                              </div>
                            ) : null}
                            <div
                              className={cn(
                                "min-w-0 space-y-3",
                                isAssistant
                                  ? "w-full max-w-full"
                                  : "flex max-w-[86%] flex-col items-end"
                              )}
                            >
                              <div
                                className={cn(
                                  "min-w-0 max-w-full overflow-hidden rounded-2xl px-4 py-3 text-sm leading-7",
                                  isAssistant
                                    ? "bg-[#f3f4f5] text-slate-700"
                                    : "bg-[#001736] text-white"
                                )}
                                data-testid={
                                  isAssistant &&
                                  message.userDisplayMode ===
                                    "political_gate_blocked"
                                    ? "political-block-response"
                                    : isAssistant
                                      ? "workspace-assistant-message"
                                      : "workspace-user-message"
                                }
                              >
                                {isAssistant ? (
                                  <>
                                    <AssistantRichMarkdown
                                      text={message.text}
                                    />
                                    {navigation && action ? (
                                      <button
                                        className="mt-2 block min-h-10 rounded-lg bg-blue-900 px-3 text-left font-semibold text-white disabled:opacity-50"
                                        data-testid="assistant-project-navigation"
                                        disabled={projectNavigationBusy}
                                        onClick={() => {
                                          openAssistantNavigation(navigation);
                                        }}
                                        type="button"
                                      >
                                        {
                                          action.guidance.title[
                                            locale.startsWith("zh") ? 1 : 0
                                          ]
                                        }
                                      </button>
                                    ) : navigation ? (
                                      <p className="text-xs text-slate-600">
                                        {locale.startsWith("zh")
                                          ? "请在当前行动指南查看最新操作。"
                                          : "See the current Action Guide for updated actions."}
                                      </p>
                                    ) : null}
                                    {proposalTarget ? (
                                      <button
                                        className="mt-2 block min-h-10 text-left font-semibold text-blue-800 underline"
                                        data-testid="assistant-project-proposal"
                                        disabled={projectNavigationBusy}
                                        onClick={() =>
                                          navigateToGuidance({
                                            view: "home",
                                            nodeId:
                                              proposalTarget.targetNodeId ??
                                              undefined,
                                            taskId: proposalTarget.taskId,
                                            control:
                                              "project-ai-action-suggestion",
                                          })
                                        }
                                        type="button"
                                      >
                                        {locale.startsWith("zh")
                                          ? "审核此对话中的填写建议"
                                          : "Review this conversation’s proposed change"}
                                      </button>
                                    ) : null}
                                    {message.courseResearchResult &&
                                    isActiveSelectedProjectConversation &&
                                    message.courseResearchResult.projectId ===
                                      selectedProjectId &&
                                    message.courseResearchResult.chatId ===
                                      conversationId ? (
                                      <button
                                        className="mt-2 text-sm font-semibold text-blue-800 underline"
                                        disabled={projectNavigationBusy}
                                        onClick={() => {
                                          const result =
                                            message.courseResearchResult;
                                          const load =
                                            projectJourneyResource.load;
                                          if (
                                            !result ||
                                            load.status !== "ready" ||
                                            businessDraftDirtyRef.current ||
                                            !projectWorkbenchSelectionForWorkflowTask(
                                              load.journey,
                                              result.taskId
                                            )
                                          ) {
                                            toast.error(
                                              copy.projectEntry.projectWorkbench
                                                .targetUnavailable
                                            );
                                            return;
                                          }
                                          navigateToGuidance({
                                            view: "home",
                                            nodeId:
                                              projectWorkbenchSelectionForWorkflowTask(
                                                load.journey,
                                                result.taskId
                                              )?.targetNodeId ?? undefined,
                                            taskId: result.taskId,
                                            resultId: result.assistantMessageId,
                                            control:
                                              "course-research-workspace",
                                          });
                                        }}
                                        type="button"
                                      >
                                        {locale.startsWith("zh")
                                          ? "查看本次课程研究"
                                          : "Open these course results"}
                                      </button>
                                    ) : null}
                                  </>
                                ) : (
                                  <div className="whitespace-pre-wrap">
                                    {message.text}
                                  </div>
                                )}
                                {isAssistant && message.isStreaming ? (
                                  <div className="mt-3 flex items-center gap-2 text-xs text-slate-400">
                                    <Loader2 className="size-3.5 animate-spin" />
                                    {isZhLanguage(message.responseLanguage)
                                      ? "正在整理答复…"
                                      : "Preparing answer…"}
                                  </div>
                                ) : null}
                                {isAssistant &&
                                !message.isStreaming &&
                                message.researchStatus === "incomplete" ? (
                                  <div className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-900">
                                    {isZhLanguage(message.responseLanguage)
                                      ? "研究未完成，部分内容可能仍需进一步核实。"
                                      : "Research is incomplete. Some points may require further verification."}
                                  </div>
                                ) : null}
                              </div>

                              {isAssistant &&
                              !message.isStreaming &&
                              message.customerDocumentSources?.length ? (
                                <section
                                  className="rounded-xl border border-amber-200 bg-amber-50 p-3"
                                  data-testid="customer-document-sources"
                                >
                                  <h4 className="text-xs font-semibold text-amber-950">
                                    {copy.documents.customerEvidence}
                                  </h4>
                                  <ul className="mt-2 space-y-2 text-xs text-amber-950">
                                    {message.customerDocumentSources.map(
                                      (source) => (
                                        <li
                                          key={`${source.documentId}:${source.runId}`}
                                        >
                                          <p className="font-medium">
                                            {source.originalFilename} ·{" "}
                                            {source.runStatus.replaceAll(
                                              "_",
                                              " "
                                            )}
                                          </p>
                                          {source.locators.map((locator) => (
                                            <p
                                              className="text-amber-800"
                                              key={JSON.stringify(locator)}
                                            >
                                              {Object.entries(locator)
                                                .map(
                                                  ([key, value]) =>
                                                    `${key}: ${value}`
                                                )
                                                .join(" · ")}
                                            </p>
                                          ))}
                                          {source.truncated ||
                                          source.runStatus !== "complete" ? (
                                            <p className="mt-1">
                                              {copy.documents.warning}
                                            </p>
                                          ) : null}
                                        </li>
                                      )
                                    )}
                                  </ul>
                                </section>
                              ) : null}

                              {isAssistant &&
                              !message.isStreaming &&
                              !hasTerminalReferenceSection(message.text) &&
                              compactSourcesForMessage(message).length ? (
                                <CollapsibleSourceList
                                  className="rounded-xl bg-slate-50 p-3"
                                  items={compactSourcesForMessage(message)}
                                  label={copy.consultation.sources}
                                />
                              ) : null}

                              {isAssistant &&
                              !message.isStreaming &&
                              message.escalate ? (
                                <Card className="rounded-xl border-amber-200 bg-amber-50 shadow-none">
                                  <CardContent className="flex items-start gap-3 p-4 text-sm leading-6 text-amber-900">
                                    <CalendarDays className="mt-0.5 size-5 shrink-0" />
                                    <div>
                                      <p className="font-medium">
                                        {copy.consultation.escalationTitle}
                                      </p>
                                      <p className="mt-1 text-amber-800">
                                        {
                                          copy.consultation
                                            .escalationDescription
                                        }
                                      </p>
                                    </div>
                                  </CardContent>
                                </Card>
                              ) : null}

                              {isAssistant &&
                              !message.isStreaming &&
                              interaction.canRequestLawyerReview &&
                              conversationId &&
                              persistedAssistantMessageIdForReview(message) ? (
                                <LawyerRequestAction
                                  answerPreview={message.text}
                                  assistantMessageId={
                                    persistedAssistantMessageIdForReview(
                                      message
                                    ) ?? ""
                                  }
                                  chatId={conversationId}
                                />
                              ) : null}

                              {isAssistant &&
                              isLatestAssistant &&
                              !message.isStreaming &&
                              interaction.canUseGuidedIntake ? (
                                <GuidedIntakeCard
                                  draftFacts={draftFacts}
                                  factSlotStates={message.factSlotStates}
                                  interactionPlan={message.interactionPlan}
                                  isSubmitting={status !== "ready"}
                                  onBookConsultation={() =>
                                    handleBookConsultation(
                                      message.responseLanguage
                                    )
                                  }
                                  onDraftChange={handleDraftChange}
                                  onSubmitDraftFacts={handleSubmitDraftFacts}
                                  responseLanguage={message.responseLanguage}
                                />
                              ) : null}

                              {SHOW_WORKSPACE_DEBUG &&
                              isAssistant &&
                              message.retrievalDebug ? (
                                <details className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-500">
                                  <summary className="cursor-pointer font-medium text-slate-700">
                                    Debug
                                  </summary>
                                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap">
                                    {JSON.stringify(
                                      message.retrievalDebug,
                                      null,
                                      2
                                    )}
                                  </pre>
                                </details>
                              ) : null}
                            </div>
                            {isAssistant ? null : (
                              <div className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                                <UserRound className="size-4" />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {status === "submitted" ? (
                  <div className="px-3 pb-3">
                    <WorkspaceProcessingCard
                      assistantMode={assistantMode}
                      elapsedMs={pendingElapsedMs}
                      isZh={pendingIsZh}
                    />
                  </div>
                ) : null}
                {error ? (
                  <div className="border-t border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">
                    {error}
                  </div>
                ) : null}
                {persistenceNotice &&
                resolveWorkspacePersistence(persistenceNotice).noticeKind !==
                  "none" ? (
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-900"
                    data-testid="persistence-notice"
                  >
                    <span>
                      {persistenceNotice.errorCode === "client_turn_in_progress"
                        ? copy.persistence.answerInProgress
                        : persistenceNotice.errorCode ===
                            "conversation_turn_not_persisted"
                          ? copy.persistence.messageNotSaved
                          : copy.persistence.notSaved}
                    </span>
                    <button
                      className="shrink-0 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
                      disabled={retryingPersistence}
                      onClick={() => retryPersistence()}
                      type="button"
                    >
                      {retryingPersistence
                        ? copy.persistence.retrying
                        : persistenceNotice.errorCode ===
                            "client_turn_in_progress"
                          ? copy.persistence.checkSavedAnswer
                          : persistenceNotice.errorCode ===
                              "conversation_turn_not_persisted"
                            ? copy.persistence.retrySending
                            : copy.persistence.retrySave}
                    </button>
                  </div>
                ) : null}

                <div className="shrink-0 border-t border-slate-100 bg-white p-2 sm:p-3">
                  {selectedProjectId && !isReadOnlyConversation
                    ? (() => {
                        const context = activeStepSelectionForCurrentTurn();
                        const load = projectJourneyResource.load;
                        const selection = context.ok ? context.selection : null;
                        const node =
                          selection && load.status === "ready"
                            ? load.journey.nodes.find(
                                (entry) =>
                                  entry.targetKind === selection.targetKind &&
                                  entry.targetId === selection.targetId
                              )
                            : null;
                        const zh = locale === "zh-CN";
                        const label = context.ok
                          ? selection
                            ? `${node?.title?.trim() || getProjectWorkflowCopy(locale).profileLabels[selection.workflowKind]} — ${getProjectWorkflowCopy(locale).stepTitles[selection.stepKey]}`
                            : zh
                              ? projectOnlyDiscussion
                                ? "项目讨论 · 保存此业务记录后可讨论具体任务"
                                : "此对话没有选定任务上下文"
                              : projectOnlyDiscussion
                                ? "Project discussion · Save this record to discuss its specific tasks"
                                : "No task context in this conversation"
                          : zh
                            ? "任务上下文暂不可用"
                            : "Task context is currently unavailable";
                        const questions = selection
                          ? taskQuestions(
                              locale,
                              selection.workflowKind,
                              selection.stepKey
                            )
                          : projectOnlyDiscussion
                            ? discussionQuestions
                            : [];
                        return (
                          <div
                            className="mb-2 space-y-1"
                            data-testid="project-chat-context"
                          >
                            <p className="text-xs text-slate-600">
                              {zh ? "当前讨论：" : "Current discussion: "}
                              {label}
                            </p>
                            {selection?.stepKey === "school_discovery" ? (
                              <p
                                className="text-xs text-blue-900"
                                data-testid="course-research-composer-scope"
                              >
                                {zh ? "课程研究" : "Course research"} ·{" "}
                                {assistantMode === "default"
                                  ? "Legal Check"
                                  : assistantMode === "fast"
                                    ? "Fast"
                                    : "Premium"}{" "}
                                ·{" "}
                                {zh
                                  ? "请输入公开课程、地区和筛选条件。请勿包含个人资料。"
                                  : "Enter public course, location and search criteria. Keep personal details out of the request."}
                              </p>
                            ) : (!student500Step ||
                                student500Step === "student500_planning" ||
                                student500Step === "student500_study") &&
                              projectJourneyResource.load.status === "ready" &&
                              projectJourneyResource.load.journey.workflowProjection.tasks.some(
                                (task) =>
                                  task.targetKind === "project" &&
                                  task.stepKey === "school_discovery" &&
                                  task.applicability === "applicable"
                              ) ? (
                              <button
                                className="text-xs font-semibold text-blue-900 underline disabled:opacity-50"
                                disabled={projectNavigationBusy}
                                onClick={openCourseResearch}
                                type="button"
                              >
                                {zh ? "研究课程" : "Research courses"}
                              </button>
                            ) : null}
                            {selection &&
                            interaction.canSubmitMessage &&
                            (!student500Step || messages.length > 0) ? (
                              <div className="flex flex-wrap gap-1">
                                {questions.map((question) => (
                                  <button
                                    className="rounded-full border border-slate-200 px-2 py-1 text-xs text-blue-900 disabled:opacity-50"
                                    disabled={Boolean(input.trim())}
                                    key={question}
                                    onClick={() =>
                                      setInput((current) =>
                                        prepareTaskSuggestion(current, question)
                                      )
                                    }
                                    type="button"
                                  >
                                    {question}
                                  </button>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        );
                      })()
                    : null}
                  <StepIssueNotice
                    endpoint={issueEndpoint}
                    epoch={issueEpoch}
                    ready={
                      status === "ready" &&
                      isActiveSelectedProjectConversation &&
                      !isReadOnlyConversation
                    }
                    step={student500Step}
                    zh={locale.startsWith("zh")}
                  />
                  <WorkingDraftStatus
                    draft={chatCheckpoint}
                    zh={locale.startsWith("zh")}
                  />
                  {isReadOnlyConversation ? (
                    // Archived history: no composer exists here, only reading and the
                    // explicit path to a new conversation.
                    <LegacyConversationNotice
                      copy={copy}
                      disabled={!interaction.canStartNewConversation}
                      onStartNewConversation={startNewConversation}
                      projectChat={conversationOrigin === "project"}
                    />
                  ) : (
                    /*
                Phase 12 Stage 2 interactive composer: one bounded auto-growing
                input, the upload control next to it and an always-reachable send
                button. Uploaded files are managed in the conversation file panel
                so no attachment list grows under the composer.
              */
                    <WorkspaceChatComposer
                      attachmentControl={
                        <MatterDocumentsPanel
                          accountAccess={canUseDocuments}
                          chatId={conversationId}
                          compact
                          conversationDocumentsAvailable={conversationDocumentsAvailableForOrigin(
                            conversationOrigin
                          )}
                          copy={copy}
                          disabled={!interaction.canUploadDocuments}
                          key={`conversation-documents:${conversationOrigin}:${conversationId ?? "new"}`}
                          onDocumentsChanged={notifyDocumentsChanged}
                        />
                      }
                      disabled={!interaction.canSubmitMessage}
                      inputLabel={copy.consultation.inputLabel}
                      onBlur={() => setComposerFocused(false)}
                      onFocus={() => setComposerFocused(true)}
                      onSubmit={async (value) => {
                        await submitMessage(value);
                      }}
                      onValueChange={(text) => {
                        setInput(text);
                        chatCheckpoint.edit(text ? { text } : null);
                      }}
                      placeholder={
                        studentStepTitle
                          ? locale.startsWith("zh")
                            ? `询问：${studentStepTitle}`
                            : `Ask about ${studentStepTitle.toLowerCase()}…`
                          : copy.consultation.placeholder
                      }
                      sendLabel={copy.consultation.send}
                      status={status}
                      submittedLabel={copy.status.submitted}
                      typingLabel={copy.status.typing}
                      value={input}
                    />
                  )}
                </div>
              </>
            )}
          </div>

          {fileCentreOpen &&
          selectedProjectId &&
          selectedProject &&
          materialsJourney ? (
            <Student500FileCentre
              applications={materialsJourney.nodes
                .filter(
                  (node) =>
                    node.kind === "student500_application" &&
                    node.progress !== "archived"
                )
                .map((node) => node.targetId)}
              artifacts={workspaceSummary?.artifacts ?? null}
              copy={copy.projectEntry.documents}
              enabled={projectDocumentsEnabled}
              locale={locale}
              onChanged={() => {
                refreshProjectJourney();
                refreshProjectWorkspaceData().catch(() => undefined);
              }}
              onOpenTask={openStudentTaskByStep}
              onReturn={() => {
                setProjectView(
                  previousProjectViewRef.current === "documents"
                    ? "home"
                    : previousProjectViewRef.current
                );
                setMobileProjectSurface("task");
              }}
              projectId={selectedProjectId}
              projectRevision={materialsJourney.project.revision}
            />
          ) : selectedProjectId ? (
            <>
              {isWideViewport ? (
                <ProjectWorkspaceSplitSeparator
                  accessibleLabel={
                    copy.projectEntry.projectWorkbench.splitterLabel
                  }
                  centerWidth={projectSplit.centerWidth}
                  controls="project-chat-region project-task-region"
                  handlers={projectSplit.separatorHandlers}
                  maxCenterWidth={projectSplit.maxCenterWidth}
                  minCenterWidth={projectSplit.minCenterWidth}
                />
              ) : null}
              <aside
                className={cn(
                  "order-3 h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl bg-white shadow-sm xl:h-full xl:min-h-0 xl:rounded-none xl:shadow-none",
                  mobileProjectSurface === "task" ? "flex" : "hidden xl:flex"
                )}
                data-testid="workspace-project-task-region"
                id="project-task-region"
              >
                <ProjectTaskWorkspacePanel
                  aiActionSuggestion={
                    isActiveSelectedProjectConversation
                      ? ([...messages]
                          .reverse()
                          .find(
                            (message): message is WidgetAssistantMessage =>
                              message.role === "assistant"
                          )?.aiActionSuggestion ?? null)
                      : null
                  }
                  businessSave={guidanceSave}
                  businessTargetId={businessViewTarget}
                  catalogueViewerId={catalogueViewerId}
                  chatId={
                    isActiveSelectedProjectConversation ? conversationId : null
                  }
                  commercialPreparationCopy={copy.commercialPreparation}
                  controlFocus={guidanceDestination}
                  courseResearchDiagnostics={
                    isActiveSelectedProjectConversation
                      ? (() => {
                          const debug = [...messages]
                            .reverse()
                            .find(
                              (message): message is WidgetAssistantMessage =>
                                message.role === "assistant"
                            )?.retrievalDebug;
                          return (
                            debug?.courseResearch ??
                            debug?.defaultAgentRuntime?.course_research ??
                            null
                          );
                        })()
                      : null
                  }
                  courseResearchResults={
                    isActiveSelectedProjectConversation
                      ? catalogueViewerId
                        ? allCourseResearchResults(messages)
                        : latestCourseResearchResults(
                            openedCourseResultId
                              ? messages.filter(
                                  (message) =>
                                    message.id === openedCourseResultId
                                )
                              : messages.filter(
                                  (message) =>
                                    message.role !== "assistant" ||
                                    !message.courseResearchResult ||
                                    message.courseResearchResult.candidates
                                      .length > 0
                                )
                          )
                      : []
                  }
                  dedicatedStudentTask={Boolean(
                    student500Step && projectView === "student500"
                  )}
                  journeyCopy={copy.projectEntry.projectJourney}
                  journeyLoad={projectJourneyResource.load}
                  locale={locale}
                  materialProgress={
                    materialWorkflow?.projectId === selectedProjectId
                      ? materialWorkflow.progress
                      : null
                  }
                  navigationBusy={workflowNavigationBusy}
                  onBusinessSaved={recordBusinessSave}
                  onCourseAnalyze={(selection, task) =>
                    submitCourseTurn(
                      locale.startsWith("zh")
                        ? "比较我选中的课程，包括国际学生学费、学费周期、学制和入学要求。"
                        : "Compare the selected courses, including international fees, fee basis, duration and entry requirements.",
                      task,
                      { ...selection, operation: "analyze" }
                    )
                  }
                  onCourseAnalyzeQuery={(selection, task) =>
                    submitCourseTurn(
                      locale.startsWith("zh")
                        ? "请总结完整目录匹配范围、地点分布和全课程最低总费用，说明未知值和费用口径。"
                        : "Summarise the full catalogue match count, location distribution and lowest comparable whole-course costs. Explain missing values and the fee basis.",
                      task,
                      { ...selection, operation: "analyze" }
                    )
                  }
                  onCourseSearch={(question, task, selection) =>
                    submitCourseTurn(question, task, {
                      operation: "discover",
                      collection:
                        selection && "collection" in selection
                          ? selection.collection
                          : undefined,
                    })
                  }
                  onCourseSelection={recordCourseSelection}
                  onGoalSaved={refreshProjectAfterMutation}
                  onGuidanceNavigate={navigateToGuidance}
                  onMutation={projectJourneyResource.refresh}
                  onOpenCourseChat={openCourseResearch}
                  onOpenWorkspace={handleSheetAwareSelectProjectView}
                  onRefresh={projectJourneyResource.refresh}
                  onReturnToTarget={() => {
                    if (businessDraftDirtyRef.current) {
                      toast.error(
                        locale === "zh-CN"
                          ? "请先保存或取消当前表单。"
                          : "Save or cancel the current form first."
                      );
                      return;
                    }
                    if (
                      !projectNavigationBusyRef.current &&
                      !businessDraftDirtyRef.current
                    ) {
                      setProjectView("home");
                      setBusinessViewTarget(undefined);
                      setGuidanceDestination(null);
                      projectJourneyResource.refresh();
                    }
                  }}
                  openedCourseResultId={openedCourseResultId}
                  projectId={selectedProjectId}
                  projectView={projectView}
                  researchBusy={courseBusy || status !== "ready"}
                  researchFeedback={
                    courseFeedback?.projectId === selectedProjectId &&
                    courseFeedback.chatId === conversationId &&
                    courseFeedback.taskId === selectedProjectWorkflowTaskId
                      ? courseFeedback.text
                      : null
                  }
                  returnToMaterialOrigin={returnToMaterialOrigin}
                  selectedNodeId={selectedProjectTargetId}
                  selectedWorkflowTaskId={selectedProjectWorkflowTaskId}
                  selectedWorkflowTaskSelection={
                    selectedProjectWorkflowTaskSelection
                  }
                  workbenchCopy={copy.projectEntry.projectWorkbench}
                >
                  {selectedProject && projectView !== "home" ? (
                    <ProjectWorkspaceHome
                      artifacts={workspaceSummary?.artifacts ?? null}
                      copy={copy.projectEntry}
                      customerStatements={
                        conversationReady &&
                        !conversationLoading &&
                        conversationOrigin === "project" &&
                        conversationProjectId === selectedProjectId
                          ? messages
                              .filter((entry) => entry.role === "user")
                              .slice(-4)
                              .map((entry) => ({
                                id: entry.id,
                                text: entry.text.slice(0, 1800),
                              }))
                          : undefined
                      }
                      documentReviewVersionId={
                        guidanceDestination?.documentVersionId
                      }
                      initialTarget={businessTargetForSelection(
                        selectedProjectId,
                        selectedProjectWorkflowTaskSelection
                      )}
                      linkedSchoolToPrepare={
                        guidanceDestination?.linkedSchoolId
                      }
                      locale={locale}
                      materialSelection={
                        materialWorkflow?.projectId === selectedProjectId &&
                        materialWorkflow.schoolSelection?.nodeId ===
                          selectedProjectTargetId
                          ? materialWorkflow.schoolSelection
                          : undefined
                      }
                      navigationBusy={workflowNavigationBusy}
                      onBusinessChanged={() => {
                        if (
                          selectedProjectIdRef.current === selectedProject.id
                        ) {
                          projectJourneyResource.refresh();
                        }
                      }}
                      onBusinessDirtyChange={handleBusinessDraftDirtyChange}
                      onBusinessSaved={recordBusinessSave}
                      onBusinessTargetChange={handleBusinessFocus}
                      onMaterialNavigate={navigateToGuidance}
                      onMaterialProgress={handleMaterialProgress}
                      onOpenArtifactOwner={openArtifactOwner}
                      onOpenStudentTask={openStudentTaskByStep}
                      onReturnToPreviousView={returnToPreviousProjectView}
                      onSelectView={handleSheetAwareSelectProjectView}
                      presentation="section"
                      project={{
                        ...selectedProject,
                        revision:
                          materialsJourney?.project.revision ??
                          selectedProject.revision,
                      }}
                      projectDocumentsEnabled={projectDocumentsEnabled}
                      projectFactsEnabled={projectFactsEnabled}
                      projectReviewCopy={copy.projectReview}
                      projectReviewEnabled={projectReviewEnabled}
                      returnToMaterialOrigin={returnToMaterialOrigin}
                      returnToPreviousViewLabel={
                        previousProjectView === "documents"
                          ? undefined
                          : `← ${copy.projectEntry[PROJECT_VIEW_TAB_LABEL_KEYS[previousProjectView]]}`
                      }
                      schoolAdmissionsCopy={copy.schoolAdmissions}
                      schoolAdmissionsEnabled={schoolAdmissionsEnabled}
                      schoolApplicationsCopy={copy.schoolApplications}
                      schoolApplicationsEnabled={schoolApplicationsEnabled}
                      schoolPreparationRestricted={schoolPreparationRestricted}
                      student500Copy={copy.student500}
                      student500Enabled={student500Enabled}
                      student500Step={student500Step}
                      summaryState={workspaceSummaryState}
                      temporaryGuestProject={temporaryGuestProject}
                      view={projectView}
                    />
                  ) : null}
                </ProjectTaskWorkspacePanel>
              </aside>
            </>
          ) : isWideViewport ? (
            isNeutralProjectSelection ? (
              <aside
                className="order-3 min-w-0 rounded-2xl bg-[#f3f4f5] p-3 xl:min-h-0 xl:overflow-y-auto xl:rounded-none xl:p-3"
                data-testid="workspace-project-context-notice"
              >
                {projectContextRailContent}
              </aside>
            ) : (
              <aside
                className="order-3 min-w-0 space-y-3 rounded-2xl bg-[#f3f4f5] p-3 xl:min-h-0 xl:overflow-y-auto xl:rounded-none xl:p-3"
                data-testid="workspace-context-panel"
              >
                {conversationContextRailContent}
              </aside>
            )
          ) : null}
        </div>
      </div>
      <p className="mt-3 px-1 text-xs leading-5 text-slate-500">
        {copy.legalDisclaimer}
      </p>

      {/*
        Phase 14-A mobile Workspace. One bottom bar and one Sheet: the Sheet's mode
        decides whether it shows the authorized work steps or the existing
        project/conversation/context navigation, and only one mode is mounted at a
        time, so no panel or Project controller is ever duplicated.
      */}
      {isWideViewport ? null : (
        <>
          <MobileWorkspaceNavigation
            copy={copy.mobileNav}
            disabledEntries={
              projectNavigationBusy
                ? ["conversations", "projectHome"]
                : undefined
            }
            hidden={composerFocused || mobileSheetOpen}
            onSelect={handleMobileNavigationSelect}
            openSheetMode={mobileSheetOpen ? mobileSheetMode : null}
          />
          <Sheet onOpenChange={setMobileSheetOpen} open={mobileSheetOpen}>
            {/*
              Phase 14-A UX: the shared primitive's unobtrusive corner `×` is suppressed
              for this Sheet only (it is the only direct child button), and replaced by
              the explicit localized "Back" control in the header below. The shared
              `ui/sheet.tsx` is untouched, so every other Sheet keeps its default.
            */}
            <SheetContent
              className="[&>button]:hidden flex h-[100dvh] w-full max-w-none flex-col gap-0 border-l border-slate-200 bg-white p-0 pb-[env(safe-area-inset-bottom)] sm:max-w-md"
              data-testid="mobile-workspace-sheet"
              side="right"
            >
              <SheetHeader className="flex shrink-0 flex-row items-start justify-between gap-3 space-y-0 border-b border-slate-200 bg-[#001736] px-3 pt-3 pb-3 text-left">
                <div className="min-w-0 space-y-1">
                  <SheetTitle className="text-base font-semibold text-white">
                    {mobileSheetMode === "steps"
                      ? copy.mobileNav.sheetStepsTitle
                      : copy.mobileNav.sheetNavigationTitle}
                  </SheetTitle>
                  <SheetDescription className="text-[11px] leading-5 text-slate-300">
                    {mobileSheetMode === "steps"
                      ? copy.mobileNav.sheetStepsDescription
                      : copy.mobileNav.sheetNavigationDescription}
                  </SheetDescription>
                </div>
                {/*
                  Phase 14-A UX: "Back" returns from the navigation overlay to the
                  Workspace underneath. It only closes the Sheet — no history entry, no
                  Project/Chat/section reset — and replaces the inconspicuous corner ×.
                */}
                <button
                  className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 text-sm font-semibold text-white transition hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-cyan-200 focus-visible:outline-none"
                  data-testid="mobile-sheet-back"
                  onClick={() => setMobileSheetOpen(false)}
                  type="button"
                >
                  <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
                  {copy.mobileNav.backToWorkspace}
                </button>
              </SheetHeader>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3">
                {mobileSheetMode === "steps" ? (
                  <div className="space-y-3" data-testid="mobile-sheet-steps">
                    {selectedProjectId ? (
                      <>
                        <ProjectWorkflowNavigation
                          journeyCopy={copy.projectEntry.projectJourney}
                          journeyLoad={projectJourneyResource.load}
                          key={selectedProjectId}
                          locale={locale}
                          navigationBusy={
                            workflowNavigationBusy || businessDraftDirty
                          }
                          onOpenPreparation={navigateToGuidance}
                          onRefresh={projectJourneyResource.refresh}
                          onSelectTarget={handleSelectProjectTarget}
                          onSelectWorkflowTask={handleSelectProjectWorkflowTask}
                          selectedNodeId={
                            projectOnlyDiscussion
                              ? null
                              : selectedProjectTargetId
                          }
                          selectedWorkflowTaskId={
                            projectOnlyDiscussion
                              ? null
                              : effectiveWorkflowTaskId
                          }
                        />
                        {student500Workflow ? (
                          <button
                            className="min-h-11 w-full rounded-lg border px-3 text-left text-sm"
                            disabled={businessDraftDirty}
                            onClick={() =>
                              handleSheetAwareSelectProjectView("documents")
                            }
                            type="button"
                          >
                            {locale.startsWith("zh")
                              ? "项目文件"
                              : "Project files"}
                          </button>
                        ) : null}
                      </>
                    ) : (
                      <div
                        className="space-y-2 rounded-xl bg-[#f3f4f5] p-3"
                        data-testid="mobile-sheet-steps-empty"
                      >
                        <h3 className="text-sm font-semibold text-slate-950">
                          {copy.mobileNav.stepsEmptyTitle}
                        </h3>
                        <p className="text-xs leading-5 text-slate-600">
                          {copy.mobileNav.stepsEmptyDescription}
                        </p>
                        <button
                          className="w-full rounded-lg bg-[#001736] px-3 py-2 text-xs font-semibold text-white"
                          data-testid="mobile-sheet-choose-project"
                          onClick={() => setMobileSheetMode("navigation")}
                          type="button"
                        >
                          {copy.mobileNav.chooseProject}
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    className="space-y-4"
                    data-testid="mobile-sheet-navigation"
                  >
                    <div data-testid="mobile-sheet-rail">
                      {sidebarRailContent}
                    </div>
                    <div
                      className="space-y-3"
                      data-testid="mobile-sheet-context"
                    >
                      <h3 className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                        {copy.panels.label}
                      </h3>
                      {isNeutralProjectSelection
                        ? projectContextRailContent
                        : conversationContextRailContent}
                    </div>
                  </div>
                )}
              </div>
            </SheetContent>
          </Sheet>
        </>
      )}
    </section>
    </ProjectUploadSession>
  );
}
