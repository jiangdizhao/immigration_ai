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

/** Loads the M1 view once, then rechecks the persisted Chat and actor authority. */
export async function refreshProjectAssistantContext(input: {
  resolved: ResolvedProjectContext;
  actorUserId: string;
  actorType: "guest" | "regular";
  chatId?: string;
  question?: string;
  publicCourseTurn?: boolean;
  activeStepSelection?: ActiveStepSelectionV1 | null;
  privateKnowledge?: () => Promise<{
    excerpts: AuthorizedProjectDocumentEvidence[];
    preparation: string[];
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
      ? await input.privateKnowledge?.().catch(() => null)
      : null;
  const fresh = await input.resolved.refreshBeforeProvider();
  const activeStepBytes = activeStep
    ? new TextEncoder().encode(JSON.stringify(activeStep)).byteLength + 16
    : 0;
  const journey =
    result.kind === "ok" && input.actorType === "regular"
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
      missing: node?.missingInformationCodes.slice(0, 12) ?? [],
      targetId: node?.targetId ?? null,
    };
  });
  const actionBytes =
    new TextEncoder().encode(JSON.stringify(platformActions)).byteLength + 24;
  const assistantContext = buildProjectAssistantContext(
    result.kind === "ok" ? result.state : null,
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
    const byteLength = () =>
      new TextEncoder().encode(
        JSON.stringify({
          facts: packet.confirmedProjectFacts,
          excerpts: packet.documentEvidence,
          preparation: packet.privatePreparation,
        })
      ).length;
    while (byteLength() > 10_500 && packet.confirmedProjectFacts.length > 0) {
      packet.confirmedProjectFacts.pop();
      packet.omittedFacts = (packet.omittedFacts ?? 0) + 1;
    }
    while (byteLength() > 10_500 && packet.privatePreparation.length > 1) {
      packet.privatePreparation.pop();
    }
    while (byteLength() > 10_500 && packet.documentEvidence.length > 1) {
      packet.documentEvidence.pop();
    }
    if (assistantContext.factContext.state === "available") {
      assistantContext.factContext.omitted = packet.omittedFacts ?? 0;
    }
  }
  return packet;
}
