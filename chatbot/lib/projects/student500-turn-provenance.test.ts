import assert from "node:assert/strict";
import test from "node:test";
import { deterministicMessageId } from "@/lib/conversations/message-identity";
import { buildAssistantMessageParts } from "@/lib/conversations/message-parts";
import type { ProjectContextPacket } from "./project-context";
import { student500TurnProvenance } from "./student500-turn-provenance";

test("partial server context provenance is explicitly ineligible for recall", () => {
  const packet = {
    privateStudent500: true,
    projectId: "project",
    assistantContext: {
      activeStep: {
        targetKind: "student500_application",
        targetId: "app",
        projectId: "project",
        chatId: "chat",
        taskId: "task",
        stepKey: "education_employment_history",
      },
    },
    documentEvidence: [
      {
        evidenceRef: "ref",
        versionId: "version",
        runId: "run",
        excerpt: "private text",
      },
    ],
    confirmedProjectFacts: [
      { assertionId: "fact", assertionVersion: 2, value: "private fact" },
    ],
  } as unknown as ProjectContextPacket;
  const scope = {
    packet,
    actorUserId: "actor",
    chatId: "chat",
    clientTurnId: "turn",
    turnId: "server-turn",
    userMessageId: "server-user-message",
  };
  const result = student500TurnProvenance(scope);
  assert.equal(result?.version, 2);
  assert.equal(result?.stageKey, "student500_education");
  assert.equal(result?.applicationId, "app");
  assert.equal(result?.turnId, "server-turn");
  assert.equal(result?.userMessageId, "server-user-message");
  assert.equal(
    result?.assistantMessageId,
    deterministicMessageId("assistant:server-turn")
  );
  assert.equal(result?.recallEligible, false);
  assert.equal(result?.dependenciesComplete, false);
  assert.deepEqual(result?.projectEvidence, [
    { evidenceRef: "ref", versionId: "version", runId: "run" },
  ]);
  assert.ok(!JSON.stringify(result).includes("private text"));
  assert.ok(!JSON.stringify(result).includes("private fact"));
  const parts = buildAssistantMessageParts({
    text: "synthetic recommendation",
    metadata: { student500TurnProvenance: result },
  });
  assert.deepEqual(
    (parts[1] as Record<string, unknown>).student500TurnProvenance,
    result
  );
  assert.equal(student500TurnProvenance({ ...scope, chatId: "other" }), null);
});
