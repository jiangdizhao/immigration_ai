// biome-ignore-all lint/performance/noNamespaceImport: Node 24 test hooks are absent from the installed Node type declarations.
// biome-ignore-all lint/suspicious/useAwait: Async route fakes return immediate responses.
// biome-ignore-all lint/suspicious/noExplicitAny: isolated route mocks use a shared test fixture.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { deterministicMessageId } from "@/lib/conversations/message-identity";
import {
  buildAssistantMessageParts,
  extractAssistantMetadata,
} from "@/lib/conversations/message-parts";
import { buildWidgetTurnRequestBody } from "@/lib/conversations/widget-turn-request";
import {
  type ActiveStepSelectionV1,
  activeStepSelectionForTask,
  resolveActiveStepContext,
} from "@/lib/workspace/active-step-context";
import { bindCourseResearchResultWithDiagnostics } from "@/lib/workspace/course-research";
import { createProjectEntryController } from "@/lib/workspace/project-entry";
import { saveProjectGoal } from "@/lib/workspace/project-goal-client";
import { readProjectJourney } from "@/lib/workspace/project-journey-client";
import { openProjectStageChat } from "@/lib/workspace/project-stage-chats";
import { buildProjectState } from "@/lib/workspace/project-state";
import { readActiveStepForProjectTurn } from "@/lib/workspace/project-workbench-model";
import { buildProjectWorkflowProjection } from "@/lib/workspace/project-workflows";
import { getWorkspaceCopy } from "@/lib/workspace-copy";
import type { ProjectGoal } from "./project-goal";

const f = globalThis as any;
const routes = async () => [
  (await import("@/app/api/widget-chat-fast/route")).POST,
  (await import("@/app/api/widget-chat/route")).POST,
  (await import("@/app/api/widget-chat-direct/route")).POST,
];
const modes = ["fast", "default", "premium"] as const;
f.__m2Route = {
  payloads: [],
  refreshes: 0,
  userId: "owner",
  projectId: "project-a",
  selections: [],
  failures: [],
  completed: [],
  heartbeatsStopped: 0,
  session: { id: "owner", type: "regular", email: "owner@example.test" },
  entitlement: {
    role: "user",
    membershipTier: "vip",
    vipExpiresAt: "2999-01-01",
  },
};
const modules: Record<string, string> = {
  "@vercel/functions": "export const ipAddress = () => undefined;",
  "@/app/(auth)/auth":
    "export const auth = async () => ({ user: globalThis.__m2Route.session });",
  "@/lib/ai/models": `export const allowedModelIds = new Set(['synthetic']);`,
  "@/lib/conversations/widget-conversation-bookkeeping":
    "export const updateWidgetConversationBookkeeping = async () => {};",
  "@/lib/conversations/widget-turn": `
    export const resolveClientTurnId = () => 'test-turn';
    export const beginWidgetTurn = async () => ({status:'proceed',turnId:'turn',executionOwnerId:'owner',executionAttempt:1,persistence:{userTurnPersisted:true,attempts:1}});
    export const startWidgetTurnHeartbeat = () => ({stop(){globalThis.__m2Route.heartbeatsStopped++;}});
    export const completeWidgetTurn = async (input) => {globalThis.__m2Route.completed.push(input); return {assistantMessageId:globalThis.__m2Route.messageId ?? null};};
    export const completeWidgetTurnFromParts = async () => ({});
    export const failWidgetTurn = async (input) => {globalThis.__m2Route.failures.push(input);};
    export const widgetFieldsFromAssistantParts = () => ({});
  `,
  "@/lib/db/queries":
    "export const getImmigrationConversationByChatId = async ({chatId}) => ({chatId, legalMatterId:null}); export const getUserEntitlementById = async () => globalThis.__m2Route.entitlement;",
  "@/lib/default-agent-runtime-debug":
    "export const defaultAgentRuntimeDebug = () => null;",
  "@/lib/errors": `export class ChatbotError extends Error { toResponse(){ return Response.json({error:'failed'},{status:400}); } }`,
  "@/lib/lawyer-requests/service":
    "export const createImmigrationAnswerTraceLink = async () => {};",
  "@/lib/lawyer-requests/trace-link":
    "export const buildImmigrationAnswerTraceLinkValues = () => null;",
  "@/lib/legal-service-transport": `export const requestLegalService = async ({payload}) => { globalThis.__m2Route.payloads.push(payload); return {ok:true,data:{answer:globalThis.__m2Route.modelAnswer ?? 'Synthetic answer',...globalThis.__m2Route.modelOutput,citations:[],compact_sources:[]}}; };`,
  "@/lib/matter-documents/ai-evidence":
    "export const customerDocumentSources = () => [];",
  "@/lib/matter-documents/customer-document-provenance": `export const acknowledgedCustomerDocumentProvenance = () => ({used:false,manifest:[]}); export const customerDocumentUsageState = () => 'not_used'; export const persistedCustomerDocumentUsedIds = () => [];`,
  "@/lib/policy-intelligence-server":
    "export const resolveConversationPolicyTopicContextEntry = async () => null;",
  "@/lib/political-gate": `export const evaluateWidgetSubmission = () => ({decision:'allow',policyVersion:'synthetic',decisionId:'synthetic'}); export const sanitizePoliticalHistory = (x) => x; export const blockedResponseForLocale = () => ({text:'blocked',responseLanguage:'en'});`,
  "@/lib/projects/chat-ingress":
    "export const guardProjectChatIngress = async () => null;",
  "@/lib/public-answer-preservation":
    "export const preservePublicAnswer = ({backendAnswer,emptyFallback}) => ({text:backendAnswer || emptyFallback,preservedBackendAnswer:Boolean(backendAnswer)});",
  "@/lib/ratelimit": "export const checkIpRateLimit = async () => {};",
  "@/lib/workspace/context-resolver": `export const resolveWorkspaceContext = async ({userId,actorType,question,chatId,activeStepSelection}) => { if(userId !== 'owner' || actorType !== 'regular' || !chatId || !question) throw Error('wrong actor'); globalThis.__m2Route.selections.push(activeStepSelection ?? null); return {documents:{evidence:{documents:[]},manifest:[],status:{}},policyBinding:null,refreshProjectContextBeforeProvider:async()=>{globalThis.__m2Route.refreshes++; if(globalThis.__m2Route.revoked) throw Error('revoked'); return globalThis.__m2Route.standalone ? null : globalThis.__m2Route.validate ? globalThis.__m2Route.validate(chatId, activeStepSelection) : globalThis.__m2Route.packet;}}; };`,
};
const fixtureDir = mkdtempSync(join(tmpdir(), "phase15-widget-mocks-"));
const mockUrls = Object.fromEntries(
  Object.entries(modules).map(([name, source], index) => {
    const filename = join(fixtureDir, `mock-${index}.mjs`);
    writeFileSync(filename, source);
    return [name, pathToFileURL(filename).href];
  })
);
type ResolutionContext = Record<string, unknown>;
type Resolution = { url: string; shortCircuit?: boolean };
type NextResolve = (
  specifier: string,
  context: ResolutionContext
) => Resolution;
const { registerHooks } = nodeModule as unknown as {
  registerHooks: (hooks: {
    resolve: (
      specifier: string,
      context: ResolutionContext,
      nextResolve: NextResolve
    ) => Resolution;
  }) => unknown;
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    const url = mockUrls[specifier];
    if (url) {
      return { url, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

test("all three real widget POST handlers send server-refreshed Project context, not browser fields", async () => {
  f.__m2Route.packet = {
    schemaVersion: "phase13.project-context.v1",
    contextOrigin: "project_chat",
    projectId: "project-a",
    confirmedProjectFacts: [],
    documentEvidence: [],
    assistantContext: {
      schemaVersion: "phase15.project-assistant-context.v1",
      contextOrigin: "project_chat",
      availability: "available",
      project: { id: "project-a" },
      matters: {
        schoolApplications: [
          { applicationId: "school-a" },
          { applicationId: "school-b" },
        ],
      },
      activeStep: {
        schemaVersion: "phase15.active-step-context.v1",
        taskId: "server-resolved-school-a-discovery",
      },
    },
  };
  f.fetch = async (_url: unknown, init: { body: string }) => {
    f.__m2Route.payloads.push(JSON.parse(init.body));
    return Response.json({
      answer: "Synthetic answer",
      citations: [],
      compact_sources: [],
    });
  };
  const handlers = await routes();
  for (const [index, route] of handlers.entries()) {
    const body = {
      id: "11111111-1111-4111-8111-111111111111",
      frontendChatId: "22222222-2222-4222-8222-222222222222",
      selectedChatModel: "synthetic",
      assistantMode: modes[index],
      activeStepSelection: {
        schemaVersion: "phase15.active-step-selection.v1",
        projectId: "123e4567-e89b-42d3-a456-426614174000",
        taskId: "browser-selected-task-hint",
        workflowKind: "school_application",
        definitionVersion: "phase15.project-workflows.v1",
        stepKey: "school_discovery",
        targetKind: "school_application",
        targetId: "123e4567-e89b-42d3-a456-426614174001",
        sourceRevisions: [],
      },
      messages: [
        {
          id: "synthetic-message",
          role: "user",
          parts: [{ type: "text", text: "What remains?" }],
        },
      ],
      project_assistant_context: { project: { id: "forged" } },
    };
    const response = await route(
      new Request("http://localhost/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    );
    assert.equal(response.status, 200);
    assert.equal(
      f.__m2Route.payloads[index].project_assistant_context.project.id,
      "project-a"
    );
    assert.equal(
      f.__m2Route.payloads[index].project_assistant_context.matters
        .schoolApplications.length,
      2
    );
    assert.equal(
      f.__m2Route.selections[index].taskId,
      "browser-selected-task-hint"
    );
    assert.equal(
      f.__m2Route.payloads[index].project_assistant_context.activeStep.taskId,
      "server-resolved-school-a-discovery"
    );
  }
  assert.equal(f.__m2Route.refreshes, 3);
  f.__m2Route.standalone = true;
  const standaloneBody = {
    id: "11111111-1111-4111-8111-111111111111",
    frontendChatId: "22222222-2222-4222-8222-222222222222",
    selectedChatModel: "synthetic",
    assistantMode: "fast",
    messages: [
      {
        id: "synthetic-message",
        role: "user",
        parts: [{ type: "text", text: "Hello" }],
      },
    ],
  };
  await handlers[0](
    new Request("http://localhost/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(standaloneBody),
    })
  );
  assert.equal(
    "project_assistant_context" in f.__m2Route.payloads.at(-1),
    false
  );
  f.__m2Route.standalone = false;
  f.__m2Route.revoked = true;
  const priorCalls = f.__m2Route.payloads.length;
  await handlers[0](
    new Request("http://localhost/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(standaloneBody),
    })
  );
  assert.equal(f.__m2Route.payloads.length, priorCalls);
});

const projectId = "123e4567-e89b-42d3-a456-426614174000";
const chatId = "22222222-2222-4222-8222-222222222222";
const stageChatId = "33333333-3333-4333-8333-333333333333";
const timestamp = "2026-12-03T00:00:00.000Z";

function projectState(revision: number, goal: ProjectGoal | null) {
  return buildProjectState({
    admissionsCases: [],
    capabilities: {
      projectDocuments: { reasonCode: null, state: "disabled" },
      projectFacts: { reasonCode: null, state: "available" },
      schoolAdmissions: { reasonCode: null, state: "available" },
      schoolApplications: { reasonCode: null, state: "available" },
      serviceEngagements: { reasonCode: null, state: "available" },
      student500: { reasonCode: null, state: "available" },
      student500Preparation: { reasonCode: null, state: "available" },
      submissionPackages: { reasonCode: null, state: "unsupported" },
    },
    facts: { authorizedForAI: [], conflictCount: 0, state: "available" },
    generatedAt: timestamp,
    project: { id: projectId, revision, status: "active", goal },
    schoolApplications: [],
    serviceEngagements: [],
    student500Applications: [],
    student500PreparationCapability: "available",
    student500Preparations: [],
  });
}

function widgetRequest(
  conversationId: string,
  selection: ActiveStepSelectionV1,
  mode: (typeof modes)[number]
) {
  return new Request("http://localhost/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(
      buildWidgetTurnRequestBody({
        conversationId,
        clientTurnId: "test-turn",
        activeStepSelection: selection,
        assistantMode: mode,
        selectedChatModel: "synthetic",
        currentIntakeFacts: {},
        intakeFacts: {},
        matterId: null,
        policySlug: null,
        answerPreference: "answer_first",
        messages: [
          {
            id: "synthetic-message",
            role: "user",
            text:
              mode === "fast" ? "What should I prepare?" : "我应该准备什么？",
          },
        ],
      })
    ),
  });
}

test("goal save, Project Chat creation and stage chat open refresh the first real widget request", async () => {
  let revision = 1;
  let goal: ProjectGoal | null = null;
  const prefix = `/api/projects/${projectId}`;
  const requests: string[] = [];
  const mockProjectApi: typeof fetch = async (url, init) => {
    const method = init?.method ?? "GET";
    requests.push(`${method} ${url}`);
    if (url === `${prefix}/goal`) {
      assert.equal(method, "PATCH");
      const input = JSON.parse(String(init?.body));
      assert.equal(input.expectedRevision, revision);
      goal = input.goal;
      revision += 1;
      return Response.json({
        project: { id: projectId, goal, revision },
        replayed: false,
      });
    }
    if (url === `${prefix}/state`) {
      assert.equal(init?.cache, "no-store");
      return Response.json({ state: projectState(revision, goal) });
    }
    if (url === "/api/projects") {
      return Response.json({
        projects: [
          {
            id: projectId,
            displayName: "Synthetic Project",
            status: "active",
            revision,
            createdAt: timestamp,
            updatedAt: timestamp,
          },
        ],
      });
    }
    if (url === `${prefix}/stage-chats`) {
      assert.equal(method, "POST");
      const replayed = revision === 4;
      if (!replayed) {
        revision += 1;
      }
      return Response.json(
        {
          chatId: stageChatId,
          projectId,
          stageKey: "student500",
          origin: "project",
          readOnly: false,
          replayed,
        },
        { status: replayed ? 200 : 201 }
      );
    }
    if (url === `${prefix}/chats` && method === "POST") {
      revision += 1;
      return Response.json(
        { chatId, projectId, origin: "project", readOnly: false },
        { status: 201 }
      );
    }
    assert.match(String(url), /\/chats\?limit=/u);
    return Response.json({
      conversations: [],
      hasMore: false,
      nextCursor: null,
    });
  };
  const client = createProjectEntryController({
    fetcher: mockProjectApi,
    copy: getWorkspaceCopy("en").projectEntry,
  });
  await client.refreshProjects();
  await client.selectProject(projectId);
  const saved = await saveProjectGoal(
    {
      projectId,
      expectedRevision: 1,
      goal: "student_500",
      operationId: crypto.randomUUID(),
    },
    mockProjectApi
  );
  assert.equal(saved.kind, "saved");
  const readJourney = async () => {
    const read = await readProjectJourney(
      projectId,
      new AbortController().signal,
      mockProjectApi
    );
    return read.ok ? { journey: read.journey, isCurrent: () => true } : null;
  };
  const beforeChat = await readJourney();
  const task = beforeChat?.journey.workflowProjection.tasks.find(
    (entry) => entry.stepKey === "project_goal"
  );
  assert.ok(task);
  const selected = activeStepSelectionForTask(task);
  assert.equal(selected.sourceRevisions[0]?.revision, 2);
  const chat = await client.createProjectChat();
  assert.equal(chat?.chatId, chatId);

  f.__m2Route.revoked = false;
  f.__m2Route.validate = (
    activeChatId: string,
    selection: ActiveStepSelectionV1
  ) => ({
    schemaVersion: "phase13.project-context.v1",
    contextOrigin: "project_chat",
    projectId,
    confirmedProjectFacts: [],
    documentEvidence: [],
    assistantContext: {
      schemaVersion: "phase15.project-assistant-context.v1",
      contextOrigin: "project_chat",
      availability: "available",
      project: { id: projectId },
      activeStep: resolveActiveStepContext({
        state: f.__m2Route.stateUnavailable
          ? null
          : projectState(revision, goal),
        projectId,
        chatId: activeChatId,
        selection,
      }),
    },
  });
  const handlers = await routes();
  const prepare = () =>
    readActiveStepForProjectTurn({
      projectId,
      selectedNodeId: null,
      selectedTaskId: selected.taskId,
      selection: selected,
      readJourney,
      isCurrent: () => true,
    });

  const first = await prepare();
  assert.ok(first?.selection);
  assert.equal(first.selection.sourceRevisions[0]?.revision, 3);
  const providerBefore = f.__m2Route.payloads.length;
  const firstReply = await handlers[0](
    widgetRequest(chatId, first.selection, "fast")
  );
  assert.equal(firstReply.status, 200);
  assert.equal(f.__m2Route.payloads.length, providerBefore + 1);
  const activeStep = () =>
    f.__m2Route.payloads.at(-1).project_assistant_context.activeStep;
  assert.equal(activeStep().chatId, chatId);
  assert.equal(activeStep().taskId, selected.taskId);
  assert.equal(activeStep().matter.goal, "student_500");

  for (const replayed of [false, true]) {
    const stage = await openProjectStageChat({
      projectId,
      stageKey: "student500",
      fetchImpl: mockProjectApi,
    });
    assert.ok(stage.ok);
    assert.equal(stage.replayed, replayed);
    const prepared = await prepare();
    assert.ok(prepared?.selection);
    assert.equal(prepared.selection.sourceRevisions[0]?.revision, 4);
    const response = await handlers[1](
      widgetRequest(stage.chatId, prepared.selection, "default")
    );
    assert.equal(response.status, 200);
    assert.equal(activeStep().chatId, stageChatId);
    assert.equal(activeStep().targetId, projectId);
  }
  assert.equal(f.__m2Route.payloads.length, providerBefore + 3);
  assert.deepEqual(
    requests.filter(
      (request) => !request.includes("limit=") && !request.endsWith("/projects")
    ),
    [
      `PATCH ${prefix}/goal`,
      `GET ${prefix}/state`,
      `POST ${prefix}/chats`,
      `GET ${prefix}/state`,
      `POST ${prefix}/stage-chats`,
      `GET ${prefix}/state`,
      `POST ${prefix}/stage-chats`,
      `GET ${prefix}/state`,
    ]
  );

  for (const [index, handler] of handlers.entries()) {
    const failuresBefore = f.__m2Route.failures.length;
    const stoppedBefore = f.__m2Route.heartbeatsStopped;
    const completedBefore = f.__m2Route.completed.length;
    const mode = modes[index];
    assert.ok(mode);
    const invalid = { ...selected, targetId: chatId };
    for (const [selection, status, code] of [
      [selected, 409, "active_step_selection_stale"],
      [invalid, 400, "active_step_selection_invalid"],
      [selected, 503, "active_step_context_unavailable"],
    ] as const) {
      f.__m2Route.stateUnavailable = status === 503;
      const reply = await handler(widgetRequest(chatId, selection, mode));
      assert.equal(reply.status, status);
      assert.ok(reply.headers.get("X-Request-ID"));
      const body = await reply.json();
      assert.equal(body.code, code);
      assert.match(
        body.error,
        mode === "fast" ? /Project|selected task|Task context/u : /项目|任务/u
      );
      assert.equal("text" in body, false);
      assert.equal("researchStatus" in body, false);
      assert.equal("persistence" in body, false);
      assert.deepEqual(f.__m2Route.failures.at(-1), {
        userId: "owner",
        chatId,
        clientTurnId: "test-turn",
        errorCode: code,
        executionOwnerId: "owner",
        executionAttempt: 1,
      });
    }
    assert.equal(f.__m2Route.completed.length, completedBefore);
    assert.equal(f.__m2Route.failures.length, failuresBefore + 3);
    assert.equal(f.__m2Route.heartbeatsStopped, stoppedBefore + 3);
  }
  assert.equal(f.__m2Route.payloads.length, providerBefore + 3);
  f.__m2Route.validate = null;
  f.__m2Route.stateUnavailable = false;
  client.dispose();
});

test("only authorized navigation selections survive the three actual widget response handlers", async () => {
  const task = buildProjectWorkflowProjection(projectState(7, "student_500"))
    .tasks[0];
  assert.ok(task);
  const key = "student500:synthetic:student500-edit-open";
  f.__m2Route.revoked = false;
  f.__m2Route.packet = {
    projectId,
    schemaVersion: "phase13.project-context.v1",
    contextOrigin: "project_chat",
    confirmedProjectFacts: [],
    documentEvidence: [],
    assistantContext: { project: { id: projectId, revision: 7 } },
    navigationCandidates: [{ key, version: "source-7" }],
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    Response.json({
      answer: f.__m2Route.modelAnswer,
      citations: [],
      compact_sources: [],
    });
  try {
    for (const [index, handler] of (await routes()).entries()) {
      const mode = modes[index];
      assert.ok(mode);
      for (const selection of [1, 8]) {
        f.__m2Route.modelAnswer = `Open the circumstances form.\n[[project-action:${selection}]]`;
        const reply = await handler(
          widgetRequest(chatId, activeStepSelectionForTask(task), mode)
        );
        assert.equal(reply.status, 200);
        const result = await reply.json();
        assert.equal(result.text, "Open the circumstances form.");
        assert.deepEqual(
          result.platformNavigation,
          selection === 1
            ? { key, version: "source-7", projectId, revision: 7, chatId }
            : null
        );
        assert.deepEqual(
          f.__m2Route.completed.at(-1).metadata.platformNavigation,
          result.platformNavigation
        );
      }
    }
  } finally {
    f.__m2Route.modelAnswer = undefined;
    globalThis.fetch = originalFetch;
  }
});

test("all three actual widget handlers persist and restore the same exact course result contract", async () => {
  const state = projectState(8, "school_and_student_500");
  const task = buildProjectWorkflowProjection(state).tasks.find(
    (entry) =>
      entry.targetKind === "project" && entry.stepKey === "school_discovery"
  );
  assert.ok(task);
  const selection = activeStepSelectionForTask(task);
  const activeStep = resolveActiveStepContext({
    chatId,
    projectId,
    state,
    selection,
  });
  assert.ok(activeStep);
  f.__m2Route.revoked = false;
  f.__m2Route.standalone = false;
  f.__m2Route.packet = {
    projectId,
    schemaVersion: "phase13.project-context.v1",
    contextOrigin: "project_chat",
    confirmedProjectFacts: [],
    documentEvidence: [],
    assistantContext: {
      project: { id: projectId, revision: 8, status: "active" },
      contextOrigin: "project_chat",
      availability: "available",
      consistency: "live_per_source_revision",
      activeStep,
    },
  };
  const candidate = {
    candidateId: "77777777-7777-4777-8777-777777777777",
    courseTitle: "Master of Synthetic Computing",
    institutionName: "Synthetic University",
    identityEvidenceLevel: "model_research_lead",
    identitySourceIds: [],
    fields: [],
    sources: [],
    limitations: [],
    verificationState: "not_requested",
  };
  const course = {
    schemaVersion: "phase15.course-research-result.v1",
    projectId,
    chatId,
    taskId: task.taskId,
    definitionVersion: task.definitionVersion,
    targetKind: task.targetKind,
    targetId: projectId,
    workflowKind: task.workflowKind,
    stepKey: task.stepKey,
    sourceRevisions: task.sourceRevisions,
    observedAt: "2026-12-03T00:00:00.000000Z",
    researchStatus: "completed",
    candidates: [candidate],
    limitations: [],
    diagnostics: { invalidCandidateCount: 0 },
  };
  const providerBefore = f.__m2Route.payloads.length;
  f.__m2Route.messageId = deterministicMessageId("assistant:turn");
  const binding = bindCourseResearchResultWithDiagnostics({
    value: course,
    context: f.__m2Route.packet.assistantContext,
    projectId,
    chatId,
    assistantMessageId: f.__m2Route.messageId,
  });
  assert.equal(binding.status, "bound", binding.reason);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    if (typeof init?.body === "string") {
      f.__m2Route.payloads.push(JSON.parse(init.body));
    }
    return Response.json({
      answer: "Synthetic answer",
      ...f.__m2Route.modelOutput,
      citations: [],
      compact_sources: [],
    });
  };
  try {
    for (const [index, handler] of (await routes()).entries()) {
      const mode = modes[index];
      assert.ok(mode);
      f.__m2Route.modelOutput = {
        architecture_version:
          mode === "default" ? "phase2.default_agent_runtime" : "direct",
        course_research_result: course,
      };
      const reply = await handler(widgetRequest(chatId, selection, mode));
      assert.equal(reply.status, 200);
      const data = await reply.json();
      assert.equal(
        data.courseResearchResult?.assistantMessageId,
        f.__m2Route.messageId,
        mode
      );
      assert.equal(
        data.courseResearchResult?.candidates[0]?.candidateId,
        candidate.candidateId
      );
      const turn = f.__m2Route.completed.at(-1);
      const restored = extractAssistantMetadata(
        buildAssistantMessageParts(turn)
      );
      assert.deepEqual(
        restored.courseResearchResult,
        data.courseResearchResult
      );
      assert.equal(f.__m2Route.payloads.at(-1).assistant_mode, mode);
    }
  } finally {
    globalThis.fetch = originalFetch;
    f.__m2Route.modelOutput = undefined;
    f.__m2Route.messageId = undefined;
  }
  assert.equal(f.__m2Route.payloads.length, providerBefore + 3);
});

test("Legal Check and Premium enforce the same open customer access policy", async () => {
  const previousFlag = process.env.CUSTOMER_OPEN_TEST_ACCESS;
  const originalFetch = globalThis.fetch;
  const originalSession = f.__m2Route.session;
  const originalEntitlement = f.__m2Route.entitlement;
  const task = buildProjectWorkflowProjection(projectState(7, "student_500"))
    .tasks[0];
  assert.ok(task);
  const selection = activeStepSelectionForTask(task);
  f.__m2Route.revoked = false;
  f.__m2Route.standalone = false;
  f.__m2Route.validate = null;
  f.__m2Route.packet = {
    projectId,
    schemaVersion: "phase13.project-context.v1",
    contextOrigin: "project_chat",
    confirmedProjectFacts: [],
    documentEvidence: [],
    assistantContext: { project: { id: projectId, revision: 7 } },
  };
  globalThis.fetch = async () =>
    Response.json({
      answer: "Synthetic answer",
      citations: [],
      compact_sources: [],
    });
  try {
    const [, legal, premium] = await routes();
    const modeAccess = (await import("@/app/api/assistant-mode-access/route"))
      .GET;
    for (const membership of [
      { role: "user", membershipTier: "free", vipExpiresAt: null },
      { role: "user", membershipTier: "vip", vipExpiresAt: "2000-01-01" },
    ]) {
      f.__m2Route.entitlement = membership;
      for (const value of ["false", "true"]) {
        process.env.CUSTOMER_OPEN_TEST_ACCESS = value;
        const projection = await (await modeAccess()).json();
        assert.equal(projection.slowAllowed, value === "true");
        assert.equal(projection.premiumAllowed, value === "true");
        for (const [handler, mode] of [
          [legal, "default"],
          [premium, "premium"],
        ] as const) {
          assert.ok(handler);
          const response = await handler(
            widgetRequest(chatId, selection, mode)
          );
          assert.equal(
            response.status,
            value === "true" ? 200 : 403,
            `${membership.membershipTier} ${mode} ${value}`
          );
        }
      }
    }
    f.__m2Route.session = { id: "owner", type: "guest", email: "guest-123" };
    for (const [handler, mode] of [
      [legal, "default"],
      [premium, "premium"],
    ] as const) {
      assert.ok(handler);
      const response = await handler(widgetRequest(chatId, selection, mode));
      assert.ok(response.status === 401 || response.status === 403);
    }
  } finally {
    if (previousFlag === undefined) {
      Reflect.deleteProperty(process.env, "CUSTOMER_OPEN_TEST_ACCESS");
    } else {
      process.env.CUSTOMER_OPEN_TEST_ACCESS = previousFlag;
    }
    f.__m2Route.session = originalSession;
    f.__m2Route.entitlement = originalEntitlement;
    globalThis.fetch = originalFetch;
  }
});
