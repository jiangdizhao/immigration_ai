import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  CommercialPreparationCustomerView,
  CommercialPreparationWorkerView,
} from "./contracts";
import {
  CommercialPreparationError,
  type CommercialPreparationStore,
  createCommercialPreparationService,
} from "./service";

const owner = "10000000-0000-4000-8000-000000000001";
const worker = "20000000-0000-4000-8000-000000000002";
const other = "30000000-0000-4000-8000-000000000003";
const project = "40000000-0000-4000-8000-000000000004";
const school = "50000000-0000-4000-8000-000000000005";
const assignment = "60000000-0000-4000-8000-000000000006";

function recordUuid(prefix: "a" | "b", serial: number): string {
  return `${prefix}0000000-0000-4000-8000-${serial.toString(16).padStart(12, "0")}`;
}

class SyntheticPersistedStore implements CommercialPreparationStore {
  projectId = project;
  schoolId = school;
  assignmentId = assignment;
  ownerId = owner;
  workerId = worker;
  projectActive = true;
  assignmentActive = true;
  targetRevision = 3;
  assignmentRevision = 2;
  applicationStatus: "preparing" | "draft" | "package_prepared" = "preparing";
  sourceStatus:
    | "unverified_customer_declared"
    | "unverified_catalog_match"
    | "synthetic_catalog_match" = "unverified_customer_declared";
  intakeRecorded = false;
  private consent: {
    id: string;
    status: "active" | "withdrawn";
    revision: number;
    aiContextAllowed: boolean;
  } | null = null;
  private readonly requests: Array<{
    id: string;
    consentId: string;
    category:
      | "intake_clarification"
      | "application_information"
      | "business_owner_review";
    requestText: string;
    status: "open" | "response_received";
    responseText: string | null;
  }> = [];
  private readonly operationHashes = new Map<string, string>();
  private serial = 0;

  private assertOwner(actor: string, projectId: string, schoolId: string) {
    if (
      actor !== this.ownerId ||
      projectId !== this.projectId ||
      schoolId !== this.schoolId
    ) {
      throw new CommercialPreparationError("not_found");
    }
  }

  // biome-ignore lint/suspicious/useAwait: the in-memory fake implements the async repository port without I/O.
  async readForCustomer(input: {
    actorUserId: string;
    projectId: string;
    schoolApplicationId: string;
  }): Promise<CommercialPreparationCustomerView> {
    this.assertOwner(
      input.actorUserId,
      input.projectId,
      input.schoolApplicationId
    );
    const current =
      this.projectActive && this.assignmentActive && this.targetRevision === 3;
    return {
      assignment: {
        assignmentId: this.assignmentId,
        status: current ? "active" : "unavailable",
        targetRevision: 3,
        currentRevision: this.targetRevision,
        workerLabel: "assigned-worker@example.test",
      },
      consent:
        this.consent?.status === "active" && current
          ? "active"
          : this.consent
            ? "withdrawn"
            : "not_granted",
      consentId: this.consent?.id ?? null,
      consentRevision: this.consent?.revision ?? null,
      aiContextAllowed: Boolean(
        this.consent?.status === "active" &&
          current &&
          this.consent.aiContextAllowed
      ),
      canGrantConsent: current,
      canRespond: this.consent?.status === "active" && current,
      requests: this.requests.map((request) => ({
        requestId: request.id,
        category: request.category,
        requestText: request.requestText,
        status: request.status,
        createdAt: "2026-11-30T00:00:00.000Z",
        responseText: request.responseText,
        respondedAt: request.responseText ? "2026-11-30T00:01:00.000Z" : null,
        responseProvenance: request.responseText
          ? "customer_submitted_unverified"
          : null,
        canRespond: Boolean(
          this.consent?.status === "active" &&
            request.consentId === this.consent.id &&
            request.status === "open"
        ),
      })),
      historyTruncated: false,
    };
  }

  // biome-ignore lint/suspicious/useAwait: the in-memory fake implements the async repository port without I/O.
  async readForWorker(input: {
    actorUserId: string;
    assignmentId: string;
  }): Promise<CommercialPreparationWorkerView> {
    if (
      input.actorUserId !== this.workerId ||
      input.assignmentId !== this.assignmentId ||
      !this.projectActive ||
      !this.assignmentActive ||
      this.targetRevision !== 3
    ) {
      throw new CommercialPreparationError("not_found");
    }
    const consentActive = this.consent?.status === "active";
    return {
      consent: consentActive
        ? "active"
        : this.consent
          ? "withdrawn"
          : "not_granted",
      aiContextAllowed: Boolean(
        consentActive && this.consent?.aiContextAllowed
      ),
      applicationStatus: this.applicationStatus,
      sourceStatus: this.sourceStatus,
      missingCategories: this.intakeRecorded ? [] : ["intake_not_recorded"],
      requests: consentActive
        ? this.requests
            .filter((request) => request.consentId === this.consent?.id)
            .map((request) => ({
              requestId: request.id,
              category: request.category,
              requestText: request.requestText,
              status: request.status,
              createdAt: "2026-11-30T00:00:00.000Z",
              responseText: request.responseText,
              respondedAt: request.responseText
                ? "2026-11-30T00:01:00.000Z"
                : null,
              responseProvenance: request.responseText
                ? "customer_submitted_unverified"
                : null,
              canRespond: false,
            }))
        : [],
    };
  }

  // biome-ignore lint/suspicious/useAwait: the in-memory fake implements the async repository port without I/O.
  async grantConsent(
    input: Parameters<CommercialPreparationStore["grantConsent"]>[0]
  ) {
    this.assertOwner(
      input.actorUserId,
      input.projectId,
      input.schoolApplicationId
    );
    if (
      !this.projectActive ||
      !this.assignmentActive ||
      input.assignmentId !== this.assignmentId ||
      input.expectedTargetRevision !== this.targetRevision
    ) {
      throw new CommercialPreparationError("revision_conflict");
    }
    const prior = this.operationHashes.get(input.operationKey);
    if (prior && prior !== input.requestSha256) {
      throw new CommercialPreparationError("idempotency_conflict");
    }
    if (prior && this.consent) {
      return {
        consentId: this.consent.id,
        revision: this.consent.revision,
        replayed: true,
      };
    }
    if (this.consent?.status === "active") {
      return {
        consentId: this.consent.id,
        revision: this.consent.revision,
        replayed: true,
      };
    }
    this.serial += 1;
    this.consent = {
      id: recordUuid("a", this.serial),
      status: "active",
      revision: 1,
      aiContextAllowed: input.aiContextAllowed,
    };
    this.operationHashes.set(input.operationKey, input.requestSha256);
    return { consentId: this.consent.id, revision: 1, replayed: false };
  }

  // biome-ignore lint/suspicious/useAwait: the in-memory fake implements the async repository port without I/O.
  async withdrawConsent(
    input: Parameters<CommercialPreparationStore["withdrawConsent"]>[0]
  ) {
    this.assertOwner(
      input.actorUserId,
      input.projectId,
      input.schoolApplicationId
    );
    if (!this.consent || this.consent.id !== input.consentId) {
      throw new CommercialPreparationError("not_found");
    }
    const prior = this.operationHashes.get(input.operationKey);
    if (prior && prior !== input.requestSha256) {
      throw new CommercialPreparationError("idempotency_conflict");
    }
    if (prior || this.consent.status === "withdrawn") {
      return {
        consentId: this.consent.id,
        revision: this.consent.revision,
        replayed: true,
      };
    }
    if (input.expectedConsentRevision !== this.consent.revision) {
      throw new CommercialPreparationError("revision_conflict");
    }
    this.consent.status = "withdrawn";
    this.consent.revision += 1;
    this.operationHashes.set(input.operationKey, input.requestSha256);
    return {
      consentId: this.consent.id,
      revision: this.consent.revision,
      replayed: false,
    };
  }

  // biome-ignore lint/suspicious/useAwait: the in-memory fake implements the async repository port without I/O.
  async respond(input: Parameters<CommercialPreparationStore["respond"]>[0]) {
    this.assertOwner(
      input.actorUserId,
      input.projectId,
      input.schoolApplicationId
    );
    if (
      !this.projectActive ||
      !this.assignmentActive ||
      this.consent?.status !== "active" ||
      this.targetRevision !== 3
    ) {
      throw new CommercialPreparationError("consent_required");
    }
    const request = this.requests.find((row) => row.id === input.requestId);
    if (!request) {
      throw new CommercialPreparationError("not_found");
    }
    if (request.consentId !== this.consent.id) {
      throw new CommercialPreparationError("consent_required");
    }
    if (request.status !== "open") {
      throw new CommercialPreparationError("state_conflict");
    }
    request.status = "response_received";
    request.responseText = input.responseText;
    return { requestId: request.id, replayed: false };
  }

  // biome-ignore lint/suspicious/useAwait: the in-memory fake implements the async repository port without I/O.
  async createRequest(
    input: Parameters<CommercialPreparationStore["createRequest"]>[0]
  ) {
    if (
      input.actorUserId !== this.workerId ||
      input.assignmentId !== this.assignmentId ||
      !this.assignmentActive ||
      !this.projectActive
    ) {
      throw new CommercialPreparationError("not_found");
    }
    if (this.consent?.status !== "active") {
      throw new CommercialPreparationError("consent_required");
    }
    if (input.expectedTargetRevision !== this.targetRevision) {
      throw new CommercialPreparationError("revision_conflict");
    }
    const prior = this.operationHashes.get(input.operationKey);
    if (prior && prior !== input.requestSha256) {
      throw new CommercialPreparationError("idempotency_conflict");
    }
    if (prior) {
      return { requestId: this.requests.at(-1)?.id ?? "", replayed: true };
    }
    if (
      this.requests.some(
        (row) =>
          row.consentId === this.consent?.id &&
          row.status === "open" &&
          row.category === input.category
      )
    ) {
      throw new CommercialPreparationError("duplicate_outstanding_request");
    }
    this.serial += 1;
    const requestId = recordUuid("b", this.serial);
    this.requests.push({
      id: requestId,
      consentId: this.consent.id,
      category: input.category,
      requestText: input.requestText,
      status: "open",
      responseText: null,
    });
    this.operationHashes.set(input.operationKey, input.requestSha256);
    return { requestId, replayed: false };
  }
}

test("synthetic staff/customer preparation lifecycle persists scoped requests and unverified replies", async () => {
  const store = new SyntheticPersistedStore();
  let providerCalls = 0;
  let providerInput: unknown;
  const service = createCommercialPreparationService(store, {
    contextualProviderEnabled: () => true,
    generateSuggestion: (input) => {
      providerCalls += 1;
      providerInput = input;
      return Promise.resolve(
        "Please share any intake timing information you want the assigned staff member to consider."
      );
    },
  });

  await assert.rejects(
    () => service.readForCustomer(other, project, school),
    (error: unknown) =>
      error instanceof CommercialPreparationError && error.code === "not_found"
  );
  await assert.rejects(
    () =>
      service.readForCustomer(
        owner,
        "90000000-0000-4000-8000-000000000009",
        school
      ),
    (error: unknown) =>
      error instanceof CommercialPreparationError && error.code === "not_found"
  );
  await assert.rejects(
    () =>
      service.readForCustomer(
        owner,
        project,
        "90000000-0000-4000-8000-000000000009"
      ),
    (error: unknown) =>
      error instanceof CommercialPreparationError && error.code === "not_found"
  );
  await assert.rejects(
    () =>
      service.workerAction(worker, {
        assignmentId: assignment,
        expectedTargetRevision: 3,
        category: "intake_clarification",
        requestText: "Please clarify the intake information.",
        operationKey: "70000000-0000-4000-8000-000000000007",
      }),
    (error: unknown) =>
      error instanceof CommercialPreparationError &&
      error.code === "consent_required"
  );

  const granted = await service.customerAction(owner, project, school, {
    action: "grant_consent",
    assignmentId: assignment,
    expectedTargetRevision: 3,
    aiContextAllowed: false,
    operationKey: "70000000-0000-4000-8000-000000000008",
  });
  assert.equal(granted.action, "grant_consent");
  const template = await service.suggestRequest(worker, {
    assignmentId: assignment,
    language: "en",
  });
  assert.equal(template.source, "deterministic_template");
  assert.equal(template.category, "intake_clarification");
  assert.equal(
    providerCalls,
    0,
    "provider must not receive context without separate customer AI-context consent"
  );

  const request = await service.workerAction(worker, {
    assignmentId: assignment,
    expectedTargetRevision: 3,
    category: template.category,
    requestText: template.requestText,
    operationKey: "70000000-0000-4000-8000-000000000009",
  });
  assert.equal(request.replayed, false);
  await assert.rejects(
    () =>
      service.workerAction(worker, {
        assignmentId: assignment,
        expectedTargetRevision: 3,
        category: "intake_clarification",
        requestText: "A second outstanding request.",
        operationKey: "70000000-0000-4000-8000-000000000010",
      }),
    (error: unknown) =>
      error instanceof CommercialPreparationError &&
      error.code === "duplicate_outstanding_request"
  );

  const customerQueue = await service.readForCustomer(owner, project, school);
  assert.equal(customerQueue.requests.length, 1);
  assert.equal(customerQueue.requests[0]?.status, "open");
  const response = await service.customerAction(owner, project, school, {
    action: "respond",
    requestId: request.requestId,
    responseText:
      "The timing is not known yet; I will confirm it with the business owner.",
    operationKey: "70000000-0000-4000-8000-000000000011",
  });
  assert.equal(response.action, "respond");
  const workerReadback = await service.workerRead(worker, {
    assignmentId: assignment,
  });
  assert.equal(workerReadback.requests[0]?.status, "response_received");
  assert.equal(
    workerReadback.requests[0]?.responseProvenance,
    "customer_submitted_unverified"
  );
  assert.equal(
    workerReadback.requests[0]?.responseText,
    "The timing is not known yet; I will confirm it with the business owner."
  );
  assert.equal(workerReadback.applicationStatus, "preparing");
  assert.deepEqual(workerReadback.missingCategories, ["intake_not_recorded"]);
  assert.equal(
    store.targetRevision,
    3,
    "customer replies do not mutate School Application state"
  );

  await service.customerAction(owner, project, school, {
    action: "withdraw_consent",
    consentId: granted.consentId,
    expectedConsentRevision: 1,
    operationKey: "70000000-0000-4000-8000-000000000012",
  });
  const afterWithdrawal = await service.workerRead(worker, {
    assignmentId: assignment,
  });
  assert.equal(afterWithdrawal.consent, "withdrawn");
  assert.deepEqual(
    afterWithdrawal.requests,
    [],
    "withdrawn authorization removes further worker access"
  );
  await assert.rejects(
    () => service.workerRead(other, { assignmentId: assignment }),
    (error: unknown) =>
      error instanceof CommercialPreparationError && error.code === "not_found"
  );
  await assert.rejects(
    () =>
      service.customerAction(owner, project, school, {
        action: "respond",
        requestId: request.requestId,
        responseText: "Another reply after withdrawal.",
        operationKey: "70000000-0000-4000-8000-000000000013",
      }),
    (error: unknown) =>
      error instanceof CommercialPreparationError &&
      error.code === "consent_required"
  );

  await service.customerAction(owner, project, school, {
    action: "grant_consent",
    assignmentId: assignment,
    expectedTargetRevision: 3,
    aiContextAllowed: true,
    operationKey: "70000000-0000-4000-8000-000000000014",
  });
  const afterRegrantCustomer = await service.readForCustomer(
    owner,
    project,
    school
  );
  assert.equal(
    afterRegrantCustomer.requests[0]?.canRespond,
    false,
    "history from withdrawn consent remains visible but not actionable"
  );
  const afterRegrantWorker = await service.workerRead(worker, {
    assignmentId: assignment,
  });
  assert.deepEqual(
    afterRegrantWorker.requests,
    [],
    "new consent does not reopen requests created under the withdrawn grant"
  );
  const aiSuggestion = await service.suggestRequest(worker, {
    assignmentId: assignment,
    language: "en",
  });
  assert.equal(aiSuggestion.source, "ai");
  assert.ok(providerInput);
  const serializedContext = JSON.stringify(providerInput);
  assert.equal(serializedContext.includes(request.requestId), false);
  assert.equal(
    serializedContext.includes("The timing is not known yet"),
    false
  );
  assert.equal(serializedContext.includes(project), false);
  assert.equal(serializedContext.includes(school), false);
  assert.equal(serializedContext.includes(worker), false);
  assert.equal(serializedContext.includes("intake_not_recorded"), true);
  assert.equal(providerCalls, 1);

  store.assignmentActive = false;
  await assert.rejects(
    () => service.workerRead(worker, { assignmentId: assignment }),
    (error: unknown) =>
      error instanceof CommercialPreparationError && error.code === "not_found"
  );
});

test("a re-granted consent can request the same category without reopening old requests", async () => {
  const store = new SyntheticPersistedStore();
  const service = createCommercialPreparationService(store);

  const firstConsent = await service.customerAction(owner, project, school, {
    action: "grant_consent",
    assignmentId: assignment,
    expectedTargetRevision: 3,
    aiContextAllowed: false,
    operationKey: "71000000-0000-4000-8000-000000000001",
  });
  assert.equal(firstConsent.action, "grant_consent");
  const firstRequest = await service.workerAction(worker, {
    assignmentId: assignment,
    expectedTargetRevision: 3,
    category: "intake_clarification",
    requestText: "Please confirm the intake timing when available.",
    operationKey: "71000000-0000-4000-8000-000000000002",
  });

  await service.customerAction(owner, project, school, {
    action: "withdraw_consent",
    consentId: firstConsent.consentId,
    expectedConsentRevision: 1,
    operationKey: "71000000-0000-4000-8000-000000000003",
  });
  const secondConsent = await service.customerAction(owner, project, school, {
    action: "grant_consent",
    assignmentId: assignment,
    expectedTargetRevision: 3,
    aiContextAllowed: false,
    operationKey: "71000000-0000-4000-8000-000000000004",
  });
  assert.equal(secondConsent.action, "grant_consent");
  assert.notEqual(secondConsent.consentId, firstConsent.consentId);

  const secondRequest = await service.workerAction(worker, {
    assignmentId: assignment,
    expectedTargetRevision: 3,
    category: "intake_clarification",
    requestText: "Please confirm the intake timing under the new consent.",
    operationKey: "71000000-0000-4000-8000-000000000005",
  });
  assert.notEqual(secondRequest.requestId, firstRequest.requestId);

  const customerHistory = await service.readForCustomer(owner, project, school);
  assert.equal(customerHistory.requests.length, 2);
  assert.equal(customerHistory.requests[0]?.canRespond, false);
  assert.equal(customerHistory.requests[1]?.canRespond, true);
  const workerReadback = await service.workerRead(worker, {
    assignmentId: assignment,
  });
  assert.deepEqual(
    workerReadback.requests.map((request) => request.requestId),
    [secondRequest.requestId]
  );
  await assert.rejects(
    () =>
      service.customerAction(owner, project, school, {
        action: "respond",
        requestId: firstRequest.requestId,
        responseText: "This withdrawn request cannot be answered.",
        operationKey: "71000000-0000-4000-8000-000000000006",
      }),
    (error: unknown) =>
      error instanceof CommercialPreparationError &&
      error.code === "consent_required"
  );
});
