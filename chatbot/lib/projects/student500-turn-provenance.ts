import { deterministicMessageId } from "@/lib/conversations/message-identity";
import type { ProjectContextPacket } from "./project-context";

import { student500StageForTask } from "./stage-keys";

/** Pair attribution is committed with the assistant under the turn lease. */
export function student500TurnProvenance(input: {
  packet: ProjectContextPacket | null;
  actorUserId: string;
  chatId: string;
  clientTurnId: string;
  turnId?: string | null;
  userMessageId?: string | null;
}) {
  const task = input.packet?.assistantContext?.activeStep;
  if (
    !input.packet?.privateStudent500 ||
    !task ||
    task.targetKind !== "student500_application" ||
    task.chatId !== input.chatId ||
    task.projectId !== input.packet.projectId
  ) {
    return null;
  }
  const stageKey = student500StageForTask(task.stepKey);
  const sourceSnapshot = input.packet.student500Snapshot;
  const eligible = Boolean(
    stageKey && sourceSnapshot && input.turnId && input.userMessageId
  );
  return {
    version: 2 as const,
    stageKey,
    sourceSnapshot,
    kind: "assistant_recommendation" as const,
    actorUserId: input.actorUserId,
    projectId: task.projectId,
    applicationId: task.targetId,
    taskId: task.taskId,
    stepKey: task.stepKey,
    chatId: input.chatId,
    clientTurnId: input.clientTurnId,
    turnId: input.turnId ?? null,
    userMessageId: input.userMessageId ?? null,
    assistantMessageId: input.turnId
      ? deterministicMessageId(`assistant:${input.turnId}`)
      : null,
    projectEvidence: input.packet.documentEvidence.map(
      ({ evidenceRef, versionId, runId }) => ({ evidenceRef, versionId, runId })
    ),
    projectFacts: input.packet.confirmedProjectFacts.map(
      ({ assertionId, assertionVersion }) => ({ assertionId, assertionVersion })
    ),
    dependenciesComplete: eligible,
    recallEligible: eligible,
  };
}
