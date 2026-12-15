import {
  ActiveStepContextError,
  type ActiveStepSelectionV1,
  resolveActiveStepContext,
} from "@/lib/workspace/active-step-context";
import { buildProjectJourney } from "@/lib/workspace/project-journey";
import { projectPlatformActions } from "@/lib/workspace/project-platform-actions";
import type { ProjectStateLoadResult } from "@/lib/workspace/project-state-server";
import type { ResolvedProjectContext } from "./context-resolver";
import {
  buildProjectAssistantContext,
  PROJECT_ASSISTANT_CONTEXT_MAX_BYTES,
} from "./project-assistant-context";
import {
  type AuthorizedProjectDocumentEvidence,
  MAX_PRIVATE_STUDENT500_DOCUMENT_EVIDENCE,
  type ProjectContextPacket,
} from "./project-context";
import { projectSearchTerms } from "./project-search-terms";

/** Loads the M1 view once, then rechecks the persisted Chat and actor authority. */
export async function refreshProjectAssistantContext(input: {
  resolved: ResolvedProjectContext;
  actorUserId: string;
  actorType: "guest" | "regular";
  chatId?: string;
  question?: string;
  publicCourseTurn?: boolean;
  activeStepSelection?: ActiveStepSelectionV1 | null;
  privateKnowledge?: (
    task: ReturnType<typeof resolveActiveStepContext>
  ) => Promise<{
    excerpts: AuthorizedProjectDocumentEvidence[];
    preparation: string[];
    projectApplicationCount?: number;
    prepareMemory?(packet: ProjectContextPacket): Promise<() => void>;
    validateBeforeDispatch(): Promise<boolean>;
  }>;
  loadState: (input: {
    actorUserId: string;
    actorType: "guest" | "regular";
    projectId: string;
  }) => Promise<ProjectStateLoadResult>;
}): Promise<ProjectContextPacket | null> {
  const projectId = input.resolved.projectId;
  if (!projectId) {
    if (input.activeStepSelection) {
      throw new ActiveStepContextError("active_step_selection_invalid");
    }
    return input.resolved.refreshBeforeProvider();
  }
  if (input.activeStepSelection && !input.chatId) {
    throw new ActiveStepContextError("active_step_selection_invalid");
  }
  const result = await input.loadState({
    actorUserId: input.actorUserId,
    actorType: input.actorType,
    projectId,
  });
  // A missing or unauthorized Project must never be treated as Standalone.
  if (
    result.kind === "not_found" ||
    (result.kind === "ok" && result.state.project.id !== projectId)
  ) {
    if (input.activeStepSelection) {
      throw new ActiveStepContextError("active_step_context_unavailable");
    }
    throw new Error("project_context_unavailable");
  }
  const activeStep = resolveActiveStepContext({
    state: result.kind === "ok" ? result.state : null,
    chatId: input.chatId ?? "",
    projectId,
    selection: input.activeStepSelection,
  });
  const privateStudent500 = Boolean(
    !input.publicCourseTurn &&
      (input.resolved.privateStudent500 ||
        (result.kind === "ok" &&
          result.state.matters.student500Applications?.length))
  );
  const privateKnowledge =
    privateStudent500 && input.resolved.contextEnabled?.()
      ? await input.privateKnowledge?.(activeStep).catch((error) => {
          if (error instanceof ActiveStepContextError) {
            throw error;
          }
          return null;
        })
      : null;
  const fresh = await input.resolved.refreshBeforeProvider();
  // Project-wide indexes and facts are not application-attributed. Do not
  // carry them into a multi-application task merely because the actor owns
  // the Project. The selected task and scoped preparation remain available.
  const restrictProjectWide = Boolean(
    activeStep?.targetKind === "student500_application" &&
      (privateKnowledge?.projectApplicationCount ?? 0) !== 1
  );
  const activeStepBytes = activeStep
    ? new TextEncoder().encode(JSON.stringify(activeStep)).byteLength + 16
    : 0;
  const journey =
    result.kind === "ok" &&
    input.actorType === "regular" &&
    !restrictProjectWide
      ? buildProjectJourney(result.state)
      : null;
  const navigationCandidates = journey
    ? projectPlatformActions(journey, activeStep?.taskId).slice(0, 8)
    : [];
  const platformActions = navigationCandidates.map(({ guidance }, index) => {
    const node = journey?.nodes.find(
      ({ id }) => id === guidance.destination.nodeId
    );
    return {
      number: index + 1,
      label: guidance.title[0].slice(0, 160),
      labelZh: guidance.title[1].slice(0, 160),
      // Application-wide gaps do not describe a particular navigation operation.
      missing:
        node?.targetKind === "student500_application"
          ? []
          : (node?.missingInformationCodes.slice(0, 12) ?? []),
      targetId: node?.targetId ?? null,
    };
  });
  const actionBytes =
    new TextEncoder().encode(JSON.stringify(platformActions)).byteLength + 24;
  const assistantContext = buildProjectAssistantContext(
    result.kind === "ok" && !restrictProjectWide ? result.state : null,
    "project_state_unavailable",
    input.question,
    PROJECT_ASSISTANT_CONTEXT_MAX_BYTES - activeStepBytes - actionBytes
  );
  assistantContext.activeStep = activeStep;
  if (assistantContext.availability === "available" && platformActions.length) {
    assistantContext.platformActions = platformActions;
  }
  assistantContext.factContext = {
    state: fresh?.factSourceState ?? "unknown",
    omitted:
      fresh?.factSourceState === "available" ? (fresh.omittedFacts ?? 0) : null,
  };
  const packet: ProjectContextPacket = {
    ...(fresh ?? {
      schemaVersion: "phase13.project-context.v1" as const,
      contextOrigin: "project_chat" as const,
      projectId,
      confirmedProjectFacts: [],
      documentEvidence: [],
    }),
    assistantContext,
    navigationCandidates: assistantContext.platformActions
      ? navigationCandidates
      : [],
  };
  if (privateStudent500) {
    packet.privateStudent500 = true;
    packet.privateSourcesLimited = true;
    // Recheck the authority used for the expanded bundle after the regular
    // Project refresh, so intervening consent changes cannot leave it current.
    const currentKnowledge =
      privateKnowledge &&
      (await privateKnowledge.validateBeforeDispatch().catch(() => false)) &&
      input.resolved.contextEnabled?.()
        ? privateKnowledge
        : null;
    if (
      restrictProjectWide ||
      input.resolved.contextEnabled?.() === false ||
      (privateKnowledge && !currentKnowledge)
    ) {
      packet.confirmedProjectFacts = [];
      assistantContext.factContext = { state: "unknown", omitted: null };
    }
    packet.privatePreparation = [...(currentKnowledge?.preparation ?? [])];
    packet.documentEvidence =
      currentKnowledge?.excerpts.slice(
        0,
        MAX_PRIVATE_STUDENT500_DOCUMENT_EVIDENCE
      ) ?? [];
    packet.student500SingleApplication =
      currentKnowledge?.projectApplicationCount === 1;
    const finalizeMemory = await currentKnowledge?.prepareMemory?.(packet);
    const protectedEntries =
      packet.privatePreparation
        .slice(3, 5)
        .filter((line) => line.startsWith("Historical task conversation | "))
        .length + 3;
    const byteLength = () =>
      new TextEncoder().encode(
        JSON.stringify({
          facts: packet.confirmedProjectFacts,
          excerpts: packet.documentEvidence,
          preparation: packet.privatePreparation,
        })
      ).length;
    const terms = projectSearchTerms(input.question ?? "");
    const relevantEvidence = packet.documentEvidence.some((item) =>
      terms.some((term) => item.excerpt.toLocaleLowerCase().includes(term))
    );
    // The first three preparation entries carry the current task anchor. When
    // a question matches evidence, discard lower-ranked preparation first.
    if (
      activeStep?.targetKind === "student500_application" &&
      relevantEvidence
    ) {
      while (
        byteLength() > 10_500 &&
        packet.privatePreparation.length > protectedEntries
      ) {
        packet.privatePreparation.pop();
      }
    } else if (activeStep?.targetKind === "student500_application") {
      while (byteLength() > 10_500 && packet.documentEvidence.length > 1) {
        packet.documentEvidence.pop();
      }
    }
    while (byteLength() > 10_500 && packet.confirmedProjectFacts.length > 0) {
      packet.confirmedProjectFacts.pop();
      packet.omittedFacts = (packet.omittedFacts ?? 0) + 1;
    }
    while (
      byteLength() > 10_500 &&
      packet.privatePreparation.length >
        (activeStep?.targetKind === "student500_application"
          ? protectedEntries
          : 1)
    ) {
      packet.privatePreparation.pop();
    }
    while (byteLength() > 10_500 && packet.documentEvidence.length > 1) {
      packet.documentEvidence.pop();
    }
    while (byteLength() > 10_500 && packet.privatePreparation.length > 1) {
      packet.privatePreparation.pop();
    }
    // Keep complete units. An unusually large final excerpt must not push the
    // serialized packet past its bound or displace the current-task anchor.
    while (byteLength() > 10_500 && packet.documentEvidence.length > 0) {
      packet.documentEvidence.pop();
    }
    while (byteLength() > 10_500 && packet.privatePreparation.length > 0) {
      packet.privatePreparation.pop();
    }
    finalizeMemory?.();
    if (assistantContext.factContext.state === "available") {
      assistantContext.factContext.omitted = packet.omittedFacts ?? 0;
    }
  }
  return packet;
}
