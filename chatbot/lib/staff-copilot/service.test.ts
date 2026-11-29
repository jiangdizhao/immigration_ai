import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_STAFF_COPILOT_ASSIGNMENTS,
  type StaffCopilotAssignmentReadRow,
} from "./contracts";
import {
  buildStaffCopilotQueue,
  createStaffCopilotService,
  projectStaffCopilotAssignment,
  StaffCopilotError,
  staffCopilotDraftPrompt,
} from "./service";

const actorId = "10000000-0000-4000-8000-000000000001";
const assignmentId = "20000000-0000-4000-8000-000000000002";
const projectId = "30000000-0000-4000-8000-000000000003";
const schoolApplicationId = "40000000-0000-4000-8000-000000000004";

function row(
  overrides: Partial<StaffCopilotAssignmentReadRow> = {}
): StaffCopilotAssignmentReadRow {
  return {
    assignmentId,
    projectId,
    schoolApplicationId,
    targetRevision: 3,
    workerUserId: actorId,
    purpose: "school_preparation",
    assignmentStatus: "active",
    assignmentRevision: 2,
    projectOwnerUserId: "50000000-0000-4000-8000-000000000005",
    projectStatus: "active",
    projectRevision: 7,
    schoolOwnerUserId: "50000000-0000-4000-8000-000000000005",
    schoolStatus: "preparing",
    schoolRevision: 3,
    institutionName: "Example University",
    courseTitle: "Master of Applied Studies",
    intakeLabel: "July 2027",
    sourceStatus: "unverified_customer_declared",
    workerRole: "user",
    workerEmail: "worker@example.test",
    workerEmailVerifiedAt: new Date("2026-11-01T00:00:00Z"),
    organizationKind: "domestic_intake",
    organizationStatus: "active",
    preparationConsentStatus: "not_granted",
    openRequestCount: 0,
    responseReceivedCount: 0,
    ...overrides,
  };
}

test("current exact assignment projects only scoped metadata and explicit unavailable states", () => {
  const item = projectStaffCopilotAssignment(actorId, row());
  assert.equal(item?.kind, "application");
  if (item?.kind !== "application") {
    assert.fail("expected authorized application projection");
  }
  assert.deepEqual(
    {
      institutionName: item.institutionName,
      courseTitle: item.courseTitle,
      intakeLabel: item.intakeLabel,
      sourceStatus: item.sourceStatus,
      lane: item.lane,
    },
    {
      institutionName: "Example University",
      courseTitle: "Master of Applied Studies",
      intakeLabel: "July 2027",
      sourceStatus: "unverified_customer_declared",
      lane: "needs_verification",
    }
  );
  assert.equal(item.documents, "unavailable_without_content_authority");
  assert.equal(item.projectFacts, "unavailable_without_content_authority");
  assert.equal(item.privatePackage, "unavailable_pending_m8_staff_permission");
  assert.equal(item.sourceLocations, "unavailable_no_authorized_evidence");
  assert.equal(item.conflicts, "unavailable_without_source_comparison");
  assert.equal(item.studentMessaging, "unavailable_lawyer_scoped_channel");
  assert.equal(item.externalStatus, "not_observed_by_this_assignment");
  assert.deepEqual(item.missingInformation, []);
  assert.equal("workerEmail" in item, false);
  assert.equal("projectOwnerUserId" in item, false);
});

test("missing intake remains unknown and is not inferred from a missing-fact code", () => {
  const item = projectStaffCopilotAssignment(
    actorId,
    row({ intakeLabel: null })
  );
  assert.equal(item?.kind, "application");
  if (item?.kind !== "application") {
    assert.fail("expected application");
  }
  assert.deepEqual(item.missingInformation, ["intake_not_recorded"]);
  assert.equal(item.intakeLabel, null);
});

test("actor, role, email verification, organization, Project and exact target checks fail closed", () => {
  for (const invalid of [
    row({ workerUserId: "90000000-0000-4000-8000-000000000009" }),
    row({ workerRole: "lawyer" }),
    row({ workerEmail: "guest-1" }),
    row({ workerEmailVerifiedAt: null }),
    row({ schoolOwnerUserId: "90000000-0000-4000-8000-000000000009" }),
    row({ purpose: "school_handoff" }),
    row({ organizationKind: "australian_first_tier" }),
  ]) {
    assert.equal(projectStaffCopilotAssignment(actorId, invalid), null);
  }

  assert.equal(
    projectStaffCopilotAssignment(
      actorId,
      row({ organizationStatus: "inactive" })
    )?.kind,
    "restricted"
  );
  assert.equal(
    projectStaffCopilotAssignment(actorId, row({ projectStatus: "closed" }))
      ?.kind,
    "restricted"
  );
  assert.equal(
    projectStaffCopilotAssignment(actorId, row({ schoolStatus: "archived" }))
      ?.kind,
    "restricted"
  );
});

test("revision mismatch produces only a restricted escalation card, not newer target data", () => {
  const item = projectStaffCopilotAssignment(
    actorId,
    row({
      schoolRevision: 4,
      institutionName: null,
      courseTitle: null,
      intakeLabel: null,
      sourceStatus: null,
    })
  );
  assert.equal(item?.kind, "restricted");
  assert.equal(
    item?.kind === "restricted" ? item.reason : null,
    "assignment_target_revision_changed"
  );
  assert.equal(item && "institutionName" in item, false);
});

test("pending invitation carries only exact IDs and revisions until accepted", () => {
  const item = projectStaffCopilotAssignment(
    actorId,
    row({
      assignmentStatus: "pending",
      institutionName: null,
      courseTitle: null,
      intakeLabel: null,
      sourceStatus: null,
    })
  );
  assert.deepEqual(item, {
    kind: "invitation",
    assignmentId,
    assignmentRevision: 2,
    projectId,
    projectRevision: 7,
    schoolApplicationId,
    targetRevision: 3,
    purpose: "school_preparation",
  });
});

test("active assignment fails closed when authorized target projection is missing", () => {
  const item = projectStaffCopilotAssignment(
    actorId,
    row({ institutionName: null, courseTitle: null, sourceStatus: null })
  );
  assert.equal(item?.kind, "restricted");
  assert.equal(
    item?.kind === "restricted" ? item.reason : null,
    "application_requires_business_review"
  );
});

test("waiting-for-student and ready-for-team remain unavailable without authoritative sources", () => {
  const queue = buildStaffCopilotQueue(actorId, [row()]);
  assert.equal(queue.laneAvailability.waiting_for_student, "available");
  assert.equal(queue.laneAvailability.response_received, "available");
  assert.equal(
    queue.laneAvailability.ready_for_team,
    "unavailable_no_authoritative_source"
  );
});

test("scoped request counts move the application into truthful waiting and review lanes", () => {
  const waiting = projectStaffCopilotAssignment(
    actorId,
    row({
      preparationConsentStatus: "active",
      openRequestCount: 1,
    })
  );
  assert.equal(
    waiting?.kind === "application" ? waiting.lane : null,
    "waiting_for_student"
  );
  const review = projectStaffCopilotAssignment(
    actorId,
    row({
      preparationConsentStatus: "active",
      responseReceivedCount: 1,
    })
  );
  assert.equal(
    review?.kind === "application" ? review.lane : null,
    "response_received"
  );
  const revoked = projectStaffCopilotAssignment(
    actorId,
    row({
      preparationConsentStatus: "withdrawn",
      responseReceivedCount: 1,
    })
  );
  assert.equal(
    revoked?.kind === "application" ? revoked.lane : null,
    "needs_verification"
  );
});

test("queue overflow fails without returning a partial list", () => {
  assert.throws(
    () =>
      buildStaffCopilotQueue(
        actorId,
        Array.from({ length: MAX_STAFF_COPILOT_ASSIGNMENTS + 1 }, () => row())
      ),
    (error: unknown) =>
      error instanceof StaffCopilotError && error.code === "queue_overflow"
  );
});

test("draft generation rechecks active exact assignment and passes no customer context to the provider", async () => {
  let generated = 0;
  const service = createStaffCopilotService(
    {
      listForWorker: () => Promise.resolve([row()]),
      readForWorker: () => Promise.resolve(row()),
    },
    (input) => {
      generated += 1;
      assert.deepEqual(Object.keys(input).sort(), ["kind", "language"]);
      assert.equal(input.kind, "missing_document_request");
      assert.equal(input.language, "bilingual");
      return Promise.resolve("English draft\n中文草稿");
    }
  );
  const result = await service.draft(actorId, {
    assignmentId,
    kind: "missing_document_request",
    language: "bilingual",
  });
  assert.equal(result.draft, "English draft\n中文草稿");
  assert.equal(generated, 1);
});

test("draft generation is denied for another actor, stale revision, pending or wrong organization", async () => {
  for (const source of [
    null,
    row({ workerUserId: "90000000-0000-4000-8000-000000000009" }),
    row({ schoolRevision: 4 }),
    row({ assignmentStatus: "pending" }),
    row({ organizationKind: "australian_first_tier" }),
  ]) {
    let generated = false;
    const service = createStaffCopilotService(
      {
        listForWorker: () => Promise.resolve([]),
        readForWorker: () => Promise.resolve(source),
      },
      () => {
        generated = true;
        return Promise.resolve("must not run");
      }
    );
    await assert.rejects(
      service.draft(actorId, {
        assignmentId,
        kind: "student_follow_up",
        language: "en",
      }),
      (error: unknown) =>
        error instanceof StaffCopilotError &&
        error.code === "assignment_unavailable"
    );
    assert.equal(generated, false);
  }
});

test("all draft prompts are placeholder-only, administrative and bilingual-capable", () => {
  for (const kind of [
    "missing_document_request",
    "student_follow_up",
    "preparation_guidance",
    "internal_handoff_summary",
    "escalation_recommendation",
  ] as const) {
    const prompt = staffCopilotDraftPrompt(kind, "bilingual");
    assert.match(prompt, /Simplified Chinese/u);
    assert.match(prompt, /placeholders/u);
    assert.match(prompt, /not be sent or saved/u);
    assert.doesNotMatch(prompt, /passport|visa number|email address/iu);
  }
});
