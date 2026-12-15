import assert from "node:assert/strict";
import test from "node:test";
import { selectStudent500History } from "./student500-paired-history-selection";

const scope = {
  actorUserId: "owner",
  projectId: "project",
  applicationId: "application-a",
  chatId: "coe-chat",
  stageKey: "student500_study",
};
function row(
  input: {
    applicationId?: string;
    revoked?: boolean;
    legacy?: boolean;
    current?: boolean;
  } = {}
) {
  const chatId = input.current ? "coe-chat" : "education-chat";
  const stageKey = input.current ? "student500_study" : "student500_education";
  return {
    chatId,
    stageKey,
    turnId: "turn",
    clientTurnId: "client-turn",
    userMessageId: "user-message",
    assistantMessageId: "assistant-message",
    userParts: [{ type: "text", text: "Discuss my employment experience" }],
    assistantParts: [
      { type: "text", text: "Historical employment recommendation" },
      ...(input.legacy
        ? []
        : [
            {
              type: "metadata",
              student500TurnProvenance: {
                version: 2,
                dependenciesComplete: true,
                recallEligible: true,
                actorUserId: "owner",
                projectId: "project",
                applicationId: input.applicationId ?? "application-a",
                chatId,
                stageKey,
                turnId: "turn",
                clientTurnId: "client-turn",
                userMessageId: "user-message",
                assistantMessageId: "assistant-message",
                sourceSnapshot: { valid: !input.revoked },
              },
            },
          ]),
    ],
  };
}
const validateSources = async (snapshot: unknown) =>
  Boolean((snapshot as { valid?: boolean }).valid);

test("only attributed, relevant and currently authorized pairs are selected", async () => {
  const rows = [
    row({ legacy: true }),
    row({ applicationId: "application-b" }),
    row({ revoked: true }),
    row(),
    row(),
  ];
  const result = await selectStudent500History({
    scope,
    question: "previous employment advice",
    rows,
    validateSources,
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].stageKey, "student500_education");
  assert.equal(
    result[0].recommendation,
    "Historical employment recommendation"
  );
  assert.equal(result[0].current, false);
});

test("current chat can retain a recent pair without a topical overlap", async () => {
  const result = await selectStudent500History({
    scope,
    question: "what next?",
    rows: [row({ current: true })],
    validateSources,
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].current, true);
});

test("failed source verification withholds history", async () => {
  const result = await selectStudent500History({
    scope,
    question: "employment",
    rows: [row()],
    validateSources: () => Promise.reject(new Error("unavailable")),
  });
  assert.deepEqual(result, []);
});
